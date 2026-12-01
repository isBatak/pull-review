import type { DropStep, DroppedFindingView, ReviewAgent, ReviewLogEntry, ReviewRunStateLike, ReviewStage } from '../../../shared/agentic-review'
import { AlertTriangle, ChevronRight } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { css, cx } from 'styled-system/css'
import { badge } from 'styled-system/recipes'
import { AGENTIC_MODE_INFO, findingSourceLabel, formatCost, formatTokens, isAgenticMode, runTotals, totalTokens } from '../../../shared/agentic-review'
import { formatSeconds } from '../thinking-timeline'
import { AGENT_BADGES, card, clockTime, mutedText, ProgressBar, secondsBetween, sectionTitle, StageIcon, StatTile, TEXT_TONES } from './parts'

const LOG_PIN_DISTANCE = 40
const CODE_ONLY_STAGES = new Set(['collect-context', 'filter', 'to-comments'])
const STATUS_LABELS: Record<string, string> = { idle: 'Not started', running: 'Running', done: 'Finished', error: 'Failed', stopped: 'Stopped' }
const DROP_STEPS: { step: DropStep, label: string }[] = [
  { step: 'verify', label: 'Proven wrong' },
  { step: 'held-back', label: 'Held back' },
  { step: 'repeat-check', label: 'Repeats' },
  { step: 'filter', label: 'Filtered' },
]

function defaultStageId(stages: ReviewStage[]) {
  return stages.find(stage => stage.status === 'running')?.id
    ?? stages.findLast(stage => stage.status === 'done' || stage.status === 'failed')?.id
    ?? stages[0]?.id
    ?? null
}

function isLive(agent: ReviewAgent) {
  return agent.status === 'running' || agent.status === 'answering'
}

function costLine(agents: readonly ReviewAgent[]) {
  const totals = runTotals(agents)
  return `${formatTokens(totalTokens(totals.usage))} tokens · ${formatCost(totals.costUsd)}`
}

function StageList({ stages, agents, selected, onSelect }: { stages: ReviewStage[], agents: ReviewAgent[], selected: string | null, onSelect: (id: string) => void }) {
  return (
    <ol className={css({ display: 'flex', flexDir: 'column' })}>
      {stages.map((stage, index) => {
        const stageAgents = agents.filter(agent => agent.stage === stage.id)
        const running = stageAgents.filter(isLive).length
        const limitHits = stageAgents.filter(agent => agent.hitLimit).length
        return (
          <li key={stage.id} className={css({ display: 'flex', gap: '2.5' })}>
            <div className={css({ display: 'flex', flexDir: 'column', alignItems: 'center', pt: '2.5' })}>
              <StageIcon status={stage.status} />
              {index < stages.length - 1 && <span className={css({ flex: '1', w: '1px', minH: '3', mt: '1', bg: stage.status === 'done' ? 'accent.default' : 'border.default' })} />}
            </div>
            <button
              type="button"
              onClick={() => onSelect(stage.id)}
              aria-pressed={selected === stage.id}
              className={css({
                flex: '1',
                minW: '0',
                display: 'flex',
                flexDir: 'column',
                gap: '1',
                textAlign: 'left',
                px: '2.5',
                py: '2',
                mb: '1',
                borderRadius: 'md',
                borderWidth: '1px',
                borderColor: 'transparent',
                cursor: 'pointer',
                opacity: stage.status === 'waiting' || stage.status === 'skipped' ? 0.6 : 1,
                _hover: { bg: 'bg.muted' },
                _pressed: { bg: 'bg.surface', borderColor: 'border.default', opacity: 1 },
              })}
            >
              <span className={css({ display: 'flex', alignItems: 'center', gap: '2' })}>
                <span className={css({ flex: '1', minW: '0', fontSize: 'sm', fontWeight: 'medium', truncate: true })}>{stage.label}</span>
                {limitHits > 0 && <span className={badge({ tone: 'warning' })} title="Agents that ran out of steps">{limitHits}</span>}
                {stageAgents.length > 0 && (
                  <span className={badge({ tone: running ? 'accent' : 'neutral' })}>
                    {running ? `${running} running` : `${stageAgents.length} ${stageAgents.length === 1 ? 'agent' : 'agents'}`}
                  </span>
                )}
              </span>
              {stage.detail && <span className={mutedText}>{stage.detail}</span>}
              {stageAgents.length > 0 && <span className={css({ fontSize: '2xs', color: 'fg.subtle', fontVariantNumeric: 'tabular-nums' })}>{costLine(stageAgents)}</span>}
              {stage.total > 0 && stage.status === 'running' && (
                <span className={css({ display: 'flex', alignItems: 'center', gap: '2', fontSize: '2xs', color: 'fg.subtle', fontVariantNumeric: 'tabular-nums' })}>
                  <ProgressBar value={stage.done} total={stage.total} />
                  {stage.done}
                  /
                  {stage.total}
                </span>
              )}
            </button>
          </li>
        )
      })}
    </ol>
  )
}

