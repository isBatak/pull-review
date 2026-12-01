import type { Finding } from '../../types'
import { describe, expect, it } from 'vitest'
import { fakeClaude, sampleContext } from '../../test-context'
import { buildVerifierPrompt, evidenceBundle, readVerdict, verify } from '.'

const stage = { progress: () => {}, detail: () => {} }

function finding(overrides: Partial<Finding> = {}): Finding {
  return { id: 'f1', label: 'bug', relevantFile: 'src/cart.ts', relevantLinesStart: 3, relevantLinesEnd: 3, suggestionContent: 'Math.round drops cents.', producedBy: 'generalist', revisesSuggestionId: null, ...overrides }
}

describe('verifier verdicts', () => {
  it('drops only on an explicit no', () => {
    expect(readVerdict({ keep: false, rationale: 'guarded' }, null).kind).toBe('drop')
    expect(readVerdict({ keep: 'yes' }, null).kind).toBe('keep')
    expect(readVerdict({ verdict: 'no' }, null).kind).toBe('drop')
    expect(readVerdict({}, null)).toEqual({ kind: 'keep', rationale: 'no parseable verdict — kept by default' })
    expect(readVerdict(null, 'rate limited').kind).toBe('error')
  })
})

describe('evidence bundle', () => {
  it('shows only the claim, never the finder reasoning', () => {
    expect(evidenceBundle(finding(), sampleContext())).toBe('File: src/cart.ts\nLines: 3-3\nClaim: Math.round drops cents.')
    expect(evidenceBundle(finding({ relevantLinesStart: null, relevantLinesEnd: null }), sampleContext())).toBe('File: src/cart.ts\nClaim: Math.round drops cents.')
  })

  it('adds the instruction files for a repo_instruction finding', () => {
    const instructions = [{ path: 'CLAUDE.md', copyPath: '/tmp/context/instructions/CLAUDE.md', appliesTo: '**', content: 'Use <cents>.', truncated: false }]
    const bundle = evidenceBundle(finding({ label: 'repo_instruction' }), sampleContext({ instructions }))
    expect(bundle).toContain('Label: repo_instruction')
    expect(bundle).toContain('<File path="CLAUDE.md" appliesTo="**">\nUse &lt;cents&gt;.')
  })

  it('adds history and the repeat rule when the merge request has earlier comments', () => {
    const previousDecisions = [{ id: 'd1', file: 'src/cart.ts', start: 3, end: 3, label: 'comment', suggestion: 'Round to cents.', outcome: 'open', decidedAt: null, code: '' }]
    const prompt = buildVerifierPrompt(finding(), sampleContext({ previousDecisions }))
    expect(prompt).toContain('<PreviousReviewDecisions>')
    expect(prompt).toContain('Also DROP the finding when it raises again')
    expect(prompt).toContain('"index": 0')
  })
})

describe('verify step', () => {
  it('rechecks findings in files the finder never opened, and holds back errors', async () => {
    const findings = [finding({ id: 'a' }), finding({ id: 'b', relevantFile: 'src/other.ts' }), finding({ id: 'c', relevantFile: 'src/other.ts', suggestionContent: 'other' }), finding({ id: 'd' })]
    const claude = fakeClaude((call) => {
      if (call.label === 'verify:0')
        return { output: { keep: true, rationale: 'real' } }
      if (call.label === 'verify:1')
        return { output: { keep: true, rationale: 'real' } }
      if (call.label === 'verify:1:full')
        return { output: { keep: false, rationale: 'guarded upstream' } }
      if (call.label === 'verify:2')
        return { error: 'rate limited' }
      return { output: { keep: false, rationale: 'impossible' } }
    })
    const context = sampleContext({ claude, findings, investigated: new Set(['src/cart.ts']) })
    await verify.run(context, stage)
    expect(claude.calls.map(call => [call.label, call.maxTurns])).toEqual([['verify:0', 8], ['verify:1', 8], ['verify:2', 8], ['verify:3', 8], ['verify:1:full', 11]])
    expect(context.findings.map(item => item.id)).toEqual(['a'])
    expect(context.heldBack.map(item => item.id)).toEqual(['c'])
    expect(context.dropped.map(item => [item.finding.id, item.reason])).toEqual([['b', 'guarded upstream'], ['d', 'impossible']])
  })
})
