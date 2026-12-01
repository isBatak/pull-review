import type { DiffFile } from '../../shared/types'

const MAX_PATCH_LINES = 50_000
const HUNK_HEADER = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/

export type LineRange = [number, number]

function patchBody(diff: string) {
  const lines = diff.split('\n')
  if (lines.at(-1) === '')
    lines.pop()
  const first = lines.findIndex(line => line.startsWith('@@'))
  return first === -1 ? [] : lines.slice(first)
}

function hunks(lines: string[]) {
  const result: string[][] = []
  for (const line of lines) {
    if (line.startsWith('@@'))
      result.push([line])
    else
      result.at(-1)?.push(line)
  }
  return result
}

function onlyDeletions(hunk: string[]) {
  return hunk.slice(1).every(line => !line.startsWith('+') && !line.startsWith(' '))
}

export function diffWithLineNumbers(file: Pick<DiffFile, 'path' | 'diff'>) {
  const kept = hunks(patchBody(file.diff)).filter(hunk => !onlyDeletions(hunk)).flat()
  const lines = kept.slice(0, MAX_PATCH_LINES)
  const out = [`## file: '${file.path.trim()}'`]
  let next = 0
  for (const line of lines) {
    if (/no newline at end of file/i.test(line))
      continue
    const header = HUNK_HEADER.exec(line)
    if (header) {
      next = Number(header[1])
      out.push(line)
    }
    else if (line.startsWith('-')) {
      out.push(`${' '.repeat(6)} ${line}`)
    }
    else {
      out.push(`${String(next).padStart(6)} ${line}`)
      next++
    }
  }
  if (kept.length > MAX_PATCH_LINES)
    out.push(`... (diff truncated: first ${MAX_PATCH_LINES} of ${kept.length} lines shown; the rest of this file's changes are not in this diff)`)
  return out.join('\n')
}

export function validDiffRanges(diff: string): LineRange[] {
  const ranges: LineRange[] = []
  for (const hunk of hunks(patchBody(diff))) {
    const start = Number(HUNK_HEADER.exec(hunk[0]!)?.[1] ?? 0)
    let line = start
    for (const text of hunk.slice(1)) {
      if (text.startsWith('-') || text.startsWith('\\'))
        continue
      line++
    }
    if (line > start)
      ranges.push([start, line - 1])
  }
  return ranges
}

export function snapToDiff(ranges: LineRange[], start: number | null, end: number | null): LineRange | null {
  if (!ranges.length)
    return start && end ? [start, end] : null
  if (!start || !end) {
    const [first, last] = ranges[0]!
    return [first, Math.min(last, first + 5)]
  }
  let best: LineRange | null = null
  for (const [rangeStart, rangeEnd] of ranges) {
    const overlapStart = Math.max(start, rangeStart)
    const overlapEnd = Math.min(end, rangeEnd)
    if (overlapStart > overlapEnd)
      continue
    if (!best || overlapEnd - overlapStart > best[1] - best[0])
      best = [overlapStart, overlapEnd]
  }
  return best
}

export function addedLines(diff: string) {
  return patchBody(diff).filter(line => line.startsWith('+')).map(line => line.slice(1))
}

export function newSideLines(diff: string) {
  const lines = new Map<number, string>()
  let next = 0
  for (const line of patchBody(diff)) {
    const header = HUNK_HEADER.exec(line)
    if (header) {
      next = Number(header[1])
      continue
    }
    if (line.startsWith('-') || line.startsWith('\\'))
      continue
    lines.set(next, line.slice(1))
    next++
  }
  return lines
}

export function citedCode(diff: string, start: number | null, end: number | null) {
  if (!start)
    return ''
  const lines = newSideLines(diff)
  const cited: string[] = []
  for (let line = start; line <= (end ?? start); line++) {
    const text = lines.get(line)
    if (text !== undefined)
      cited.push(text)
  }
  return cited.join('\n')
}

export function hunkRanges(diff: string) {
  return patchBody(diff).flatMap((line) => {
    const match = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(line)
    if (!match)
      return []
    const start = Number(match[1])
    const count = match[2] === undefined ? 1 : Number(match[2])
    return [count <= 1 ? String(start) : `${start}-${start + count - 1}`]
  })
}
