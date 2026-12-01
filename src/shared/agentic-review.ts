import type { ThinkingItem } from './thinking-steps'

export const AGENTIC_MODES = ['auto', 'fast', 'balanced', 'heavy'] as const

export type AgenticMode = typeof AGENTIC_MODES[number]

export type ResolvedAgenticMode = Exclude<AgenticMode, 'auto'>

export function formatCost(costUsd: number) {
  return costUsd < 0.01 ? `$${costUsd.toFixed(4)}` : `$${costUsd.toFixed(2)}`
}

export function formatTokens(count: number) {
  if (count >= 1_000_000)
    return `${(count / 1_000_000).toFixed(1)}M`
  if (count >= 1000)
    return `${(count / 1000).toFixed(count >= 10_000 ? 0 : 1)}K`
  return String(count)
}

export const AGENTIC_MODE_INFO: Record<AgenticMode, { label: string, description: string }> = {
  auto: {
    label: 'Auto',
    description: 'A quick **risk check** reads the merge request first. **Risky** changes get **Heavy**, the rest get **Balanced**.',
  },
  fast: {
    label: 'Fast',
    description: 'One reviewer with a **short look** at the code, **4 steps**. No extra passes. **Cheapest**, for small changes.',
  },
  balanced: {
    label: 'Balanced',
    description: 'One reviewer that **traces callers** and checks **bugs, security and speed**. More steps for **bigger** merge requests, plus a **second look** for missed bugs.',
  },
  heavy: {
    label: 'Heavy',
    description: 'Balanced, plus **nine narrow passes** that each hunt **one kind of bug**, like tests that test nothing or files that disagree. **Slowest** and **most thorough**.',
  },
}

const SMALL_MR = { files: 5, lines: 200 }
const MEDIUM_MR = { files: 40, lines: 2000 }

export interface MergeRequestSize {
  files: number
  lines: number
}

export function mergeRequestSize(files: readonly { additions: number, deletions: number, generated: boolean, isBinary: boolean }[]): MergeRequestSize {
  const reviewed = files.filter(file => !file.generated && !file.isBinary)
  return { files: reviewed.length, lines: reviewed.reduce((sum, file) => sum + file.additions + file.deletions, 0) }
}

export function suggestedAgenticMode(size: MergeRequestSize): { mode: ResolvedAgenticMode, reason: string } {
  if (size.files <= SMALL_MR.files && size.lines <= SMALL_MR.lines)
    return { mode: 'fast', reason: 'A small change. A short look is enough.' }
  if (size.files <= MEDIUM_MR.files && size.lines <= MEDIUM_MR.lines)
    return { mode: 'balanced', reason: 'A normal size. One reviewer can trace the changes.' }
  return { mode: 'heavy', reason: 'A big change. One reviewer runs out of steps, so the nine narrow passes cover more of it.' }
}

export function isAgenticMode(value: unknown): value is AgenticMode {
  return AGENTIC_MODES.includes(value as AgenticMode)
}

export type StageStatus = 'waiting' | 'running' | 'done' | 'failed' | 'skipped'

export interface ReviewStage {
  id: string
  label: string
  description?: string
  status: StageStatus
  detail: string | null
  done: number
  total: number
  items: ThinkingItem[]
}

export function stageProgress(stage: Pick<ReviewStage, 'done' | 'total'>) {
  return stage.total > 1 ? ` (${Math.min(stage.done, stage.total)} of ${stage.total})` : ''
}

export type AgentStatus = 'running' | 'answering' | 'done' | 'failed' | 'stopped'

export interface ReviewAgent {
  id: string
  stage: string
  title: string
  status: AgentStatus
  startedAt: string
  finishedAt: string | null
  steps: number
  maxSteps: number
  lastAction: string | null
  error: string | null
  usage?: AgentUsage
  costUsd?: number
  turns?: number
  hitLimit?: boolean
  answer?: string | null
}

export type LogTone = 'info' | 'success' | 'danger'

export interface ReviewLogEntry {
  at: string
  source: string
  text: string
  tone: LogTone
}

export const MAX_LOG_ENTRIES = 300

export interface AgentUsage {
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
}

export const EMPTY_USAGE: AgentUsage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }

export function addUsage(a: AgentUsage, b: AgentUsage): AgentUsage {
  return { input: a.input + b.input, output: a.output + b.output, cacheRead: a.cacheRead + b.cacheRead, cacheWrite: a.cacheWrite + b.cacheWrite }
}

export function totalTokens(usage: AgentUsage) {
  return usage.input + usage.output + usage.cacheRead + usage.cacheWrite
}

export interface RunTotals {
  usage: AgentUsage
  costUsd: number
  steps: number
  agents: number
  limitHits: number
}

export function runTotals(agents: readonly ReviewAgent[]): RunTotals {
  return agents.reduce<RunTotals>((total, agent) => ({
    usage: addUsage(total.usage, agent.usage ?? EMPTY_USAGE),
    costUsd: total.costUsd + (agent.costUsd ?? 0),
    steps: total.steps + agent.steps,
    agents: total.agents + 1,
    limitHits: total.limitHits + (agent.hitLimit ? 1 : 0),
  }), { usage: EMPTY_USAGE, costUsd: 0, steps: 0, agents: 0, limitHits: 0 })
}

