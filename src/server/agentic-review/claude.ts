import type { AgentUsage } from '../../shared/agentic-review'
import type { ChatMessage, ChatToolUse } from '../../shared/chat'
import type { LocalHost, StreamedProcess } from '../local/host'
import type { ToolRoots } from '../chat/claude-events'
import { addUsage, EMPTY_USAGE } from '../../shared/agentic-review'
import { chatModelArgs } from '../../shared/chat'
import { applyStreamLine, explainExit } from '../chat/claude-events'

export const READ_ONLY_TOOLS = 'Read,Grep,Glob'
const FINALIZE_TURNS = 3
const FINALIZE_TRIES = 2

export interface ClaudeCall {
  label: string
  title?: string
  system: string
  prompt: string
  schema: unknown
  maxTurns: number
  tools: string
  finalize?: string
}

export interface CallMeter {
  usage: AgentUsage
  costUsd: number
  turns: number
  hitLimit: boolean
}

export interface ClaudeResult {
  output: unknown
  error: string | null
  tools: ChatToolUse[]
  meter?: CallMeter
}

export interface ClaudeSetup {
  host: LocalHost
  binary: string
  env: Record<string, string>
  model: string
  effort: string
  cwd: string
  addDirs: string[]
  scratchDir: string
  roots: ToolRoots
  onTool: (label: string, tool: ChatToolUse) => void
  onAgent?: (event: AgentEvent) => void
}

export type AgentEvent =
  | { kind: 'start', label: string, title: string, maxSteps: number, call: ClaudeCall }
  | { kind: 'answering', label: string }
  | { kind: 'end', label: string, result: ClaudeResult }

export interface ClaudeRunner {
  run: (call: ClaudeCall) => Promise<ClaudeResult>
  stop: () => void
}

interface ResultLine {
  subtype?: string
  session_id?: string
  structured_output?: unknown
  result?: unknown
  total_cost_usd?: number
  num_turns?: number
  usage?: {
    input_tokens?: number
    output_tokens?: number
    cache_read_input_tokens?: number
    cache_creation_input_tokens?: number
  }
}

export function usageOf(result: ResultLine | null): AgentUsage {
  const usage = result?.usage
  if (!usage)
    return EMPTY_USAGE
  return { input: usage.input_tokens ?? 0, output: usage.output_tokens ?? 0, cacheRead: usage.cache_read_input_tokens ?? 0, cacheWrite: usage.cache_creation_input_tokens ?? 0 }
}

function addResult(meter: CallMeter, result: ResultLine | null) {
  meter.usage = addUsage(meter.usage, usageOf(result))
  meter.costUsd += result?.total_cost_usd ?? 0
  meter.turns += result?.num_turns ?? 0
}

