import type { ReplayInput, ReplayState } from '../../shared/agentic-review'
import type { LocalHost } from '../local/host'
import type { RunStore } from './run-store'
import { EMPTY_USAGE } from '../../shared/agentic-review'
import { ReviewError } from '../chat/review'
import { createClaudeRunner } from './claude'
import { newRunId } from './run-store'

const MAX_REPLAY_STEPS = 100

export interface ReplayDeps {
  host: LocalHost
  claudePath: Promise<string | null>
  claudeEnv: () => Promise<Record<string, string>>
}

export interface Replays {
  start: (store: RunStore, runId: string, input: ReplayInput) => Promise<ReplayState>
  state: (store: RunStore, runId: string, replayId: string) => Promise<ReplayState | null>
}

export function createReplays(deps: ReplayDeps): Replays {
  const live = new Map<string, ReplayState>()
  const keyOf = (store: RunStore, runId: string, replayId: string) => `${store.dir}/${runId}/${replayId}`

  async function start(store: RunStore, runId: string, input: ReplayInput) {
    const trace = await store.readAgent(runId, input.label)
    if (!trace)
      throw new ReviewError(400, 'This agent has no saved prompt.')
    const binary = await deps.claudePath
    if (!binary)
      throw new ReviewError(400, 'Claude Code is not installed.')
    for (const dir of trace.addDirs) {
      if (!await deps.host.exists(dir))
        throw new ReviewError(400, 'The checkout this agent used is gone. Run the review again to get a fresh one.')
    }
    await deps.host.makeDir(trace.cwd)
    const maxSteps = Math.min(MAX_REPLAY_STEPS, Math.max(1, Math.round(input.maxSteps)))
    const replay: ReplayState = { id: newRunId(), label: input.label, status: 'running', output: null, error: null, usage: EMPTY_USAGE, costUsd: 0, turns: 0, hitLimit: false, tools: [], startedAt: new Date().toISOString(), finishedAt: null }
    const key = keyOf(store, runId, replay.id)
    live.set(key, replay)
    await store.writeReplay(runId, replay)
    const runner = createClaudeRunner({
      host: deps.host,
      binary,
      env: await deps.claudeEnv(),
      model: trace.model,
      effort: trace.effort,
      cwd: trace.cwd,
      addDirs: trace.addDirs,
      scratchDir: `${store.dir}/${runId}/replay-prompts`,
      roots: { repo: trace.addDirs[0] ?? null, context: trace.cwd },
      onTool: (_label, tool) => {
        replay.tools.push(tool.detail ? `${tool.name} ${tool.detail}` : tool.name)
      },
    })
    void runner.run({ label: `replay:${trace.label}`, title: trace.title, system: input.system, prompt: input.prompt, schema: trace.schema, maxTurns: maxSteps + 1, tools: trace.tools, finalize: trace.finalize ?? undefined })
      .then((result) => {
        Object.assign(replay, { status: result.error ? 'error' : 'done', output: result.output, error: result.error, ...result.meter })
      })
      .catch((error: unknown) => {
        Object.assign(replay, { status: 'error', error: error instanceof Error ? error.message : String(error) })
      })
      .finally(async () => {
        replay.finishedAt = new Date().toISOString()
        await store.writeReplay(runId, replay)
        live.delete(key)
      })
    return { ...replay }
  }

  async function state(store: RunStore, runId: string, replayId: string) {
    const running = live.get(keyOf(store, runId, replayId))
    return running ? { ...running, tools: [...running.tools] } : await store.readReplay(runId, replayId)
  }

  return { start, state }
}
