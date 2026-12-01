import type { ReviewWorkspace } from '../chat/review'
import type { LocalHost } from '../local/host'
import type { ClaudeCall, ClaudeResult, ClaudeRunner } from './claude'
import type { DiffFile } from '../../shared/types'
import type { PipelineContext } from './types'
import { changedFiles } from './steps/collect-context'
import { contextRules } from './model-profile'

export const SAMPLE_DIFF = [
  '@@ -1,5 +1,6 @@',
  ' export function total(items) {',
  '-  return items.reduce((sum, item) => sum + item.price, 0)',
  '+  const sum = items.reduce((acc, item) => acc + item.price, 0)',
  '+  return Math.round(sum)',
  ' }',
  ' ',
  ' export const VERSION = 1',
  '',
].join('\n')

export function sampleFile(overrides: Partial<DiffFile> = {}): DiffFile {
  return {
    id: 'f1',
    path: 'src/cart.ts',
    previousPath: null,
    status: 'modified',
    diff: SAMPLE_DIFF,
    additions: 2,
    deletions: 1,
    isBinary: false,
    tooLarge: false,
    generated: false,
    aMode: '100644',
    bMode: '100644',
    ...overrides,
  }
}

export function sampleWorkspace(overrides: Partial<ReviewWorkspace> = {}): ReviewWorkspace {
  const files = overrides.files ?? [sampleFile()]
  return {
    contextDir: '/tmp/context',
    worktreeDir: '/tmp/repo',
    repoPath: '/code/repo',
    title: 'Round cart totals',
    headSha: 'head',
    diffRefs: { baseSha: 'base', headSha: 'head', startSha: 'start' },
    files,
    mergeRequest: {
      ref: { host: 'gitlab.example.com', project: 'team/app', iid: 7 },
      title: 'Round cart totals',
      description: 'Rounds the cart total.',
      state: 'opened',
      draft: false,
      webUrl: 'https://gitlab.example.com/team/app/-/merge_requests/7',
      author: { id: 1, username: 'dev', name: 'Dev', avatarUrl: null, webUrl: 'https://gitlab.example.com/dev' },
      sourceBranch: 'round',
      targetBranch: 'main',
      createdAt: '2026-11-01T10:00:00Z',
      updatedAt: '2026-11-01T10:00:00Z',
      diffRefs: { baseSha: 'base', headSha: 'head', startSha: 'start' },
      labels: [],
      reviewers: [],
    },
    discussions: [],
    ...overrides,
  }
}

export type FakeAnswer = (call: ClaudeCall) => Partial<ClaudeResult>

export function fakeClaude(answer: FakeAnswer): ClaudeRunner & { calls: ClaudeCall[] } {
  const calls: ClaudeCall[] = []
  return {
    calls,
    async run(call) {
      calls.push(call)
      return { output: null, error: null, tools: [], ...answer(call) }
    },
    stop() {},
  }
}

export function sampleContext(overrides: Partial<PipelineContext> = {}): PipelineContext {
  const workspace = overrides.workspace ?? sampleWorkspace()
  const rules = overrides.rules ?? contextRules('full')
  const context: PipelineContext = {
    host: {} as LocalHost,
    workspace,
    input: { repoPath: workspace.repoPath, model: 'opus', effort: '', post: false, mode: 'balanced', signature: null },
    requestedMode: 'balanced',
    claude: fakeClaude(() => ({})),
    model: 'opus',
    selfContained: false,
    contextProfile: 'full',
    rules,
    language: 'en-US',
    files: changedFiles({ workspace, rules }),
    previousDecisions: [],
    instructions: [],
    otherInstructionPaths: [],
    plan: null,
    findings: [],
    investigated: new Set(),
    dropped: [],
    heldBack: [],
    notes: [],
    review: null,
    ...overrides,
  }
  return context
}
