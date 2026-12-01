import type { ResolvedAgenticMode } from '../../../../shared/agentic-review'
import type { DiffFile } from '../../../../shared/types'
import type { ContextRules } from '../../model-profile'
import type { FinderAgent, PipelineContext, ReviewPlan, Step } from '../../types'
import { addedLines } from '../../diff'
import { adaptiveSteps, finderProfileFor } from '../../model-profile'
import { prompt } from '../../prompts'

const FAST_GENERALIST_STEPS = 4
const BALANCED_GENERALIST_STEPS = 20
const MAX_REASON_CHARS = 2_000
const SOURCE_FILE = /\.(?:ts|tsx|js|jsx|py|go|java|cs|rs)$/
const TEST_FILE = /(?:^|\/)(?:tests?|__tests__|spec)\/|\.(?:test|spec)\.[a-z]+$|_test\.(?:go|py)$/
const CONTROL_FLOW = /\bif\s*\(|\breturn\b|\bthrow\b/
const CONTROL_FLOW_REASON = 'Control flow changed without test evidence in this PR; a person should verify the behavior.'

export type RiskLevel = 'low' | 'medium' | 'high'

export const RISK_SCHEMA = {
  type: 'object',
  properties: {
    level: { type: 'string', enum: ['low', 'medium', 'high'] },
    reason: { type: 'string', minLength: 8 },
  },
  required: ['level', 'reason'],
  additionalProperties: false,
}

export function riskDiff(files: DiffFile[]) {
  return files.map((file) => {
    const renamed = file.previousPath && file.previousPath !== file.path ? ` (renamed from ${file.previousPath})` : ''
    return `${file.path}${renamed} (${file.status}; +${file.additions}/-${file.deletions})\n${file.diff || '[patch unavailable]'}`
  }).join('\n\n')
}

export function riskPayload(context: Pick<PipelineContext, 'workspace' | 'language'>) {
  const { mergeRequest, files } = context.workspace
  return JSON.stringify({
    title: mergeRequest.title,
    body: mergeRequest.description ?? '',
    teamRiskInstructions: '',
    reviewLanguage: context.language,
    fileCount: files.length,
    diffWasTruncated: false,
    diff: riskDiff(files),
    historicalAreas: [],
    areaEvidenceTruncated: files.length > 100,
    historyCoverage: null,
    historyWindow: null,
  })
}

function withoutCommentsAndStrings(line: string) {
  return line
    .replace(/(["'`])(?:\\.|(?!\1).)*\1/g, '""')
    .replace(/\/\/.*$|#.*$/, '')
    .replace(/\/\*.*?\*\//g, '')
}

export function controlFlowWithoutTests(files: DiffFile[]) {
  const live = files.filter(file => file.status !== 'removed')
  const testsChanged = live.some(file => TEST_FILE.test(file.path) && addedLines(file.diff).some(line => line.trim()))
  if (testsChanged)
    return false
  return live.some(file => SOURCE_FILE.test(file.path) && !TEST_FILE.test(file.path)
    && addedLines(file.diff).some(line => CONTROL_FLOW.test(withoutCommentsAndStrings(line))))
}

export function readRisk(output: unknown): { level: RiskLevel, reason: string } | null {
  if (typeof output !== 'object' || output === null)
    return null
  const { level, reason } = output as { level?: unknown, reason?: unknown }
  if ((level !== 'low' && level !== 'medium' && level !== 'high') || typeof reason !== 'string' || !reason.trim())
    return null
  const trimmed = reason.trim()
  return { level, reason: trimmed.length > MAX_REASON_CHARS ? `${trimmed.slice(0, MAX_REASON_CHARS - 3)}...` : trimmed }
}

export function buildPlan(input: { mode: ResolvedAgenticMode, reason: string, model: string, changedFiles: number, selfContained: boolean, rules: ContextRules }): ReviewPlan {
  const canRescue = !input.selfContained && !input.rules.skipRecallPasses
  let agents: FinderAgent[]
  if (input.mode === 'fast') {
    agents = [{ name: 'generalist', maxSteps: FAST_GENERALIST_STEPS, rescue: false }]
  }
  else {
    const profile = finderProfileFor(input.model)
    const maxSteps = profile.maxSteps === 'adaptive' ? adaptiveSteps(BALANCED_GENERALIST_STEPS, input.changedFiles) : profile.maxSteps
    agents = [{ name: 'generalist', maxSteps, rescue: canRescue && profile.rescue }]
  }
  return { mode: input.mode, reason: input.reason, agents, heavyLenses: input.mode === 'heavy' }
}

async function assessRisk(context: PipelineContext): Promise<{ mode: ResolvedAgenticMode, reason: string }> {
  const result = await context.claude.run({
    label: 'pick-mode',
    title: 'Risk check',
    system: prompt('pick-mode/risk'),
    prompt: riskPayload(context),
    schema: RISK_SCHEMA,
    maxTurns: 2,
    tools: '',
  })
  const risk = readRisk(result.output)
  if (!risk)
    return { mode: 'balanced', reason: `The risk check gave no answer, so this runs as Balanced. ${result.error ?? ''}`.trim() }
  const level = risk.level === 'low' && controlFlowWithoutTests(context.workspace.files) ? 'medium' : risk.level
  const reason = level !== risk.level ? CONTROL_FLOW_REASON : risk.reason
  return level === 'low'
    ? { mode: 'balanced', reason: `Low risk: ${reason}` }
    : { mode: 'heavy', reason: `${level === 'high' ? 'High' : 'Medium'} risk: ${reason}` }
}

export const pickMode: Step = {
  id: 'pick-mode',
  label: 'Picking the review depth',
  description: 'Turns the mode into a plan: how many steps each agent gets, and whether the narrow passes run. In Auto, a quick risk check picks Balanced or Heavy.',
  async run(context, stage) {
    const picked = context.requestedMode === 'auto'
      ? await assessRisk(context)
      : { mode: context.requestedMode, reason: '' }
    context.plan = buildPlan({ ...picked, model: context.model, changedFiles: context.files.length, selfContained: context.selfContained, rules: context.rules })
    const agents = context.plan.agents.map(agent => `${agent.name} (${agent.maxSteps} steps${agent.rescue ? ', second look' : ''})`).join(', ')
    stage.detail(`${picked.mode[0]!.toUpperCase()}${picked.mode.slice(1)}: ${agents}${context.plan.heavyLenses ? ', plus 9 narrow passes' : ''}`)
    if (picked.reason)
      context.notes.push(picked.reason)
  },
}
