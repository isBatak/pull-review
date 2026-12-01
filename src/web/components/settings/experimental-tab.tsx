import type { AppSettings } from '../../lib/settings'
import { FlaskConical } from 'lucide-react'
import { css } from 'styled-system/css'
import { badge } from 'styled-system/recipes'
import { Checkbox } from '../ui/checkbox'

interface ExperimentalTabProps {
  settings: AppSettings
  onChange: (patch: Partial<AppSettings>) => void
}

export function ExperimentalTab({ settings, onChange }: ExperimentalTabProps) {
  const toggleAgentic = (experimentalAgenticReview: boolean) => onChange({ experimentalAgenticReview })

  return (
    <div className={css({ display: 'flex', flexDir: 'column', gap: '6' })}>
      <div className={css({ display: 'flex', alignItems: 'flex-start', gap: '2', p: '3', fontSize: 'sm', bg: 'bg.subtle', borderWidth: '1px', borderColor: 'border.default', borderRadius: 'md', color: 'fg.muted', '& svg': { w: '4', h: '4', mt: '0.5', flexShrink: 0, color: 'warning.fg' } })}>
        <FlaskConical />
        <p>These features are still being built. They may change, break or go away.</p>
      </div>
      <div>
        <span className={css({ display: 'inline-flex', alignItems: 'center', gap: '2', fontSize: 'sm' })}>
          <Checkbox checked={settings.experimentalAgenticReview} onCheckedChange={toggleAgentic} label="Turn on Agentic review" />
          <span className={css({ cursor: 'pointer', userSelect: 'none', fontWeight: 'medium' })} onClick={() => toggleAgentic(!settings.experimentalAgenticReview)}>Agentic review</span>
          <span className={badge({ tone: 'warning' })}>Experimental</span>
        </span>
        <p className={css({ fontSize: 'xs', color: 'fg.subtle', mt: '1.5' })}>
          Adds an Agentic review tab next to Review in the Claude panel. Claude agents look for problems, then a separate agent tries to prove each one wrong. It uses more tokens than a normal review.
        </p>
      </div>
    </div>
  )
}
