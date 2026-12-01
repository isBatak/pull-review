import type { AgentTrace, ReplayState, ReviewAgent } from '../../../shared/agentic-review'
import type { MrRef } from '../../../shared/types'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Play, RotateCcw } from 'lucide-react'
import { useEffect, useState } from 'react'
import { css, cx } from 'styled-system/css'
import { badge } from 'styled-system/recipes'
import { answerSummary, formatCost, formatTokens, totalTokens } from '../../../shared/agentic-review'
import { mrKey } from '../../../shared/mr-ref'
import { api } from '../../lib/api'
import { Button } from '../ui/button'
import { Segmented } from '../ui/segmented'
import { AGENT_BADGES, approxTokens, card, codeBlock, dateTime, KeyValues, mutedText, sectionTitle, textArea, TEXT_TONES } from './parts'

type DetailTab = 'prompt' | 'answer' | 'settings' | 'replay'

const TABS: { value: DetailTab, label: string }[] = [
  { value: 'prompt', label: 'Prompt' },
  { value: 'answer', label: 'Answer' },
  { value: 'settings', label: 'Settings' },
  { value: 'replay', label: 'Try again' },
]

const LIVE_REFRESH_MS = 3000
const REPLAY_POLL_MS = 2000

function json(value: unknown) {
  return JSON.stringify(value, null, 2)
}

function PromptBlock({ title, text }: { title: string, text: string }) {
  return (
    <section className={css({ display: 'flex', flexDir: 'column', gap: '1.5' })}>
      <h4 className={sectionTitle}>
        {title}
        <span className={css({ fontWeight: 'normal', color: 'fg.subtle' })}>{` · ${text.length.toLocaleString('en')} characters, about ${formatTokens(approxTokens(text))} tokens`}</span>
      </h4>
      {text ? <pre className={codeBlock}>{text}</pre> : <p className={mutedText}>Empty.</p>}
    </section>
  )
}

function UsageLine({ trace }: { trace: Pick<AgentTrace, 'usage' | 'costUsd' | 'turns' | 'hitLimit'> }) {
  return (
    <span className={css({ display: 'flex', gap: '3', flexWrap: 'wrap', fontSize: 'xs', color: 'fg.muted', fontVariantNumeric: 'tabular-nums' })}>
      <span>{`${formatTokens(totalTokens(trace.usage))} tokens (in ${trace.usage.input.toLocaleString('en')}, out ${trace.usage.output.toLocaleString('en')}, cache ${(trace.usage.cacheRead + trace.usage.cacheWrite).toLocaleString('en')})`}</span>
      <span>{formatCost(trace.costUsd)}</span>
      <span>{`${trace.turns} turns`}</span>
      {trace.hitLimit && <span className={TEXT_TONES.warning}>Ran out of steps</span>}
    </span>
  )
}

function AnswerTab({ trace }: { trace: AgentTrace }) {
  if (!trace.finishedAt)
    return <p className={mutedText}>The agent is still working. Its answer shows here when it is done.</p>
  return (
    <div className={css({ display: 'flex', flexDir: 'column', gap: '3' })}>
      <UsageLine trace={trace} />
      {trace.error && <p className={css({ color: 'danger.fg', fontSize: 'sm', wordBreak: 'break-word' })}>{trace.error}</p>}
      {answerSummary(trace.output) && <p className={css({ fontSize: 'sm', fontWeight: 'medium' })}>{answerSummary(trace.output)}</p>}
      {trace.output !== null ? <pre className={codeBlock}>{json(trace.output)}</pre> : <p className={mutedText}>No answer.</p>}
    </div>
  )
}

