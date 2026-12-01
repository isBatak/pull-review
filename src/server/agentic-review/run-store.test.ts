import type { AgentTrace, RunRecord } from '../../shared/agentic-review'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { EMPTY_USAGE, runSummary } from '../../shared/agentic-review'
import { EMPTY_REVIEW_STATE } from '../../shared/claude-review'
import { createNodeLocalHost } from '../local/node-host'
import { agentFileName, createRunStore, newRunId } from './run-store'

let dir = ''

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'run-store-'))
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

function record(id: string, startedAt: string): RunRecord {
  const state = { ...EMPTY_REVIEW_STATE, runId: id, startedAt, status: 'done' as const }
  return { summary: runSummary(state), state }
}

const trace: AgentTrace = { label: 'verify:0:full', title: 'Full re-check', stage: 'verify', model: 'opus', effort: '', cwd: '/ctx', addDirs: [], system: 's', prompt: 'p', schema: {}, maxTurns: 11, tools: 'Read', finalize: null, startedAt: '2026-11-23T10:00:00Z', finishedAt: null, output: null, error: null, usage: EMPTY_USAGE, costUsd: 0, turns: 0, hitLimit: false }

describe('run store', () => {
  it('saves runs and lists the newest first', async () => {
    const store = createRunStore(createNodeLocalHost(), dir)
    await store.writeRun(record('2026-11-20T10-00-00-000Z-aaaaaa', '2026-11-20T10:00:00Z'))
    await store.writeRun(record('2026-11-23T10-00-00-000Z-bbbbbb', '2026-11-23T10:00:00Z'))
    expect((await store.listRuns()).map(run => run.startedAt)).toEqual(['2026-11-23T10:00:00Z', '2026-11-20T10:00:00Z'])
    expect((await store.readRun('2026-11-20T10-00-00-000Z-aaaaaa'))?.summary.status).toBe('done')
  })

  it('saves agent traces by label', async () => {
    const store = createRunStore(createNodeLocalHost(), dir)
    await store.writeAgent('run-1', trace)
    expect(agentFileName('verify:0:full')).toBe('verify_0_full.json')
    expect((await store.readAgent('run-1', 'verify:0:full'))?.title).toBe('Full re-check')
    expect(await store.readAgent('run-1', 'missing')).toBeNull()
  })

  it('keeps only the last 30 runs', async () => {
    const store = createRunStore(createNodeLocalHost(), dir)
    for (let day = 1; day <= 32; day++) {
      const id = `2026-10-${String(day).padStart(2, '0')}T10-00-00-000Z-run${day}`
      await store.writeRun(record(id, `2026-10-${String(day).padStart(2, '0')}T10:00:00Z`))
    }
    const runs = await store.listRuns()
    expect(runs).toHaveLength(30)
    expect(runs.at(-1)!.startedAt).toBe('2026-10-03T10:00:00Z')
  })

  it('rejects run ids that leave the folder', async () => {
    const store = createRunStore(createNodeLocalHost(), dir)
    await expect(store.readRun('../secret')).rejects.toThrow('Unknown run.')
    expect(newRunId(new Date('2026-11-23T10:00:00.000Z'))).toMatch(/^2026-11-23T10-00-00-000Z-[\w-]{6}$/)
  })
})
