import type { FinderAgentName, PipelineContext, PreviousDecision } from '../../types'
import { hunkRanges } from '../../diff'
import { clip, escapeAttribute, escapeText, prompt, render, renderPrompt, withClaudeCodeTools } from '../../prompts'

const COVERAGE_FILE_LIMIT = 20
const PR_BODY_LIMIT = 500
const LANGUAGE_LABELS: Record<string, string> = { 'en-US': 'American English' }

export type PromptVariant = 'full' | 'compact' | 'self-contained'

export type PromptContext = Pick<PipelineContext, 'workspace' | 'files' | 'previousDecisions' | 'instructions' | 'otherInstructionPaths' | 'selfContained' | 'rules' | 'language'>

export function promptVariant(context: Pick<PipelineContext, 'selfContained' | 'rules'>): PromptVariant {
  if (context.selfContained)
    return 'self-contained'
  return context.rules.compactPrompt ? 'compact' : 'full'
}

export function allowedLabels(context: Pick<PipelineContext, 'instructions'>) {
  return ['bug', 'security', 'performance', ...(context.instructions.length ? ['repo_instruction'] : [])]
}

export function reviewDate(now = new Date()) {
  return now.toLocaleDateString('en-GB')
}

export function languageLabel(language: string) {
  return LANGUAGE_LABELS[language] ?? language
}

export function formatDiffs(context: Pick<PipelineContext, 'files'>) {
  if (!context.files.length)
    return 'No changed files provided.'
  return context.files.map(file => `### ${file.path}\n\`\`\`diff\n${file.numberedDiff}\n\`\`\``).join('\n\n')
}

export function coverageTargetLines(context: Pick<PipelineContext, 'files'>) {
  const lines = context.files.slice(0, COVERAGE_FILE_LIMIT).map((file) => {
    const ranges = hunkRanges(file.diff)
    if (!ranges.length)
      return `- ${file.path}`
    const shown = ranges.slice(0, 3).join(', ')
    return `- ${file.path} (changed lines ${shown}${ranges.length > 3 ? ', ...' : ''})`
  })
  const more = context.files.length - COVERAGE_FILE_LIMIT
  if (more > 0)
    lines.push(`- ... (${more} more changed files)`)
  return lines.join('\n')
}

function prBody(body: string) {
  if (body.length <= PR_BODY_LIMIT)
    return body
  const cut = body.charCodeAt(PR_BODY_LIMIT - 1)
  return body.slice(0, cut >= 0xD800 && cut <= 0xDBFF ? PR_BODY_LIMIT - 1 : PR_BODY_LIMIT)
}

export function prContextBlock(context: Pick<PipelineContext, 'workspace'>) {
  const { title, description } = context.workspace.mergeRequest
  const parts = [title ? `Title: ${title}` : '', description ? prBody(description) : ''].filter(Boolean)
  return parts.length ? renderPrompt('find/blocks/pr-context', { prContextParts: parts.join('\n') }) : ''
}

export function decisionLocation(decision: Pick<PreviousDecision, 'file' | 'start' | 'end'>) {
  if (decision.file && decision.start)
    return `${decision.file}:${decision.start}-${decision.end ?? decision.start}`
  return decision.file ?? 'PR-level (judges the diff as a whole, not anchored to one file)'
}

export function outcomeNote(outcome: string) {
  return outcome === 'implemented' || outcome === 'partially_implemented'
    ? outcome
    : `${outcome} — NOT evidence the developer rejected this, only that it has not been applied (yet)`
}

export function previousDecisionsBlock(decisions: PreviousDecision[]) {
  if (!decisions.length)
    return ''
  const entries = decisions.map((decision, index) => renderPrompt('find/blocks/previous-decision', {
    n: index + 1,
    id: escapeText(decision.id),
    location: escapeText(decisionLocation(decision)),
    type: escapeText(decision.label),
    suggestion: escapeText(clip(decision.suggestion, 600)),
    outcome: escapeText(outcomeNote(decision.outcome)),
    decidedAt: decision.decidedAt ? escapeText(decision.decidedAt) : '',
  }, { dropEmptyLines: true }))
  return renderPrompt('find/blocks/previous-decisions', { previousDecisionEntries: entries.join('\n') })
}

