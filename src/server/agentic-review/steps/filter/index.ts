import type { DiffFile } from '../../../../shared/types'
import type { DroppedFinding, Finding, PipelineContext, Step } from '../../types'
import { snapToDiff, validDiffRanges } from '../../diff'
import { FINDING_LABELS } from '../../types'
import { contentSimilarity } from '../repeat-check'

const DUPLICATE_SIMILARITY = 0.3

type Outcome = { keep: Finding } | { drop: string }

export function checkFields(finding: Finding): Outcome {
  const missing = !finding.label || !finding.relevantFile || !finding.suggestionContent || !finding.relevantLinesStart || !finding.relevantLinesEnd
  return missing ? { drop: 'missing a required field' } : { keep: finding }
}

export function anchorToDiff(finding: Finding, files: DiffFile[]): Outcome {
  const file = files.find(item => item.path === finding.relevantFile)
  if (!file)
    return { drop: 'the file is not in this merge request' }
  const start = Math.min(finding.relevantLinesStart ?? 0, finding.relevantLinesEnd ?? 0) || null
  const end = Math.max(finding.relevantLinesStart ?? 0, finding.relevantLinesEnd ?? 0) || null
  const snapped = snapToDiff(validDiffRanges(file.diff), start, end)
  if (!snapped)
    return { drop: 'the lines are outside the diff' }
  return { keep: { ...finding, relevantLinesStart: snapped[0], relevantLinesEnd: snapped[1] } }
}

export function normalizeLabel(finding: Finding, allowRepoInstructions: boolean): Outcome {
  const raw = finding.label.trim().toLowerCase()
  const label = (FINDING_LABELS as readonly string[]).includes(raw) ? raw : 'bug'
  if (label === 'repo_instruction' && !allowRepoInstructions)
    return { drop: 'no instruction files were loaded' }
  return { keep: { ...finding, label } }
}

function overlaps(a: Finding, b: Finding) {
  return a.relevantFile === b.relevantFile && a.relevantLinesStart! <= b.relevantLinesEnd! && b.relevantLinesStart! <= a.relevantLinesEnd!
}

export function dropNearDuplicates(findings: Finding[]) {
  const kept: Finding[] = []
  const dropped: DroppedFinding[] = []
  for (const finding of findings) {
    const twin = kept.find(other => overlaps(other, finding) && contentSimilarity(other.suggestionContent, finding.suggestionContent) >= DUPLICATE_SIMILARITY)
    if (twin)
      dropped.push({ finding, step: 'filter', reason: 'repeats another finding on the same lines' })
    else
      kept.push(finding)
  }
  return { kept, dropped }
}

export function applyFilters(findings: Finding[], context: Pick<PipelineContext, 'workspace' | 'instructions'>) {
  const checks: ((finding: Finding) => Outcome)[] = [
    checkFields,
    finding => anchorToDiff(finding, context.workspace.files),
    finding => normalizeLabel(finding, context.instructions.length > 0),
  ]
  const dropped: DroppedFinding[] = []
  const passed = findings.flatMap((finding) => {
    let current = finding
    for (const check of checks) {
      const outcome = check(current)
      if ('drop' in outcome) {
        dropped.push({ finding: current, step: 'filter', reason: outcome.drop })
        return []
      }
      current = outcome.keep
    }
    return [current]
  })
  const deduped = dropNearDuplicates(passed)
  return { kept: deduped.kept, dropped: [...dropped, ...deduped.dropped] }
}

export const filter: Step = {
  id: 'filter',
  label: 'Cleaning up findings',
  description: 'Plain code. Drops findings with missing fields, moves lines into the diff, fixes labels, and merges near duplicates.',
  skip: context => context.findings.length ? null : '',
  async run(context, stage) {
    const { kept, dropped } = applyFilters(context.findings, context)
    context.findings = kept
    context.dropped.push(...dropped)
    stage.detail(dropped.length ? `${dropped.length} removed` : 'all findings passed')
  },
}
