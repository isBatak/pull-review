import type { ReviewRunStateLike } from '../../shared/agentic-review'
import type { ReviewRunState } from '../../shared/claude-review'
import type { MrRef } from '../../shared/types'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { css } from 'styled-system/css'
import { mrKey } from '../../shared/mr-ref'
import { api } from '../lib/api'
import { ChangesDialog } from './changes-dialog'
import { AgentDetail } from './review-monitor/agent-detail'
import { dateTime, mutedText, useNow } from './review-monitor/parts'
import { QualityTab } from './review-monitor/quality-tab'
import { modeLabel, RunView } from './review-monitor/run-view'
import { RunsTab } from './review-monitor/runs-tab'
import { Button } from './ui/button'
import { TabBar } from './ui/tabs'

type MonitorTab = 'live' | 'runs' | 'quality'

interface ReviewMonitorDialogProps {
  open: boolean
  state: ReviewRunState
  mrRef: MrRef
  onClose: () => void
}

function SavedRunBanner({ startedAt, onBack }: { startedAt: string | null, onBack: () => void }) {
  return (
    <div className={css({ display: 'flex', alignItems: 'center', gap: '3', flexWrap: 'wrap', px: '3', py: '2', bg: 'accent.subtle', color: 'accent.fg', borderRadius: 'lg', fontSize: 'xs' })}>
      <span className={css({ flex: '1' })}>{`A saved run from ${dateTime(startedAt)}.`}</span>
      <Button size="xs" variant="ghost" onClick={onBack}>Back to the latest run</Button>
    </div>
  )
}

export function ReviewMonitorDialog({ open, state, mrRef, onClose }: ReviewMonitorDialogProps) {
  const [tab, setTab] = useState<MonitorTab>('live')
  const [savedRunId, setSavedRunId] = useState<string | null>(null)
  const [agentId, setAgentId] = useState<string | null>(null)
  const running = state.status === 'running'
  const now = useNow(open && running)
  const saved = useQuery({
    queryKey: ['review-run', mrKey(mrRef), savedRunId],
    queryFn: () => api.reviewRun('agentic', mrRef, savedRunId!),
    enabled: open && savedRunId !== null,
  })

  const shown: ReviewRunStateLike | null = savedRunId === null ? state : saved.data?.state ?? null
  const shownRunId = savedRunId ?? state.runId ?? null
  const agent = agentId ? shown?.agents.findLast(item => item.id === agentId) ?? null : null
  const refreshKey = `${state.runId ?? ''}-${state.status}`

  function openRun(runId: string) {
    setSavedRunId(runId === state.runId ? null : runId)
    setAgentId(null)
    setTab('live')
  }

  const tabs = [
    { value: 'live' as const, label: savedRunId ? 'Saved run' : running ? 'Live' : 'Latest run' },
    { value: 'runs' as const, label: 'Runs' },
    { value: 'quality' as const, label: 'Quality' },
  ]

  return (
    <ChangesDialog
      open={open}
      onClose={onClose}
      fullHeight
      title="Agentic review monitor"
      description={shown ? `${modeLabel(shown.mode)} mode${shown.model ? ` · ${shown.model}` : ''}${shown.effort ? ` · ${shown.effort} effort` : ''}` : undefined}
    >
      <div className={css({ display: 'flex', flexDir: 'column', gap: '4' })}>
        <TabBar<MonitorTab>
          label="Monitor views"
          value={tab}
          onChange={(value) => {
            setTab(value)
            setAgentId(null)
          }}
          tabs={tabs}
          variant="subtle"
          className={css({ mt: '-2' })}
        />
        {tab === 'live' && (
          <>
            {savedRunId && (
              <SavedRunBanner
                startedAt={shown?.startedAt ?? null}
                onBack={() => {
                  setSavedRunId(null)
                  setAgentId(null)
                }}
              />
            )}
            {saved.error && <p className={css({ color: 'danger.fg', fontSize: 'sm' })}>{saved.error.message}</p>}
            {!shown && !saved.error && <p className={mutedText}>Loading…</p>}
            {shown && agent && <AgentDetail mrRef={mrRef} runId={shownRunId} agent={agent} onBack={() => setAgentId(null)} />}
            {shown && !agent && <RunView state={shown} now={now} onOpenAgent={item => setAgentId(item.id)} />}
          </>
        )}
        {tab === 'runs' && <RunsTab mrRef={mrRef} refreshKey={refreshKey} onOpen={openRun} />}
        {tab === 'quality' && <QualityTab mrRef={mrRef} refreshKey={refreshKey} />}
      </div>
    </ChangesDialog>
  )
}
