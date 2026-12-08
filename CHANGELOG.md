# Changelog

## 0.2.23 (2026-12-02)

- Changed: the project now uses TypeScript 7.1.0-beta.

## 0.2.22 (2026-12-01)

- New Experimental tab in Settings. Features there are off by default and may change.
- Experimental: new Agentic review tab next to Review in the Claude panel. Turn it on in Settings, Experimental. Claude agents look for problems, then a separate agent tries to prove each one wrong. Only findings that survive show up as drafts in the diff. The old Review tab works as before.
- Pick how deep it goes: Fast, Balanced, Heavy (nine narrow passes, each for one kind of bug) or Auto (a risk check picks Balanced or Heavy).
- It skips problems already raised in earlier comments on the merge request, and reads the `CLAUDE.md` and `AGENTS.md` files from the target branch.
- The tab suggests a depth from the size of the merge request. Click to use it.
- Watch an agentic review live. A new view shows each step with a short description, every agent with its steps, tokens and cost, and a log of what happened.
- Click an agent to see its full prompt, its answer and its settings. Edit the prompt and run that one agent again to see if the answer gets better.
- See which agents ran out of steps, and how findings were dropped along the way, with the reason for each one.
- Every run is saved with its prompts and answers. Open an older run, or compare two runs side by side.
- Rate findings with a thumbs up or down. The Quality tab shows which agents find useful problems and which only add noise.
- If Claude's safety filter blocks an answer, the error now says so, and the review tries once more first.

## 0.2.21 (2026-11-09)

- Changed: Claude's review findings now use plain, simple language, written like a senior frontend developer talking to a teammate.

## 0.2.20 (2026-11-06)

- Fixed: after you jumped to a Claude finding, the code could jump away on its own a few seconds later, so you lost the draft you were reading.
- Fixed: in the desktop app, the Claude panel could show the Chat tab while Review was still open.

## 0.2.19 (2026-11-05)

- Fixed: a file's header covered the review toolbar while pinned to the top of the code.

## 0.2.18 (2026-11-05)

- Stacked tags can use parts, such as `[stacked-3.1]` and `[stacked-3.2]`. Parts in a row count as one level, so the next merge request is `[stacked-4]`.
- Fixed: the lines in a stack now connect each merge request to the one it is stacked on. Lines no longer run past the last child.

## 0.2.17 (2026-10-28)

- New Releases page (beta), opened from the start page. Pick a tag, choose commits from `develop` and the app makes the hotfix in your local folder, step by step. It helps with conflicts and remembers where you stopped.

## 0.2.16 (2026-10-26)

- People tagged in a merge request's description, such as `@miso.kovac`, now count as reviewers next to the assigned one. Free GitLab allows only one reviewer, so teams often tag the rest. These merge requests show under Needs my review, match `reviewer:@me`, and show the tagged people's avatars.
- The merge request header shows all reviewers next to Approve. People who approved get a green ring and a check. Hover the avatars to see who approved and who has not yet.

## 0.2.15 (2026-10-21)

- Review buttons moved from the header into a floating toolbar at the bottom of the code. Each has a keyboard shortcut, shown when you hover it: `S`, `U`, `W`, `T`, `R`, `G`, `C` and `,`.
- Hover the line counts in the header to see them split by file group.
- Long branch names in the header are shortened in the middle, so you still see how they start and end.
- The local folder status in the header is now an icon. Hover it for the details, including which folder already has the branch checked out.
- Tabs look like folder tabs with rounded corners instead of underlines. In a review, the section and file group tabs sit on layers that open into each other.
- Type `/` in the chat for common prompts, such as `/risk` for a merge risk card.
- The chat's Send, Inspect and model buttons are smaller.
- Settings keeps its tabs in place when you scroll, and Categories are easier to manage.
- Fixed: tooltip arrows lost their border when the tooltip opened above or beside a button.
- Fixed: a file's header kept its rounded corners while pinned to the top, so code showed through the corners.

## 0.2.14 (2026-10-20)

- The new merge features below are experimental and off by default, so Pull Review sends no extra requests to GitLab. Turn them on in Settings, AI, Merge status and actions.
- The Claude chat shows the merge request's status above the message box, such as Ready to merge or Pipeline running. Click it to see the checks, and merge from there after you confirm.
- When the merge request's folder has changes that are not pushed, the chat offers Commit and push. Claude plans the commits, you confirm, and one card shows each step until the merge request updates.
- When a merge request has conflicts, the chat shows which lines clash. Claude rebases or merges, following the project's merge method, and fixes them. You review each fix and then push, or undo it. A branch that is only behind gets a Rebase button that uses GitLab's own rebase.
- When your local folder is on a branch with commits and no merge request, the start page offers Create MR. Claude writes the title and description in your team's style, and the app pushes the branch, creates the merge request and opens it.
- Experiment: Claude can answer in the chat with small cards built with OpenUI: a risk table, files to review, a checklist, the live merge status and follow-up questions you can click.
- Fixed: text in the Claude chat can be selected again. Links and code blocks were rebuilt on every update, which dropped the selection while you dragged.

