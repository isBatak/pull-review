import type { AgenticMode, FindingRating, MergeRequestSize } from '../../shared/agentic-review'
import type { AnyReviewMode, ReviewFinding, ReviewKind, ReviewRunState } from '../../shared/claude-review'
import type { ThinkingStep } from '../../shared/thinking-steps'
import type { AppSettings } from '../lib/settings'
import type { ReactNode } from 'react'
import type { ThinkingOutcome } from './thinking-timeline'
import { Activity, Info, MessageSquarePlus, RotateCcw, Sparkles, Square, ThumbsDown, ThumbsUp } from 'lucide-react'
import { useMemo, useState } from 'react'
import { css } from 'styled-system/css'
import { badge } from 'styled-system/recipes'
import { AGENTIC_MODE_INFO, AGENTIC_MODES, mergeRequestSize, stageProgress, suggestedAgenticMode } from '../../shared/agentic-review'
import { conventionalPrefix, FINDING_SEVERITIES, findingComment, findingPostBody, REVIEW_MODE_INFO, REVIEW_MODES } from '../../shared/claude-review'
import { stepsFromTools } from '../../shared/thinking-steps'
import { useClaudeReviewControls } from '../lib/claude-review'
import { useLocalRepo } from '../lib/local-repos'
import { MODEL_OPTIONS } from '../lib/model-options'
import { useReviewSignature, useSettings } from '../lib/settings'
import { SeverityBadge } from './finding-card'
import { useReview, useReviewActions } from './review-context'
import { ReviewMonitorDialog } from './review-monitor-dialog'
import { ThinkingTimeline } from './thinking-timeline'
import { Button, IconButton, WithTooltip } from './ui/button'
import { Checkbox } from './ui/checkbox'
import { EffortSlider } from './ui/effort-slider'
import { Markdown } from './ui/markdown'
import { Segmented } from './ui/segmented'
import { Select } from './ui/select'

type PostState = { kind: 'idle' } | { kind: 'confirm' } | { kind: 'posting', done: number, total: number } | { kind: 'done', failed: string[] }

