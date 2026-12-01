import type { Finding, PipelineContext, Step } from '../../types'
import { mapLimit, READ_ONLY_TOOLS } from '../../claude'
import { isInvestigated } from '../../findings'
import { escapeAttribute, escapeText, prompt, renderPrompt, withClaudeCodeTools } from '../../prompts'
import { environmentNote, previousDecisionsBlock } from '../find/build-prompts'

export const LIGHT_VERIFY_STEPS = 7
export const FULL_VERIFY_STEPS = 10
const VERIFY_CONCURRENCY = 4

export const VERDICT_SCHEMA = {
  type: 'object',
  properties: {
    index: { type: 'number' },
    keep: { type: 'boolean' },
    rationale: { type: 'string' },
    confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
  },
  required: ['keep', 'rationale'],
}

export type Verdict = { kind: 'keep', rationale: string } | { kind: 'drop', rationale: string } | { kind: 'error', rationale: string }

function coerceKeep(value: unknown) {
  if (typeof value === 'boolean')
    return value
  if (value === 1 || value === 0)
    return value === 1
  if (typeof value === 'string') {
    const text = value.trim().toLowerCase()
    if (text === 'true' || text === 'yes')
      return true
    if (text === 'false' || text === 'no')
      return false
  }
  return null
}

export function readVerdict(output: unknown, error: string | null): Verdict {
  if (typeof output === 'object' && output !== null) {
    const raw = output as Record<string, unknown>
    const keep = coerceKeep(raw.keep ?? raw.decision ?? raw.verdict ?? raw.shouldKeep)
    const rationale = typeof raw.rationale === 'string' ? raw.rationale : ''
    if (keep !== null)
      return { kind: keep ? 'keep' : 'drop', rationale }
  }
  if (error)
    return { kind: 'error', rationale: `verification unavailable: ${error}` }
  return { kind: 'keep', rationale: 'no parseable verdict — kept by default' }
}

function repoInstructionBlock(context: Pick<PipelineContext, 'instructions'>) {
  if (!context.instructions.length)
    return prompt('verify/blocks/repo-instruction-empty')
  const files = context.instructions.map(file => renderPrompt('verify/blocks/repo-instruction-file', {
    path: escapeAttribute(file.path),
    appliesTo: escapeAttribute(file.appliesTo),
    truncated: file.truncated ? ' truncated="true"' : '',
    content: escapeText(file.content),
  })).join('\n')
  return renderPrompt('verify/blocks/repo-instruction', { files })
}

export function evidenceBundle(finding: Finding, context: Pick<PipelineContext, 'instructions' | 'previousDecisions'>) {
  const hasHistory = context.previousDecisions.length > 0
  return renderPrompt('verify/evidence-bundle', {
    'file': finding.relevantFile,
    'start': finding.relevantLinesStart,
    'end': finding.relevantLinesEnd ?? finding.relevantLinesStart,
    'claim': finding.suggestionContent,
    'block:repoInstruction': finding.label === 'repo_instruction' ? repoInstructionBlock(context) : '',
    'block:previousDecisions': hasHistory ? previousDecisionsBlock(context.previousDecisions) : '',
    'block:repeatRule': hasHistory ? prompt('verify/blocks/repeat-rule') : '',
  }, { dropEmptyLines: true })
}

export function buildVerifierPrompt(finding: Finding, context: Pick<PipelineContext, 'instructions' | 'previousDecisions'>) {
  return withClaudeCodeTools(renderPrompt('verify/user', { 'block:evidenceBundle': evidenceBundle(finding, context), 'index': 0 }))
}

function findingPlace(finding: Finding) {
  return `${finding.relevantFile}:${finding.relevantLinesStart}`
}

async function verifyOne(context: PipelineContext, finding: Finding, steps: number, label: string, title: string): Promise<Verdict> {
  const result = await context.claude.run({
    label,
    title,
    system: withClaudeCodeTools(prompt('verify/system')) + environmentNote(context.workspace.worktreeDir),
    prompt: buildVerifierPrompt(finding, context),
    schema: VERDICT_SCHEMA,
    maxTurns: steps + 1,
    tools: context.selfContained ? '' : READ_ONLY_TOOLS,
    finalize: renderPrompt('verify/finalize', { step: steps, maxSteps: steps }),
  })
  return readVerdict(result.output, result.error)
}

export const verify: Step = {
  id: 'verify',
  label: 'Checking each finding',
  description: 'A separate agent tries to prove each finding wrong. Only a clear drop removes it, and errors hold it back. A full re-check runs when the finder never opened the file.',
  skip: context => context.findings.length ? null : 'nothing to check',
  async run(context, stage) {
    const findings = context.findings
    let done = 0
    let total = findings.length
    stage.progress(0, total)
    const light = await mapLimit(findings, VERIFY_CONCURRENCY, async (finding, index) => {
      const verdict = await verifyOne(context, finding, LIGHT_VERIFY_STEPS, `verify:${index}`, `Check ${findingPlace(finding)}`)
      stage.progress(++done, total)
      return verdict
    })
    const recheck = findings.flatMap((finding, index) => light[index]!.kind === 'keep' && !isInvestigated(finding.relevantFile, context.investigated) ? [index] : [])
    total += recheck.length
    stage.progress(done, total)
    const verdicts = [...light]
    await mapLimit(recheck, VERIFY_CONCURRENCY, async (index) => {
      verdicts[index] = await verifyOne(context, findings[index]!, FULL_VERIFY_STEPS, `verify:${index}:full`, `Full re-check ${findingPlace(findings[index]!)}`)
      stage.progress(++done, total)
    })
    const kept: Finding[] = []
    findings.forEach((finding, index) => {
      const verdict = verdicts[index]!
      if (verdict.kind === 'keep')
        kept.push(finding)
      else if (verdict.kind === 'drop')
        context.dropped.push({ finding, step: 'verify', reason: verdict.rationale })
      else
        context.heldBack.push(finding)
    })
    context.findings = kept
    const parts = [`${kept.length} kept`, `${findings.length - kept.length - context.heldBack.length} proven wrong`, context.heldBack.length ? `${context.heldBack.length} held back after errors` : '']
    stage.detail(parts.filter(Boolean).join(', '))
  },
}
