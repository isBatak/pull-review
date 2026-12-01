import type { Discussion } from '../../../../shared/types'
import { describe, expect, it } from 'vitest'
import { contextRules } from '../../model-profile'
import { sampleFile, sampleWorkspace } from '../../test-context'
import { appliesToAny, changedFiles, instructionScope, previousDecisions } from '.'

function discussion(overrides: Partial<Discussion> & { body: string, resolved?: boolean, newLine?: number | null }): Discussion {
  return {
    id: overrides.id ?? 'd1',
    individualNote: false,
    resolvable: overrides.resolvable ?? true,
    resolved: overrides.resolved ?? false,
    position: { oldPath: 'src/cart.ts', newPath: 'src/cart.ts', oldLine: null, newLine: overrides.newLine ?? 3, headSha: 'head' } as Discussion['position'],
    notes: [{ id: 1, body: overrides.body, author: { id: 2, username: 'rev', name: 'Rev', avatarUrl: null, webUrl: '' }, createdAt: '2026-11-02T10:00:00Z', updatedAt: '', system: false, resolvable: true, resolved: false, resolvedBy: null, position: null }],
  }
}

describe('collect context', () => {
  it('cuts long diffs in the minimal context band', () => {
    const workspace = sampleWorkspace({ files: [sampleFile({ diff: `@@ -1,1 +1,400 @@\n${Array.from({ length: 400 }, (_, i) => `+line ${i}`).join('\n')}` })] })
    const [file] = changedFiles({ workspace, rules: contextRules('minimal') })
    expect(file!.numberedDiff.length).toBeLessThan(4_200)
    expect(file!.numberedDiff).toContain('diff truncated to 4000 chars')
  })

  it('turns resolvable threads into earlier decisions, newest first', () => {
    const files = changedFiles({ workspace: sampleWorkspace(), rules: contextRules('full') })
    const decisions = previousDecisions([
      discussion({ id: 'old', body: 'Round to cents.', resolved: true }),
      { ...discussion({ id: 'new', body: 'Guard empty carts.' }), notes: [{ ...discussion({ body: 'Guard empty carts.' }).notes[0]!, createdAt: '2026-11-05T10:00:00Z' }] },
      discussion({ id: 'chat', body: 'Thanks!', resolvable: false }),
    ], files)
    expect(decisions.map(item => item.id)).toEqual(['new', 'old'])
    expect(decisions[1]).toMatchObject({ file: 'src/cart.ts', start: 3, outcome: 'resolved', code: '  return Math.round(sum)' })
  })

  it('scopes instruction files to their folder', () => {
    expect(instructionScope('CLAUDE.md')).toEqual({ dir: '', appliesTo: '**' })
    expect(instructionScope('apps/web/AGENTS.md')).toEqual({ dir: 'apps/web', appliesTo: 'apps/web/**' })
    expect(appliesToAny('apps/web/AGENTS.md', ['apps/api/x.ts'])).toBe(false)
    expect(appliesToAny('apps/web/AGENTS.md', ['apps/web/x.ts'])).toBe(true)
  })
})