function AgentCard({ agent, now, onOpen }: { agent: ReviewAgent, now: number, onOpen: () => void }) {
  const status = AGENT_BADGES[agent.status]
  const seconds = secondsBetween(agent.startedAt, agent.finishedAt, now)
  const live = isLive(agent)
  const tokens = agent.usage ? totalTokens(agent.usage) : 0
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className={cx(card, css({ w: 'full', display: 'flex', flexDir: 'column', gap: '2', textAlign: 'left', cursor: 'pointer', borderColor: live ? 'accent.default' : 'border.default', _hover: { bg: 'bg.muted' } }))}
      >
        <span className={css({ display: 'flex', alignItems: 'flex-start', gap: '2', w: 'full' })}>
          <span className={css({ flex: '1', minW: '0', fontSize: 'sm', fontWeight: 'medium', wordBreak: 'break-word' })}>{agent.title}</span>
          {agent.hitLimit && <span className={badge({ tone: 'warning' })}>Out of steps</span>}
          <span className={badge({ tone: status.tone })}>{status.label}</span>
        </span>
        <span className={css({ display: 'flex', alignItems: 'center', gap: '2', w: 'full', fontSize: '2xs', color: 'fg.subtle', fontVariantNumeric: 'tabular-nums' })}>
          <ProgressBar value={agent.steps} total={agent.maxSteps} tone={agent.hitLimit ? 'warning' : status.tone} />
          <span className={css({ flexShrink: 0 })}>
            {agent.steps}
            /
            {agent.maxSteps}
            {' '}
            steps
          </span>
        </span>
        <span className={css({ display: 'flex', alignItems: 'center', gap: '2', w: 'full', fontSize: 'xs', color: 'fg.muted', minW: '0' })}>
          <span className={cx(css({ flex: '1', minW: '0', fontFamily: 'mono', truncate: true }), agent.error ? TEXT_TONES.danger : undefined)} title={agent.error ?? agent.lastAction ?? undefined}>
            {agent.error ?? (live ? agent.lastAction ?? 'Thinking…' : agent.answer ?? agent.lastAction ?? 'No tools used')}
          </span>
          {seconds !== null && <span className={css({ flexShrink: 0, fontVariantNumeric: 'tabular-nums' })}>{formatSeconds(seconds)}</span>}
        </span>
        {!live && agent.costUsd !== undefined && (
          <span className={css({ display: 'flex', gap: '3', fontSize: '2xs', color: 'fg.subtle', fontVariantNumeric: 'tabular-nums' })}>
            <span title={agent.usage ? `In ${agent.usage.input.toLocaleString('en')}, out ${agent.usage.output.toLocaleString('en')}, cache read ${agent.usage.cacheRead.toLocaleString('en')}, cache write ${agent.usage.cacheWrite.toLocaleString('en')}` : undefined}>
              {formatTokens(tokens)}
              {' '}
              tokens
            </span>
            <span>{formatCost(agent.costUsd)}</span>
            {agent.turns ? <span>{`${agent.turns} turns`}</span> : null}
          </span>
        )}
      </button>
    </li>
  )
}

function AgentPanel({ stage, agents, now, onOpenAgent }: { stage: ReviewStage | undefined, agents: ReviewAgent[], now: number, onOpenAgent: (agent: ReviewAgent) => void }) {
  if (!stage)
    return null
  const empty = CODE_ONLY_STAGES.has(stage.id)
    ? 'This step runs as plain code. No agents.'
    : stage.status === 'waiting'
      ? 'This step has not started yet.'
      : stage.status === 'skipped'
        ? 'This step was skipped.'
        : 'No agents have started in this step.'
  return (
    <section className={css({ display: 'flex', flexDir: 'column', gap: '2.5', minW: '0' })}>
      <div className={css({ display: 'flex', flexDir: 'column', gap: '1' })}>
        <h3 className={sectionTitle}>
          <span className={css({ color: 'accent.fg' })}>{stage.label}</span>
          {agents.length > 0 && <span className={css({ fontWeight: 'normal', color: 'fg.subtle' })}>{` · ${agents.length} ${agents.length === 1 ? 'agent' : 'agents'} · ${costLine(agents)}`}</span>}
        </h3>
        {stage.description && <p className={mutedText}>{stage.description}</p>}
      </div>
      {agents.length === 0
        ? <p className={mutedText}>{empty}</p>
        : (
            <ul className={css({ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: '2.5' })}>
              {agents.map(agent => <AgentCard key={agent.id} agent={agent} now={now} onOpen={() => onOpenAgent(agent)} />)}
            </ul>
          )}
      {agents.length > 0 && <p className={css({ fontSize: '2xs', color: 'fg.subtle' })}>Click an agent to see its prompt, its answer, and to try it again with changes.</p>}
    </section>
  )
}

