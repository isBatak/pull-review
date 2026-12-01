import { describe, expect, it } from 'vitest'
import { contextRules } from '../../model-profile'
import { fakeClaude, sampleContext } from '../../test-context'
import { buildSystemPrompt, buildUserPrompt, previousDecisionsBlock, promptVariant } from './build-prompts'
import { find } from '.'

const stage = { progress: () => {}, detail: () => {} }
const decision = { id: 'd1', file: 'src/cart.ts', start: 3, end: 3, label: 'comment', suggestion: 'Round <cents>.', outcome: 'open', decidedAt: '2026-11-02', code: '' }

describe('finder prompts', () => {
  it('picks the prompt variant from the checkout and context size', () => {
    expect(promptVariant(sampleContext())).toBe('full')
    expect(promptVariant(sampleContext({ rules: contextRules('compact') }))).toBe('compact')
    expect(promptVariant(sampleContext({ selfContained: true }))).toBe('self-contained')
  })

  it('fills every placeholder in every variant', () => {
    for (const overrides of [{}, { rules: contextRules('compact') }, { selfContained: true }]) {
      const context = sampleContext({ ...overrides, previousDecisions: [decision] })
      expect(buildSystemPrompt('generalist', context)).not.toContain('{{')
      expect(buildUserPrompt('generalist', context)).not.toContain('{{')
    }
  })

  it('applies the Claude wording and tool names', () => {
    const context = sampleContext()
    const system = buildSystemPrompt('generalist', context, new Date('2026-01-15T12:00:00Z'))
    const user = buildUserPrompt('generalist', context)
    expect(system).toContain('<Date>15/01/2026</Date>')
    expect(system).toContain('You are generalist-review-agent, Senior code reviewer')
    expect(system).toContain('cover ONE problem only')
    expect(system).toContain('The repository is checked out at /tmp/repo.')
    expect(system).not.toMatch(/\breadFile\b|\bsubmitResult\b/)
    expect(user).toContain('Keep each suggestionContent to at most three sentences.')
    expect(user).toContain('### src/cart.ts\n```diff\n## file: \'src/cart.ts\'')
    expect(user).toContain('Review this Pull Request for real bug, security, performance issues introduced')
    expect(user).toContain('- src/cart.ts (changed lines 1-6)')
  })

  it('escapes and numbers earlier decisions', () => {
    const block = previousDecisionsBlock([decision])
    expect(block).toContain('<PreviousDecision index="1">')
    expect(block).toContain('Suggestion: Round &lt;cents&gt;.')
    expect(block).toContain('Outcome: open — NOT evidence the developer rejected this')
  })
})

describe('find step', () => {
  it('runs every planned agent and the second look, then merges duplicates', async () => {
    const finding = { label: 'bug', relevantFile: 'src/cart.ts', relevantLinesStart: 3, relevantLinesEnd: 3, suggestionContent: 'Rounding drops cents.' }
    const claude = fakeClaude(call => ({
      output: { notes: 'r', suggestions: call.label.endsWith('rescue') ? [finding, { ...finding, relevantLinesStart: 2, relevantLinesEnd: 2, suggestionContent: 'sum shadows a name.' }] : [finding] },
      tools: [{ id: call.label, name: 'Read', detail: 'src/cart.ts', root: 'repo' }],
    }))
    const context = sampleContext({ claude, plan: { mode: 'balanced', reason: '', heavyLenses: false, agents: [{ name: 'generalist', maxSteps: 12, rescue: true }] } })
    await find.run(context, stage)
    expect(claude.calls.map(call => [call.label, call.maxTurns])).toEqual([['find:generalist', 13], ['find:generalist:rescue', 13]])
    expect(claude.calls[1]!.prompt).toContain('src/cart.ts')
    expect(context.findings.map(item => item.suggestionContent)).toEqual(['Rounding drops cents.', 'sum shadows a name.'])
    expect(context.investigated.has('src/cart.ts')).toBe(true)
  })

  it('fails when every reviewer fails', async () => {
    const context = sampleContext({ claude: fakeClaude(() => ({ error: 'boom' })), plan: { mode: 'fast', reason: '', heavyLenses: false, agents: [{ name: 'generalist', maxSteps: 4, rescue: false }] } })
    await expect(find.run(context, stage)).rejects.toThrow('The reviewers failed')
  })
})