## 0.2.13 (2026-10-19)

- Type `/clear` in the chat to start a new conversation, like the New conversation button. `/new` and `/reset` work too. Before, Claude got it as a message.

## 0.2.12 (2026-10-19)

- Make the whole app bigger or smaller with ⌘+, ⌘− and ⌘0 (Ctrl on Windows and Linux), or pick a size in Settings, General, Interface size.
- Filter merge requests from the search box, like on GitHub. Type `-approved-by:@me` to see what you still need to approve. It suggests filters as you type, and the ? lists them all.

## 0.2.11 (2026-10-16)

- Ask Claude in the chat to comment on the code. It uses a new add_review_comment tool and adds each comment for a file and line, shown as a card under its answer.
- Click Add to diff on a card, or Add all to diff, to open the comments as drafts on their lines. Edit them, then click Comment to post. Nothing is posted before that.
- Claude can only comment on lines in the diff. When it picks another line, the tool tells it which lines it can use, and it tries again.
- A comment can hold a GitLab suggestion, and the card shows it as a small diff.

## 0.2.10 (2026-10-16)

- The desktop app checks for updates when it opens and once a day. When a new version is out, it shows what changed and asks if you want to update now.
- Check yourself any time with Pull Review, Check for Updates….
- Choose Later to be asked again next time, or Skip this version to wait for the one after.
- Desktop builds always include the newest backend. Before, a build could ship the backend from the build before it.

## 0.2.9 (2026-10-16)

- When your local repository is on another merge request's branch, the Local changes tab says so instead of showing that branch's changes, and offers to switch when the folder is clean.
- Pull Review no longer applies patches, commits, pushes or discards in a folder that is on another branch.
- The warning names the merge request that owns the folder, lists its changed files, and links to its Local changes tab to resolve them.
- Give a merge request its own folder with "Create a folder for this merge request", or "Move to its own folder" to take its changes and unpushed commits out of the shared folder. Its chat, local changes, editor and commits then use that folder. On macOS, node_modules is copied instantly, so git hooks work right away.

## 0.2.8 (2026-10-16)

### Fixing review comments

- Threads you fixed with a Claude patch show "Fixed locally" until you push. Mark or unmark threads yourself too.
- File chips in Claude's steps show the full path and open the file.
- Markdown patches no longer get cut off in the chat.

### Commits

- "Plan atomic commits with Claude" can split one file into several commits, and writes plain messages without [TAG] prefixes.
- See what goes into each commit, planned or unpushed, in a window.

## 0.2.7 (2026-10-16)

### Review with Claude

