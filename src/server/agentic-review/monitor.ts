import type { AgentTrace, LogTone, ReviewAgent, StageStatus } from '../../shared/agentic-review'
import type { ChatToolUse } from '../../shared/chat'
import type { ReviewRunState } from '../../shared/claude-review'
import type { AgentEvent } from './claude'
import { answerSummary, EMPTY_USAGE, formatCost, MAX_LOG_ENTRIES, totalTokens } from '../../shared/agentic-review'

const MAX_STAGE_ITEMS = 40

export interface ReviewMonitor {
  log: (source: string, text: string, tone?: LogTone) => void
  onTool: (label: string, tool: ChatToolUse) => void
  onAgent: (event: AgentEvent) => void
  changed: () => void
}

export interface TraceSetup {
  model: string
  effort: string
  cwd: string
  addDirs: string[]
  write: (trace: AgentTrace) => void
}

export interface MonitorOptions {
  now?: () => Date
  trace?: TraceSetup
}

function stageIdOf(label: string) {
  return label.split(':')[0]!
}

function toolAction(tool: ChatToolUse) {
  return tool.detail ? `${tool.name} ${tool.detail}` : tool.name
}

export function createMonitor(state: ReviewRunState, notify: () => void, options: MonitorOptions = {}): ReviewMonitor {
  const now = options.now ?? (() => new Date())
  const seen = new Map<string, StageStatus>()
  const traces = new Map<string, AgentTrace>()
  const agentOf = (label: string) => state.agents.findLast(agent => agent.id === label)

  function log(source: string, text: string, tone: LogTone = 'info') {
    state.log.push({ at: now().toISOString(), source, text, tone })
    if (state.log.length > MAX_LOG_ENTRIES)
      state.log.splice(0, state.log.length - MAX_LOG_ENTRIES)
  }

  function watchStages() {
    for (const stage of state.stages) {
      const before = seen.get(stage.id)
      if (before === stage.status)
        continue
      seen.set(stage.id, stage.status)
      if (before === undefined && stage.status === 'waiting')
        continue
      const detail = stage.detail ? `: ${stage.detail}` : ''
      if (stage.status === 'running')
        log(stage.label, 'Started')
      else if (stage.status === 'done')
        log(stage.label, `Done${detail}`, 'success')
      else if (stage.status === 'skipped')
        log(stage.label, `Skipped${detail}`)
      else if (stage.status === 'failed')
        log(stage.label, 'Failed', 'danger')
    }
  }

  function changed() {
    watchStages()
    notify()
  }

  function onTool(label: string, tool: ChatToolUse) {
    state.tools.push(tool)
    const stage = state.stages.find(item => item.id === stageIdOf(label))
    if (stage && tool.detail && stage.items.length < MAX_STAGE_ITEMS)
      stage.items.push({ text: tool.detail, root: tool.root ?? null, line: tool.line ?? null })
    const agent = agentOf(label)
    if (agent) {
      agent.steps += 1
      agent.lastAction = toolAction(tool)
      log(agent.title, agent.lastAction)
    }
    notify()
  }

  function start(event: Extract<AgentEvent, { kind: 'start' }>) {
    const startedAt = now().toISOString()
    const agent: ReviewAgent = { id: event.label, stage: stageIdOf(event.label), title: event.title, status: 'running', startedAt, finishedAt: null, steps: 0, maxSteps: event.maxSteps, lastAction: null, error: null, usage: EMPTY_USAGE, costUsd: 0, turns: 0, hitLimit: false, answer: null }
    state.agents.push(agent)
    log(agent.title, 'Started')
    if (options.trace) {
      const { model, effort, cwd, addDirs } = options.trace
      const trace: AgentTrace = { label: event.label, title: event.title, stage: agent.stage, model, effort, cwd, addDirs, system: event.call.system, prompt: event.call.prompt, schema: event.call.schema, maxTurns: event.call.maxTurns, tools: event.call.tools, finalize: event.call.finalize ?? null, startedAt, finishedAt: null, output: null, error: null, usage: EMPTY_USAGE, costUsd: 0, turns: 0, hitLimit: false }
      traces.set(event.label, trace)
      options.trace.write(trace)
    }
  }

  function end(agent: ReviewAgent, event: Extract<AgentEvent, { kind: 'end' }>) {
    const { result } = event
    const meter = result.meter
    agent.finishedAt = now().toISOString()
    agent.error = result.error === 'Stopped.' ? null : result.error
    agent.status = result.error === null ? 'done' : result.error === 'Stopped.' ? 'stopped' : 'failed'
    agent.usage = meter?.usage ?? EMPTY_USAGE
    agent.costUsd = meter?.costUsd ?? 0
    agent.turns = meter?.turns ?? 0
    agent.hitLimit = meter?.hitLimit ?? false
    agent.answer = answerSummary(result.output)
    const cost = meter ? `, ${totalTokens(meter.usage).toLocaleString('en')} tokens, ${formatCost(meter.costUsd)}` : ''
    if (agent.status === 'failed')
      log(agent.title, `Failed: ${result.error}`, 'danger')
    else if (agent.status === 'done')
      log(agent.title, `${agent.answer ?? 'Answered'} after ${agent.steps} ${agent.steps === 1 ? 'step' : 'steps'}${cost}`, 'success')
    const trace = traces.get(event.label)
    if (trace && options.trace) {
      Object.assign(trace, { finishedAt: agent.finishedAt, output: result.output, error: result.error, usage: agent.usage, costUsd: agent.costUsd, turns: agent.turns, hitLimit: agent.hitLimit })
      options.trace.write(trace)
    }
  }

  function onAgent(event: AgentEvent) {
    if (event.kind === 'start') {
      start(event)
    }
    else {
      const agent = agentOf(event.label)
      if (!agent)
        return
      if (event.kind === 'answering') {
        agent.status = 'answering'
        log(agent.title, 'Out of steps, asking for its answer', 'danger')
      }
      else {
        end(agent, event)
      }
    }
    notify()
  }

  return { log, onTool, onAgent, changed }
}
