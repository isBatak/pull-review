import type { Finding } from '../../types'
import { describe, expect, it } from 'vitest'
import { sampleContext } from '../../test-context'
import { findingBody, findingTitle, reviewSummary, toRawFinding } from '.'

function finding(overrides: Partial<Finding> = {}): Finding {
  return { id: 'f1', label: 'security', relevantFile: 'src/cart.ts', relevantLinesStart: 3, relevantLinesEnd: 4, suggestionContent: 'The token is logged in plain text. Anyone with log access can reuse it. Remove it from the log line.', producedBy: 'generalist', revisesSuggestionId: null, ...overrides }
}

describe('to comments', () => {
  it('uses the first sentence as the title and the rest as the body', () => {
    expect(findingTitle(finding().suggestionContent)).toBe('The token is logged in plain text')
    expect(findingBody(finding().suggestionContent)).toBe('Anyone with log access can reuse it. Remove it from the log line.')
    expect(findingBody('One sentence only.')).toBe('One sentence only.')
    const long = `${'word '.repeat(30)}end. More detail.`
    expect(findingTitle(long).length).toBeLessThanOrEqual(80)
    expect(findingBody(long)).toBe(long)
  })

  it('maps labels to severity and Conventional Comment labels', () => {
    expect(toRawFinding(finding())).toMatchObject({ path: 'src/cart.ts', side: 'new', startLine: 3, endLine: 4, severity: 'high', label: 'issue', suggestion: null })
    expect(toRawFinding(finding({ label: 'repo_instruction' }))).toMatchObject({ severity: 'low', label: 'todo' })
  })

  it('summarizes what each step removed', () => {
    const context = sampleContext({ plan: { mode: 'heavy', reason: '', agents: [], heavyLenses: true }, findings: [finding()], dropped: [{ finding: finding(), step: 'verify', reason: 'x' }], heldBack: [finding()], notes: ['High risk: touches auth.'] })
    expect(reviewSummary(context)).toBe('Heavy review: 1 finding survived. The checker proved 1 finding wrong. 1 finding was held back because the check failed.\n\n- High risk: touches auth.')
  })
})
