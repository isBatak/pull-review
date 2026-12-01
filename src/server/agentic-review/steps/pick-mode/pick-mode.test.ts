import { describe, expect, it } from 'vitest'
import { contextRules } from '../../model-profile'
import { fakeClaude, sampleContext, sampleFile } from '../../test-context'
import { buildPlan, controlFlowWithoutTests, pickMode, readRisk, riskPayload } from '.'

const stage = { progress: () => {}, detail: () => {} }
const base = { reason: '', model: 'opus', changedFiles: 3, selfContained: false, rules: contextRules('full') }

describe('review plans', () => {
  it('runs one short generalist in fast mode', () => {
    expect(buildPlan({ ...base, mode: 'fast' }).agents).toEqual([{ name: 'generalist', maxSteps: 4, rescue: false }])
  })

  it('gives Opus 12 steps and no second look in balanced mode', () => {
    expect(buildPlan({ ...base, mode: 'balanced' }).agents).toEqual([{ name: 'generalist', maxSteps: 12, rescue: false }])
    expect(buildPlan({ ...base, mode: 'balanced', model: 'sonnet' }).agents[0]!.rescue).toBe(true)
    expect(buildPlan({ ...base, mode: 'balanced', model: 'haiku', changedFiles: 20 }).agents[0]!.maxSteps).toBe(26)
  })

  it('adds the narrow passes in heavy mode', () => {
    expect(buildPlan({ ...base, mode: 'heavy' }).heavyLenses).toBe(true)
    expect(buildPlan({ ...base, mode: 'balanced' }).heavyLenses).toBe(false)
  })

  it('skips the second look without a checkout or with a small context window', () => {
    expect(buildPlan({ ...base, mode: 'balanced', model: 'sonnet', selfContained: true }).agents[0]!.rescue).toBe(false)
    expect(buildPlan({ ...base, mode: 'balanced', model: 'sonnet', rules: contextRules('light') }).agents[0]!.rescue).toBe(false)
  })
})

describe('auto mode', () => {
  it('reads a valid risk answer only', () => {
    expect(readRisk({ level: 'medium', reason: 'Touches billing.' })).toEqual({ level: 'medium', reason: 'Touches billing.' })
    expect(readRisk({ level: 'none', reason: 'x' })).toBeNull()
  })

  it('treats new control flow without tests as medium risk', () => {
    expect(controlFlowWithoutTests([sampleFile()])).toBe(true)
    expect(controlFlowWithoutTests([sampleFile(), sampleFile({ path: 'src/cart.test.ts', diff: '@@ -1,0 +1,1 @@\n+expect(total([])).toBe(0)' })])).toBe(false)
    expect(controlFlowWithoutTests([sampleFile({ diff: '@@ -1,0 +1,1 @@\n+// return early' })])).toBe(false)
  })

  it('sends the merge request as compact JSON', () => {
    const payload = JSON.parse(riskPayload(sampleContext())) as Record<string, unknown>
    expect(Object.keys(payload)).toEqual(['title', 'body', 'teamRiskInstructions', 'reviewLanguage', 'fileCount', 'diffWasTruncated', 'diff', 'historicalAreas', 'areaEvidenceTruncated', 'historyCoverage', 'historyWindow'])
    expect(payload.diff).toContain('src/cart.ts (modified; +2/-1)')
  })

  it('routes low risk to balanced, unless control flow changed without tests', async () => {
    const context = sampleContext({ requestedMode: 'auto', claude: fakeClaude(() => ({ output: { level: 'low', reason: 'Tiny change.' } })) })
    await pickMode.run(context, stage)
    expect(context.plan!.mode).toBe('heavy')
    expect(context.notes[0]).toContain('Control flow changed without test evidence')

    const docs = sampleContext({ requestedMode: 'auto', workspace: { ...sampleContext().workspace, files: [sampleFile({ path: 'README.md', diff: '@@ -1,0 +1,1 @@\n+Hello' })] }, claude: fakeClaude(() => ({ output: { level: 'low', reason: 'Docs only.' } })) })
    await pickMode.run(docs, stage)
    expect(docs.plan!.mode).toBe('balanced')
  })
})
