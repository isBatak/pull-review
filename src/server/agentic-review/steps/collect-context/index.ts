import type { Discussion } from '../../../../shared/types'
import type { ChangedFile, InstructionFile, PipelineContext, PreviousDecision, Step } from '../../types'
import { createGitTools } from '../../../local/git'
import { citedCode, diffWithLineNumbers } from '../../diff'

const INSTRUCTION_FILE_NAMES = new Set(['CLAUDE.md', 'AGENTS.md'])
const MAX_PREVIOUS_DECISIONS = 40
const MAX_INSTRUCTION_CHARS = 20_000

export function changedFiles(context: Pick<PipelineContext, 'workspace' | 'rules'>): ChangedFile[] {
  return context.workspace.files
    .filter(file => file.diff && !file.isBinary)
    .map((file) => {
      const numbered = diffWithLineNumbers(file)
      const limit = context.rules.maxDiffChars
      const numberedDiff = limit !== null && numbered.length > limit
        ? `${numbered.slice(0, limit)}\n... (diff truncated to ${limit} chars by adaptive-fit; readFile for the rest)`
        : numbered
      return { path: file.path, status: file.status, diff: file.diff, numberedDiff }
    })
}

export function previousDecisions(discussions: Discussion[], files: ChangedFile[]): PreviousDecision[] {
  const diffs = new Map(files.map(file => [file.path, file.diff]))
  return discussions
    .filter(discussion => discussion.resolvable)
    .flatMap((discussion) => {
      const note = discussion.notes.find(item => !item.system)
      if (!note?.body.trim())
        return []
      const position = discussion.position ?? note.position
      const file = position?.newPath ?? null
      const line = position?.newLine ?? null
      const decision: PreviousDecision = {
        id: discussion.id,
        file,
        start: line,
        end: line,
        label: 'comment',
        suggestion: note.body.trim(),
        outcome: discussion.resolved ? 'resolved' : 'open',
        decidedAt: note.createdAt,
        code: file && line ? citedCode(diffs.get(file) ?? '', line, line) : '',
      }
      return [decision]
    })
    .sort((a, b) => (b.decidedAt ?? '').localeCompare(a.decidedAt ?? ''))
    .slice(0, MAX_PREVIOUS_DECISIONS)
}

export function instructionScope(path: string) {
  const dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''
  return { dir, appliesTo: dir ? `${dir}/**` : '**' }
}

export function appliesToAny(path: string, changedPaths: string[]) {
  const { dir } = instructionScope(path)
  return !dir || changedPaths.some(changed => changed.startsWith(`${dir}/`))
}

async function readInstructions(context: PipelineContext, changedPaths: string[]) {
  const { workspace } = context
  const repoDir = workspace.worktreeDir
  if (!repoDir)
    return { instructions: [], others: [] }
  const { git } = createGitTools(context.host)
  const sha = workspace.diffRefs.baseSha
  const listing = await git(['ls-tree', '-r', '--name-only', sha], repoDir)
  if (listing.code !== 0)
    return { instructions: [], others: [] }
  const paths = listing.stdout.split('\n').filter(path => INSTRUCTION_FILE_NAMES.has(path.split('/').at(-1)!))
  const instructions: InstructionFile[] = []
  const others: string[] = []
  for (const path of paths) {
    if (!appliesToAny(path, changedPaths)) {
      others.push(path)
      continue
    }
    const shown = await git(['show', `${sha}:${path}`], repoDir)
    if (shown.code !== 0)
      continue
    const truncated = shown.stdout.length > MAX_INSTRUCTION_CHARS
    const content = truncated ? shown.stdout.slice(0, MAX_INSTRUCTION_CHARS) : shown.stdout
    const copyPath = `${workspace.contextDir}/instructions/${path}`
    await context.host.makeDir(copyPath.slice(0, copyPath.lastIndexOf('/')))
    await context.host.writeFile(copyPath, content)
    instructions.push({ path, copyPath, appliesTo: instructionScope(path).appliesTo, content, truncated })
  }
  return { instructions, others }
}

export const collectContext: Step = {
  id: 'collect-context',
  label: 'Reading the merge request',
  description: 'Plain code, no agents. Builds numbered diffs, reads earlier threads on the merge request, and loads CLAUDE.md and AGENTS.md from the target branch.',
  async run(context, stage) {
    context.files = changedFiles(context)
    context.previousDecisions = previousDecisions(context.workspace.discussions, context.files)
    if (!context.rules.dropRepoInstructions) {
      const { instructions, others } = await readInstructions(context, context.files.map(file => file.path))
      context.instructions = instructions
      context.otherInstructionPaths = others
    }
    const parts = [
      `${context.files.length} changed ${context.files.length === 1 ? 'file' : 'files'}`,
      context.previousDecisions.length ? `${context.previousDecisions.length} earlier comments` : '',
      context.instructions.length ? `${context.instructions.length} instruction files` : '',
      context.selfContained ? 'diff only, no local checkout' : '',
    ]
    stage.detail(parts.filter(Boolean).join(', '))
  },
}