function SettingsTab({ trace }: { trace: AgentTrace }) {
  return (
    <div className={css({ display: 'flex', flexDir: 'column', gap: '4' })}>
      <KeyValues items={[
        ['Model', trace.model || 'Claude Code default'],
        ['Effort', trace.effort || 'Claude Code default'],
        ['Step limit', `${trace.maxTurns - 1} steps (${trace.maxTurns} turns)`],
        ['Tools', trace.tools || 'None'],
        ['Runs in', trace.cwd],
        ['Can read', trace.addDirs.join(', ') || 'Nothing else'],
        ['Started', dateTime(trace.startedAt)],
        ['Finished', dateTime(trace.finishedAt)],
      ]}
      />
      {trace.finalize && <PromptBlock title="Asked when it runs out of steps" text={trace.finalize} />}
      <section className={css({ display: 'flex', flexDir: 'column', gap: '1.5' })}>
        <h4 className={sectionTitle}>Answer schema</h4>
        <pre className={codeBlock}>{json(trace.schema)}</pre>
      </section>
    </div>
  )
}

function ReplayTab({ mrRef, runId, trace }: { mrRef: MrRef, runId: string, trace: AgentTrace }) {
  const [system, setSystem] = useState(trace.system)
  const [prompt, setPrompt] = useState(trace.prompt)
  const [maxSteps, setMaxSteps] = useState(Math.max(1, trace.maxTurns - 1))
  const [replay, setReplay] = useState<ReplayState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const running = replay?.status === 'running'

  useEffect(() => {
    if (!replay || replay.status !== 'running')
      return
    const timer = setTimeout(() => {
      api.replayState(mrRef, runId, replay.id).then(setReplay).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause)))
    }, REPLAY_POLL_MS)
    return () => clearTimeout(timer)
  }, [mrRef, runId, replay])

  async function start() {
    setError(null)
    try {
      setReplay(await api.replayAgent(mrRef, runId, { label: trace.label, system, prompt, maxSteps }))
    }
    catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  const changed = system !== trace.system || prompt !== trace.prompt || maxSteps !== trace.maxTurns - 1
  return (
    <div className={css({ display: 'flex', flexDir: 'column', gap: '3' })}>
      <p className={mutedText}>
        Edit the prompts or the step limit, then run this agent again on its own. It uses the same model, tools and answer schema, on the current checkout of this merge request. The review itself does not change.
      </p>
      <label className={css({ display: 'flex', flexDir: 'column', gap: '1.5' })}>
        <span className={sectionTitle}>System prompt</span>
        <textarea className={textArea} value={system} onChange={event => setSystem(event.target.value)} spellCheck={false} />
      </label>
      <label className={css({ display: 'flex', flexDir: 'column', gap: '1.5' })}>
        <span className={sectionTitle}>User prompt</span>
        <textarea className={cx(textArea, css({ minH: '240px' }))} value={prompt} onChange={event => setPrompt(event.target.value)} spellCheck={false} />
      </label>
      <div className={css({ display: 'flex', alignItems: 'center', gap: '3', flexWrap: 'wrap' })}>
        <label className={css({ display: 'inline-flex', alignItems: 'center', gap: '2', fontSize: 'xs' })}>
          Step limit
          <input type="number" min={1} max={100} value={maxSteps} onChange={event => setMaxSteps(Number(event.target.value) || 1)} className={css({ w: '16', h: '8', px: '2', bg: 'bg.surface', borderWidth: '1px', borderColor: 'border.default', borderRadius: 'md', fontSize: 'xs' })} />
        </label>
        <Button size="sm" variant="solid" disabled={running} onClick={() => void start()}>
          <Play />
          {running ? 'Running…' : 'Run this agent'}
        </Button>
        {changed && (
          <Button
            size="sm"
            variant="ghost"
            disabled={running}
            onClick={() => {
              setSystem(trace.system)
              setPrompt(trace.prompt)
              setMaxSteps(Math.max(1, trace.maxTurns - 1))
            }}
          >
            <RotateCcw />
            Reset to the original
          </Button>
        )}
      </div>
      {error && <p className={css({ color: 'danger.fg', fontSize: 'sm' })}>{error}</p>}
      {replay && (
        <section className={cx(card, css({ display: 'flex', flexDir: 'column', gap: '2.5' }))}>
          <div className={css({ display: 'flex', alignItems: 'center', gap: '2', flexWrap: 'wrap' })}>
            <h4 className={sectionTitle}>Result</h4>
            <span className={badge({ tone: replay.status === 'running' ? 'accent' : replay.status === 'done' ? 'success' : 'danger' })}>{replay.status === 'running' ? 'Running' : replay.status === 'done' ? 'Done' : 'Failed'}</span>
          </div>
          {replay.status !== 'running' && <UsageLine trace={replay} />}
          <p className={css({ fontSize: 'sm' })}>
            <span className={css({ color: 'fg.subtle' })}>Before: </span>
            {answerSummary(trace.output) ?? trace.error ?? 'No answer'}
            <span className={css({ color: 'fg.subtle' })}> · After: </span>
            {replay.status === 'running' ? '…' : answerSummary(replay.output) ?? replay.error ?? 'No answer'}
          </p>
          {replay.tools.length > 0 && (
            <details>
              <summary className={css({ cursor: 'pointer', fontSize: 'xs', color: 'fg.muted' })}>{`${replay.tools.length} tool calls`}</summary>
              <pre className={codeBlock}>{replay.tools.join('\n')}</pre>
            </details>
          )}
          {replay.error && <p className={css({ color: 'danger.fg', fontSize: 'sm' })}>{replay.error}</p>}
          {replay.output !== null && <pre className={codeBlock}>{json(replay.output)}</pre>}
        </section>
      )}
    </div>
  )
}