export type DropStep = 'verify' | 'repeat-check' | 'filter' | 'held-back'

export interface DroppedFindingView {
  path: string
  startLine: number | null
  endLine: number | null
  text: string
  label: string
  source: string
  step: DropStep
  reason: string
}

export interface AgentTrace {
  label: string
  title: string
  stage: string
  model: string
  effort: string
  cwd: string
  addDirs: string[]
  system: string
  prompt: string
  schema: unknown
  maxTurns: number
  tools: string
  finalize: string | null
  startedAt: string
  finishedAt: string | null
  output: unknown
  error: string | null
  usage: AgentUsage
  costUsd: number
  turns: number
  hitLimit: boolean
}

export interface RunSummary {
  id: string
  status: string
  mode: string
  plan: string | null
  model: string
  effort: string
  headSha: string | null
  startedAt: string | null
  finishedAt: string | null
  findings: number
  dropped: number
  totals: RunTotals
}

export type FindingRating = 'good' | 'bad'

export interface SourceStats {
  source: string
  found: number
  kept: number
  good: number
  bad: number
}

export interface ReplayInput {
  label: string
  system: string
  prompt: string
  maxSteps: number
}

export interface ReplayState {
  id: string
  label: string
  status: 'running' | 'done' | 'error'
  output: unknown
  error: string | null
  usage: AgentUsage
  costUsd: number
  turns: number
  hitLimit: boolean
  tools: string[]
  startedAt: string
  finishedAt: string | null
}

export function findingSourceLabel(source: string) {
  if (source === 'generalist')
    return 'Finder'
  if (source === 'generalist-rescue')
    return 'Finder, second look'
  if (source.startsWith('lens-'))
    return `Lens: ${source.slice(5).replaceAll('-', ' ')}`
  return source
}

export interface RunRecord {
  summary: RunSummary
  state: ReviewRunStateLike
}

export interface ReviewRunStateLike {
  status: string
  mode: string
  headSha: string | null
  startedAt: string | null
  finishedAt: string | null
  stages: ReviewStage[]
  agents: ReviewAgent[]
  log: ReviewLogEntry[]
  runId?: string | null
  model?: string
  effort?: string
  droppedFindings?: DroppedFindingView[]
  findings: { status: string, source?: string | null, rating?: FindingRating | null, path: string, startLine: number, endLine: number, title: string }[]
  error: string | null
  summary: string
}

export function runSummary(state: ReviewRunStateLike): RunSummary {
  const plan = state.stages.find(stage => stage.id === 'pick-mode')?.detail ?? null
  return {
    id: state.runId ?? '',
    status: state.status,
    mode: state.mode,
    plan,
    model: state.model ?? '',
    effort: state.effort ?? '',
    headSha: state.headSha,
    startedAt: state.startedAt,
    finishedAt: state.finishedAt,
    findings: state.findings.filter(finding => finding.status !== 'dismissed').length,
    dropped: state.droppedFindings?.length ?? 0,
    totals: runTotals(state.agents),
  }
}

export function answerSummary(output: unknown): string | null {
  if (typeof output !== 'object' || output === null)
    return null
  const answer = output as Record<string, unknown>
  if (Array.isArray(answer.suggestions))
    return answer.suggestions.length === 1 ? '1 possible problem' : `${answer.suggestions.length} possible problems`
  if (typeof answer.keep === 'boolean')
    return answer.keep ? 'Kept the finding' : 'Proved it wrong'
  if (typeof answer.level === 'string')
    return `Risk: ${answer.level}`
  if (Array.isArray(answer.verdicts)) {
    const repeats = answer.verdicts.filter(item => typeof item === 'object' && item !== null && (item as { verdict?: unknown }).verdict === 'same_occurrence').length
    return `${answer.verdicts.length} checked, ${repeats} ${repeats === 1 ? 'repeat' : 'repeats'}`
  }
  return null
}

export function sourceStats(runs: readonly Pick<ReviewRunStateLike, 'findings' | 'droppedFindings'>[]): SourceStats[] {
  const stats = new Map<string, SourceStats>()
  const entry = (source: string) => {
    let item = stats.get(source)
    if (!item) {
      item = { source, found: 0, kept: 0, good: 0, bad: 0 }
      stats.set(source, item)
    }
    return item
  }
  for (const run of runs) {
    for (const finding of run.findings) {
      if (!finding.source)
        continue
      const item = entry(finding.source)
      item.found++
      item.kept++
      if (finding.rating === 'good')
        item.good++
      if (finding.rating === 'bad')
        item.bad++
    }
    for (const dropped of run.droppedFindings ?? [])
      entry(dropped.source).found++
  }
  return [...stats.values()].sort((a, b) => b.found - a.found)
}