function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`
}

function stageSteps(state: ReviewRunState): ThinkingStep[] {
  return state.stages
    .filter(stage => stage.status !== 'waiting' && !(stage.status === 'skipped' && !stage.detail))
    .map((stage) => {
      const suffix = stage.status === 'skipped' ? ', skipped' : stage.status === 'failed' ? ', failed' : ''
      const detail = stage.detail ? `: ${stage.detail}` : ''
      return {
        id: stage.id,
        kind: 'other',
        doneLabel: `${stage.label}${detail}${suffix}`,
        activeLabel: `${stage.label}${stageProgress(stage)}${detail}`,
        items: stage.items,
      }
    })
}

function reviewSteps(state: ReviewRunState): ThinkingStep[] {
  const steps = state.stages.length ? stageSteps(state) : stepsFromTools(state.tools, 'the review')
  if (state.posting) {
    const { done, total } = state.posting
    steps.push({ id: 'posting', kind: 'post', doneLabel: `Posted ${plural(done, 'comment', 'comments')} to GitLab`, activeLabel: `Posting comments to GitLab, ${Math.min(done + 1, total)} of ${total}`, items: [] })
  }
  else if (state.findings.some(finding => finding.status === 'posted')) {
    const posted = state.findings.filter(finding => finding.status === 'posted').length
    steps.push({ id: 'posted', kind: 'post', doneLabel: `Posted ${plural(posted, 'comment', 'comments')} to GitLab`, activeLabel: '', items: [] })
  }
  return steps
}

function reviewOutcome(state: ReviewRunState): ThinkingOutcome {
  if (state.status === 'running')
    return 'running'
  if (state.status === 'done')
    return 'done'
  return state.status === 'error' ? 'error' : 'stopped'
}

function Emphasized({ text }: { text: string }) {
  return text.split('**').map((part, index) => index % 2 ? <strong key={index}>{part}</strong> : part)
}

function modeItems<T extends AnyReviewMode>(modes: readonly T[], info: Record<T, { label: string, description: string }>) {
  return modes.map(mode => ({
    value: mode,
    label: (
      <>
        {info[mode].label}
        <WithTooltip label={<Emphasized text={info[mode].description} />}>
          <span aria-label={`About ${info[mode].label}`} className={css({ display: 'inline-flex', color: 'fg.subtle', _hover: { color: 'fg.default' }, '& svg': { w: '3', h: '3' } })}>
            <Info />
          </span>
        </WithTooltip>
      </>
    ),
  }))
}

interface PanelVariant {
  items: { value: AnyReviewMode, label: ReactNode }[]
  info: Record<string, { label: string, description: string }>
  mode: (settings: AppSettings) => AnyReviewMode
  modePatch: (mode: AnyReviewMode) => Partial<AppSettings>
  intro: (autoPost: boolean) => string
  start: string
}

const VARIANTS: Record<ReviewKind, PanelVariant> = {
  single: {
    items: modeItems(REVIEW_MODES, REVIEW_MODE_INFO),
    info: REVIEW_MODE_INFO,
    mode: settings => settings.reviewMode,
    modePatch: mode => ({ reviewMode: mode as AppSettings['reviewMode'] }),
    intro: autoPost => autoPost
      ? 'Claude reads the changes and posts each comment to GitLab from your account, without a chance to edit them first.'
      : 'Claude reads the changes and adds draft comments on the lines. Edit the drafts in the diff, then post them. Nothing goes to GitLab before that.',
    start: 'Review with Claude',
  },
  agentic: {
    items: modeItems<AgenticMode>(AGENTIC_MODES, AGENTIC_MODE_INFO),
    info: AGENTIC_MODE_INFO,
    mode: settings => settings.agenticReviewMode,
    modePatch: mode => ({ agenticReviewMode: mode as AgenticMode }),
    intro: autoPost => autoPost
      ? 'Claude agents look for problems, a second agent tries to prove each one wrong, and what survives is posted to GitLab from your account right away.'
      : 'Claude agents look for problems, then a second agent tries to prove each one wrong. What survives shows up as draft comments in the diff. Nothing goes to GitLab before you post.',
    start: 'Run agentic review',
  },
}

function RatingButtons({ finding, onRate }: { finding: ReviewFinding, onRate: (rating: FindingRating | null) => void }) {
  const rating = finding.rating ?? null
  return (
    <span className={css({ display: 'flex', flexDir: 'column', gap: '0.5', pt: '1.5', '& [aria-pressed=true]': { color: 'accent.fg', bg: 'accent.subtle' } })}>
      <IconButton size="xs" label={rating === 'good' ? 'Clear the rating' : 'A good finding'} aria-pressed={rating === 'good'} onClick={() => onRate(rating === 'good' ? null : 'good')}><ThumbsUp /></IconButton>
      <IconButton size="xs" label={rating === 'bad' ? 'Clear the rating' : 'A bad finding'} aria-pressed={rating === 'bad'} onClick={() => onRate(rating === 'bad' ? null : 'bad')}><ThumbsDown /></IconButton>
    </span>
  )
}

function FindingRow({ finding, onJump, onRate }: { finding: ReviewFinding, onJump: () => void, onRate?: (rating: FindingRating | null) => void }) {
  return (
    <li className={css({ display: 'flex', alignItems: 'flex-start', gap: '1' })}>
      <button
        type="button"
        onClick={onJump}
        className={css({ display: 'flex', flexDir: 'column', gap: '1', flex: '1', minW: '0', textAlign: 'left', px: '2.5', py: '2', borderRadius: 'md', cursor: 'pointer', _hover: { bg: 'bg.muted' } })}
      >
        <span className={css({ display: 'flex', alignItems: 'flex-start', gap: '2' })}>
          <SeverityBadge severity={finding.severity} />
          <span className={css({ flex: '1', minW: '0', fontSize: 'sm', fontWeight: 'medium', color: 'fg.default' })}>{finding.title}</span>
        </span>
        <span className={css({ display: 'flex', alignItems: 'center', gap: '2', fontSize: 'xs', color: 'fg.subtle' })}>
          <span className={css({ fontFamily: 'mono', flexShrink: 0 })}>{conventionalPrefix(finding)}</span>
          <span className={css({ fontFamily: 'mono', truncate: true, minW: '0' })}>
            {finding.path}:{finding.startLine === finding.endLine ? finding.endLine : `${finding.startLine}-${finding.endLine}`}
          </span>
          {finding.draft && finding.status !== 'posted' && <span className={badge({ tone: 'accent' })}>Edited</span>}
          <span className={badge({ tone: finding.status === 'posted' ? 'success' : 'neutral' })}>{finding.status === 'posted' ? 'Posted' : 'Draft'}</span>
        </span>
      </button>
      {onRate && <RatingButtons finding={finding} onRate={onRate} />}
    </li>
  )
}

function ModeSuggestion({ size, current, disabled, onUse }: { size: MergeRequestSize, current: AnyReviewMode, disabled: boolean, onUse: (mode: AgenticMode) => void }) {
  const suggestion = suggestedAgenticMode(size)
  const label = AGENTIC_MODE_INFO[suggestion.mode].label
  return (
    <div className={css({ display: 'flex', alignItems: 'center', gap: '2', flexWrap: 'wrap', color: 'fg.muted' })}>
      <span>
        {plural(size.files, 'file', 'files')}
        {', '}
        {plural(size.lines, 'line', 'lines')}
        {' changed. Suggested: '}
        <strong className={css({ color: 'fg.default' })}>{label}</strong>
        {'. '}
        {suggestion.reason}
      </span>
      {current !== suggestion.mode && (
        <Button size="xs" variant="ghost" disabled={disabled} onClick={() => onUse(suggestion.mode)}>
          Use {label}
        </Button>
      )}
    </div>
  )
}

export function ClaudeReviewPanel({ kind }: { kind: ReviewKind }) {
  const variant = VARIANTS[kind]
  const review = useClaudeReviewControls()
  const { mergeRequest, files, projectUrl } = useReview()
  const { create } = useReviewActions()
  const localRepo = useLocalRepo(mergeRequest.ref)
  const [settings, updateSettings] = useSettings()
  const signature = useReviewSignature()
  const [post, setPost] = useState<PostState>({ kind: 'idle' })
  const [error, setError] = useState<string | null>(null)
  const [monitorOpen, setMonitorOpen] = useState(false)
  const state = review?.state
  const steps = useMemo(() => (state ? reviewSteps(state) : []), [state])
  const size = useMemo(() => mergeRequestSize(files), [files])
  if (!review || !state)
    return null

  const { current } = review
  const running = state.status === 'running'
  const listed = current ? state.findings.filter(finding => finding.status !== 'dismissed') : []
  const openFindings = listed.filter(finding => finding.status === 'open')

  async function start() {
    setError(null)
    setPost({ kind: 'idle' })
    try {
      await review!.run({ repoPath: localRepo.path, model: settings.reviewModel, effort: settings.reviewEffort, post: settings.reviewAutoPost, mode: variant.mode(settings), signature })
    }
    catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  async function postAll() {
    const pending = [...openFindings]
    const failed: string[] = []
    const posted: string[] = []
    setPost({ kind: 'posting', done: 0, total: pending.length })
    for (const [index, finding] of pending.entries()) {
      try {
        const file = files.find(item => item.path === finding.path)
        if (!file)
          throw new Error(`${finding.path} is not in the merge request any more.`)
        await create.mutateAsync({ body: findingPostBody(finding, signature), comment: findingComment(finding, file) })
        posted.push(finding.id)
      }
      catch (cause) {
        failed.push(`${finding.path}:${finding.endLine}: ${cause instanceof Error ? cause.message : String(cause)}`)
      }
      setPost({ kind: 'posting', done: index + 1, total: pending.length })
    }
    if (posted.length)
      await review!.setStatus(posted, 'posted').catch(() => null)
    setPost({ kind: 'done', failed })
  }

  const counts = FINDING_SEVERITIES
    .map(severity => ({ severity, count: listed.filter(finding => finding.severity === severity).length }))
    .filter(item => item.count)
  const kept = state.findings.filter(finding => finding.status !== 'dismissed').length
  const finishedMeta = state.status === 'done'
    ? [variant.info[state.mode]?.label, kept ? plural(kept, 'finding', 'findings') : 'no findings', state.dropped ? `${state.dropped} left out` : ''].filter(Boolean).join(' · ')
    : undefined

  return (
    <div className={css({ flex: '1', minH: '0', overflowY: 'auto', display: 'flex', flexDir: 'column', gap: '4', p: '3', fontSize: 'xs' })}>
      <section className={css({ display: 'flex', flexDir: 'column', gap: '2.5', p: '3', bg: 'bg.subtle', borderWidth: '1px', borderColor: 'border.default', borderRadius: 'lg' })}>
        <p className={css({ color: 'fg.muted' })}>
          {variant.intro(settings.reviewAutoPost)}
        </p>
        <div>
          <Segmented<AnyReviewMode> label="Review depth" value={variant.mode(settings)} onChange={mode => updateSettings(variant.modePatch(mode))} items={variant.items} />
        </div>
        {kind === 'agentic' && <ModeSuggestion size={size} current={variant.mode(settings)} disabled={running} onUse={mode => updateSettings(variant.modePatch(mode))} />}
        <div className={css({ display: 'flex', alignItems: 'center', gap: '3', flexWrap: 'wrap' })}>
          <Select variant="compact" label="Model for reviews" value={settings.reviewModel} options={MODEL_OPTIONS} disabled={running} onChange={reviewModel => updateSettings({ reviewModel })} />
          <EffortSlider label="Effort for reviews" value={settings.reviewEffort} disabled={running} onChange={reviewEffort => updateSettings({ reviewEffort })} />
        </div>
        <span className={css({ display: 'inline-flex', alignItems: 'center', gap: '1.5', color: 'fg.muted' })}>
          <Checkbox checked={settings.reviewAutoPost} onCheckedChange={reviewAutoPost => updateSettings({ reviewAutoPost })} label="Post to GitLab right away, without editing" />
          <span className={css({ cursor: 'pointer', userSelect: 'none' })} onClick={() => updateSettings({ reviewAutoPost: !settings.reviewAutoPost })}>Post to GitLab right away, without editing</span>
        </span>
        {running
          ? (
              <Button size="md" onClick={() => void review.stop()}>
                <Square />
                Stop the review
              </Button>
            )
          : (
              <Button size="md" variant="solid" onClick={() => void start()}>
                {state.status === 'idle' ? <Sparkles /> : <RotateCcw />}
                {state.status === 'idle' ? variant.start : 'Review again'}
              </Button>
            )}
        {error && <div className={css({ color: 'danger.fg' })}>{error}</div>}
      </section>

      {kind === 'agentic' && state.status !== 'idle' && (
        <>
          <Button size="sm" variant="outline" onClick={() => setMonitorOpen(true)}>
            <Activity />
            {running ? 'Watch live' : 'Show how it ran'}
          </Button>
          <ReviewMonitorDialog open={monitorOpen} state={state} mrRef={mergeRequest.ref} onClose={() => setMonitorOpen(false)} />
        </>
      )}

      {state.status !== 'idle' && (
        <ThinkingTimeline steps={steps} outcome={reviewOutcome(state)} startedAt={state.startedAt} finishedAt={state.finishedAt} finishedMeta={finishedMeta} />
      )}

      {state.status === 'error' && <div className={css({ color: 'danger.fg', whiteSpace: 'pre-wrap', wordBreak: 'break-word' })}>{state.error}</div>}
      {state.status === 'done' && !current && (
        <div className={css({ color: 'warning.fg' })}>This review is for an older commit. Review again to check the latest changes.</div>
      )}

      {current && state.summary && <Markdown baseUrl={projectUrl} className={css({ color: 'fg.muted' })}>{state.summary}</Markdown>}

      {current && state.postErrors.length > 0 && (
        <div className={css({ color: 'danger.fg' })}>
          These findings could not be posted and are shown in the diff instead:
          <ul className={css({ mt: '1', pl: '4', listStyle: 'disc' })}>
            {state.postErrors.map(reason => <li key={reason}>{reason}</li>)}
          </ul>
        </div>
      )}

      {listed.length > 0 && (
        <section className={css({ display: 'flex', flexDir: 'column', gap: '2' })}>
          <div className={css({ display: 'flex', alignItems: 'center', gap: '2', flexWrap: 'wrap' })}>
            <h3 className={css({ fontSize: 'sm', fontWeight: 'semibold' })}>Findings</h3>
            {counts.map(item => (
              <span key={item.severity} className={css({ display: 'inline-flex', alignItems: 'center', gap: '1', color: 'fg.muted' })}>
                <SeverityBadge severity={item.severity} />
                {item.count}
              </span>
            ))}
          </div>
          {openFindings.length > 0 && post.kind === 'idle' && (
            <Button size="sm" variant="success" onClick={() => setPost({ kind: 'confirm' })}>
              <MessageSquarePlus />
              Post {plural(openFindings.length, 'draft', 'drafts')} to GitLab
            </Button>
          )}
          {post.kind === 'confirm' && (
            <div className={css({ display: 'flex', alignItems: 'center', gap: '1.5', flexWrap: 'wrap' })}>
              Post {plural(openFindings.length, 'comment', 'comments')} as you?
              <Button size="xs" variant="success" onClick={() => void postAll()}>Post</Button>
              <Button size="xs" variant="ghost" onClick={() => setPost({ kind: 'idle' })}>Cancel</Button>
            </div>
          )}
          {post.kind === 'posting' && <div className={css({ color: 'fg.muted' })}>Posting {Math.min(post.done + 1, post.total)} of {post.total}…</div>}
          {post.kind === 'done' && post.failed.length > 0 && (
            <ul className={css({ pl: '4', listStyle: 'disc', color: 'danger.fg' })}>
              {post.failed.map(reason => <li key={reason}>{reason}</li>)}
            </ul>
          )}
          <ul className={css({ display: 'flex', flexDir: 'column', mx: '-2.5' })}>
            {listed.map(finding => <FindingRow key={finding.id} finding={finding} onJump={() => review.jumpTo(finding.id)} onRate={kind === 'agentic' ? rating => void review.setRating([finding.id], rating) : undefined} />)}
          </ul>
        </section>
      )}
    </div>
  )
}
