import type { AgentStatus, StageStatus } from '../../../shared/agentic-review'
import type { ReactNode } from 'react'
import { Check, Minus, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { css, cx } from 'styled-system/css'
import { ActiveRing } from '../thinking-timeline'

export type Tone = 'accent' | 'warning' | 'success' | 'danger' | 'neutral'

export const AGENT_BADGES: Record<AgentStatus, { label: string, tone: Tone }> = {
  running: { label: 'Running', tone: 'accent' },
  answering: { label: 'Answering', tone: 'warning' },
  done: { label: 'Done', tone: 'success' },
  failed: { label: 'Failed', tone: 'danger' },
  stopped: { label: 'Stopped', tone: 'neutral' },
}

export const TEXT_TONES: Record<Tone, string> = {
  accent: css({ color: 'accent.fg' }),
  warning: css({ color: 'warning.fg' }),
  success: css({ color: 'success.fg' }),
  danger: css({ color: 'danger.fg' }),
  neutral: css({ color: 'fg.muted' }),
}

const BAR_FILLS: Record<Tone, string> = {
  accent: css({ bg: 'accent.default' }),
  warning: css({ bg: 'warning.fg' }),
  success: css({ bg: 'success.fg' }),
  danger: css({ bg: 'danger.fg' }),
  neutral: css({ bg: 'fg.subtle' }),
}

export const sectionTitle = css({ fontSize: 'sm', fontWeight: 'semibold' })
export const mutedText = css({ fontSize: 'xs', color: 'fg.muted' })
export const card = css({ p: '3', bg: 'bg.surface', borderWidth: '1px', borderColor: 'border.default', borderRadius: 'lg', minW: '0' })
export const codeBlock = css({ m: '0', p: '3', maxH: '420px', overflow: 'auto', bg: 'bg.surface', borderWidth: '1px', borderColor: 'border.default', borderRadius: 'lg', fontFamily: 'mono', fontSize: 'xs', whiteSpace: 'pre-wrap', wordBreak: 'break-word' })
export const textArea = css({ w: 'full', minH: '160px', p: '3', bg: 'bg.surface', color: 'fg.default', borderWidth: '1px', borderColor: 'border.default', borderRadius: 'lg', fontFamily: 'mono', fontSize: 'xs', resize: 'vertical', outline: 'none', _focus: { borderColor: 'accent.default' } })

export function useNow(running: boolean) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!running)
      return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [running])
  return now
}

export function secondsBetween(start: string | null, end: string | null, now: number) {
  if (!start)
    return null
  return Math.max(0, Math.round(((end ? new Date(end).getTime() : now) - new Date(start).getTime()) / 1000))
}

export function clockTime(at: string) {
  return new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
}

export function dateTime(at: string | null) {
  return at ? new Date(at).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) : '…'
}

export function approxTokens(text: string) {
  return Math.round(text.length / 4)
}

export function ProgressBar({ value, total, tone = 'accent' }: { value: number, total: number, tone?: Tone }) {
  const percent = total > 0 ? Math.min(100, Math.round((value / total) * 100)) : 0
  return (
    <div role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={value} className={css({ h: '1.5', w: 'full', bg: 'bg.muted', borderRadius: 'full', overflow: 'hidden' })}>
      <div className={cx(css({ h: 'full', borderRadius: 'full', transition: 'width 0.3s ease' }), BAR_FILLS[tone])} style={{ width: `${percent}%` }} />
    </div>
  )
}

export function StageIcon({ status }: { status: StageStatus }) {
  const box = css({ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', w: '5', h: '5', flexShrink: 0, borderRadius: 'full', '& svg': { w: '3', h: '3', strokeWidth: 3 } })
  if (status === 'running')
    return <span className={box}><ActiveRing /></span>
  if (status === 'done')
    return <span className={cx(box, css({ bg: 'accent.default', color: 'fg.onAccent' }))}><Check /></span>
  if (status === 'failed')
    return <span className={cx(box, css({ bg: 'danger.subtle', color: 'danger.fg' }))}><X /></span>
  if (status === 'skipped')
    return <span className={cx(box, css({ bg: 'bg.muted', color: 'fg.subtle' }))}><Minus /></span>
  return <span className={cx(box, css({ borderWidth: '1.5px', borderColor: 'border.default' }))} />
}

export function StatTile({ label, value, hint, tone }: { label: string, value: ReactNode, hint?: string, tone?: Tone }) {
  return (
    <div className={cx(card, css({ display: 'flex', flexDir: 'column', gap: '0.5', px: '3', py: '2' }))} title={hint}>
      <span className={css({ fontSize: '2xs', color: 'fg.subtle', textTransform: 'uppercase', letterSpacing: 'wide' })}>{label}</span>
      <span className={cx(css({ fontSize: 'md', fontWeight: 'semibold', fontVariantNumeric: 'tabular-nums', truncate: true }), tone ? TEXT_TONES[tone] : undefined)}>{value}</span>
    </div>
  )
}

export function KeyValues({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className={css({ display: 'grid', gridTemplateColumns: 'max-content 1fr', columnGap: '4', rowGap: '1.5', fontSize: 'xs' })}>
      {items.map(([key, value]) => (
        <div key={key} className={css({ display: 'contents' })}>
          <dt className={css({ color: 'fg.subtle' })}>{key}</dt>
          <dd className={css({ fontFamily: 'mono', wordBreak: 'break-word' })}>{value}</dd>
        </div>
      ))}
    </dl>
  )
}
