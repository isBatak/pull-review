import { describe, expect, it } from 'vitest'
import { fakeClaude, sampleContext } from '../../test-context'
import { buildLensPrompt, HEAVY_LENSES, heavyLensDiff, heavyLenses } from '.'

const stage = { progress: () => {}, detail: () => {} }

describe('heavy lenses', () => {
  it('has nine lenses with complete prompts', () => {
    expect(HEAVY_LENSES).toHaveLength(9)
    for (const lens of HEAVY_LENSES) {
      const text = buildLensPrompt(lens, sampleContext())
      expect(text).not.toContain('{{')
      expect(text).toContain(`"label": "${lens.label}"`)
    }
  })

  it('puts the diff first with a file header', () => {
    const context = sampleContext()
    expect(heavyLensDiff(context.files).startsWith('--- src/cart.ts (modified) ---\n## file: \'src/cart.ts\'')).toBe(true)
    expect(buildLensPrompt(HEAVY_LENSES[0]!, context).startsWith('<Diffs>\n--- src/cart.ts')).toBe(true)
  })

  it('uses the diff-only rule without a checkout', () => {
    expect(buildLensPrompt(HEAVY_LENSES[0]!, sampleContext({ selfContained: true }))).toContain('You cannot see the repository, only the diff.')
  })

  it('runs only in heavy mode, keeps 4 findings per lens and forces its label', async () => {
    expect(heavyLenses.skip!(sampleContext())).toBe('')
    const suggestion = (n: number) => ({ label: 'performance', relevantFile: 'src/cart.ts', relevantLinesStart: n, relevantLinesEnd: n, suggestionContent: `Problem ${n}` })
    const claude = fakeClaude(call => ({ output: { notes: 'r', suggestions: call.label.endsWith('data-exposure') ? [1, 2, 3, 4, 5].map(suggestion) : [] } }))
    const context = sampleContext({ claude, plan: { mode: 'heavy', reason: '', heavyLenses: true, agents: [] } })
    expect(heavyLenses.skip!(context)).toBeNull()
    await heavyLenses.run(context, stage)
    expect(claude.calls).toHaveLength(9)
    expect(claude.calls.every(call => call.maxTurns === 4)).toBe(true)
    expect(context.findings).toHaveLength(4)
    expect(context.findings.every(item => item.label === 'security' && item.producedBy === 'lens-data-exposure')).toBe(true)
  })
})
