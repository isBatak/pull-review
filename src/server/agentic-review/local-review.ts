import type { ReviewStage } from '../../shared/agentic-review'
import type { ReviewRunState } from '../../shared/claude-review'
import type { DiffFile, FileStatus } from '../../shared/types'
import type { ReviewWorkspace } from '../chat/review'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import process from 'node:process'
import { cac } from 'cac'
import { AGENTIC_MODES, formatCost, isAgenticMode, runTotals, totalTokens } from '../../shared/agentic-review'
import { EMPTY_REVIEW_STATE, normalizeFindings } from '../../shared/claude-review'
import { findExecutable } from '../local/host'
import { createNodeLocalHost } from '../local/node-host'
import { agenticEngine } from './engine'

const STATUS: Record<string, FileStatus> = { A: 'added', D: 'removed', M: 'modified', R: 'renamed' }

const host = createNodeLocalHost()

async function git(args: string[], cwd: string) {
  const result = await host.run(['git', ...args], { cwd, env: await host.env(), timeoutMs: 60_000 })
  if (result.code !== 0)
    throw new Error(`git ${args.join(' ')} failed: ${result.stderr.trim()}`)
  return result.stdout
}

function countLines(diff: string, prefix: '+' | '-') {
  return diff.split('\n').filter(line => line.startsWith(prefix) && !line.startsWith(`${prefix}${prefix}${prefix}`)).length
}

async function localWorkspace(repo: string, base: string, contextDir: string): Promise<ReviewWorkspace> {
  const baseSha = (await git(['merge-base', 'HEAD', base], repo)).trim()
  const headSha = (await git(['rev-parse', 'HEAD'], repo)).trim()
  const listing = (await git(['diff', '--name-status', '-M', baseSha], repo)).trim()
  const files: DiffFile[] = []
  for (const [index, line] of listing.split('\n').filter(Boolean).entries()) {
    const [code, first, second] = line.split('\t')
    const path = second ?? first!
    const raw = await git(['diff', '-M', baseSha, '--', ...(second ? [first!, second] : [path])], repo)
    const start = raw.indexOf('\n@@')
    const diff = start === -1 ? '' : raw.slice(start + 1)
    files.push({ id: String(index), path, previousPath: second ? first! : null, status: STATUS[code![0]!] ?? 'modified', diff, additions: countLines(diff, '+'), deletions: countLines(diff, '-'), isBinary: !diff && raw.includes('Binary files'), tooLarge: false, generated: false, aMode: '', bMode: '' })
  }
  const title = (await git(['log', '-1', '--format=%s'], repo)).trim()
  const diffRefs = { baseSha, headSha, startSha: baseSha }
  return {
    contextDir,
    worktreeDir: repo,
    repoPath: repo,
    title,
    headSha,
    diffRefs,
    files,
    mergeRequest: { ref: { host: 'local', project: 'local', iid: 0 }, title, description: '', state: 'opened', draft: false, webUrl: '', author: { id: 0, username: '', name: '', avatarUrl: null, webUrl: '' }, sourceBranch: 'HEAD', targetBranch: base, createdAt: '', updatedAt: '', diffRefs, labels: [], reviewers: [] },
    discussions: [],
  }
}

function printStages(stages: ReviewStage[], printed: Map<string, string>) {
  for (const stage of stages) {
    if (stage.status === 'waiting' || (stage.status === 'skipped' && !stage.detail) || printed.get(stage.id) === stage.status)
      continue
    printed.set(stage.id, stage.status)
    const mark = { running: '…', done: '✓', failed: '✗', skipped: '–' }[stage.status]
    const detail = stage.status !== 'running' && stage.detail ? `: ${stage.detail}` : ''
    process.stderr.write(`${mark} ${stage.label}${detail}\n`)
  }
}

function markdown(state: ReviewRunState) {
  const lines = [state.summary, '']
  for (const finding of state.findings) {
    const range = finding.startLine === finding.endLine ? `${finding.startLine}` : `${finding.startLine}-${finding.endLine}`
    lines.push(`- **${finding.severity}** \`${finding.path}:${range}\` ${finding.title}`, `  ${finding.body.replaceAll('\n', '\n  ')}`, '')
  }
  return lines.join('\n')
}

const cli = cac('review')
cli
  .command('', 'Review the changes in this git repository against a base branch')
  .option('--mode <mode>', `Review depth: ${AGENTIC_MODES.join(', ')}`, { default: 'balanced' })
  .option('--base <ref>', 'Branch or commit to compare with', { default: 'origin/main' })
  .option('--model <model>', 'Claude model: opus, sonnet, haiku or fable (empty uses the Claude Code default)', { default: '' })
  .option('--effort <effort>', 'Reasoning effort: low, medium, high, xhigh or max', { default: '' })
  .option('--json', 'Print the findings as JSON')
  .action(async (options: { mode: string, base: string, model: string, effort: string, json?: boolean }) => {
    if (!isAgenticMode(options.mode))
      throw new Error(`Unknown mode "${options.mode}". Use one of: ${AGENTIC_MODES.join(', ')}.`)
    const binary = await findExecutable(host, 'claude', [`${host.homeDir}/.local/bin`, `${host.homeDir}/.claude/local`])
    if (!binary)
      throw new Error('Claude Code is not installed.')
    const repo = (await git(['rev-parse', '--show-toplevel'], process.cwd())).trim()
    const contextDir = await mkdtemp(`${tmpdir()}/agentic-review-`)
    try {
      const workspace = await localWorkspace(repo, options.base, contextDir)
      if (!workspace.files.length) {
        process.stdout.write(`No changes against ${options.base}.\n`)
        return
      }
      const state: ReviewRunState = { ...EMPTY_REVIEW_STATE, status: 'running', mode: options.mode }
      const printed = new Map<string, string>()
      const outcome = await agenticEngine({
        host,
        binary,
        env: await host.env(),
        workspace,
        input: { repoPath: repo, model: options.model, effort: options.effort, post: false, mode: options.mode, signature: null },
        state,
        changed: () => printStages(state.stages, printed),
        onStop: () => {},
        runsDir: null,
      })
      const totals = runTotals(state.agents)
      process.stderr.write(`${totals.agents} agents, ${totalTokens(totals.usage).toLocaleString('en')} tokens, ${formatCost(totals.costUsd)}${totals.limitHits ? `, ${totals.limitHits} ran out of steps` : ''}\n`)
      if ('error' in outcome)
        throw new Error(outcome.error)
      const { findings } = normalizeFindings(outcome.review.findings, workspace.files, () => crypto.randomUUID())
      const result = { ...state, summary: outcome.review.summary, findings }
      process.stdout.write(options.json ? `${JSON.stringify({ summary: result.summary, findings }, null, 2)}\n` : `${markdown(result)}\n`)
    }
    finally {
      await rm(contextDir, { recursive: true, force: true })
    }
  })
cli.help()

try {
  cli.parse(process.argv, { run: false })
  await cli.runMatchedCommand()
}
catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
  process.exitCode = 1
}
