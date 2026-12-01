import type { ReviewStage } from '../../shared/agentic-review'
import type { PipelineContext, PipelineEntry, StageHandle, Step } from './types'
import { collectContext } from './steps/collect-context'
import { filter } from './steps/filter'
import { find } from './steps/find'
import { heavyLenses } from './steps/heavy-lenses'
import { pickMode } from './steps/pick-mode'
import { repeatCheck } from './steps/repeat-check'
import { toComments } from './steps/to-comments'
import { verify } from './steps/verify'

export const PIPELINE: PipelineEntry[] = [
  collectContext,
  pickMode,
  [find, heavyLenses],
  verify,
  repeatCheck,
  filter,
  toComments,
]

export function pipelineSteps(pipeline: PipelineEntry[] = PIPELINE): Step[] {
  return pipeline.flat()
}

export function initialStages(pipeline: PipelineEntry[] = PIPELINE): ReviewStage[] {
  return pipelineSteps(pipeline).map(step => ({ id: step.id, label: step.label, description: step.description, status: 'waiting', detail: null, done: 0, total: 0, items: [] }))
}

export interface PipelineHooks {
  stage: (id: string) => ReviewStage
  changed: () => void
  stopped: () => boolean
}

async function runStep(step: Step, context: PipelineContext, hooks: PipelineHooks) {
  const stage = hooks.stage(step.id)
  const skipped = step.skip?.(context) ?? null
  if (skipped !== null) {
    stage.status = 'skipped'
    stage.detail = skipped || null
    hooks.changed()
    return
  }
  stage.status = 'running'
  hooks.changed()
  const handle: StageHandle = {
    progress(done, total) {
      stage.done = done
      stage.total = total
      hooks.changed()
    },
    detail(text) {
      stage.detail = text
      hooks.changed()
    },
  }
  try {
    await step.run(context, handle)
    stage.status = 'done'
  }
  catch (error) {
    stage.status = 'failed'
    throw error
  }
  finally {
    hooks.changed()
  }
}

export async function runPipeline(context: PipelineContext, hooks: PipelineHooks, pipeline: PipelineEntry[] = PIPELINE) {
  for (const entry of pipeline) {
    if (hooks.stopped())
      return
    const steps = Array.isArray(entry) ? entry : [entry]
    await Promise.all(steps.map(step => runStep(step, context, hooks)))
  }
}
