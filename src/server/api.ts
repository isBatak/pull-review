import type { Context } from 'hono'
import type { DiffRefs, MrListState, MrRef, NewDiffComment, ProjectRef } from '../shared/types'
import type { ChatSendInput } from '../shared/chat'
import type { ChatService } from './chat/service'
import type { GitlabClient } from './gitlab'
import type { LocalHost } from './local/host'
import { Hono } from 'hono'
import type { FindingStatus, ReviewKind } from '../shared/claude-review'
import type { FindingRating, ReplayInput } from '../shared/agentic-review'
import { isAgenticMode } from '../shared/agentic-review'
import { isReviewMode, readSignature, REVIEW_KINDS } from '../shared/claude-review'
import { ReviewError } from './chat/review'
import { ChatError } from './chat/service'
import { EditorError, editorStatus, openInEditor } from './local/editor'
import { createGitTools, expandHome, GitError } from './local/git'
import type { CommitPlanInput, PlannedCommit } from '../shared/commit-plan'
import { discardLocalChanges, readLocalChanges } from './local/changes'
import { commitLocalChanges, pushLocalCommits, readUnpushedCommit } from './local/commits'
import { applyPatch } from './local/patch'
import { inspectConflicts, pushSynced, syncWithTarget, undoSync } from './local/conflicts'
import { pushBranch, readBranchStatus, readDraftInput } from './local/new-mr'
import type { ConflictSide, HotfixInput, HotfixStepId } from '../shared/hotfix'
import { HOTFIX_SOURCE_BRANCH, nextHotfixVersion, parseReleaseTag, rcTagPrefix } from '../shared/hotfix'
import { createHotfixRunner } from './local/hotfix'
import type { SyncJob } from '../shared/conflicts'
import { syncStrategy } from '../shared/conflicts'
import { mrKey } from '../shared/mr-ref'
import { createLocalFixStore } from './local/fixes'
import { createWorkspaceOwners, ensureBelongs, readWorkspace } from './local/workspace-guard'
import { createMrWorkspaces } from './local/mr-workspaces'
import type { LocalChanges } from '../shared/local-changes'
import { readLocalFix } from '../shared/local-changes'
import { createRepoLinks } from './local/repo-link'
import { grepSymbol } from './local/symbols'
import { isSearchableSymbol } from '../shared/symbols'
import { createGitlabClient, GitlabError } from './gitlab'
import { createGitlabProjectClient } from './gitlab-project'
import { fileIconName, folderIconName, renderIcon } from './icons'
import type { TokenResolver } from './token-core'
import { tokenHelp } from './token-core'

export const API_HEADER = 'x-pull-review'


export interface ApiOptions {
  initialPath?: string
  localRepo?: () => Promise<LocalRepo | null>
  resolveToken: TokenResolver
  chat?: ChatService
  host?: LocalHost
}

export interface LocalRepo {
  host: string
  project: string
  path: string
}

type Env = { Variables: { client: GitlabClient, projectClient: ReturnType<typeof createGitlabProjectClient> } }

const LIST_STATES = new Set<MrListState>(['opened', 'merged', 'closed', 'all'])
const BRANCH_OWNER_TTL_MS = 5 * 60_000
const MAX_LIST_LIMIT = 500

function readProjectRef(c: Context): ProjectRef | null {
  const host = c.req.query('host')
  const project = c.req.query('project')
  if (!host || !project || !/^[a-z0-9.-]+(?::\d+)?$/i.test(host))
    return null
  return { host, project }
}

function readRef(c: Context): MrRef | null {
  const project = readProjectRef(c)
  const iid = Number(c.req.query('iid'))
  if (!project || !Number.isInteger(iid) || iid <= 0)
    return null
  return { ...project, iid }
}

const IMAGE_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
  svg: 'image/svg+xml',
}

function contentTypeFor(path: string, upstream: string | null) {
  const extension = path.slice(path.lastIndexOf('.') + 1).toLowerCase()
  return IMAGE_TYPES[extension] ?? upstream ?? 'application/octet-stream'
}

function readIds(value: string | undefined): number[] {
  return (value ?? '').split(',').map(Number).filter(id => Number.isInteger(id) && id > 0)
}

function errorResponse(c: Context, error: unknown) {
  if (error instanceof GitlabError || error instanceof ChatError || error instanceof ReviewError)
    return c.json({ error: error.message }, error.status as 400)
  if (error instanceof GitError || error instanceof EditorError)
    return c.json({ error: error.message }, 400)
  const message = error instanceof Error ? error.message : String(error)
  return c.json({ error: message }, 500)
}

