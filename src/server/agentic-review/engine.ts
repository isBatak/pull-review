import type { ReviewEngine } from '../chat/review'
import type { DroppedFindingView } from '../../shared/agentic-review'
import type { DroppedFinding, Finding, PipelineContext } from './types'
import { isAgenticMode } from '../../shared/agentic-review'
import { createClaudeRunner } from './claude'
import { contextProfileFor, contextRules, contextWindowFor } from './model-profile'
import { createMonitor } from './monitor'
import { createRunStore } from './run-store'
import { initialStages, runPipeline } from './pipeline'

const REVIEW_LANGUAGE = 'en-US'

function droppedView(finding: Finding, step: DroppedFindingView['step'], reason: string): DroppedFindingView {
  return { path: finding.relevantFile, startLine: finding.relevantLinesStart, endLine: finding.relevantLinesEnd, text: finding.suggestionContent, label: finding.label, source: finding.producedBy, step, reason }
}

export function droppedFindings(dropped: DroppedFinding[], heldBack: Finding[]): DroppedFindingView[] {
  return [
    ...dropped.map(item => droppedView(item.finding, item.step as DroppedFindingView['step'], item.reason)),
    ...heldBack.map(finding => droppedView(finding, 'held-back', 'The verifier failed, so the finding was held back.')),
  ]
}

export const agenticEngine: ReviewEngine = async ({ host, binary, env, workspace, input, state, changed, onStop, runsDir }) => {
  state.stages = initialStages()
  const store = runsDir && state.runId ? createRunStore(host, runsDir) : null
  const runId = state.runId
  const addDirs = workspace.worktreeDir ? [workspace.worktreeDir] : []
  const monitor = createMonitor(state, changed, {
    trace: store && runId
      ? { model: input.model, effort: input.effort, cwd: workspace.contextDir, addDirs, write: trace => void store.writeAgent(runId, trace) }
      : undefined,
  })
  monitor.changed()
  const stageOf = (id: string) => state.stages.find(stage => stage.id === id)!
  const claude = createClaudeRunner({
    host,
    binary,
    env,
    model: input.model,
    effort: input.effort,
    cwd: workspace.contextDir,
    addDirs,
    scratchDir: `${workspace.contextDir}/agentic-prompts`,
    roots: { repo: workspace.worktreeDir, context: workspace.contextDir },
    onTool: monitor.onTool,
    onAgent: monitor.onAgent,
  })
  let stopped = false
  onStop(() => {
    stopped = true
    claude.stop()
  })
  const contextProfile = contextProfileFor(contextWindowFor(input.model))
  if (contextProfile === 'unviable')
    return { error: 'The model context window is too small for a review.' }
  const context: PipelineContext = {
    host,
    workspace,
    input,
    requestedMode: isAgenticMode(input.mode) ? input.mode : 'balanced',
    claude,
    model: input.model,
    selfContained: !workspace.worktreeDir,
    contextProfile,
    rules: contextRules(contextProfile),
    language: REVIEW_LANGUAGE,
    files: [],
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
  }
  try {
    await runPipeline(context, { stage: stageOf, changed: monitor.changed, stopped: () => stopped })
  }
  catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    monitor.log('Review', message, 'danger')
    return { error: message }
  }
  finally {
    state.droppedFindings = droppedFindings(context.dropped, context.heldBack)
    await host.remove(`${workspace.contextDir}/agentic-prompts`).catch(() => null)
  }
  if (stopped)
    return { error: 'Stopped.' }
  state.dropped += context.dropped.length + context.heldBack.length
  for (const note of context.notes)
    monitor.log('Note', note)
  return context.review ? { review: context.review } : { error: 'The review finished without a result.' }
}
