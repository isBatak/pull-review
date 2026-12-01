import { describe, expect, it } from 'vitest'
import { answerSummary, findingSourceLabel, formatCost, formatTokens, runSummary, runTotals, sourceStats } from './agentic-review'
import { EMPTY_REVIEW_STATE } from './claude-review'

const usage = { input: 1000, output: 200, cacheRead: 50, cacheWrite: 0 }
const agent = { id: 'find:generalist', stage: 'find', title: 'Finder', status: 'done' as const, startedAt: '', finishedAt: '', steps: 12, maxSteps: 12, lastAction: null, error: null, usage, costUsd: 0.5, hitLimit: true }

describe('run numbers', () => {
  it('adds up tokens, cost, steps and step-limit hits', () => {
    expect(runTotals([agent, { ...agent, hitLimit: false, steps: 3 }])).toEqual({ usage: { input: 2000, output: 400, cacheRead: 100, cacheWrite: 0 }, costUsd: 1, steps: 15, agents: 2, limitHits: 1 })
  })

  it('summarizes a run', () => {
    const state = { ...EMPTY_REVIEW_STATE, runId: 'r1', mode: 'heavy' as const, model: 'opus', agents: [agent], findings: [], droppedFindings: [] }
    expect(runSummary(state)).toMatchObject({ id: 'r1', mode: 'heavy', model: 'opus', findings: 0, dropped: 0, totals: { agents: 1, limitHits: 1 } })
  })

  it('formats cost and tokens', () => {
    expect(formatCost(0.0042)).toBe('$0.0042')
    expect(formatCost(1.234)).toBe('$1.23')
    expect(formatTokens(950)).toBe('950')
    expect(formatTokens(1500)).toBe('1.5K')
    expect(formatTokens(153_000)).toBe('153K')
    expect(formatTokens(2_400_000)).toBe('2.4M')
  })
})

describe('answers and sources', () => {
  it('describes each kind of answer', () => {
    expect(answerSummary({ suggestions: [{}, {}] })).toBe('2 possible problems')
    expect(answerSummary({ keep: false, rationale: 'x' })).toBe('Proved it wrong')
    expect(answerSummary({ level: 'high', reason: 'x' })).toBe('Risk: high')
    expect(answerSummary({ verdicts: [{ verdict: 'same_occurrence' }, { verdict: 'new' }] })).toBe('2 checked, 1 repeat')
    expect(answerSummary(null)).toBeNull()
  })

  it('names finding sources', () => {
    expect(findingSourceLabel('generalist')).toBe('Finder')
    expect(findingSourceLabel('generalist-rescue')).toBe('Finder, second look')
    expect(findingSourceLabel('lens-data-exposure')).toBe('Lens: data exposure')
  })

  it('counts found, kept and rated findings per source', () => {
    const finding = { status: 'open', path: 'a.ts', startLine: 1, endLine: 1, title: 't' }
    const dropped = { path: 'a.ts', startLine: 1, endLine: 1, text: 't', label: 'bug', step: 'verify' as const, reason: 'r' }
    const stats = sourceStats([
      { findings: [{ ...finding, source: 'generalist', rating: 'good' }, { ...finding, source: 'lens-data-exposure', rating: 'bad' }], droppedFindings: [{ ...dropped, source: 'generalist' }] },
      { findings: [{ ...finding, source: 'generalist', rating: null }], droppedFindings: [{ ...dropped, source: 'lens-data-exposure' }, { ...dropped, source: 'lens-data-exposure' }] },
    ])
    expect(stats).toEqual([
      { source: 'generalist', found: 3, kept: 2, good: 1, bad: 0 },
      { source: 'lens-data-exposure', found: 3, kept: 1, good: 0, bad: 1 },
    ])
  })
})
