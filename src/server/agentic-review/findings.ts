import type { ChatToolUse } from '../../shared/chat'
import type { Finding } from './types'

export function findingSchema(labels: readonly string[], withRevisions: boolean) {
  return {
    type: 'object',
    additionalProperties: false,
    properties: {
      notes: { type: 'string' },
      suggestions: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            label: { type: 'string', enum: [...labels] },
            relevantFile: { type: 'string' },
            relevantLinesStart: { type: 'number' },
            relevantLinesEnd: { type: 'number' },
            suggestionContent: { type: 'string' },
            ...(withRevisions ? { revisesSuggestionId: { type: 'string' } } : {}),
          },
          required: ['label', 'relevantFile', 'relevantLinesStart', 'relevantLinesEnd', 'suggestionContent'],
        },
      },
    },
    required: ['suggestions'],
  }
}

export function normalizePath(path: string, repoDir: string | null) {
  let result = path.trim().replaceAll('\\', '/')
  if (repoDir && result.startsWith(`${repoDir}/`))
    result = result.slice(repoDir.length + 1)
  return result.replace(/^\.\//, '').replace(/^\/+/, '')
}

function asNumber(value: unknown) {
  const number = typeof value === 'string' ? Number(value) : value
  return typeof number === 'number' && Number.isFinite(number) && number > 0 ? Math.floor(number) : null
}

function asText(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

export function parseFindings(output: unknown, producedBy: string, repoDir: string | null): Finding[] {
  if (typeof output !== 'object' || output === null)
    return []
  let suggestions = (output as { suggestions?: unknown }).suggestions
  if (typeof suggestions === 'string') {
    try {
      suggestions = JSON.parse(suggestions) as unknown
    }
    catch {
      return []
    }
  }
  if (!Array.isArray(suggestions))
    return []
  return suggestions.flatMap((item: unknown) => {
    if (typeof item !== 'object' || item === null)
      return []
    const raw = item as Record<string, unknown>
    const file = asText(raw.relevantFile)
    const content = asText(raw.suggestionContent) ?? asText(raw.oneSentenceSummary)
    if (!file || !content)
      return []
    const finding: Finding = {
      id: crypto.randomUUID(),
      label: asText(raw.label) ?? '',
      relevantFile: normalizePath(file, repoDir),
      relevantLinesStart: asNumber(raw.relevantLinesStart),
      relevantLinesEnd: asNumber(raw.relevantLinesEnd),
      suggestionContent: content,
      producedBy,
      revisesSuggestionId: asText(raw.revisesSuggestionId),
    }
    return [finding]
  })
}

export function findingKey(finding: Finding) {
  return `${finding.relevantFile}::${finding.relevantLinesStart}::${finding.relevantLinesEnd}::${finding.suggestionContent}`
}

export function mergeFindings(existing: Finding[], incoming: Finding[]) {
  const seen = new Set(existing.map(findingKey))
  const merged = [...existing]
  for (const finding of incoming) {
    const key = findingKey(finding)
    if (seen.has(key))
      continue
    seen.add(key)
    merged.push(finding)
  }
  return merged
}

export function inspectedFiles(tools: ChatToolUse[]) {
  return tools
    .filter(tool => tool.name === 'Read' && tool.root === 'repo' && tool.detail)
    .map(tool => normalizePath(tool.detail!, null).toLowerCase())
}

export function isInvestigated(file: string, investigated: Set<string>) {
  const target = normalizePath(file, null).toLowerCase()
  if (!target)
    return false
  for (const path of investigated) {
    if (path === target || path.endsWith(`/${target}`) || target.endsWith(`/${path}`))
      return true
  }
  return false
}
