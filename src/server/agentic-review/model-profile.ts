export const DEFAULT_CONTEXT_WINDOW = 128_000

const CONTEXT_WINDOWS: Record<string, number> = {
  '': 200_000,
  'fable': 200_000,
  'opus': 200_000,
  'sonnet': 200_000,
  'haiku': 200_000,
}

export function contextWindowFor(model: string, maxInputTokens?: number) {
  if (maxInputTokens && maxInputTokens > 0)
    return maxInputTokens
  return CONTEXT_WINDOWS[model] ?? DEFAULT_CONTEXT_WINDOW
}

const CONTEXT_PROFILES = ['full', 'light', 'compact', 'minimal', 'unviable'] as const

export type ContextProfile = typeof CONTEXT_PROFILES[number]

export function contextProfileFor(contextWindow: number): ContextProfile {
  if (contextWindow >= 64_000)
    return 'full'
  if (contextWindow >= 32_000)
    return 'light'
  if (contextWindow >= 16_000)
    return 'compact'
  if (contextWindow >= 8_000)
    return 'minimal'
  return 'unviable'
}

export interface ContextRules {
  compactPrompt: boolean
  skipRecallPasses: boolean
  dropRepoInstructions: boolean
  maxDiffChars: number | null
}

export function contextRules(profile: ContextProfile): ContextRules {
  const atMost = (limit: ContextProfile) => CONTEXT_PROFILES.indexOf(profile) >= CONTEXT_PROFILES.indexOf(limit)
  return {
    compactPrompt: atMost('compact'),
    skipRecallPasses: atMost('light'),
    dropRepoInstructions: atMost('light'),
    maxDiffChars: atMost('minimal') ? 4_000 : null,
  }
}

export type StepBudget = number | 'adaptive'

export interface FinderProfile {
  family: 'claude-opus' | 'claude-sonnet' | 'default'
  maxSteps: StepBudget
  rescue: boolean
}

const MODEL_FAMILIES: Record<string, FinderProfile> = {
  '': { family: 'claude-opus', maxSteps: 12, rescue: false },
  'opus': { family: 'claude-opus', maxSteps: 12, rescue: false },
  'sonnet': { family: 'claude-sonnet', maxSteps: 12, rescue: true },
}

export function finderProfileFor(model: string): FinderProfile {
  return MODEL_FAMILIES[model] ?? { family: 'default', maxSteps: 'adaptive', rescue: true }
}

const ADAPTIVE_BASELINE_FILES = 8
const ADAPTIVE_STEPS_PER_EXTRA_FILE = 0.5
const MAX_ADAPTIVE_STEPS = 100

export function adaptiveSteps(base: number, changedFiles: number) {
  if (changedFiles <= ADAPTIVE_BASELINE_FILES)
    return base
  return Math.min(base + Math.round((changedFiles - ADAPTIVE_BASELINE_FILES) * ADAPTIVE_STEPS_PER_EXTRA_FILE), MAX_ADAPTIVE_STEPS)
}
