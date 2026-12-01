import { readdirSync, readFileSync, watch, writeFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const stepsDir = join(root, 'src/server/agentic-review/steps')
const outFile = join(root, 'src/server/agentic-review/prompts.generated.ts')

function promptFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory())
      return promptFiles(path)
    return entry.name.endsWith('.md') && entry.name !== 'README.md' && path.split(sep).includes('prompts') ? [path] : []
  })
}

function promptKey(path) {
  return relative(stepsDir, path).split(sep).filter(part => part !== 'prompts').join('/').replace(/\.md$/, '')
}

export function buildPrompts() {
  const entries = promptFiles(stepsDir)
    .map(path => [promptKey(path), readFileSync(path, 'utf8').replace(/\n$/, '')])
    .sort(([a], [b]) => a.localeCompare(b))
  const body = entries.map(([key, text]) => `  ${JSON.stringify(key)}: ${JSON.stringify(text)},`).join('\n')
  writeFileSync(outFile, `export const PROMPTS = {\n${body}\n} as const\n\nexport type PromptKey = keyof typeof PROMPTS\n`)
  return entries.length
}

const count = buildPrompts()
console.log(`Built ${count} review prompts.`)

if (process.argv.includes('--watch')) {
  let timer = null
  watch(stepsDir, { recursive: true }, (_event, name) => {
    if (!name?.endsWith('.md'))
      return
    clearTimeout(timer)
    timer = setTimeout(() => console.log(`Rebuilt ${buildPrompts()} review prompts.`), 100)
  })
}
