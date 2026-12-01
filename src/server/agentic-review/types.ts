import type { AgenticMode, ResolvedAgenticMode, ReviewStage } from '../../shared/agentic-review'
import type { RawReview, ReviewRunInput } from '../../shared/claude-review'
import type { ReviewWorkspace } from '../chat/review'
import type { LocalHost } from '../local/host'
import type { ClaudeRunner } from './claude'
import type { ContextProfile, ContextRules } from './model-profile'

export const FINDING_LABELS = ['bug', 'security', 'performance', 'repo_instruction'] as const

export type FindingLabel = typeof FINDING_LABELS[number]

export interface Finding {
  id: string
  label: string
  relevantFile: string
  relevantLinesStart: number | null
  relevantLinesEnd: number | null
  suggestionContent: string
  producedBy: string
  revisesSuggestionId: string | null
}

export interface PreviousDecision {
  id: string
  file: string | null
  start: number | null
  end: number | null
  label: string
  suggestion: string
  outcome: string
  decidedAt: string | null
  code: string
}

export interface InstructionFile {
  path: string
  copyPath: string
  appliesTo: string
  content: string
  truncated: boolean
}

export type FinderAgentName = 'generalist'

export interface FinderAgent {
  name: FinderAgentName
  maxSteps: number
  rescue: boolean
}

export interface ReviewPlan {
  mode: ResolvedAgenticMode
  reason: string
  agents: FinderAgent[]
  heavyLenses: boolean
}

export interface ChangedFile {
  path: string
  status: string
  diff: string
  numberedDiff: string
}

export interface DroppedFinding {
  finding: Finding
  step: string
  reason: string
}

export interface PipelineContext {
  host: LocalHost
  workspace: ReviewWorkspace
  input: ReviewRunInput
  requestedMode: AgenticMode
  claude: ClaudeRunner
  model: string
  selfContained: boolean
  contextProfile: ContextProfile
  rules: ContextRules
  language: string
  files: ChangedFile[]
  previousDecisions: PreviousDecision[]
  instructions: InstructionFile[]
  otherInstructionPaths: string[]
  plan: ReviewPlan | null
  findings: Finding[]
  investigated: Set<string>
  dropped: DroppedFinding[]
  heldBack: Finding[]
  notes: string[]
  review: RawReview | null
}

export interface StageHandle {
  progress: (done: number, total: number) => void
  detail: (text: string) => void
}

export interface Step {
  id: string
  label: string
  description: string
  skip?: (context: PipelineContext) => string | null
  run: (context: PipelineContext, stage: StageHandle) => Promise<void>
}

export type PipelineEntry = Step | Step[]

export type { ReviewStage }