function LimitWarning({ agents }: { agents: ReviewAgent[] }) {
  const hits = agents.filter(agent => agent.hitLimit)
  if (!hits.length)
    return null
  return (
    <div className={css({ display: 'flex', gap: '2.5', p: '3', bg: 'warning.subtle', color: 'warning.fg', borderRadius: 'lg', fontSize: 'xs', '& svg': { w: '4', h: '4', flexShrink: 0, mt: '0.5' } })}>
      <AlertTriangle />
      <div>
        <strong>
          {hits.length === 1 ? '1 agent' : `${hits.length} agents`}
          {' '}
          ran out of steps.
        </strong>
        {' '}
        They were asked for an answer without finishing their look. If a step does this often, raise its step budget.
        {' '}
        <span className={css({ color: 'fg.default' })}>{hits.map(agent => agent.title).join(', ')}</span>
      </div>
    </div>
  )
}

function DroppedList({ items }: { items: DroppedFindingView[] }) {
  return (
    <ul className={css({ display: 'flex', flexDir: 'column', gap: '2' })}>
      {items.map((item, index) => (
        <li key={`${item.path}-${item.startLine}-${index}`} className={cx(card, css({ display: 'flex', flexDir: 'column', gap: '1', fontSize: 'xs' }))}>
          <span className={css({ display: 'flex', gap: '2', flexWrap: 'wrap', color: 'fg.subtle' })}>
            <span className={css({ fontFamily: 'mono' })}>
              {item.path}
              {item.startLine ? `:${item.startLine}` : ''}
            </span>
            <span>{findingSourceLabel(item.source)}</span>
            <span>{item.label}</span>
          </span>
          <span>{item.text}</span>
          <span className={TEXT_TONES.warning}>
            Why:
            {' '}
            {item.reason}
          </span>
        </li>
      ))}
    </ul>
  )
}

function Funnel({ state }: { state: ReviewRunStateLike }) {
  const [open, setOpen] = useState<DropStep | null>(null)
  const dropped = state.droppedFindings ?? []
  if (!dropped.length && !state.findings.length)
    return null
  const final = state.findings.length
  const found = final + dropped.length
  const opened = open ? dropped.filter(item => item.step === open) : []
  return (
    <section className={css({ display: 'flex', flexDir: 'column', gap: '2.5' })}>
      <h3 className={sectionTitle}>What happened to the findings</h3>
      <div className={css({ display: 'flex', alignItems: 'center', gap: '1.5', flexWrap: 'wrap', fontSize: 'xs' })}>
        <span className={cx(card, css({ px: '3', py: '1.5' }))}>
          <strong>{found}</strong>
          {' '}
          found
        </span>
        {DROP_STEPS.map(({ step, label }) => {
          const count = dropped.filter(item => item.step === step).length
          if (!count)
            return null
          return (
            <span key={step} className={css({ display: 'inline-flex', alignItems: 'center', gap: '1.5' })}>
              <ChevronRight className={css({ w: '3.5', h: '3.5', color: 'fg.subtle' })} />
              <button type="button" aria-pressed={open === step} onClick={() => setOpen(open === step ? null : step)} className={cx(card, css({ px: '3', py: '1.5', cursor: 'pointer', color: 'warning.fg', _hover: { bg: 'bg.muted' }, _pressed: { borderColor: 'warning.fg' } }))}>
                −
                {count}
                {' '}
                {label.toLowerCase()}
              </button>
            </span>
          )
        })}
        <ChevronRight className={css({ w: '3.5', h: '3.5', color: 'fg.subtle' })} />
        <span className={cx(card, css({ px: '3', py: '1.5', color: 'success.fg' }))}>
          <strong>{final}</strong>
          {' '}
          kept
        </span>
      </div>
      {open && <DroppedList items={opened} />}
    </section>
  )
}

