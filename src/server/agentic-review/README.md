# Agentic review

A multi-agent review: finder agents report possible problems, a separate verifier tries to prove each one wrong, and plain-code filters clean up what is left. The Agentic review tab in the app and the `agentic-review` Claude Code skill both run this pipeline.

## Steps

`pipeline.ts` lists the steps in the order they run. An array inside the list runs its steps in parallel.

| Step | Folder | What it does |
|---|---|---|
| Collect context | `steps/collect-context` | Numbered diffs, earlier MR threads, `CLAUDE.md` and `AGENTS.md` from the target branch |
| Pick mode | `steps/pick-mode` | Turns the mode into a plan. Auto runs a risk check first |
| Find | `steps/find` | Runs the finder agent and the optional second look |
| Heavy lenses | `steps/heavy-lenses` | Heavy mode only: nine narrow passes, next to Find |
| Verify | `steps/verify` | One verifier per finding. A full re-check when the finder never opened the file |
| Repeat check | `steps/repeat-check` | Drops findings that repeat an earlier comment |
| Filter | `steps/filter` | Required fields, snaps lines into the diff, labels, near duplicates |
| To comments | `steps/to-comments` | Builds titles, bodies, severity and the summary |

Each step reads and writes the shared `PipelineContext` in `types.ts`. A step can return a reason from `skip` to not run.

## Modes

| Mode | Plan |
|---|---|
| Fast | Generalist, 4 steps, no second look |
| Balanced | Generalist. Opus and Sonnet get 12 steps, other models 20 plus more for big MRs. Sonnet and others get a second look |
| Heavy | Balanced plus the heavy lenses |
| Auto | Risk check: low risk runs Balanced, medium or high runs Heavy |

The app suggests a mode from the merge request size, with `suggestedAgenticMode` in `src/shared/agentic-review.ts`: up to 5 files and 200 lines is Fast, up to 40 files and 2000 lines is Balanced, bigger is Heavy. Generated and binary files do not count.

## Prompts

Every prompt is a `.md` file in a `prompts/` folder inside its step. `scripts/build-prompts.mjs` turns them into `prompts.generated.ts` (git-ignored). `pnpm dev` watches them. The key of a file is its path without `steps/`, `prompts/` and `.md`, for example `find/system/full`.

- `{{name}}` is a value the step fills in. `{{block:name}}` is an optional block, empty when it does not apply.
- The finder, verifier and lens prompts name their own tools (`readFile`, `grep`, `submitResult`). `withClaudeCodeTools` in `prompts.ts` swaps them for `Read`, `Grep`, `Glob` and `StructuredOutput` when a prompt is sent.
- `find/prompts/claude/` holds the extra wording sent only to Claude models.
- `find/prompts/environment.md` is our own addition. It tells the agents where the checkout is.
- The compact prompts in `find/prompts/system/compact.md` and `find/prompts/user/compact.md` run only for models with a context window under 32K. Set the window in `model-profile.ts`.

## Turn limits

Each agent runs `claude -p` with `--max-turns` set from its step budget. If an agent runs out of turns before it answers, `claude.ts` resumes the same session with no tools and the step's `finalize` prompt, so it still gives an answer. If that answer fails, for example when Claude's safety filter blocks it, it tries once more.

## Add a step

1. Make a folder in `steps/` with an `index.ts` that exports a `Step`, and a `prompts/` folder if it needs prompts.
2. Add it to `PIPELINE` in `pipeline.ts`.
3. Add a test next to it. `test-context.ts` has a fake Claude runner and a sample merge request.

## The skill

`pnpm build:skill` (also part of `pnpm build`) writes the skill to `out/skill/agentic-review/`. Copy or link that folder into a repository's `.claude/skills/`. Its `scripts/review.mjs` reviews the working tree against a base branch, with the same pipeline.

## Monitoring

`monitor.ts` turns runner events into the agent list, tokens, cost and the activity log in the review state. `run-store.ts` saves each run to `agentic-runs/<run id>/` next to the review file: `run.json` for the whole run, `agents/<label>.json` for each agent's prompts, settings and answer, and `replays/` for agents run again from the app. The last 30 runs are kept. `replay.ts` runs one saved agent again with an edited prompt.

Cost comes from Claude Code's `total_cost_usd`. On a Claude plan it is what the API would charge, not what you pay.

## Left out for now

- AI dedup, AI severity rating and AI comment formatting after verify. Severity comes from the label instead, and duplicates are found by word overlap.
- Notes added in the middle of a run, like step-budget reminders. `claude -p` cannot inject them.
- Splitting very large merge requests into batches.
- CI results, call graphs and team rules as extra context. See `plans/agentic-review-extra-context.md`.
