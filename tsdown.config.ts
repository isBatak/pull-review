import type { UserConfig } from 'tsdown'
import { defineConfig } from 'tsdown'
import pkg from './package.json' with { type: 'json' }

const shared: UserConfig = {
  format: 'esm',
  outDir: 'out',
  clean: false,
  deps: { alwaysBundle: [/.*/] },
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
}

export default defineConfig([
  { ...shared, entry: { cli: 'src/server/cli.ts' }, platform: 'node', target: 'node20' },
  { ...shared, entry: { main: 'src/tiny/main.ts' }, outDir: 'out/app-backend', platform: 'browser', target: 'es2023' },
  {
    ...shared,
    entry: { review: 'src/server/agentic-review/local-review.ts' },
    outDir: 'out/skill/agentic-review/scripts',
    platform: 'node',
    target: 'node20',
    copy: [{ from: 'src/server/agentic-review/skill/SKILL.md', to: 'out/skill/agentic-review' }],
  },
])
