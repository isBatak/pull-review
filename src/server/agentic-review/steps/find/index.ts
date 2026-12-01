import type { ChatToolUse } from '../../../../shared/chat'
import type { FinderAgent, Finding, PipelineContext, Step } from '../../types'
import { READ_ONLY_TOOLS } from '../../claude'
import { findingSchema, inspectedFiles, mergeFindings, parseFindings } from '../../findings'
import { prompt, renderPrompt, withClaudeCodeTools } from '../../prompts'
import { allowedLabels, buildSystemPrompt, buildUserPrompt } from './build-prompts'

const RECENT_TOOL_CALLS = 20
const TOOL_ARGS_CHARS = 150
const FINDING_PREVIEW_CHARS = 120

export function rescuePrompt(input: { userPrompt: string, tools: ChatToolUse[], findings: Finding[] }) {
  const inspected = [...new Set(inspectedFiles(input.tools))]
  const recent = input.tools.slice(-RECENT_TOOL_CALLS).map(tool => `${tool.name}(${JSON.stringify({ target: tool.detail }).slice(0, TOOL_ARGS_CHARS)})`)
  return renderPrompt('find/rescue/prompt', {
    'userPrompt': input.userPrompt,
    'inspectedFiles': inspected.length ? inspected.join('\n') : 'No files recorded as inspected.',
    'recentInvestigation': recent.length ? recent.join('\n') : 'No tool calls captured.',
    'currentFindings': input.findings.length ? input.findings.map(finding => `- ${finding.relevantFile}: ${finding.suggestionContent.slice(0, FINDING_PREVIEW_CHARS)}`).join('\n') : 'No findings reported yet.',
    'rescueTask': prompt('find/rescue/task'),
    'block:rescueLinkedGuides': '',
    'block:rescueTeamSystems': '',
  })
}

async function runAgent(context: PipelineContext, agent: FinderAgent) {
  const repoDir = context.workspace.worktreeDir
  const system = buildSystemPrompt(agent.name, context)
  const userPrompt = buildUserPrompt(agent.name, context)
  const call = {
    system,
    schema: findingSchema(allowedLabels(context), context.previousDecisions.length > 0),
    maxTurns: agent.maxSteps + 1,
    tools: context.selfContained ? '' : READ_ONLY_TOOLS,
    finalize: withClaudeCodeTools(prompt('find/finalize')),
  }
  const main = await context.claude.run({ ...call, label: `find:${agent.name}`, title: 'Finder', prompt: userPrompt })
  let findings = parseFindings(main.output, agent.name, repoDir)
  for (const path of inspectedFiles(main.tools))
    context.investigated.add(path)
  const errors = main.error ? [`${agent.name}: ${main.error}`] : []
  if (agent.rescue && !main.error) {
    const rescue = await context.claude.run({ ...call, label: `find:${agent.name}:rescue`, title: 'Finder, second look', prompt: rescuePrompt({ userPrompt, tools: main.tools, findings }) })
    findings = mergeFindings(findings, parseFindings(rescue.output, `${agent.name}-rescue`, repoDir))
    for (const path of inspectedFiles(rescue.tools))
      context.investigated.add(path)
    if (rescue.error)
      errors.push(`${agent.name} second look: ${rescue.error}`)
  }
  return { findings, errors }
}

export const find: Step = {
  id: 'find',
  label: 'Looking for problems',
  description: 'The finder reads the diff and the code around it, and reports every possible problem. It aims to miss nothing, so some reports are wrong on purpose. A second look can run after it.',
  async run(context, stage) {
    const agents = context.plan?.agents ?? []
    let done = 0
    stage.progress(0, agents.length)
    const results = await Promise.all(agents.map(async (agent) => {
      const result = await runAgent(context, agent)
      stage.progress(++done, agents.length)
      return result
    }))
    const errors = results.flatMap(result => result.errors)
    if (errors.length === results.length && results.every(result => !result.findings.length))
      throw new Error(`The reviewers failed. ${errors.join(' ')}`)
    context.notes.push(...errors)
    context.findings = results.reduce((merged, result) => mergeFindings(merged, result.findings), context.findings)
    stage.detail(`${context.findings.length} possible ${context.findings.length === 1 ? 'problem' : 'problems'}`)
  },
}
