import type { ReviewStage } from '../../shared/agentic-review'
import { describe, expect, it } from 'vitest'
import { initialStages, PIPELINE, pipelineSteps, runPipeline } from './pipeline'
import { fakeClaude, sampleContext } from './test-context'

describe('pipeline', () => {
  it('lists the steps in order, with the narrow passes next to the finders', () => {
    expect(pipelineSteps().map(step => step.id)).toEqual(['collect-context', 'pick-mode', 'find', 'heavy-lenses', 'verify', 'repeat-check', 'filter', 'to-comments'])
    expect(PIPELINE[2]).toHaveLength(2)
  })

  it('runs a balanced review from finders to comments', async () => {
    const claude = fakeClaude((call) => {
      if (call.label.startsWith('find:'))
        return { output: { notes: 'r', suggestions: [{ label: 'bug', relevantFile: 'src/cart.ts', relevantLinesStart: 3, relevantLinesEnd: 3, suggestionContent: 'Math.round drops the cents. Totals like 9.99 become 10.' }, { label: 'bug', relevantFile: 'src/cart.ts', relevantLinesStart: 2, relevantLinesEnd: 2, suggestionContent: 'Wrong guess.' }] } }
      if (call.label.startsWith('verify:'))
        return { output: { keep: !call.prompt.includes('Wrong guess.'), rationale: 'checked' } }
      return {}
    })
    const context = sampleContext({ claude, workspace: { ...sampleContext().workspace, worktreeDir: null }, selfContained: true })
    const stages: ReviewStage[] = initialStages()
    await runPipeline(context, { stage: id => stages.find(stage => stage.id === id)!, changed: () => {}, stopped: () => false })
    expect(stages.map(stage => [stage.id, stage.status])).toEqual([
      ['collect-context', 'done'],
      ['pick-mode', 'done'],
      ['find', 'done'],
      ['heavy-lenses', 'skipped'],
      ['verify', 'done'],
      ['repeat-check', 'skipped'],
      ['filter', 'done'],
      ['to-comments', 'done'],
    ])
    expect(claude.calls.every(call => call.tools === '')).toBe(true)
    expect(context.review?.findings).toEqual([{ path: 'src/cart.ts', side: 'new', startLine: 3, endLine: 3, severity: 'medium', label: 'issue', title: 'Math.round drops the cents', body: 'Totals like 9.99 become 10.', suggestion: null, source: 'generalist' }])
    expect(context.review?.summary).toBe('Balanced review: 1 finding survived. The checker proved 1 finding wrong.')
  })
})
