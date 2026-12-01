import type { Finding, PreviousDecision } from '../../types'
import { describe, expect, it } from 'vitest'
import { fakeClaude, sampleContext } from '../../test-context'
import { buildRepeatPrompt, candidatesFor, contentSimilarity, readRepeatVerdicts, repeatCheck } from '.'

const stage = { progress: () => {}, detail: () => {} }

function finding(overrides: Partial<Finding> = {}): Finding {
  return { id: 'f1', label: 'bug', relevantFile: 'src/cart.ts', relevantLinesStart: 3, relevantLinesEnd: 3, suggestionContent: 'Math.round drops the cents from the total.', producedBy: 'generalist', revisesSuggestionId: null, ...overrides }
}

function decision(overrides: Partial<PreviousDecision> = {}): PreviousDecision {
  return { id: 'd1', file: 'src/cart.ts', start: 3, end: 3, label: 'comment', suggestion: 'Rounding drops cents.', outcome: 'open', decidedAt: null, code: '', ...overrides }
}

describe('repeat check', () => {
  it('links earlier comments on the same file and similar ones elsewhere', () => {
    const decisions = [decision(), decision({ id: 'd2', file: 'src/a.ts', suggestion: 'Math.round drops the cents here too.' }), decision({ id: 'd3', file: 'src/b.ts', suggestion: 'Unrelated naming.' })]
    expect(candidatesFor(finding(), '', decisions).map(item => item.id)).toEqual(['d1', 'd2'])
    expect(candidatesFor(finding({ revisesSuggestionId: 'd1' }), '', decisions).map(item => item.id)).toEqual(['d2'])
    expect(contentSimilarity('round the cents', 'round the cents')).toBe(1)
  })

  it('renders findings and earlier comments without empty lines', () => {
    const text = buildRepeatPrompt([{ finding: finding(), code: '', earlier: [decision()] }])
    expect(text).toContain('<Finding n="0">\nWhere: src/cart.ts:3-3\nKind: general review (bug)\nFinding: Math.round drops')
    expect(text).not.toContain('Code it points at:\n\n')
    expect(text).toContain('  <Earlier id="d1">')
  })

  it('trusts a repeat verdict only when it names a linked comment', () => {
    const batch = [{ finding: finding(), code: '', earlier: [decision()] }]
    expect(readRepeatVerdicts({ verdicts: [{ finding: '0', verdict: 'same_occurrence', earlierId: 'd1' }] }, batch).get(0)?.verdict).toBe('same_occurrence')
    expect(readRepeatVerdicts({ verdicts: [{ finding: 0, verdict: 'same_occurrence', earlierId: 'zzz' }] }, batch).size).toBe(0)
  })

  it('drops repeats and links follow-ups', async () => {
    const claude = fakeClaude(() => ({ output: { verdicts: [{ finding: 0, verdict: 'same_occurrence', earlierId: 'd1' }, { finding: 1, verdict: 'caused_by_earlier', earlierId: 'd1' }] } }))
    const context = sampleContext({ claude, previousDecisions: [decision()], findings: [finding({ id: 'a' }), finding({ id: 'b', suggestionContent: 'The new rounding breaks the tax total.' })] })
    expect(repeatCheck.skip!(context)).toBeNull()
    await repeatCheck.run(context, stage)
    expect(context.findings.map(item => [item.id, item.revisesSuggestionId])).toEqual([['b', 'd1']])
    expect(context.dropped[0]!.finding.id).toBe('a')
  })
})
