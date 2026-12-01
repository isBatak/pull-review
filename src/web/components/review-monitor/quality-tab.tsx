import type { SourceStats } from '../../../shared/agentic-review'
import type { MrRef } from '../../../shared/types'
import { useQuery } from '@tanstack/react-query'
import { css, cx } from 'styled-system/css'
import { findingSourceLabel } from '../../../shared/agentic-review'
import { mrKey } from '../../../shared/mr-ref'
import { api } from '../../lib/api'
import { card, mutedText, ProgressBar, TEXT_TONES } from './parts'

const cell = css({ px: '2.5', py: '2', textAlign: 'left', borderBottomWidth: '1px', borderColor: 'border.default', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' })
const headCell = cx(cell, css({ fontSize: '2xs', color: 'fg.subtle', fontWeight: 'semibold', textTransform: 'uppercase', letterSpacing: 'wide' }))

function percent(part: number, whole: number) {
  return whole ? `${Math.round((part / whole) * 100)}%` : '–'
}

function StatsTable({ stats }: { stats: SourceStats[] }) {
  return (
    <div className={cx(card, css({ p: '0', overflowX: 'auto' }))}>
      <table className={css({ w: 'full', borderCollapse: 'collapse', fontSize: 'xs' })}>
        <thead>
          <tr>
            {['Found by', 'Found', 'Kept', 'Kept rate', 'Good', 'Bad', 'Good rate'].map(label => <th key={label} className={headCell}>{label}</th>)}
          </tr>
        </thead>
        <tbody>
          {stats.map((item) => {
            const rated = item.good + item.bad
            return (
              <tr key={item.source}>
                <td className={cell}>{findingSourceLabel(item.source)}</td>
                <td className={cell}>{item.found}</td>
                <td className={cell}>{item.kept}</td>
                <td className={cell}>
                  <span className={css({ display: 'flex', alignItems: 'center', gap: '2', minW: '120px' })}>
                    <ProgressBar value={item.kept} total={item.found} />
                    {percent(item.kept, item.found)}
                  </span>
                </td>
                <td className={cx(cell, TEXT_TONES.success)}>{item.good}</td>
                <td className={cx(cell, TEXT_TONES.danger)}>{item.bad}</td>
                <td className={cell}>{rated ? percent(item.good, rated) : '–'}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

export function QualityTab({ mrRef, refreshKey }: { mrRef: MrRef, refreshKey: string }) {
  const query = useQuery({ queryKey: ['review-stats', mrKey(mrRef), refreshKey], queryFn: () => api.reviewStats('agentic', mrRef) })
  return (
    <div className={css({ display: 'flex', flexDir: 'column', gap: '4' })}>
      <p className={mutedText}>
        Which agent found each finding, over all saved runs of this merge request. Kept means it survived the checks and became a comment. Rate kept findings with the thumbs in the Agentic review tab to fill in Good and Bad. A source with a low kept rate wastes money. A source with many bad ratings needs a better prompt.
      </p>
      {query.error && <p className={css({ color: 'danger.fg', fontSize: 'sm' })}>{query.error.message}</p>}
      {query.data && (query.data.length ? <StatsTable stats={query.data} /> : <p className={mutedText}>No findings in saved runs yet.</p>)}
      {!query.data && !query.error && <p className={mutedText}>Loading…</p>}
    </div>
  )
}
