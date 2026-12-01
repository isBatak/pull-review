import type { FindingRating } from '../../shared/agentic-review'
import type { FindingStatus, ReviewFinding, ReviewKind, ReviewRunInput, ReviewRunState } from '../../shared/claude-review'
import type { MrRef } from '../../shared/types'
import { useQueryClient } from '@tanstack/react-query'
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { EMPTY_REVIEW_STATE } from '../../shared/claude-review'
import { mrKey } from '../../shared/mr-ref'
import { api } from './api'
import { useSettings } from './settings'
import { useStoredState } from './stored-state'

const POLL_WAIT_MS = 15_000
const RETRY_DELAY_MS = 3_000
const NO_FINDINGS: ReviewFinding[] = []

export interface ClaudeReviewControls {
  state: ReviewRunState
  current: boolean
  findingsFor: (path: string) => ReviewFinding[]
  run: (input: ReviewRunInput) => Promise<void>
  stop: () => Promise<void>
  setStatus: (ids: string[], status: FindingStatus) => Promise<void>
  setDraft: (id: string, draft: string | null) => Promise<void>
  setRating: (ids: string[], rating: FindingRating | null) => Promise<void>
  jumpTo: (id: string) => void
}

export const ClaudeReviewContext = createContext<ClaudeReviewControls | null>(null)

export const ReviewKindsContext = createContext<Record<ReviewKind, ClaudeReviewControls> | null>(null)

export function useClaudeReviewControls() {
  return use(ClaudeReviewContext)
}

export function useReviewKinds() {
  return use(ReviewKindsContext)
}

export type AiTab = 'chat' | ReviewKind

const AI_TABS = new Set<string>(['chat', 'single', 'agentic'])

export function useAiTab(): [AiTab, (tab: AiTab) => void] {
  const [stored, setTab] = useStoredState<string>('pull-review:ai-tab', 'chat')
  const [settings] = useSettings()
  const known = stored === 'review' ? 'single' : AI_TABS.has(stored) ? stored as AiTab : 'chat'
  const tab = known === 'agentic' && !settings.experimentalAgenticReview ? 'chat' : known
  return [tab, setTab]
}

export function reviewKindForTab(tab: AiTab): ReviewKind {
  return tab === 'agentic' ? 'agentic' : 'single'
}

export function useClaudeReview(kind: ReviewKind, ref: MrRef, headSha: string, enabled: boolean): Omit<ClaudeReviewControls, 'jumpTo'> {
  const [state, setState] = useState<ReviewRunState>(EMPTY_REVIEW_STATE)
  const versionRef = useRef<number | null>(null)
  const key = mrKey(ref)

  const apply = useCallback((next: ReviewRunState) => {
    if (versionRef.current !== null && next.version <= versionRef.current)
      return
    versionRef.current = next.version
    setState(next)
  }, [])

  useEffect(() => {
    versionRef.current = null
    setState(EMPTY_REVIEW_STATE)
  }, [key, kind])

  useEffect(() => {
    if (!enabled)
      return
    let cancelled = false
    void (async () => {
      while (!cancelled) {
        try {
          const since = versionRef.current
          const next = await api.reviewState(kind, ref, since ?? 0, since === null ? 0 : POLL_WAIT_MS)
          if (!cancelled)
            apply(next)
        }
        catch {
          await new Promise(resolve => setTimeout(resolve, RETRY_DELAY_MS))
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [enabled, key, kind])

  const current = state.status === 'done' && state.headSha === headSha

  const queryClient = useQueryClient()
  const postedCount = state.findings.filter(finding => finding.status === 'posted').length
  useEffect(() => {
    if (postedCount)
      void queryClient.invalidateQueries({ queryKey: ['discussions', key] })
  }, [postedCount, key, queryClient])

  const byPath = useMemo(() => {
    const map = new Map<string, ReviewFinding[]>()
    if (!current)
      return map
    for (const finding of state.findings) {
      if (finding.status !== 'open')
        continue
      const list = map.get(finding.path) ?? []
      list.push(finding)
      map.set(finding.path, list)
    }
    return map
  }, [current, state.findings])

  const findingsFor = useCallback((path: string) => byPath.get(path) ?? NO_FINDINGS, [byPath])
  const run = useCallback(async (input: ReviewRunInput) => apply(await api.runReview(kind, ref, input)), [kind, key, apply])
  const stop = useCallback(async () => apply(await api.stopReview(kind, ref)), [kind, key, apply])
  const setStatus = useCallback(async (ids: string[], status: FindingStatus) => apply(await api.setFindingStatus(kind, ref, ids, status)), [kind, key, apply])

  const setDraft = useCallback(async (id: string, draft: string | null) => apply(await api.setFindingDraft(kind, ref, id, draft)), [kind, key, apply])

  const setRating = useCallback(async (ids: string[], rating: FindingRating | null) => apply(await api.setFindingRating(kind, ref, ids, rating)), [kind, key, apply])

  return useMemo(() => ({ state, current, findingsFor, run, stop, setStatus, setDraft, setRating }), [state, current, findingsFor, run, stop, setStatus, setDraft, setRating])
}