function repoInstructionsBlock(context: PromptContext) {
  if (!context.instructions.length)
    return ''
  const entries = context.instructions.map(file => `    <File path="${escapeAttribute(file.copyPath)}" appliesTo="${escapeAttribute(file.appliesTo)}" />`).join('\n')
  const others = context.otherInstructionPaths.length
    ? renderPrompt('find/blocks/other-instruction-files', { otherInstructionFilePaths: escapeText(context.otherInstructionPaths.join(', ')) })
    : ''
  return renderPrompt('find/blocks/repo-instructions', { 'instructionFileEntries': entries, 'block:otherInstructionFiles': others })
}

function overridesBlock(agent: FinderAgentName) {
  return renderPrompt('find/blocks/overrides', {
    'block:categoryGuidelines': prompt(`find/defaults/category-guidelines/${agent}`),
    'block:writingGuidelines': prompt('find/defaults/writing-guidelines'),
  })
}

function categoryPrompt(context: PromptContext) {
  return renderPrompt('find/categories/generalist', {
    'block:repoInstructionCategory': context.instructions.length ? prompt('find/blocks/repo-instruction-category') : '',
  })
}

export function withClaudeWritingPolicy(system: string) {
  return prompt('find/claude/writing-policy-swaps')
    .split('\n\n')
    .map(pair => pair.split('\n') as [string, string])
    .reduce((text, [from, to]) => text.split(from).join(to), system)
}

export function withClaudeOneProblem(user: string) {
  const rule = prompt('find/claude/one-problem-rule')
  return user.split(rule).join(`${rule} ${prompt('find/claude/one-problem-reinforcement')}`)
}

export function environmentNote(repoDir: string | null) {
  return repoDir ? renderPrompt('find/environment', { repoDir }) : ''
}

export function buildSystemPrompt(agent: FinderAgentName, context: PromptContext, now = new Date()) {
  const variant = promptVariant(context)
  const language = languageLabel(context.language)
  const generalistInstructions = repoInstructionsBlock(context)
  const system = renderPrompt(`find/system/${variant}`, {
    'date': reviewDate(now),
    'agentName': `${agent}-review-agent`,
    'agentDescription': prompt(`find/agents/${agent}`),
    'categoryPrompt': categoryPrompt(context),
    'categoryLabel': agent,
    'block:language': renderPrompt('find/blocks/language', { languageLabel: language }),
    'block:languageCompact': renderPrompt('find/blocks/language-compact', { languageLabel: language }),
    'block:overrides': overridesBlock(agent),
    'block:repoInstructions': generalistInstructions,
  })
  return withClaudeCodeTools(withClaudeWritingPolicy(system)) + environmentNote(context.workspace.worktreeDir)
}

function taskDescription(labels: string[], variant: PromptVariant) {
  return variant === 'self-contained'
    ? `real ${labels.join(', ')} issues self-evident from these diffs`
    : `real ${labels.join(', ')} issues introduced, exposed, or made worse by these changes`
}

export function buildUserPrompt(agent: FinderAgentName, context: PromptContext) {
  const variant = promptVariant(context)
  const labels = allowedLabels(context)
  const comma = labels.join(', ')
  const coverage = context.files.length ? render(prompt('find/blocks/coverage-targets'), { coverageTargetLines: coverageTargetLines(context) }) : ''
  const user = renderPrompt(`find/user/${variant}`, {
    'diffs': formatDiffs(context),
    'taskDescription': taskDescription(labels, variant),
    'allowedLabelsPipe': labels.join('|'),
    'categoryLabel': agent,
    'block:prContext': prContextBlock(context),
    'block:previousDecisions': previousDecisionsBlock(context.previousDecisions),
    'block:reviewAppliedChanges': context.previousDecisions.length ? prompt('find/blocks/review-applied-changes') : '',
    'block:coverageTargets': coverage ? `${coverage}\n` : '',
    'block:coverageTargetsCompact': coverage,
    'block:mixedLabelTaskGuidance': renderPrompt('find/blocks/mixed-label-task-guidance', { allowedLabelsComma: comma }),
    'block:mixedLabelRules': renderPrompt('find/blocks/mixed-label-rules', { allowedLabelsComma: comma }),
    'block:mixedLabelLensRules': renderPrompt('find/blocks/mixed-label-lens-rules', { allowedLabelsComma: comma }),
    'block:labelHintCompact': renderPrompt('find/blocks/label-hint-compact', { allowedLabelsComma: comma }),
  })
  return withClaudeCodeTools(withClaudeOneProblem(user))
}
