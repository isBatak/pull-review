import type { FindingLabel, FindingSeverity, RawReview } from '../../../../shared/claude-review'
import type { Finding, PipelineContext, Step } from '../../types'

const TITLE_LIMIT = 80

const SEVERITY: Record<string, FindingSeverity> = {
  security: 'high',
  bug: 'medium',
  performance: 'medium',
  repo_instruction: 'low',
}

const CONVENTIONAL_LABEL: Record<string, FindingLabel> = {
  security: 'issue',
  bug: 'issue',
  performance: 'issue',
  repo_instruction: 'todo',
}

function firstSentence(text: string) {
  const plain = text.replace(/```[\s\S]*?```/g, '').trim()
  const match = /^[\s\S]*?[.!?](?=\s|$)/.exec(plain)
  return (match?.[0] ?? plain.split('\n')[0] ?? plain).trim()
}

export function findingTitle(text: string) {
  const sentence = firstSentence(text).replace(/[.!?]$/, '')
  if (sentence.length <= TITLE_LIMIT)
    return sentence
  const cut = sentence.slice(0, TITLE_LIMIT - 1)
  return `${cut.slice(0, cut.lastIndexOf(' ') > 40 ? cut.lastIndexOf(' ') : cut.length)}…`
}

export function findingBody(text: string) {
  const sentence = firstSentence(text)
  if (findingTitle(text).endsWith('…'))
    return text.trim()
  const rest = text.trim().slice(text.trim().indexOf(sentence) + sentence.length).trim()
  return rest || text.trim()
}

export function toRawFinding(finding: Finding): RawReview['findings'][number] {
  return {
    path: finding.relevantFile,
    side: 'new',
    startLine: finding.relevantLinesStart!,
    endLine: finding.relevantLinesEnd!,
    severity: SEVERITY[finding.label] ?? 'medium',
    label: CONVENTIONAL_LABEL[finding.label] ?? 'issue',
    title: findingTitle(finding.suggestionContent),
    body: findingBody(finding.suggestionContent),
    suggestion: null,
    source: finding.producedBy,
  }
}

function count(value: number, one: string, many: string) {
  return `${value} ${value === 1 ? one : many}`
}

export function reviewSummary(context: Pick<PipelineContext, 'plan' | 'findings' | 'dropped' | 'heldBack' | 'notes'>) {
  const byStep = (step: string) => context.dropped.filter(item => item.step === step).length
  const mode = context.plan ? `${context.plan.mode[0]!.toUpperCase()}${context.plan.mode.slice(1)} review` : 'Review'
  const parts = [
    `${mode}: ${context.findings.length ? `${count(context.findings.length, 'finding', 'findings')} survived` : 'no findings survived'}.`,
    byStep('verify') ? `The checker proved ${count(byStep('verify'), 'finding', 'findings')} wrong.` : '',
    byStep('repeat-check') ? `${count(byStep('repeat-check'), 'finding', 'findings')} repeated earlier comments.` : '',
    byStep('filter') ? `${count(byStep('filter'), 'finding was', 'findings were')} cleaned out.` : '',
    context.heldBack.length ? `${count(context.heldBack.length, 'finding was', 'findings were')} held back because the check failed.` : '',
  ]
  const notes = context.notes.length ? `\n\n${context.notes.map(note => `- ${note}`).join('\n')}` : ''
  return parts.filter(Boolean).join(' ') + notes
}

export const toComments: Step = {
  id: 'to-comments',
  label: 'Writing comments',
  description: 'Plain code. Writes the title, body and severity of each comment, plus the summary.',
  async run(context, stage) {
    context.review = { summary: reviewSummary(context), findings: context.findings.map(toRawFinding) }
    stage.detail(count(context.findings.length, 'comment', 'comments'))
  },
}