export function parseJsonText(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text)?.[1] ?? text
  const start = fenced.search(/[[{]/)
  const end = Math.max(fenced.lastIndexOf('}'), fenced.lastIndexOf(']'))
  if (start === -1 || end <= start)
    return null
  try {
    return JSON.parse(fenced.slice(start, end + 1)) as unknown
  }
  catch {
    return null
  }
}

export function readClaudeOutput(result: unknown): unknown {
  if (typeof result !== 'object' || result === null)
    return null
  const output = result as ResultLine
  if (output.structured_output !== undefined && output.structured_output !== null)
    return output.structured_output
  return typeof output.result === 'string' ? parseJsonText(output.result) : null
}

export function apiErrorIn(result: unknown) {
  if (typeof result !== 'object' || result === null)
    return null
  const text = (result as ResultLine).result
  if (typeof text !== 'string' || !text.startsWith('API Error'))
    return null
  if (/safeguards flagged|safety classifier/i.test(text))
    return 'Claude\'s safety filter blocked the answer. This is often a false alarm, so try again or pick another model.'
  return text.split('\n')[0]!.slice(0, 300)
}

export function createClaudeRunner(setup: ClaudeSetup): ClaudeRunner {
  const live = new Set<StreamedProcess>()
  let stopped = false

  async function spawn(call: ClaudeCall, args: string[], prompt: string, progress: ChatMessage, reported: Set<string>) {
    const promptFile = `${setup.scratchDir}/${crypto.randomUUID()}.txt`
    await setup.host.makeDir(setup.scratchDir)
    await setup.host.writeFile(promptFile, prompt)
    let result: ResultLine | null = null
    try {
      const process = setup.host.stream([
        setup.binary,
        '-p',
        '--output-format',
        'stream-json',
        '--verbose',
        '--setting-sources',
        '',
        '--strict-mcp-config',
        ...(call.schema ? ['--json-schema', JSON.stringify(call.schema)] : []),
        ...chatModelArgs(setup.model, setup.effort),
        '--system-prompt',
        call.system,
        ...setup.addDirs.flatMap(dir => ['--add-dir', dir]),
        ...args,
      ], {
        cwd: setup.cwd,
        stdinFile: promptFile,
        env: setup.env,
        onLine: (line) => {
          if (line.includes('"type":"result"')) {
            try {
              result = JSON.parse(line) as ResultLine
            }
            catch {}
          }
          if (!applyStreamLine(progress, line, setup.roots).changed)
            return
          for (const tool of progress.tools) {
            if (tool.detail !== null && !reported.has(tool.id)) {
              reported.add(tool.id)
              setup.onTool(call.label, tool)
            }
          }
        },
      })
      live.add(process)
      const exit = await process.exited
      live.delete(process)
      return { result: result as ResultLine | null, exit }
    }
    finally {
      await setup.host.remove(promptFile).catch(() => null)
    }
  }

  async function run(call: ClaudeCall): Promise<ClaudeResult> {
    if (stopped)
      return { output: null, error: 'Stopped.', tools: [] }
    setup.onAgent?.({ kind: 'start', label: call.label, title: call.title ?? call.label, maxSteps: Math.max(1, call.maxTurns - 1), call })
    const meter: CallMeter = { usage: EMPTY_USAGE, costUsd: 0, turns: 0, hitLimit: false }
    const result = { ...await runCall(call, meter), meter }
    setup.onAgent?.({ kind: 'end', label: call.label, result })
    return result
  }

  async function runCall(call: ClaudeCall, meter: CallMeter): Promise<ClaudeResult> {
    if (stopped)
      return { output: null, error: 'Stopped.', tools: [] }
    const progress: ChatMessage = { id: call.label, role: 'assistant', text: '', contexts: [], tools: [], status: 'streaming', error: null }
    const reported = new Set<string>()
    const toolArgs = ['--tools', call.tools, ...(call.tools ? ['--allowedTools', call.tools] : [])]
    const first = await spawn(call, [
      ...toolArgs,
      '--max-turns',
      String(call.maxTurns),
      ...(call.finalize ? [] : ['--no-session-persistence']),
    ], call.prompt, progress, reported)
    addResult(meter, first.result)
    meter.hitLimit = first.result?.subtype === 'error_max_turns'
    if (stopped)
      return { output: null, error: 'Stopped.', tools: progress.tools }
    let output = readClaudeOutput(first.result)
    if (output !== null)
      return { output, error: null, tools: progress.tools }

    const sessionId = first.result?.session_id
    if (call.finalize && first.result?.subtype === 'error_max_turns' && sessionId) {
      let lastError = ''
      setup.onAgent?.({ kind: 'answering', label: call.label })
      for (let attempt = 0; attempt < FINALIZE_TRIES; attempt++) {
        const final = await spawn(call, ['--resume', sessionId, '--tools', '', '--max-turns', String(FINALIZE_TURNS)], call.finalize, progress, reported)
        addResult(meter, final.result)
        if (stopped)
          return { output: null, error: 'Stopped.', tools: progress.tools }
        output = readClaudeOutput(final.result)
        if (output !== null)
          return { output, error: null, tools: progress.tools }
        lastError = apiErrorIn(final.result) ?? `Claude ran out of steps and gave no answer (${final.result?.subtype ?? `exit ${final.exit.code}`}).`
      }
      return { output: null, error: lastError, tools: progress.tools }
    }

    const { code, stderr } = first.exit
    const error = apiErrorIn(first.result) ?? (progress.status === 'error' && progress.error ? progress.error : code === 0 ? 'Claude did not return an answer.' : explainExit(code, stderr))
    return { output: null, error, tools: progress.tools }
  }

  return {
    run,
    stop() {
      stopped = true
      for (const process of live)
        process.kill()
      live.clear()
    },
  }
}

export async function mapLimit<T, R>(items: T[], limit: number, task: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results: R[] = Array.from({ length: items.length })
  let next = 0
  async function worker() {
    while (next < items.length) {
      const index = next++
      results[index] = await task(items[index]!, index)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return results
}
