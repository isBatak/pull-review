import { describe, expect, it } from 'vitest'
import { apiErrorIn, usageOf } from './claude'
import { citedCode, diffWithLineNumbers, hunkRanges, snapToDiff, validDiffRanges } from './diff'
import { findingKey, isInvestigated, mergeFindings, normalizePath, parseFindings } from './findings'
import { adaptiveSteps, contextProfileFor, contextRules, contextWindowFor, finderProfileFor } from './model-profile'
import { render, withClaudeCodeTools } from './prompts'
import { SAMPLE_DIFF } from './test-context'

describe('diffWithLineNumbers', () => {
  it('numbers new-side lines and leaves removed lines unnumbered', () => {
    expect(diffWithLineNumbers({ path: 'src/cart.ts', diff: SAMPLE_DIFF })).toBe([
      '## file: \'src/cart.ts\'',
      '@@ -1,5 +1,6 @@',
      '     1  export function total(items) {',
      '       -  return items.reduce((sum, item) => sum + item.price, 0)',
      '     2 +  const sum = items.reduce((acc, item) => acc + item.price, 0)',
      '     3 +  return Math.round(sum)',
      '     4  }',
      '     5  ',
      '     6  export const VERSION = 1',
    ].join('\n'))
  })

  it('drops hunks that only delete lines', () => {
    const diff = ['@@ -1,2 +0,0 @@', '-gone', '-also gone', '@@ -10,1 +8,1 @@', '+kept'].join('\n')
    expect(diffWithLineNumbers({ path: 'a.ts', diff })).toBe(['## file: \'a.ts\'', '@@ -10,1 +8,1 @@', '     8 +kept'].join('\n'))
  })
})

describe('diff ranges', () => {
  it('reads the right-side range of every hunk', () => {
    expect(validDiffRanges(SAMPLE_DIFF)).toEqual([[1, 6]])
    expect(hunkRanges(SAMPLE_DIFF)).toEqual(['1-6'])
  })

  it('snaps a range to its biggest overlap with the diff', () => {
    expect(snapToDiff([[1, 5], [20, 30]], 4, 25)).toEqual([20, 25])
    expect(snapToDiff([[1, 5]], 40, 50)).toBeNull()
    expect(snapToDiff([[3, 20]], null, null)).toEqual([3, 8])
  })

  it('cites new-side code for a line range', () => {
    expect(citedCode(SAMPLE_DIFF, 2, 3)).toBe('  const sum = items.reduce((acc, item) => acc + item.price, 0)\n  return Math.round(sum)')
  })
})

describe('model profile', () => {
  it('maps context windows to the right bands', () => {
    expect(contextProfileFor(200_000)).toBe('full')
    expect(contextProfileFor(40_000)).toBe('light')
    expect(contextProfileFor(20_000)).toBe('compact')
    expect(contextProfileFor(10_000)).toBe('minimal')
    expect(contextProfileFor(4_000)).toBe('unviable')
  })

  it('turns on compact prompts and diff cuts for small windows', () => {
    expect(contextRules('full')).toEqual({ compactPrompt: false, skipRecallPasses: false, dropRepoInstructions: false, maxDiffChars: null })
    expect(contextRules('light')).toEqual({ compactPrompt: false, skipRecallPasses: true, dropRepoInstructions: true, maxDiffChars: null })
    expect(contextRules('compact').compactPrompt).toBe(true)
    expect(contextRules('minimal').maxDiffChars).toBe(4_000)
  })

  it('prefers an explicit token limit and falls back to 128K for unknown models', () => {
    expect(contextWindowFor('opus')).toBe(200_000)
    expect(contextWindowFor('some-local-model')).toBe(128_000)
    expect(contextWindowFor('some-local-model', 32_000)).toBe(32_000)
  })

  it('caps Claude finders at 12 steps and grows other budgets with the merge request', () => {
    expect(finderProfileFor('opus')).toEqual({ family: 'claude-opus', maxSteps: 12, rescue: false })
    expect(finderProfileFor('sonnet').rescue).toBe(true)
    expect(finderProfileFor('haiku').maxSteps).toBe('adaptive')
    expect(adaptiveSteps(20, 8)).toBe(20)
    expect(adaptiveSteps(20, 30)).toBe(31)
    expect(adaptiveSteps(20, 1_000)).toBe(100)
  })
})

describe('prompts', () => {
  it('drops lines whose placeholder is empty when asked', () => {
    expect(render('File: {{file}}\nLines: {{start}}-{{end}}\nClaim: {{claim}}', { file: 'a.ts', claim: 'x' }, { dropEmptyLines: true })).toBe('File: a.ts\nClaim: x')
  })

  it('swaps tool names for the Claude Code ones', () => {
    expect(withClaudeCodeTools('Use grep, readFile, getCallers, listDir, then submitResult.')).toBe('Use Grep, Read, Grep, Glob, then StructuredOutput.')
  })
})

describe('findings', () => {
  it('parses lenient output and makes paths repo-relative', () => {
    const findings = parseFindings({ suggestions: JSON.stringify([
      { label: 'bug', relevantFile: '/tmp/repo/src/cart.ts', relevantLinesStart: '2', relevantLinesEnd: 3, suggestionContent: ' Rounds money. ' },
      { relevantFile: '', suggestionContent: 'no file' },
    ]) }, 'generalist', '/tmp/repo')
    expect(findings).toHaveLength(1)
    expect(findings[0]).toMatchObject({ relevantFile: 'src/cart.ts', relevantLinesStart: 2, relevantLinesEnd: 3, suggestionContent: 'Rounds money.', producedBy: 'generalist' })
  })

  it('merges by exact file, lines and text', () => {
    const [a] = parseFindings({ suggestions: [{ label: 'bug', relevantFile: 'a.ts', relevantLinesStart: 1, relevantLinesEnd: 1, suggestionContent: 'x' }] }, 'one', null)
    const [b] = parseFindings({ suggestions: [{ label: 'bug', relevantFile: 'a.ts', relevantLinesStart: 1, relevantLinesEnd: 1, suggestionContent: 'x' }] }, 'two', null)
    expect(findingKey(a!)).toBe(findingKey(b!))
    expect(mergeFindings([a!], [b!])).toHaveLength(1)
  })

  it('matches investigated files by suffix', () => {
    const investigated = new Set(['src/cart.ts'])
    expect(isInvestigated('./src/cart.ts', investigated)).toBe(true)
    expect(isInvestigated('src/other.ts', investigated)).toBe(false)
    expect(normalizePath('C:\\repo\\a.ts', null)).toBe('C:/repo/a.ts')
  })
})

describe('apiErrorIn', () => {
  it('explains a blocked answer and passes other API errors through', () => {
    expect(apiErrorIn({ subtype: 'success', result: 'API Error: Opus 5.5\'s safeguards flagged this message.\nDetails' })).toContain('safety filter blocked')
    expect(apiErrorIn({ subtype: 'success', result: 'API Error: 529 Overloaded\nmore' })).toBe('API Error: 529 Overloaded')
    expect(apiErrorIn({ subtype: 'success', result: '{"suggestions":[]}' })).toBeNull()
  })
})

describe('usageOf', () => {
  it('reads token counts from a result line', () => {
    expect(usageOf({ usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 100, cache_creation_input_tokens: 20 } })).toEqual({ input: 10, output: 5, cacheRead: 100, cacheWrite: 20 })
    expect(usageOf(null)).toEqual({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 })
  })
})
