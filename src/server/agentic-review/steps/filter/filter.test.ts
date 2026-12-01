import type { Finding } from '../../types'
import { describe, expect, it } from 'vitest'
import { sampleContext, sampleFile } from '../../test-context'
import { anchorToDiff, applyFilters, normalizeLabel } from '.'

function finding(overrides: Partial<Finding> = {}): Finding {
  return { id: 'f1', label: 'bug', relevantFile: 'src/cart.ts', relevantLinesStart: 3, relevantLinesEnd: 3, suggestionContent: 'Math.round drops cents from the cart total.', producedBy: 'generalist', revisesSuggestionId: null, ...overrides }
}

describe('filter', () => {
  it('snaps lines into the diff and drops findings outside it', () => {
    expect(anchorToDiff(finding({ relevantLinesStart: 5, relevantLinesEnd: 40 }), [sampleFile()])).toEqual({ keep: finding({ relevantLinesStart: 5, relevantLinesEnd: 6 }) })
    expect(anchorToDiff(finding({ relevantLinesStart: 50, relevantLinesEnd: 60 }), [sampleFile()])).toEqual({ drop: 'the lines are outside the diff' })
    expect(anchorToDiff(finding({ relevantFile: 'src/gone.ts' }), [sampleFile()])).toEqual({ drop: 'the file is not in this merge request' })
  })

  it('maps unknown labels to bug and drops instruction findings without instruction files', () => {
    expect(normalizeLabel(finding({ label: ' Logic ' }), false)).toEqual({ keep: finding({ label: 'bug' }) })
    expect(normalizeLabel(finding({ label: 'repo_instruction' }), false)).toEqual({ drop: 'no instruction files were loaded' })
  })

  it('removes findings with missing fields and near duplicates on the same lines', () => {
    const { kept, dropped } = applyFilters([
      finding({ id: 'a' }),
      finding({ id: 'b', suggestionContent: 'Math.round drops cents from the total.' }),
      finding({ id: 'c', relevantLinesStart: null }),
      finding({ id: 'd', relevantLinesStart: 2, relevantLinesEnd: 2, suggestionContent: 'The variable name sum shadows the reducer.' }),
    ], sampleContext())
    expect(kept.map(item => item.id)).toEqual(['a', 'd'])
    expect(dropped.map(item => [item.finding.id, item.reason])).toEqual([['c', 'missing a required field'], ['b', 'repeats another finding on the same lines']])
  })
})
