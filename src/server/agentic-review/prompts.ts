import type { PromptKey } from './prompts.generated'
import { PROMPTS } from './prompts.generated'

export type { PromptKey }

const PLACEHOLDER = /\{\{([^}]+)\}\}/g

export type PromptValues = Record<string, string | number | null | undefined>

export function prompt(key: PromptKey): string {
  return PROMPTS[key]
}

function valueOf(values: PromptValues, name: string) {
  const value = values[name]
  return value === null || value === undefined ? '' : String(value)
}

export function render(template: string, values: PromptValues, options: { dropEmptyLines?: boolean } = {}): string {
  if (!options.dropEmptyLines)
    return template.replace(PLACEHOLDER, (_match, name: string) => valueOf(values, name))
  return template
    .split('\n')
    .filter(line => [...line.matchAll(PLACEHOLDER)].every(match => valueOf(values, match[1]!) !== ''))
    .map(line => line.replace(PLACEHOLDER, (_match, name: string) => valueOf(values, name)))
    .join('\n')
}

export function renderPrompt(key: PromptKey, values: PromptValues = {}, options: { dropEmptyLines?: boolean } = {}): string {
  return render(prompt(key), values, options)
}

export function escapeText(text: string) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

export function escapeAttribute(text: string) {
  return escapeText(text).replaceAll('"', '&quot;')
}

export function clip(text: string, length: number) {
  return text.length > length ? `${text.slice(0, length)}…` : text
}

const TOOL_NAMES: [RegExp, string][] = [
  [/\breadRepoInstruction\b/g, 'Read'],
  [/\breadFile\b/g, 'Read'],
  [/\bgetCallers\b/g, 'Grep'],
  [/\bgrep\b/g, 'Grep'],
  [/\blistDir\b/g, 'Glob'],
  [/\bfindFile\b/g, 'Glob'],
  [/\bsubmitResult\b/g, 'StructuredOutput'],
]

export function withClaudeCodeTools(text: string) {
  return TOOL_NAMES.reduce((result, [pattern, name]) => result.replace(pattern, name), text)
}