function ActivityLog({ entries }: { entries: ReviewLogEntry[] }) {
  const box = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)
  useEffect(() => {
    const element = box.current
    if (element && pinned.current)
      element.scrollTop = element.scrollHeight
  }, [entries.length])
  const tones = { info: TEXT_TONES.accent, success: TEXT_TONES.success, danger: TEXT_TONES.danger }
  return (
    <section className={css({ display: 'flex', flexDir: 'column', gap: '2' })}>
      <h3 className={sectionTitle}>Activity</h3>
      <div
        ref={box}
        onScroll={(event) => {
          const element = event.currentTarget
          pinned.current = element.scrollHeight - element.scrollTop - element.clientHeight < LOG_PIN_DISTANCE
        }}
        className={cx(card, css({ maxH: '240px', overflowY: 'auto', fontFamily: 'mono', fontSize: 'xs' }))}
      >
        {entries.length === 0
          ? <p className={css({ color: 'fg.muted' })}>Nothing yet.</p>
          : entries.map((entry, index) => (
              <div key={`${entry.at}-${index}`} className={css({ display: 'grid', gridTemplateColumns: '64px minmax(0, 160px) 1fr', gap: '3', py: '0.5', md: { gridTemplateColumns: '64px 220px 1fr' } })}>
                <span className={css({ color: 'fg.subtle', fontVariantNumeric: 'tabular-nums' })}>{clockTime(entry.at)}</span>
                <span className={cx(css({ truncate: true, fontWeight: 'semibold' }), tones[entry.tone])} title={entry.source}>{entry.source}</span>
                <span className={css({ color: 'fg.default', wordBreak: 'break-word' })}>{entry.text}</span>
              </div>
            ))}
      </div>
    </section>
  )
}

interface RunViewProps {
  state: ReviewRunStateLike
  now: number
  onOpenAgent: (agent: ReviewAgent) => void
}

export function RunView({ state, now, onOpenAgent }: RunViewProps) {
  const [picked, setPicked] = useState<string | null>(null)
  const running = state.status === 'running'
  const selectedId = picked ?? defaultStageId(state.stages)
  const selected = state.stages.find(stage => stage.id === selectedId)
  const totals = runTotals(state.agents)
  const liveAgents = state.agents.filter(isLive).length
  const elapsed = secondsBetween(state.startedAt, running ? null : state.finishedAt, now)
  const findings = running ? state.stages.find(stage => stage.id === 'find')?.detail ?? '…' : String(state.findings.length)
  const usageHint = `In ${totals.usage.input.toLocaleString('en')}, out ${totals.usage.output.toLocaleString('en')}, cache read ${totals.usage.cacheRead.toLocaleString('en')}, cache write ${totals.usage.cacheWrite.toLocaleString('en')}`

  return (
    <div className={css({ display: 'flex', flexDir: 'column', gap: '5' })}>
      <div className={css({ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: '2.5' })}>
        <StatTile label="Status" value={STATUS_LABELS[state.status] ?? state.status} tone={state.status === 'error' ? 'danger' : undefined} />
        <StatTile label="Time" value={elapsed === null ? '…' : formatSeconds(elapsed)} />
        <StatTile label="Agents" value={running ? `${liveAgents} of ${totals.agents} running` : String(totals.agents)} />
        <StatTile label="Steps used" value={String(totals.steps)} />
        <StatTile label="Tokens" value={formatTokens(totalTokens(totals.usage))} hint={usageHint} />
        <StatTile label="Cost" value={formatCost(totals.costUsd)} hint="What the API would charge. On a Claude plan, this is not what you pay." />
        <StatTile label="Findings" value={findings} />
        <StatTile label="Out of steps" value={String(totals.limitHits)} tone={totals.limitHits ? 'warning' : undefined} />
      </div>
      {state.status === 'error' && state.error && <p className={css({ color: 'danger.fg', fontSize: 'sm', wordBreak: 'break-word' })}>{state.error}</p>}
      <LimitWarning agents={state.agents} />
      <div className={css({ display: 'grid', gap: '5', gridTemplateColumns: '1fr', md: { gridTemplateColumns: 'minmax(220px, 290px) minmax(0, 1fr)' } })}>
        <section className={css({ display: 'flex', flexDir: 'column', gap: '2.5' })}>
          <h3 className={sectionTitle}>Steps</h3>
          <StageList stages={state.stages} agents={state.agents} selected={selectedId} onSelect={setPicked} />
        </section>
        <AgentPanel stage={selected} agents={state.agents.filter(agent => agent.stage === selectedId)} now={now} onOpenAgent={onOpenAgent} />
      </div>
      <Funnel state={state} />
      <ActivityLog entries={state.log} />
    </div>
  )
}

export function modeLabel(mode: string) {
  return isAgenticMode(mode) ? AGENTIC_MODE_INFO[mode].label : mode
}