export function createApi(options: ApiOptions) {
  const app = new Hono<Env>()

  const api = new Hono<Env>()

  api.use('*', async (c, next) => {
    if (c.req.header(API_HEADER) !== '1')
      return c.json({ error: 'Missing request header' }, 403)
    await next()
  })

  api.get('/config', async c => c.json({
    initialPath: options.initialPath ?? null,
    localRepo: await options.localRepo?.().catch(() => null) ?? null,
  }))

  api.get('/chat/status', async c => c.json({ available: Boolean(await options.chat?.available()) }))

  const host = options.host
  const gitTools = host ? createGitTools(host) : null
  const repoLinks = host && gitTools ? createRepoLinks(host, gitTools) : null
  const localFixes = host ? createLocalFixStore(host) : null
  const owners = host ? createWorkspaceOwners(host) : null
  const branchOwners = new Map<string, { at: number, found: { iid: number, title: string } | null }>()

  async function mergeRequestForBranch(projectClient: ReturnType<typeof createGitlabProjectClient>, ref: MrRef, branch: string) {
    const key = `${ref.host}/${ref.project}#${branch}`
    const cached = branchOwners.get(key)
    if (cached && Date.now() - cached.at < BRANCH_OWNER_TTL_MS)
      return cached.found
    const summary = await projectClient.mergeRequestForBranch(branch).catch(() => null)
    const found = summary ? { iid: summary.iid, title: summary.title } : null
    branchOwners.set(key, { at: Date.now(), found })
    return found
  }
  const mrWorkspaces = host && gitTools && repoLinks && owners ? createMrWorkspaces(host, gitTools, repoLinks, owners) : null
  const hotfixes = host && gitTools ? createHotfixRunner(host, gitTools) : null

  api.post('/local/inspect', async (c) => {
    if (!repoLinks)
      return c.json({ error: 'Local repositories are not available here.' }, 404)
    const input = await c.req.json<{ path: string, project: string }>()
    if (!input.path || !input.project)
      return c.json({ error: 'Expected path and project' }, 400)
    return c.json(await repoLinks.inspect(input.path, { project: input.project }))
  })

  api.post('/local/worktree', async (c) => {
    if (!repoLinks)
      return c.json({ error: 'Local repositories are not available here.' }, 404)
    const input = await c.req.json<{ sourcePath: string, targetPath: string, project: string }>()
    if (!input.sourcePath || !input.targetPath || !input.project)
      return c.json({ error: 'Expected sourcePath, targetPath and project' }, 400)
    return c.json(await repoLinks.createWorktree(input.sourcePath, input.targetPath, { project: input.project }))
  })

  api.get('/editor', async (c) => {
    if (!host)
      return c.json({ detected: null, installed: [] })
    return c.json(await editorStatus(host))
  })

  api.post('/editor/open', async (c) => {
    if (!host)
      return c.json({ error: 'Opening files in an editor is not available here.' }, 404)
    const input = await c.req.json<{ repoPath: string, path: string, line: number, column: number, editor: string }>()
    const segments = String(input.path ?? '').split('/')
    if (!input.repoPath || !input.path || segments.includes('..') || input.path.startsWith('/'))
      return c.json({ error: 'Expected a repository folder and a file path inside it.' }, 400)
    const workspace = expandHome(input.repoPath, host.homeDir)
    const editor = await openInEditor(host, {
      workspace,
      file: `${workspace}/${input.path}`,
      line: Math.max(1, Number(input.line) || 1),
      column: Math.max(1, Number(input.column) || 1),
      editor: String(input.editor || 'auto'),
    })
    return c.json({ editor })
  })

  api.use('/mr/*', async (c, next) => {
    const ref = readRef(c)
    if (!ref)
      return c.json({ error: 'Expected host, project and iid query parameters' }, 400)
    const token = await options.resolveToken(ref.host)
    if (!token)
      return c.json({ error: tokenHelp(ref.host), code: 'missing-token' }, 401)
    c.set('client', createGitlabClient(ref, token.token))
    c.set('projectClient', createGitlabProjectClient(ref, token.token))
    await next()
  })

  api.use('/project/*', async (c, next) => {
    const ref = readProjectRef(c)
    if (!ref)
      return c.json({ error: 'Expected host and project query parameters' }, 400)
    const token = await options.resolveToken(ref.host)
    if (!token)
      return c.json({ error: tokenHelp(ref.host), code: 'missing-token' }, 401)
    c.set('projectClient', createGitlabProjectClient(ref, token.token))
    await next()
  })

  api.get('/project/info', async c => c.json(await c.var.projectClient.project()))

  api.get('/project/avatar', async (c) => {
    const upstream = await c.var.projectClient.avatar()
    if (!upstream)
      return c.json({ error: 'Not found' }, 404)
    const upstreamType = upstream.headers.get('content-type')
    return new Response(upstream.body, {
      headers: {
        'Content-Type': upstreamType?.startsWith('image/') ? upstreamType : 'image/png',
        'Cache-Control': 'private, max-age=86400',
      },
    })
  })

  api.get('/project/viewer', async c => c.json(await c.var.projectClient.viewer()))

  api.get('/project/members', async c => c.json(await c.var.projectClient.members()))

  api.get('/project/tags', async (c) => {
    const page = Math.max(1, Number(c.req.query('page')) || 1)
    const perPage = Math.min(100, Math.max(1, Number(c.req.query('perPage')) || 30))
    return c.json(await c.var.projectClient.tags(page, perPage, c.req.query('search')?.trim() || undefined))
  })

  api.get('/project/hotfix/version', async (c) => {
    const tag = parseReleaseTag(c.req.query('tag') ?? '')
    if (!tag)
      return c.json({ error: 'Expected a release tag, such as stable-app-0.193.0' }, 400)
    const existing = await c.var.projectClient.tagNames(`^${rcTagPrefix(tag)}`)
    return c.json({ version: nextHotfixVersion(tag, existing) })
  })

  api.get('/project/hotfix/commits', async (c) => {
    const page = Math.max(1, Number(c.req.query('page')) || 1)
    return c.json(await c.var.projectClient.branchCommits(HOTFIX_SOURCE_BRANCH, page, 40))
  })

  api.get('/project/hotfix/active', async (c) => {
    const repoPath = c.req.query('repoPath')
    if (!hotfixes || !repoPath)
      return c.json({ progress: null })
    return c.json({ progress: await hotfixes.active(readProjectRef(c)!, repoPath) })
  })

  api.post('/project/hotfix/plan', async (c) => {
    if (!hotfixes)
      return c.json({ error: 'Local repositories are not available here.' }, 404)
    const { repoPath, input } = await c.req.json<{ repoPath?: string, input?: HotfixInput }>()
    if (!repoPath || !input)
      return c.json({ error: 'Expected repoPath and input' }, 400)
    return c.json(await hotfixes.plan(readProjectRef(c)!, repoPath, input))
  })

  api.post('/project/hotfix/run', async (c) => {
    if (!hotfixes)
      return c.json({ error: 'Local repositories are not available here.' }, 404)
    const { repoPath, input, stepId } = await c.req.json<{ repoPath?: string, input?: HotfixInput, stepId?: HotfixStepId }>()
    if (!repoPath || !input || !stepId)
      return c.json({ error: 'Expected repoPath, input and stepId' }, 400)
    return c.json(await hotfixes.run(readProjectRef(c)!, repoPath, input, stepId))
  })

  api.get('/project/hotfix/conflicts', async (c) => {
    const repoPath = c.req.query('repoPath')
    if (!hotfixes || !repoPath)
      return c.json({ error: 'Expected repoPath' }, 400)
    return c.json(await hotfixes.conflicts(readProjectRef(c)!, repoPath))
  })

  api.post('/project/hotfix/resolve', async (c) => {
    const { repoPath, path, side } = await c.req.json<{ repoPath?: string, path?: string, side?: ConflictSide }>()
    if (!hotfixes || !repoPath || !path || !side || !['tag', 'commit', 'edited'].includes(side))
      return c.json({ error: 'Expected repoPath, path and side' }, 400)
    await hotfixes.resolve(readProjectRef(c)!, repoPath, path, side)
    return c.json({ ok: true })
  })

  api.post('/project/hotfix/continue', async (c) => {
    const { repoPath } = await c.req.json<{ repoPath?: string }>()
    if (!hotfixes || !repoPath)
      return c.json({ error: 'Expected repoPath' }, 400)
    return c.json(await hotfixes.continuePick(readProjectRef(c)!, repoPath))
  })

  api.post('/project/hotfix/abort', async (c) => {
    const { repoPath } = await c.req.json<{ repoPath?: string }>()
    if (!hotfixes || !repoPath)
      return c.json({ error: 'Expected repoPath' }, 400)
    return c.json(await hotfixes.abort(readProjectRef(c)!, repoPath))
  })

  api.get('/project/merge-requests', async (c) => {
    const state = c.req.query('state') as MrListState
    if (!LIST_STATES.has(state))
      return c.json({ error: 'Unknown state' }, 400)
    const limit = Math.min(MAX_LIST_LIMIT, Math.max(1, Number(c.req.query('limit')) || 20))
    return c.json(await c.var.projectClient.mergeRequests({
      state,
      limit,
      authorIds: readIds(c.req.query('authorIds')),
      reviewerId: readIds(c.req.query('reviewerId'))[0],
      search: c.req.query('search')?.trim() || undefined,
    }))
  })

  api.get('/project/approvals', async c => c.json(await c.var.projectClient.openApprovals()))

  api.get('/project/new-mr', async (c) => {
    const repoPath = c.req.query('repoPath') ?? ''
    if (!gitTools || !repoPath)
      return c.json({ status: null })
    const projectRef = readProjectRef(c)!
    const { defaultBranch } = await c.var.projectClient.project()
    const status = await readBranchStatus(gitTools, projectRef, repoPath, defaultBranch)
    if (!status)
      return c.json({ status: null })
    const [open, heads] = await Promise.all([
      c.var.projectClient.openMergeRequestForBranch(status.branch),
      c.var.projectClient.mergeRequestHeadsForBranch(status.branch),
    ])
    return c.json({ status: open === null && !heads.includes(status.head) ? status : null })
  })

  api.post('/project/new-mr/draft', async (c) => {
    const chat = options.chat
    if (!gitTools || !chat || !await chat.available())
      return c.json({ error: 'Claude Code is not installed.' }, 404)
    const { repoPath, target, model, effort } = await c.req.json<{ repoPath?: string, target?: string, model?: string, effort?: string }>()
    if (!repoPath || !target)
      return c.json({ error: 'Expected repoPath and target' }, 400)
    const [input, recentTitles] = await Promise.all([
      readDraftInput(gitTools, readProjectRef(c)!, repoPath, target),
      c.var.projectClient.recentTitles().catch(() => []),
    ])
    return c.json(await chat.draftMergeRequest({ ...input, recentTitles, model: String(model ?? ''), effort: String(effort ?? '') }))
  })

  api.post('/project/new-mr', async (c) => {
    if (!gitTools)
      return c.json({ error: 'Local repositories are not available here.' }, 404)
    const input = await c.req.json<{ repoPath?: string, branch?: string, target?: string, title?: string, description?: string }>()
    if (!input.repoPath || !input.branch || !input.target || !input.title?.trim())
      return c.json({ error: 'Expected repoPath, branch, target and title' }, 400)
    const projectRef = readProjectRef(c)!
    const existing = await c.var.projectClient.openMergeRequestForBranch(input.branch)
    if (existing !== null)
      return c.json({ ...projectRef, iid: existing })
    await pushBranch(gitTools, projectRef, input.repoPath, input.branch)
    const iid = await c.var.projectClient.createMergeRequest({ source: input.branch, target: input.target, title: input.title.trim(), description: input.description ?? '' })
    return c.json({ ...projectRef, iid })
  })

  api.get('/project/counts', async c => c.json(await c.var.projectClient.counts(readIds(c.req.query('authorIds')))))

  api.get('/mr', async (c) => {
    const client = c.var.client
    const [mergeRequest, files, viewer] = await Promise.all([client.mergeRequest(), client.diffs(), client.viewer()])
    return c.json({ mergeRequest, files, viewer })
  })

  api.get('/mr/discussions', async c => c.json(await c.var.client.discussions()))

  api.get('/mr/approvals', async c => c.json(await c.var.client.approvals()))

  api.post('/mr/approve', async (c) => {
    await c.var.client.approve()
    return c.json({ ok: true })
  })

  api.post('/mr/unapprove', async (c) => {
    await c.var.client.unapprove()
    return c.json({ ok: true })
  })

  api.get('/mr/merge-status', async c => c.json(await c.var.client.mergeStatus()))

  api.post('/mr/merge', async (c) => {
    const body = await c.req.json<{ sha?: unknown, autoMerge?: unknown }>()
    if (typeof body.sha !== 'string' || !body.sha)
      return c.json({ error: 'Expected the head commit to merge' }, 400)
    await c.var.client.merge(body.sha, body.autoMerge === true)
    return c.json(await c.var.client.mergeStatus())
  })

  api.post('/mr/merge/cancel', async (c) => {
    await c.var.client.cancelAutoMerge()
    return c.json(await c.var.client.mergeStatus())
  })

  api.post('/mr/discussions', async (c) => {
    const input = await c.req.json<{ body: string, diffRefs: DiffRefs, comment?: NewDiffComment }>()
    if (!input.body?.trim())
      return c.json({ error: 'Comment is empty' }, 400)
    return c.json(await c.var.client.createDiscussion(input.body, input.diffRefs, input.comment))
  })

  api.post('/mr/discussions/:id/notes', async (c) => {
    const { body } = await c.req.json<{ body: string }>()
    if (!body?.trim())
      return c.json({ error: 'Reply is empty' }, 400)
    return c.json(await c.var.client.reply(c.req.param('id'), body))
  })

  api.put('/mr/discussions/:id/resolve', async (c) => {
    const { resolved } = await c.req.json<{ resolved: boolean }>()
    return c.json(await c.var.client.resolve(c.req.param('id'), resolved))
  })

  api.put('/mr/discussions/:id/notes/:noteId', async (c) => {
    const { body } = await c.req.json<{ body: string }>()
    return c.json(await c.var.client.editNote(c.req.param('id'), Number(c.req.param('noteId')), body))
  })

  api.delete('/mr/discussions/:id/notes/:noteId', async (c) => {
    await c.var.client.deleteNote(c.req.param('id'), Number(c.req.param('noteId')))
    return c.json({ ok: true })
  })

  api.get('/mr/blob', async (c) => {
    const path = c.req.query('path')
    const sha = c.req.query('sha')
    if (!path || !sha || !/^[0-9a-f]{7,64}$/i.test(sha))
      return c.json({ error: 'Expected path and sha' }, 400)
    const upstream = await c.var.client.blob(path, sha)
    if (!upstream)
      return c.json({ error: 'Not found' }, 404)
    return new Response(upstream.body, {
      headers: {
        'Content-Type': contentTypeFor(path, upstream.headers.get('content-type')),
        'Cache-Control': 'private, max-age=86400, immutable',
      },
    })
  })

  api.get('/mr/bundle', async (c) => {
    const jobName = c.req.query('job')?.trim()
    const baseBranch = c.req.query('base')?.trim()
    if (!jobName || !baseBranch)
      return c.json({ error: 'Expected job and base query parameters' }, 400)
    return c.json(await c.var.client.bundleArtifacts({
      jobName,
      baseBranch,
      analysisPath: c.req.query('analysis') ?? '',
      modulesPath: c.req.query('modules') ?? '',
    }))
  })

  api.post('/mr/file-contents', async (c) => {
    const input = await c.req.json<{ diffRefs: DiffRefs, oldPath: string | null, newPath: string | null }>()
    return c.json(await c.var.client.fileContents(input.diffRefs, input.oldPath, input.newPath))
  })

  api.use('/mr/chat/*', async (c, next) => {
    if (!options.chat || !await options.chat.available())
      return c.json({ error: 'Claude Code is not installed.' }, 404)
    await next()
  })

  function chatService() {
    return options.chat!
  }

  function loadSnapshot(client: GitlabClient) {
    return async () => {
      const [mergeRequest, files, discussions] = await Promise.all([client.mergeRequest(), client.diffs(), client.discussions()])
      return { mergeRequest, files, discussions }
    }
  }

  function readSendInput(input: Partial<ChatSendInput>): ChatSendInput {
    return {
      text: String(input.text ?? ''),
      contexts: Array.isArray(input.contexts) ? input.contexts : [],
      repoPath: input.repoPath ?? null,
      model: String(input.model ?? ''),
      effort: String(input.effort ?? ''),
      mergeStatus: input.mergeStatus === true,
    }
  }

  function chatRef(c: Context) {
    return readRef(c)!
  }

  api.post('/mr/local/checkout', async (c) => {
    if (!repoLinks)
      return c.json({ error: 'Local repositories are not available here.' }, 404)
    const { repoPath } = await c.req.json<{ repoPath: string }>()
    if (!repoPath)
      return c.json({ error: 'Expected repoPath' }, 400)
    const mergeRequest = await c.var.client.mergeRequest()
    const result = await repoLinks.checkout(repoPath, readRef(c)!, mergeRequest.sourceBranch, mergeRequest.diffRefs.headSha)
    if (result.status === 'ready' || result.status === 'detached')
      await owners?.remember(result.path, { ref: readRef(c)!, branch: mergeRequest.sourceBranch, sha: mergeRequest.diffRefs.headSha }).catch(() => null)
    return c.json(result)
  })

  api.get('/mr/local/workspace', async (c) => {
    return c.json({ path: mrWorkspaces ? await mrWorkspaces.get(readRef(c)!) : null })
  })

  api.post('/mr/local/workspace', async (c) => {
    if (!mrWorkspaces)
      return c.json({ error: 'Local repositories are not available here.' }, 404)
    const { repoPath, move } = await c.req.json<{ repoPath?: string, move?: boolean }>()
    if (!repoPath)
      return c.json({ error: 'Expected repoPath' }, 400)
    const mr = await mergeRequestBranch(c.var.client)
    return c.json(await mrWorkspaces.create(readRef(c)!, repoPath, mr, move === true))
  })

  api.get('/mr/local/changes', async (c) => {
    if (!gitTools)
      return c.json({ error: 'Local repositories are not available here.' }, 404)
    const repoPath = c.req.query('repoPath') ?? ''
    if (!repoPath)
      return c.json({ error: 'Expected repoPath' }, 400)
    const headSha = c.req.query('headSha') ?? ''
    const branch = c.req.query('branch') ?? ''
    if (!branch)
      return c.json(await readLocalChanges(gitTools, readRef(c)!, repoPath, headSha))
    const repo = await gitTools.openRepository(repoPath, readRef(c)!)
    const workspace = await readWorkspace(gitTools, repo.path, { branch, headSha }, owners)
    if (!workspace.belongs && workspace.branch) {
      const found = await mergeRequestForBranch(c.var.projectClient, readRef(c)!, workspace.branch)
      if (found && (!workspace.owner || workspace.owner.iid === found.iid)) {
        workspace.owner = { host: readRef(c)!.host, project: readRef(c)!.project, iid: found.iid }
        workspace.ownerTitle = found.title
      }
    }
    if (!workspace.belongs)
      return c.json({ path: repo.path, files: [], unpushed: [], truncated: false, changedSinceHead: null, workspace } satisfies LocalChanges)
    return c.json({ ...await readLocalChanges(gitTools, readRef(c)!, repo.path, headSha), workspace })
  })

  api.post('/mr/local/discard', async (c) => {
    if (!host || !gitTools)
      return c.json({ error: 'Local repositories are not available here.' }, 404)
    const { repoPath, paths } = await c.req.json<{ repoPath: string, paths: string[] | null }>()
    if (!repoPath || (paths !== null && (!Array.isArray(paths) || paths.some(path => typeof path !== 'string'))))
      return c.json({ error: 'Expected repoPath and paths' }, 400)
    await ensureBelongs(gitTools, readRef(c)!, repoPath, await mergeRequestBranch(c.var.client))
    return c.json(await discardLocalChanges(host, gitTools, readRef(c)!, repoPath, paths))
  })

  async function mergeRequestBranch(client: GitlabClient) {
    const mergeRequest = await client.mergeRequest()
    return { title: mergeRequest.title, branch: mergeRequest.sourceBranch, headSha: mergeRequest.diffRefs.headSha }
  }

  api.post('/mr/local/commit-plan', async (c) => {
    if (!options.chat || !await options.chat.available())
      return c.json({ error: 'Claude Code is not installed.' }, 404)
    const input = await c.req.json<Partial<CommitPlanInput>>()
    if (!input.repoPath)
      return c.json({ error: 'Expected repoPath' }, 400)
    const mr = await mergeRequestBranch(c.var.client)
    await ensureBelongs(gitTools!, readRef(c)!, input.repoPath, mr)
    return c.json(await options.chat.planCommits(readRef(c)!, { repoPath: input.repoPath, model: String(input.model ?? ''), effort: String(input.effort ?? ''), title: mr.title, branch: mr.branch }))
  })

  api.post('/mr/local/commit', async (c) => {
    if (!gitTools)
      return c.json({ error: 'Local repositories are not available here.' }, 404)
    const input = await c.req.json<{ repoPath: string, commits: PlannedCommit[], push: boolean, skipHooks: boolean }>()
    const commitsValid = Array.isArray(input.commits) && input.commits.every(commit => typeof commit?.message === 'string' && Array.isArray(commit.files) && commit.files.every(file => typeof file === 'string'))
    if (!input.repoPath || !commitsValid)
      return c.json({ error: 'Expected repoPath and commits' }, 400)
    const mr = await mergeRequestBranch(c.var.client)
    await ensureBelongs(gitTools, readRef(c)!, input.repoPath, mr)
    return c.json(await commitLocalChanges(host!, gitTools, readRef(c)!, input.repoPath, mr, {
      commits: input.commits,
      push: input.push === true,
      skipHooks: input.skipHooks === true,
    }))
  })

  api.get('/mr/local/commit', async (c) => {
    if (!gitTools)
      return c.json({ error: 'Local repositories are not available here.' }, 404)
    const repoPath = c.req.query('repoPath') ?? ''
    const headSha = c.req.query('headSha') ?? ''
    const sha = c.req.query('sha') ?? ''
    if (!repoPath || !/^[0-9a-f]{7,64}$/i.test(headSha) || !/^[0-9a-f]{40,64}$/i.test(sha))
      return c.json({ error: 'Expected repoPath, headSha and sha' }, 400)
    return c.json(await readUnpushedCommit(gitTools, readRef(c)!, repoPath, headSha, sha))
  })

  api.post('/mr/local/push', async (c) => {
    if (!gitTools)
      return c.json({ error: 'Local repositories are not available here.' }, 404)
    const { repoPath } = await c.req.json<{ repoPath: string }>()
    if (!repoPath)
      return c.json({ error: 'Expected repoPath' }, 400)
    const mr = await mergeRequestBranch(c.var.client)
    await ensureBelongs(gitTools, readRef(c)!, repoPath, mr)
    return c.json(await pushLocalCommits(gitTools, readRef(c)!, repoPath, mr))
  })

  const syncJobs = new Map<string, SyncJob & { repoPath: string }>()
  const RUNNING_SYNC = new Set<SyncJob['phase']>(['apply', 'resolve', 'push'])

  function publicJob(job: (SyncJob & { repoPath: string }) | undefined): SyncJob | null {
    if (!job)
      return null
    const { repoPath: _, ...rest } = job
    return rest
  }

  api.post('/mr/rebase', async (c) => {
    await c.var.client.rebase()
    return c.json(await c.var.client.mergeStatus())
  })

  api.get('/mr/local/conflicts', async (c) => {
    if (!gitTools)
      return c.json({ error: 'Local repositories are not available here.' }, 404)
    const repoPath = c.req.query('repoPath') ?? ''
    if (!repoPath)
      return c.json({ error: 'Expected repoPath' }, 400)
    const mr = await mergeRequestBranch(c.var.client)
    await ensureBelongs(gitTools, readRef(c)!, repoPath, mr)
    const status = await c.var.client.mergeStatus()
    return c.json(await inspectConflicts(gitTools, readRef(c)!, repoPath, mr, status.targetBranch, syncStrategy(status.mergeMethod)))
  })

  api.get('/mr/local/sync', c => c.json({ job: publicJob(syncJobs.get(mrKey(readRef(c)!))) }))

  api.post('/mr/local/sync', async (c) => {
    const chat = options.chat
    if (!host || !gitTools || !chat || !await chat.available())
      return c.json({ error: 'Fixing conflicts needs a local repository and Claude Code.' }, 404)
    const { repoPath, model, effort } = await c.req.json<{ repoPath?: string, model?: string, effort?: string }>()
    if (!repoPath)
      return c.json({ error: 'Expected repoPath' }, 400)
    const ref = readRef(c)!
    const existing = syncJobs.get(mrKey(ref))
    if (existing && (RUNNING_SYNC.has(existing.phase) || existing.phase === 'review'))
      return c.json({ error: 'A fix for this merge request is already in progress. Push or undo it first.' }, 409)
    const mr = await mergeRequestBranch(c.var.client)
    await ensureBelongs(gitTools, ref, repoPath, mr)
    const status = await c.var.client.mergeStatus()
    const strategy = syncStrategy(status.mergeMethod)
    const target = status.targetBranch
    const job: SyncJob & { repoPath: string } = { strategy, target, phase: 'apply', progress: null, oldHead: mr.headSha, newHead: null, files: [], error: null, repoPath }
    syncJobs.set(mrKey(ref), job)
    void syncWithTarget(host, gitTools, ref, repoPath, {
      mr,
      target,
      strategy,
      onProgress: (progress) => {
        job.phase = progress.phase
        job.progress = progress.text
      },
      resolve: ({ files, commitSubject }) => chat.resolveConflicts({ title: mr.title, target, strategy, commitSubject, files, model: String(model ?? ''), effort: String(effort ?? '') }),
    }).then(
      result => Object.assign(job, { phase: 'review', progress: null, newHead: result.newHead, files: result.files }),
      error => Object.assign(job, { phase: 'failed', progress: null, error: error instanceof Error ? error.message : String(error) }),
    )
    return c.json({ job: publicJob(job) })
  })

  api.post('/mr/local/sync/push', async (c) => {
    const job = syncJobs.get(mrKey(readRef(c)!))
    if (!gitTools || !job || job.phase !== 'review' || !job.newHead)
      return c.json({ error: 'There is no fix waiting to be pushed.' }, 409)
    const mr = await mergeRequestBranch(c.var.client)
    job.phase = 'push'
    try {
      await pushSynced(gitTools, readRef(c)!, job.repoPath, mr, { strategy: job.strategy, oldHead: job.oldHead, newHead: job.newHead })
      job.phase = 'pushed'
    }
    catch (error) {
      job.phase = 'review'
      throw error
    }
    return c.json({ job: publicJob(job) })
  })

  api.post('/mr/local/sync/undo', async (c) => {
    const key = mrKey(readRef(c)!)
    const job = syncJobs.get(key)
    if (!gitTools || !job || job.phase !== 'review' || !job.newHead)
      return c.json({ error: 'There is no fix to undo.' }, 409)
    await undoSync(gitTools, readRef(c)!, job.repoPath, { oldHead: job.oldHead, newHead: job.newHead })
    syncJobs.delete(key)
    return c.json({ job: null })
  })

  api.post('/mr/local/sync/dismiss', async (c) => {
    const key = mrKey(readRef(c)!)
    const job = syncJobs.get(key)
    if (job && (RUNNING_SYNC.has(job.phase) || job.phase === 'review'))
      return c.json({ error: 'Push or undo the fix first.' }, 409)
    syncJobs.delete(key)
    return c.json({ job: null })
  })

  api.post('/mr/local/apply-patch', async (c) => {
    if (!host || !gitTools)
      return c.json({ error: 'Local repositories are not available here.' }, 404)
    const { repoPath, patch } = await c.req.json<{ repoPath: string, patch: string }>()
    if (!repoPath || !patch?.trim())
      return c.json({ error: 'Expected repoPath and patch' }, 400)
    await ensureBelongs(gitTools, readRef(c)!, repoPath, await mergeRequestBranch(c.var.client))
    return c.json(await applyPatch(host, gitTools, readRef(c)!, repoPath, patch))
  })

  api.get('/mr/local/fixes', async (c) => {
    if (!localFixes)
      return c.json([])
    return c.json(await localFixes.list(readRef(c)!))
  })

  api.post('/mr/local/fixes', async (c) => {
    if (!localFixes)
      return c.json({ error: 'Local repositories are not available here.' }, 404)
    const { fixes } = await c.req.json<{ fixes: unknown[] }>()
    const valid = Array.isArray(fixes) ? fixes.flatMap(fix => readLocalFix(fix) ?? []) : []
    if (!valid.length)
      return c.json({ error: 'Expected at least one fix with a thread or a finding' }, 400)
    return c.json(await localFixes.add(readRef(c)!, valid))
  })

  api.post('/mr/local/fixes/remove', async (c) => {
    if (!localFixes)
      return c.json({ error: 'Local repositories are not available here.' }, 404)
    const { discussionId, findingId } = await c.req.json<{ discussionId?: unknown, findingId?: unknown }>()
    if (typeof discussionId !== 'string' && typeof findingId !== 'string')
      return c.json({ error: 'Expected discussionId or findingId' }, 400)
    return c.json(await localFixes.remove(readRef(c)!, {
      discussionId: typeof discussionId === 'string' ? discussionId : undefined,
      findingId: typeof findingId === 'string' ? findingId : undefined,
    }))
  })

  api.get('/mr/symbols', async (c) => {
    if (!gitTools)
      return c.json({ error: 'Searching a local repository is not available here.' }, 404)
    const name = c.req.query('name') ?? ''
    const sha = c.req.query('sha') ?? ''
    const repoPath = c.req.query('repoPath') ?? ''
    if (!isSearchableSymbol(name) || !/^[0-9a-f]{7,64}$/i.test(sha) || !repoPath)
      return c.json({ error: 'Expected name, sha and repoPath query parameters' }, 400)
    return c.json(await grepSymbol(gitTools, { ref: readRef(c)!, repoPath, sha, name }))
  })

  api.get('/mr/chat/state', async (c) => {
    const since = Number(c.req.query('since')) || 0
    const wait = Number(c.req.query('wait')) || 0
    return c.json(await chatService().state(chatRef(c), since, wait))
  })

  api.post('/mr/chat/prepare', async (c) => {
    const { repoPath } = await c.req.json<{ repoPath: string | null }>()
    return c.json(await chatService().prepare(chatRef(c), loadSnapshot(c.var.client), repoPath))
  })

  api.post('/mr/chat/messages', async (c) => {
    const input = await c.req.json<ChatSendInput>()
    return c.json(await chatService().send(chatRef(c), loadSnapshot(c.var.client), readSendInput(input)))
  })

  api.post('/mr/chat/preview', async (c) => {
    const input = await c.req.json<ChatSendInput>()
    return c.json(await chatService().preview(chatRef(c), loadSnapshot(c.var.client), readSendInput(input)))
  })

  api.get('/mr/chat/sent', async c => c.json(await chatService().sentPrompt(chatRef(c), c.req.query('messageId') ?? '')))

  api.post('/mr/chat/stop', async c => c.json(await chatService().stop(chatRef(c))))

  api.post('/mr/chat/reset', async c => c.json(await chatService().reset(chatRef(c))))

  const REVIEW_PATHS: Record<ReviewKind, string> = { single: '/mr/review', agentic: '/mr/agentic-review' }

  for (const kind of REVIEW_KINDS) {
    const base = REVIEW_PATHS[kind]

    api.use(`${base}/*`, async (c, next) => {
      if (!options.chat || !await options.chat.available())
        return c.json({ error: 'Claude Code is not installed.' }, 404)
      await next()
    })

    api.get(`${base}/state`, async (c) => {
      const since = Number(c.req.query('since')) || 0
      const wait = Number(c.req.query('wait')) || 0
      return c.json(await chatService().reviewState(kind, chatRef(c), since, wait))
    })

    api.post(`${base}/run`, async (c) => {
      const input = await c.req.json<{ repoPath?: string | null, model?: string, effort?: string, post?: boolean, mode?: string, signature?: string | null }>()
      const client = c.var.client
      const mode = kind === 'agentic'
        ? (isAgenticMode(input.mode) ? input.mode : 'balanced')
        : (isReviewMode(input.mode) ? input.mode : 'focused')
      return c.json(await chatService().runReview(kind, chatRef(c), loadSnapshot(client), {
        repoPath: input.repoPath ?? null,
        model: String(input.model ?? ''),
        effort: String(input.effort ?? ''),
        post: input.post === true,
        mode,
        signature: readSignature(input.signature),
      }, async (body, diffRefs, comment) => {
        await client.createDiscussion(body, diffRefs, comment)
      }))
    })

    api.post(`${base}/stop`, async c => c.json(await chatService().stopReview(kind, chatRef(c))))

    api.post(`${base}/findings`, async (c) => {
      const { ids, status } = await c.req.json<{ ids: string[], status: FindingStatus }>()
      if (!Array.isArray(ids) || ids.some(id => typeof id !== 'string'))
        return c.json({ error: 'Expected ids and status' }, 400)
      return c.json(await chatService().setFindingStatus(kind, chatRef(c), ids, status))
    })

    api.post(`${base}/findings/draft`, async (c) => {
      const { id, draft } = await c.req.json<{ id: string, draft: string | null }>()
      if (typeof id !== 'string' || (draft !== null && typeof draft !== 'string'))
        return c.json({ error: 'Expected id and draft' }, 400)
      return c.json(await chatService().setFindingDraft(kind, chatRef(c), id, draft))
    })

    api.post(`${base}/findings/rating`, async (c) => {
      const { ids, rating } = await c.req.json<{ ids: string[], rating: FindingRating | null }>()
      if (!Array.isArray(ids) || ids.some(id => typeof id !== 'string'))
        return c.json({ error: 'Expected ids and rating' }, 400)
      return c.json(await chatService().setFindingRating(kind, chatRef(c), ids, rating))
    })

    api.get(`${base}/runs`, async c => c.json(await chatService().reviewRuns(kind, chatRef(c))))

    api.get(`${base}/stats`, async c => c.json(await chatService().reviewStats(kind, chatRef(c))))

    api.get(`${base}/runs/:runId`, async (c) => {
      const record = await chatService().reviewRun(kind, chatRef(c), c.req.param('runId'))
      return record ? c.json(record) : c.json({ error: 'This run is not saved any more.' }, 404)
    })

    api.get(`${base}/runs/:runId/agent`, async (c) => {
      const trace = await chatService().agentTrace(kind, chatRef(c), c.req.param('runId'), c.req.query('label') ?? '')
      return trace ? c.json(trace) : c.json({ error: 'This agent has no saved prompt.' }, 404)
    })
  }

  api.post('/mr/agentic-review/runs/:runId/replay', async (c) => {
    const input = await c.req.json<Partial<ReplayInput>>()
    if (typeof input.label !== 'string' || typeof input.system !== 'string' || typeof input.prompt !== 'string' || typeof input.maxSteps !== 'number')
      return c.json({ error: 'Expected label, system, prompt and maxSteps' }, 400)
    return c.json(await chatService().replayAgent(chatRef(c), c.req.param('runId'), { label: input.label, system: input.system, prompt: input.prompt, maxSteps: input.maxSteps }))
  })

  api.get('/mr/agentic-review/runs/:runId/replays/:replayId', async (c) => {
    const replay = await chatService().replayState(chatRef(c), c.req.param('runId'), c.req.param('replayId'))
    return replay ? c.json(replay) : c.json({ error: 'This replay is not saved.' }, 404)
  })

  api.onError((error, c) => errorResponse(c, error))
  app.route('/api', api)

  app.get('/icons/:kind/:name', (c) => {
    const kind = c.req.param('kind')
    const name = c.req.param('name')
    const theme = c.req.query('theme') === 'light' ? 'light' : 'dark'
    if (kind !== 'file' && kind !== 'folder')
      return c.notFound()
    const svg = renderIcon(kind === 'file' ? fileIconName(name, theme) : folderIconName(name, c.req.query('open') === '1', theme))
    if (!svg)
      return c.notFound()
    return c.body(svg, 200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=604800' })
  })

  return app
}