interface AgentDetailProps {
  mrRef: MrRef
  runId: string | null
  agent: ReviewAgent
  onBack: () => void
}

export function AgentDetail({ mrRef, runId, agent, onBack }: AgentDetailProps) {
  const [tab, setTab] = useState<DetailTab>('prompt')
  const live = agent.status === 'running' || agent.status === 'answering'
  const query = useQuery({
    queryKey: ['agent-trace', mrKey(mrRef), runId, agent.id],
    queryFn: () => api.agentTrace(mrRef, runId!, agent.id),
    enabled: runId !== null,
    refetchInterval: live ? LIVE_REFRESH_MS : false,
  })
  const status = AGENT_BADGES[agent.status]
  const trace = query.data

  return (
    <div className={css({ display: 'flex', flexDir: 'column', gap: '4' })}>
      <div className={css({ display: 'flex', alignItems: 'center', gap: '3', flexWrap: 'wrap' })}>
        <Button size="sm" variant="ghost" onClick={onBack}>
          <ArrowLeft />
          Back
        </Button>
        <h3 className={css({ fontSize: 'md', fontWeight: 'semibold', wordBreak: 'break-word' })}>{agent.title}</h3>
        <span className={badge({ tone: status.tone })}>{status.label}</span>
        {agent.hitLimit && <span className={badge({ tone: 'warning' })}>Out of steps</span>}
      </div>
      {runId === null && <p className={mutedText}>This run was made before prompts were saved, so there is nothing to show.</p>}
      {query.isPending && runId !== null && <p className={mutedText}>Loading…</p>}
      {query.error && <p className={css({ color: 'danger.fg', fontSize: 'sm' })}>{query.error.message}</p>}
      {trace && (
        <>
          <div>
            <Segmented<DetailTab> label="Agent details" value={tab} onChange={setTab} items={TABS} />
          </div>
          {tab === 'prompt' && (
            <div className={css({ display: 'flex', flexDir: 'column', gap: '4' })}>
              <PromptBlock title="System prompt" text={trace.system} />
              <PromptBlock title="User prompt" text={trace.prompt} />
            </div>
          )}
          {tab === 'answer' && <AnswerTab trace={trace} />}
          {tab === 'settings' && <SettingsTab trace={trace} />}
          {tab === 'replay' && runId && <ReplayTab mrRef={mrRef} runId={runId} trace={trace} />}
        </>
      )}
    </div>
  )
}