- New Review tab in the Claude sidebar. Claude reviews the merge request and adds draft comments on the exact lines, like Copilot or CodeRabbit.
- Edit and preview each draft, then post it or post them all. Comments are posted from your account, in [Conventional Comments](https://conventionalcomments.org/) style, with a GitLab suggestion when the fix fits.
- Choose Focused (real problems only) or Thorough (also nitpicks, typos and praise), and the model and effort.
- Jump between findings with the up and down arrows next to the tabs.
- Settings, AI: turn the "Found by Claude" signature on or off, or change its text.

### Other changes

- Chat answers and reviews show Claude's steps as a timeline.
- The effort picker is a small slider.
- Tooltips are dark in the dark theme and have an arrow.
- Small text (`<sub>`) in comments no longer shows as raw tags.

## 0.2.6 (2026-10-13)

### Claude chat

- Select code and review comments with the mouse to add them to your question, including each comment's author.
- Claude reads all review threads, so "fix this based on the comment" just works.
- Pick the model and effort in the bottom left of the chat box.
- Faster answers: Claude reads only the files it needs and doesn't re-read them on every message.
- See exactly what Claude gets: click a chip, use Preview, or "View what was sent" on a sent message.
- Chats are saved and survive restarts. Unused chats are deleted after 30 days.

### Fixing code

- Claude answers fix requests with a patch, shown in the same diff viewer as the review.
- Under a patch: Copy, Apply to local repository, or Suggest in GitLab.
- Suggest in GitLab opens prefilled suggestion comments on the changed lines. Nothing is posted until you click Comment.
- Suggestions in comments show as a "Suggested change" box, like on GitHub.

### Local changes

- New Local changes tab lists uncommitted changes in your local repository, with a diff per file and Discard.
- Commit and push from the tab. "Plan atomic commits with Claude" splits the changes into commits with messages in your repository's style.
- Planning uses its own model and effort, Haiku with low effort by default.
- Pushes never force. If GitLab has newer commits, nothing is overwritten and your commits stay local.
- New "Open in editor" button in each file header.

### Images

- Git LFS images show as images again.
- New Difference (pixel diff, like Playwright) and Onion skin comparison modes.

### Fixes

- Apply to local repository failed for patches that changed more than one file.
- Patches in the chat could show no lines until the Code tab was opened.
- Opening a merge request could move the worktree away from unpushed commits.
- Settings export now includes the local repository found where you started the CLI.
- The Local changes tab ignored the split or unified layout and line wrap settings.
- Icons in the layout toggle weren't centered.
- Dropdowns now use the same styled menu everywhere instead of the browser's own.

## 0.2.5 (2026-10-12)

- Click a function, variable or type name in a diff to see its definition and references in a panel styled like GitHub's: the kind and name at the top, the definition, references grouped by file with counts, arrows that step through the references in this review, and a link to search for the name in GitLab. Code lines are syntax colored with the same GitHub theme as the diff. Names are underlined when you point at them.
- With a local repository for the project, the whole repository is searched at the merge request's commit. Without one, only the changed lines are searched.
- Click a result to jump to it in the review when the line is in the diff, or open it in GitLab. With a local repository you can also open it in your code editor.
- Settings, General has one local repository, for the GitLab project chosen there. Repositories linked while reviewing other projects are listed under "Other projects".
- Adding a local repository now asks how to use it. "Create a worktree for Pull Review" makes a new git worktree next to your clone (for example `tradelocker-review`), so your own folder is never touched. "Use this folder" is for a worktree you already made for reviews. A main checkout can't be used directly.
- When you open a merge request, Pull Review switches the project's worktree to the merge request's branch and its latest commit, so opening files in your editor shows the right code. It doesn't switch when the worktree has uncommitted changes. If your local branch has commits that aren't in the merge request, it leaves the branch alone and checks out the merge request's commit without a branch. A label next to the branches in the review header shows the result.
- Opening a file in your editor now opens the local repository's worktree as a folder. If a window already has it open, that window is used. Otherwise a new window opens, instead of the file landing in whatever window was last active.
- New "Code editor" setting in Settings, General. Pull Review finds the editor that is running, or you can pick one: VS Code, Cursor, Windsurf, Zed, Sublime Text, JetBrains editors and others.

## 0.2.4 (2026-10-12)

- Local repositories moved from the AI tab to the General tab in Settings, because other features that need the full repository can use them too. The AI tab now explains how they are used for the Claude chat.

## 0.2.3 (2026-10-12)

- New AI tab in Settings. It shows whether Claude Code is installed, holds the "Selected lines in the Claude chat" setting (moved from General), and lists the local repository folders you added for the chat. You can add, change and remove folders there.

## 0.2.2 (2026-10-12)

- New setting in Settings, General: "Selected lines in the Claude chat". Choose "Add automatically" to add selected lines to your question right away, or "Add with a button" to add them only when you click Ask Claude in the file header. The default is automatic.

## 0.2.1 (2026-10-12)

- While the Claude chat is open, lines you select in a diff are added to your question right away. Selecting other lines replaces them, and the X on the chip removes them.
- To include several parts, click the sparkles button in the file header to keep the current lines, then select the next ones.

## 0.2.0 (2026-10-12)

- New Claude chat panel on the right of the review page. Ask about the merge request, get a summary, or ask about specific code.
- Select lines in a diff and click "Ask Claude" to include them in your question. The button on a file header without a selection includes the whole file.
- The chat uses your installed and signed-in Claude Code, so no API key is needed. Without Claude Code, the chat is hidden.
- Add your local copy of the repository and Claude can read full files. The app makes a temporary git worktree at the merge request's commit and removes it when you leave the merge request for 30 minutes or quit.
- You can resize the chat panel or close it.

## 0.1.1 (2026-10-12)

- The app version now shows as a small badge next to the project name in the header.

## 0.1.0 (2026-10-12)

First release.

- Review GitLab merge requests locally with grouped, readable diffs.
- CLI that opens a merge request from a link, a `group/project!42` reference, or the current git branch.
- macOS desktop app built with tinyjs.
- Reads the GitLab token on the server side from environment variables or `glab`.
- Merge request list with filters, team members and stacked merge requests.
- Review comments, image diffs and bundle size changes.
- Settings for teams, file categories, bundle tracking and backup.
