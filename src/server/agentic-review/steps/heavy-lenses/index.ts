import type { PromptKey } from '../../prompts'
import type { ChangedFile, PipelineContext, Step } from '../../types'
import { mapLimit, READ_ONLY_TOOLS } from '../../claude'
import { findingSchema, inspectedFiles, mergeFindings, parseFindings } from '../../findings'
import { prompt, renderPrompt, withClaudeCodeTools } from '../../prompts'
import { environmentNote, withClaudeOneProblem } from '../find/build-prompts'

export const HEAVY_LENS_MAX_STEPS = 3
export const HEAVY_LENS_MAX_FINDINGS = 4
const LENS_CONCURRENCY = 4

export interface HeavyLens {
  id: string
  label: 'bug' | 'security'
}

export const HEAVY_LENSES: HeavyLens[] = [
  { id: 'says-one-thing-does-another', label: 'bug' },
  { id: 'text-that-ships', label: 'bug' },
  { id: 'invalid-state-and-concurrency', label: 'bug' },
  { id: 'value-boundary-and-position', label: 'bug' },
  { id: 'secret-and-identity', label: 'security' },
  { id: 'contract-not-followed', label: 'bug' },
  { id: 'test-does-not-verify', label: 'bug' },
  { id: 'data-exposure', label: 'security' },
  { id: 'changed-files-disagree', label: 'bug' },
]

function lensText(lens: HeavyLens, part: 'assignment' | 'focus' | 'notes-example') {
  return prompt(`heavy-lenses/lenses/${lens.id}/${part}` as PromptKey)
}

export function heavyLensDiff(files: ChangedFile[]) {
  return files
    .filter(file => file.numberedDiff.trim())
    .map(file => `--- ${file.path} (${file.status}) ---\n${file.numberedDiff.trim()}`)
    .join('\n\n')
}

export function buildLensPrompt(lens: HeavyLens, context: Pick<PipelineContext, 'files' | 'selfContained'>) {
  const user = renderPrompt('heavy-lenses/lens', {
    'block:diff': heavyLensDiff(context.files),
    'assignment': lensText(lens, 'assignment'),
    'block:focus': lensText(lens, 'focus'),
    'block:scope': prompt('heavy-lenses/blocks/scope-whole'),
    'notesExample': lensText(lens, 'notes-example'),
    'label': lens.label,
    'block:oneProblem': prompt('find/claude/one-problem-rule'),
    'block:evidenceRule': prompt(context.selfContained ? 'heavy-lenses/blocks/evidence-rule-self-contained' : 'heavy-lenses/blocks/evidence-rule'),
  })
  return withClaudeCodeTools(withClaudeOneProblem(user))
}

export function lensTitle(id: string) {
  const words = id.replaceAll('-', ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

async function runLens(context: PipelineContext, lens: HeavyLens) {
  const system = prompt(context.selfContained ? 'heavy-lenses/system-self-contained' : 'heavy-lenses/system')
  const result = await context.claude.run({
    label: `heavy-lenses:${lens.id}`,
    title: lensTitle(lens.id),
    system: withClaudeCodeTools(system) + environmentNote(context.workspace.worktreeDir),
    prompt: buildLensPrompt(lens, context),
    schema: findingSchema([lens.label], false),
    maxTurns: HEAVY_LENS_MAX_STEPS + 1,
    tools: context.selfContained ? '' : READ_ONLY_TOOLS,
    finalize: withClaudeCodeTools(prompt('find/finalize')),
  })
  for (const path of inspectedFiles(result.tools))
    context.investigated.add(path)
  const findings = parseFindings(result.output, `lens-${lens.id}`, context.workspace.worktreeDir)
    .slice(0, HEAVY_LENS_MAX_FINDINGS)
    .map(finding => ({ ...finding, label: lens.label }))
  return { findings, error: result.error ? `${lens.id}: ${result.error}` : null }
}

export const heavyLenses: Step = {
  id: 'heavy-lenses',
  label: 'Running narrow passes',
  description: 'Heavy mode only. Nine short agents run next to the finder. Each one hunts a single kind of bug and reports at most four.',
  skip: context => context.plan?.heavyLenses ? null : '',
  async run(context, stage) {
    let done = 0
    stage.progress(0, HEAVY_LENSES.length)
    const results = await mapLimit(HEAVY_LENSES, LENS_CONCURRENCY, async (lens) => {
      const result = await runLens(context, lens)
      stage.progress(++done, HEAVY_LENSES.length)
      return result
    })
    context.notes.push(...results.flatMap(result => result.error ? [result.error] : []))
    const found = results.flatMap(result => result.findings)
    context.findings = mergeFindings(context.findings, found)
    stage.detail(`${found.length} possible ${found.length === 1 ? 'problem' : 'problems'}`)
  },
}
