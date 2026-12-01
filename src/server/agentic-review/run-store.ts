import type { AgentTrace, ReplayState, RunRecord, RunSummary } from '../../shared/agentic-review'
import type { LocalHost } from '../local/host'

const KEPT_RUNS = 30
const RUN_ID = /^[\w-]+$/

export interface RunStore {
  dir: string
  writeAgent: (runId: string, trace: AgentTrace) => Promise<void>
  readAgent: (runId: string, label: string) => Promise<AgentTrace | null>
  writeRun: (record: RunRecord) => Promise<void>
  readRun: (runId: string) => Promise<RunRecord | null>
  listRuns: () => Promise<RunSummary[]>
  readRuns: () => Promise<RunRecord[]>
  writeReplay: (runId: string, replay: ReplayState) => Promise<void>
  readReplay: (runId: string, replayId: string) => Promise<ReplayState | null>
}

export function newRunId(now = new Date()) {
  return `${now.toISOString().replace(/[:.]/g, '-')}-${crypto.randomUUID().slice(0, 6)}`
}

export function agentFileName(label: string) {
  return `${label.replace(/[^\w-]/g, '_')}.json`
}

function checkId(id: string) {
  if (!RUN_ID.test(id))
    throw new Error('Unknown run.')
  return id
}

export function createRunStore(host: LocalHost, dir: string): RunStore {
  let writes = Promise.resolve()

  function queue(task: () => Promise<void>) {
    writes = writes.then(task).catch(() => undefined)
    return writes
  }

  async function readJson<T>(path: string): Promise<T | null> {
    const text = await host.readFile(path).catch(() => null)
    if (!text)
      return null
    try {
      return JSON.parse(text) as T
    }
    catch {
      return null
    }
  }

  async function write(path: string, value: unknown) {
    await host.makeDir(path.slice(0, path.lastIndexOf('/')))
    await host.writeFile(path, JSON.stringify(value))
  }

  async function runIds() {
    const names = await host.listDir(dir).catch(() => [] as string[])
    return names.filter(name => RUN_ID.test(name)).sort().reverse()
  }

  async function readRuns() {
    const records = await Promise.all((await runIds()).map(id => readJson<RunRecord>(`${dir}/${id}/run.json`)))
    return records.filter((record): record is RunRecord => record !== null)
  }

  async function prune() {
    for (const id of (await runIds()).slice(KEPT_RUNS))
      await host.remove(`${dir}/${id}`).catch(() => null)
  }

  return {
    dir,
    writeAgent: (runId, trace) => queue(() => write(`${dir}/${checkId(runId)}/agents/${agentFileName(trace.label)}`, trace)),
    readAgent: async (runId, label) => readJson<AgentTrace>(`${dir}/${checkId(runId)}/agents/${agentFileName(label)}`),
    writeRun: record => queue(async () => {
      await write(`${dir}/${checkId(record.summary.id)}/run.json`, record)
      await prune()
    }),
    readRun: async runId => readJson<RunRecord>(`${dir}/${checkId(runId)}/run.json`),
    listRuns: async () => (await readRuns()).map(record => record.summary),
    readRuns,
    writeReplay: (runId, replay) => queue(() => write(`${dir}/${checkId(runId)}/replays/${checkId(replay.id)}.json`, replay)),
    readReplay: async (runId, replayId) => readJson<ReplayState>(`${dir}/${checkId(runId)}/replays/${checkId(replayId)}.json`),
  }
}
