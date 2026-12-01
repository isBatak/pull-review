import type { ReviewRunStateLike, RunRecord, RunSummary } from '../../../shared/agentic-review'
import type { MrRef } from '../../../shared/types'
import type { ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { GitCompare } from 'lucide-react'
import { useState } from 'react'
import { css, cx } from 'styled-system/css'
import { formatCost, formatTokens, runTotals, totalTokens } from '../../../shared/agentic-review'
import { mrKey } from '../../../shared/mr-ref'
import { api } from '../../lib/api'
import { formatSeconds } from '../thinking-timeline'
import { Button } from '../ui/button'
import { Checkbox } from '../ui/checkbox'
import { card, dateTime, mutedText, secondsBetween, sectionTitle, TEXT_TONES } from './parts'
import { modeLabel } from './run-view'

const LINE_SLACK = 3

const cell = css({ px: '2.5', py: '2', textAlign: 'left', borderBottomWidth: '1px', borderColor: 'border.default', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' })
const headCell = cx(cell, css({ fontSize: '2xs', color: 'fg.subtle', fontWeight: 'semibold', textTransform: 'uppercase', letterSpacing: 'wide' }))

function duration(summary: Pick<RunSummary, 'startedAt' | 'finishedAt'>) {
  const seconds = secondsBetween(summary.startedAt, summary.finishedAt ?? summary.startedAt, Date.now())
  return seconds === null ? '…' : formatSeconds(seconds)
}

function shortModel(model: string) {
  return model || 'default'
}

function RunsTable({ runs, selected, onToggle, onOpen }: { runs: RunSummary[], selected: string[], onToggle: (id: string) => void, onOpen: (id: string) => void }) {
  return (
    <div className={cx(card, css({ p: '0', overflowX: 'auto' }))}>
      <table className={css({ w: 'full', borderCollapse: 'collapse', fontSize: 'xs' })}>
        <thead>
          <tr>
            <th className={headCell}><span className={css({ srOnly: true })}>Compare</span></th>
            {['Started', 'Mode', 'Model', 'Status', 'Time', 'Agents', 'Tokens', 'Cost', 'Findings', 'Dropped', 'Out of steps', ''].map(label => <th key={label} className={headCell}>{label}</th>)}
          </tr>
        </thead>
        <tbody>
          {runs.map(run => (
            <tr key={run.id} className={css({ _hover: { bg: 'bg.muted' } })}>
              <td className={cell}>
                <Checkbox checked={selected.includes(run.id)} onCheckedChange={() => onToggle(run.id)} label={`Compare the run from ${dateTime(run.startedAt)}`} />
              </td>
              <td className={cell}>{dateTime(run.startedAt)}</td>
              <td className={cell} title={run.plan ?? undefined}>{modeLabel(run.mode)}</td>
              <td className={cell}>{`${shortModel(run.model)}${run.effort ? ` · ${run.effort}` : ''}`}</td>
              <td className={cx(cell, run.status === 'error' ? TEXT_TONES.danger : undefined)}>{run.status}</td>
              <td className={cell}>{duration(run)}</td>
              <td className={cell}>{run.totals.agents}</td>
              <td className={cell}>{formatTokens(totalTokens(run.totals.usage))}</td>
              <td className={cell}>{formatCost(run.totals.costUsd)}</td>
              <td className={cell}>{run.findings}</td>
              <td className={cell}>{run.dropped}</td>
              <td className={cx(cell, run.totals.limitHits ? TEXT_TONES.warning : undefined)}>{run.totals.limitHits}</td>
              <td className={cell}><Button size="xs" variant="ghost" onClick={() => onOpen(run.id)}>Open</Button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

type Finding = ReviewRunStateLike['findings'][number]

function sameFinding(a: Finding, b: Finding) {
  return a.path === b.path && Math.abs(a.startLine - b.startLine) <= LINE_SLACK
}

function compareFindings(a: Finding[], b: Finding[]) {
  const both = a.filter(item => b.some(other => sameFinding(item, other)))
  return {
    both,
    onlyA: a.filter(item => !b.some(other => sameFinding(item, other))),
    onlyB: b.filter(item => !a.some(other => sameFinding(item, other))),
  }
}

function FindingList({ title, items }: { title: string, items: Finding[] }) {
  return (
    <section className={cx(card, css({ display: 'flex', flexDir: 'column', gap: '2' }))}>
      <h4 className={sectionTitle}>{`${title} (${items.length})`}</h4>
      {items.length === 0
        ? <p className={mutedText}>None.</p>
        : (
            <ul className={css({ display: 'flex', flexDir: 'column', gap: '1.5', fontSize: 'xs' })}>
              {items.map((item, index) => (
                <li key={`${item.path}-${item.startLine}-${index}`}>
                  <span className={css({ fontFamily: 'mono', color: 'fg.subtle' })}>{`${item.path}:${item.startLine} `}</span>
                  {item.title}
                </li>
              ))}
            </ul>
          )}
    </section>
  )
}

function Compare({ a, b }: { a: RunRecord, b: RunRecord }) {
  const rows: [string, ReactNode, ReactNode][] = [
    ['Started', dateTime(a.summary.startedAt), dateTime(b.summary.startedAt)],
    ['Mode', a.summary.plan ?? modeLabel(a.summary.mode), b.summary.plan ?? modeLabel(b.summary.mode)],
    ['Model', `${shortModel(a.summary.model)} · ${a.summary.effort || 'default'}`, `${shortModel(b.summary.model)} · ${b.summary.effort || 'default'}`],
    ['Commit', a.summary.headSha?.slice(0, 8) ?? '…', b.summary.headSha?.slice(0, 8) ?? '…'],
    ['Time', duration(a.summary), duration(b.summary)],
    ['Agents', a.summary.totals.agents, b.summary.totals.agents],
    ['Steps used', a.summary.totals.steps, b.summary.totals.steps],
    ['Tokens', formatTokens(totalTokens(a.summary.totals.usage)), formatTokens(totalTokens(b.summary.totals.usage))],
    ['Cost', formatCost(a.summary.totals.costUsd), formatCost(b.summary.totals.costUsd)],
    ['Out of steps', a.summary.totals.limitHits, b.summary.totals.limitHits],
    ['Findings kept', a.summary.findings, b.summary.findings],
    ['Dropped', a.summary.dropped, b.summary.dropped],
  ]
  const stages = a.state.stages.map(stage => stage.id)
  const stageRow = (record: RunRecord, id: string) => {
    const agents = record.state.agents.filter(agent => agent.stage === id)
    if (!agents.length)
      return '–'
    const totals = runTotals(agents)
    return `${agents.length} · ${formatTokens(totalTokens(totals.usage))} · ${formatCost(totals.costUsd)}${totals.limitHits ? ` · ${totals.limitHits} out of steps` : ''}`
  }
  const keptA = a.state.findings.filter(item => item.status !== 'dismissed')
  const keptB = b.state.findings.filter(item => item.status !== 'dismissed')
  const findings = compareFindings(keptA, keptB)
  const sameCommit = a.summary.headSha === b.summary.headSha

  return (
    <div className={css({ display: 'flex', flexDir: 'column', gap: '4' })}>
      {!sameCommit && <p className={cx(mutedText, TEXT_TONES.warning)}>These runs reviewed different commits, so some differences come from the code, not the review.</p>}
      <div className={cx(card, css({ p: '0', overflowX: 'auto' }))}>
        <table className={css({ w: 'full', borderCollapse: 'collapse', fontSize: 'xs' })}>
          <thead>
            <tr>
              <th className={headCell} />
              <th className={headCell}>Run A</th>
              <th className={headCell}>Run B</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, left, right]) => (
              <tr key={label}>
                <td className={cx(cell, css({ color: 'fg.subtle' }))}>{label}</td>
                <td className={cell}>{left}</td>
                <td className={cell}>{right}</td>
              </tr>
            ))}
            {stages.map(id => (
              <tr key={id}>
                <td className={cx(cell, css({ color: 'fg.subtle' }))}>{a.state.stages.find(stage => stage.id === id)?.label ?? id}</td>
                <td className={cell}>{stageRow(a, id)}</td>
                <td className={cell}>{stageRow(b, id)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className={css({ display: 'grid', gap: '3', gridTemplateColumns: '1fr', md: { gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' } })}>
        <FindingList title="Found by both" items={findings.both} />
        <FindingList title="Only run A" items={findings.onlyA} />
        <FindingList title="Only run B" items={findings.onlyB} />
      </div>
    </div>
  )
}

function CompareRuns({ mrRef, ids }: { mrRef: MrRef, ids: [string, string] }) {
  const key = mrKey(mrRef)
  const first = useQuery({ queryKey: ['review-run', key, ids[0]], queryFn: () => api.reviewRun('agentic', mrRef, ids[0]) })
  const second = useQuery({ queryKey: ['review-run', key, ids[1]], queryFn: () => api.reviewRun('agentic', mrRef, ids[1]) })
  if (first.error || second.error)
    return <p className={css({ color: 'danger.fg', fontSize: 'sm' })}>{(first.error ?? second.error)!.message}</p>
  if (!first.data || !second.data)
    return <p className={mutedText}>Loading…</p>
  const [a, b] = [first.data, second.data].sort((x, y) => (x.summary.startedAt ?? '').localeCompare(y.summary.startedAt ?? ''))
  return <Compare a={a!} b={b!} />
}

interface RunsTabProps {
  mrRef: MrRef
  refreshKey: string
  onOpen: (runId: string) => void
}

export function RunsTab({ mrRef, refreshKey, onOpen }: RunsTabProps) {
  const [selected, setSelected] = useState<string[]>([])
  const [comparing, setComparing] = useState(false)
  const query = useQuery({ queryKey: ['review-runs', mrKey(mrRef), refreshKey], queryFn: () => api.reviewRuns('agentic', mrRef) })

  function toggle(id: string) {
    setComparing(false)
    setSelected(current => current.includes(id) ? current.filter(item => item !== id) : [...current, id].slice(-2))
  }

  if (query.error)
    return <p className={css({ color: 'danger.fg', fontSize: 'sm' })}>{query.error.message}</p>
  if (!query.data)
    return <p className={mutedText}>Loading…</p>
  if (!query.data.length)
    return <p className={mutedText}>No saved runs yet. Each agentic review you run from now on is saved here, with its prompts and answers.</p>

  return (
    <div className={css({ display: 'flex', flexDir: 'column', gap: '4' })}>
      <div className={css({ display: 'flex', alignItems: 'center', gap: '3', flexWrap: 'wrap' })}>
        <p className={cx(mutedText, css({ flex: '1', minW: '200px' }))}>The last 30 runs of this merge request. Open one to see how it ran, or tick two to compare them. Try the same commit with a different mode or model.</p>
        <Button size="sm" variant="outline" disabled={selected.length !== 2} onClick={() => setComparing(true)}>
          <GitCompare />
          Compare
          {selected.length ? ` (${selected.length}/2)` : ''}
        </Button>
      </div>
      <RunsTable runs={query.data} selected={selected} onToggle={toggle} onOpen={onOpen} />
      {comparing && selected.length === 2 && <CompareRuns mrRef={mrRef} ids={[selected[0]!, selected[1]!]} />}
    </div>
  )
}
