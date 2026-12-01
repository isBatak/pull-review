import type { ChangedFile, Finding, PipelineContext, PreviousDecision, Step } from '../../types'
import { mapLimit } from '../../claude'
import { citedCode } from '../../diff'
import { normalizePath } from '../../findings'
import { clip, renderPrompt } from '../../prompts'

const LINKED_LIMIT = 12
const SIMILAR_LIMIT = 4
const SIMILARITY_THRESHOLD = 0.15
const BATCH_SIZE = 10
const BATCH_CONCURRENCY = 4
const VERDICTS = ['same_occurrence', 'new_place', 'caused_by_earlier', 'different_problem'] as const

type RepeatVerdict = typeof VERDICTS[number]

export const REPEAT_SCHEMA = {
  type: 'object',
  properties: {
    verdicts: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          finding: { type: 'number' },
          verdict: { type: 'string', enum: [...VERDICTS] },
          earlierId: { type: ['string', 'null'] },
        },
        required: ['finding', 'verdict', 'earlierId'],
      },
    },
  },
  required: ['verdicts'],
}

function words(text: string) {
  return new Set(text.toLowerCase().match(/[a-z_][a-z0-9_]{2,}/g) ?? [])
}

export function contentSimilarity(a: string, b: string) {
  const left = words(a)
  const right = words(b)
  if (!left.size || !right.size)
    return 0
  let shared = 0
  for (const word of left) {
    if (right.has(word))
      shared++
  }
  return shared / (left.size + right.size - shared)
}

function sameFile(a: string | null, b: string | null) {
  return !!a && !!b && normalizePath(a, null) === normalizePath(b, null)
}

export function candidatesFor(finding: Finding, code: string, decisions: PreviousDecision[]) {
  const collapse = (text: string) => text.replace(/\s+/g, ' ').trim()
  const linked = decisions.filter(decision => decision.id !== finding.revisesSuggestionId
    && (sameFile(decision.file, finding.relevantFile) || (collapse(code).length >= 8 && collapse(code) === collapse(decision.code)))).slice(0, LINKED_LIMIT)
  const similar = decisions
    .filter(decision => decision.id !== finding.revisesSuggestionId && !linked.includes(decision))
    .map(decision => ({ decision, score: contentSimilarity(finding.suggestionContent, decision.suggestion) }))
    .filter(item => item.score >= SIMILARITY_THRESHOLD)
    .sort((a, b) => b.score - a.score)
    .slice(0, SIMILAR_LIMIT)
    .map(item => item.decision)
  return [...linked, ...similar]
}

function location(file: string | null, start: number | null, end: number | null) {
  if (!file)
    return 'the pull request as a whole'
  if (!start)
    return file
  return `${file}:${start}-${end ?? start}`
}

interface Candidate {
  finding: Finding
  code: string
  earlier: PreviousDecision[]
}

export function buildRepeatPrompt(batch: Candidate[]) {
  const findings = batch.map((item, n) => renderPrompt('repeat-check/finding', {
    n,
    location: location(item.finding.relevantFile, item.finding.relevantLinesStart, item.finding.relevantLinesEnd),
    kind: `general review (${item.finding.label || 'unknown'})`,
    finding: clip(item.finding.suggestionContent.trim(), 600),
    code: clip(item.code, 400),
    earlier: item.earlier.map(entry => renderPrompt('repeat-check/earlier', {
      id: entry.id,
      location: location(entry.file, entry.start, entry.end),
      kind: `general review (${entry.label || 'unknown'})`,
      comment: clip(entry.suggestion, 600),
      code: clip(entry.code, 400),
    }, { dropEmptyLines: true })).join('\n'),
  }, { dropEmptyLines: true }))
  return renderPrompt('repeat-check/check', { 'block:findings': findings.join('\n\n') })
}

export function readRepeatVerdicts(output: unknown, batch: Candidate[]) {
  const verdicts = new Map<number, { verdict: RepeatVerdict, earlierId: string | null }>()
  const list = typeof output === 'object' && output !== null ? (output as { verdicts?: unknown }).verdicts : null
  if (!Array.isArray(list))
    return verdicts
  for (const item of list) {
    const raw = item as { finding?: unknown, verdict?: unknown, earlierId?: unknown }
    const index = typeof raw.finding === 'string' && /^\d+$/.test(raw.finding) ? Number(raw.finding) : raw.finding
    if (typeof index !== 'number' || !Number.isInteger(index) || !batch[index] || !VERDICTS.includes(raw.verdict as RepeatVerdict))
      continue
    const verdict = raw.verdict as RepeatVerdict
    const earlierId = typeof raw.earlierId === 'string' ? raw.earlierId : null
    const linked = earlierId !== null && batch[index].earlier.some(entry => entry.id === earlierId)
    if ((verdict === 'same_occurrence' || verdict === 'caused_by_earlier') && !linked)
      continue
    const current = verdicts.get(index)
    if (current?.verdict === 'same_occurrence')
      continue
    verdicts.set(index, { verdict, earlierId })
  }
  return verdicts
}

function codeFor(finding: Finding, files: ChangedFile[]) {
  const file = files.find(item => item.path === finding.relevantFile)
  return file ? citedCode(file.diff, finding.relevantLinesStart, finding.relevantLinesEnd) : ''
}

export const repeatCheck: Step = {
  id: 'repeat-check',
  label: 'Checking against earlier comments',
  description: 'Compares each finding with earlier comments on the merge request and drops the ones already raised.',
  skip: context => context.previousDecisions.length && context.findings.length ? null : '',
  async run(context, stage) {
    const candidates = context.findings.flatMap((finding) => {
      const code = codeFor(finding, context.files)
      const earlier = candidatesFor(finding, code, context.previousDecisions)
      return earlier.length ? [{ finding, code, earlier }] : []
    })
    const batches: Candidate[][] = []
    for (let index = 0; index < candidates.length; index += BATCH_SIZE)
      batches.push(candidates.slice(index, index + BATCH_SIZE))
    let done = 0
    stage.progress(0, batches.length)
    const repeats = new Set<string>()
    await mapLimit(batches, BATCH_CONCURRENCY, async (batch, index) => {
      const result = await context.claude.run({
        label: `repeat-check:${index}`,
        title: `Repeat check, batch ${index + 1}`,
        system: '',
        prompt: buildRepeatPrompt(batch),
        schema: REPEAT_SCHEMA,
        maxTurns: 2,
        tools: '',
      })
      for (const [position, { verdict, earlierId }] of readRepeatVerdicts(result.output, batch)) {
        const finding = batch[position]!.finding
        if (verdict === 'same_occurrence')
          repeats.add(finding.id)
        else if (verdict === 'caused_by_earlier' && !finding.revisesSuggestionId)
          finding.revisesSuggestionId = earlierId
      }
      stage.progress(++done, batches.length)
    })
    for (const finding of context.findings) {
      if (repeats.has(finding.id))
        context.dropped.push({ finding, step: 'repeat-check', reason: 'repeats an earlier comment' })
    }
    context.findings = context.findings.filter(finding => !repeats.has(finding.id))
    stage.detail(repeats.size ? `${repeats.size} already raised before` : 'nothing repeated')
  },
}
