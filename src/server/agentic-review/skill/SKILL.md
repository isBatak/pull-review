---
name: agentic-review
description: Review the code changes on the current branch with a multi-agent pipeline (finder agents, one verifier per finding, repeat and diff filters). Use when the user asks to review their branch, their changes, a merge request before pushing, or says "agentic review".
---

# Agentic review

`scripts/review.mjs`, next to this file, runs the whole review and prints the findings. It starts its own `claude -p` processes, so do not review the code yourself first.

## Run it

From the repository root, run:

```sh
node <this skill folder>/scripts/review.mjs --mode balanced --base origin/main
```

- A review takes 1 to 10 minutes. Run the command with a 600000 ms timeout, or in the background.
- Progress lines go to stderr. The findings go to stdout as Markdown. Add `--json` for JSON.
- It reviews the working tree, so uncommitted changes to tracked files are included. New files are only included after `git add`.

## Options

| Option | Values | Default |
|---|---|---|
| `--mode` | `auto`, `fast`, `balanced`, `heavy` | `balanced` |
| `--base` | branch or commit to compare with | `origin/main` |
| `--model` | `opus`, `sonnet`, `haiku`, `fable` | the Claude Code default |
| `--effort` | `low`, `medium`, `high`, `xhigh`, `max` | the Claude Code default |

Pick the mode from what the user asks for:

- `fast`: a quick look, for small changes.
- `balanced`: the normal review.
- `heavy`: balanced plus nine narrow passes. Use it for risky changes.
- `auto`: a risk check picks `balanced` or `heavy`.

If the user names a target branch, pass it as `--base`. If `origin/main` does not exist, check `git branch -r` for the default branch.

## After it finishes

1. Show the summary and every finding. Keep the file and line for each one.
2. Do not add findings of your own, and do not drop any.
3. Ask whether the user wants you to fix some of them. Fix only the ones they pick.
