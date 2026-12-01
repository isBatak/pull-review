import { describe, expect, it } from 'vitest'
import { mergeRequestSize, suggestedAgenticMode } from './agentic-review'

const file = (additions: number, extra: { generated?: boolean, isBinary?: boolean } = {}) => ({ additions, deletions: 0, generated: false, isBinary: false, ...extra })

describe('suggestedAgenticMode', () => {
  it('counts only reviewed files and lines', () => {
    expect(mergeRequestSize([file(10), file(500, { generated: true }), file(0, { isBinary: true })])).toEqual({ files: 1, lines: 10 })
  })

  it('picks the mode from the size', () => {
    expect(suggestedAgenticMode({ files: 3, lines: 120 }).mode).toBe('fast')
    expect(suggestedAgenticMode({ files: 3, lines: 900 }).mode).toBe('balanced')
    expect(suggestedAgenticMode({ files: 25, lines: 1500 }).mode).toBe('balanced')
    expect(suggestedAgenticMode({ files: 76, lines: 4300 }).mode).toBe('heavy')
  })
})
