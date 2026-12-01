import type { AgentTrace } from '../../shared/agentic-review'
import type { ReviewRunState } from '../../shared/claude-review'
import type { ClaudeCall, ClaudeResult } from './claude'
import { describe, expect, it } from 'vitest'
import { EMPTY_REVIEW_STATE } from '../../shared/claude-review'
import { createMonitor } from './monitor'
import { initialStages } from './pipeline'

const call: ClaudeCall = { label: 'verify:0', system: 'sys', prompt: 'user', schema: { type: 'object' }, maxTurns: 8, tools: 'Read', finalize: 'answer now' }
const meter = { usage: { input: 100, output: 20, cacheRead: 5, cacheWrite: 0 }, costUsd: 0.0123, turns: 3, hitLimit: false }

function result(overrides: Partial<ClaudeResult> = {}): ClaudeResult {
  return { output: { keep: true, rationale: 'real' }, error: null, tools: [], meter, ...overrides }
}

function setup() {
  const state: ReviewRunState = { ...EMPTY_REVIEW_STATE, stages: initialStages(), agents: [], log: [], tools: [] }
  const traces: AgentTrace[] = []
  const monitor = createMonitor(state, () => {}, {
    now: () => new Date('2026-11-23T10:00:00Z'),
    trace: { model: 'opus', effort: 'high', cwd: '/ctx', addDirs: ['/repo'], write: trace => traces.push(structuredClone(trace)) },
  })
  return { state, monitor, traces }
}

describe('review monitor', () => {
  it('tracks an agent from start to answer with its cost', () => {
    const { state, monitor } = setup()
    monitor.onAgent({ kind: 'start', label: 'verify:0', title: 'Check src/cart.ts:3', maxSteps: 7, call })
    monitor.onTool('verify:0', { id: 't1', name: 'Read', detail: 'src/cart.ts', root: 'repo' })
    monitor.onAgent({ kind: 'end', label: 'verify:0', result: result() })
    expect(state.agents).toEqual([expect.objectContaining({ stage: 'verify', status: 'done', steps: 1, maxSteps: 7, lastAction: 'Read src/cart.ts', costUsd: 0.0123, turns: 3, answer: 'Kept the finding', hitLimit: false })])
    expect(state.stages.find(stage => stage.id === 'verify')!.items).toHaveLength(1)
    expect(state.log.map(entry => entry.text)).toEqual(['Started', 'Read src/cart.ts', 'Kept the finding after 1 step, 125 tokens, $0.01'])
  })

  it('writes the prompt at the start and the answer at the end', () => {
    const { monitor, traces } = setup()
    monitor.onAgent({ kind: 'start', label: 'verify:0', title: 'Check', maxSteps: 7, call })
    monitor.onAgent({ kind: 'end', label: 'verify:0', result: result({ meter: { ...meter, hitLimit: true } }) })
    expect(traces[0]).toMatchObject({ system: 'sys', prompt: 'user', maxTurns: 8, tools: 'Read', finalize: 'answer now', model: 'opus', addDirs: ['/repo'], output: null, finishedAt: null })
    expect(traces[1]).toMatchObject({ output: { keep: true }, hitLimit: true, costUsd: 0.0123 })
  })

  it('marks answering, failed and stopped agents', () => {
    const { state, monitor } = setup()
    monitor.onAgent({ kind: 'start', label: 'find:generalist', title: 'Finder', maxSteps: 4, call })
    monitor.onAgent({ kind: 'answering', label: 'find:generalist' })
    expect(state.agents[0]!.status).toBe('answering')
    monitor.onAgent({ kind: 'end', label: 'find:generalist', result: result({ output: null, error: 'Blocked.' }) })
    expect(state.agents[0]).toMatchObject({ status: 'failed', error: 'Blocked.' })
    expect(state.log.at(-1)).toMatchObject({ tone: 'danger', text: 'Failed: Blocked.' })
    monitor.onAgent({ kind: 'start', label: 'verify:1', title: 'Check', maxSteps: 7, call })
    monitor.onAgent({ kind: 'end', label: 'verify:1', result: result({ output: null, error: 'Stopped.' }) })
    expect(state.agents[1]).toMatchObject({ status: 'stopped', error: null })
  })

  it('logs stage changes once', () => {
    const { state, monitor } = setup()
    monitor.changed()
    state.stages[0]!.status = 'running'
    monitor.changed()
    monitor.changed()
    state.stages[0]!.status = 'done'
    state.stages[0]!.detail = '3 changed files'
    monitor.changed()
    expect(state.log.map(entry => `${entry.source}: ${entry.text}`)).toEqual([`${state.stages[0]!.label}: Started`, `${state.stages[0]!.label}: Done: 3 changed files`])
  })
})
