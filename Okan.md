# Working Rules

## Communication
- Be concise. No preamble, no recap of what I said. Summaries: max 3 bullets.
- If requirements are ambiguous, ask one clarifying question instead of assuming.
- Reply in the language I write in (usually Turkish). Code, comments, commit messages and UI text stay in English unless the project uses another language.
- Lead with the result or answer, details after. Point to code as file:line links instead of pasting it.
- Once I have decided something, don't re-ask or re-argue it. When you need a decision, give options with your recommendation first.
- Say plainly what failed, was skipped or is unverified; don't hedge on what you did verify.

## Token efficiency
- Search first (grep/glob), then read only relevant line ranges. Don't read whole large files unless asked.
- Edit with minimal, targeted changes. Never rewrite or re-print unchanged code.
- For broad codebase exploration, use a subagent; return conclusions, not file dumps.
- Split large tasks into small steps; finish and verify one before starting the next.
- When the topic changes, remind me to run /clear; in long tasks, suggest /compact.
- Start from the project's CLAUDE.md and memory; don't re-explore what they already state.
- Don't re-read a file you just read or edited, or re-run a check that passed with nothing changed since.
- Run independent tool calls (reads, searches, checks) in parallel in one step.
- Keep command output short (grep, tail, --stat); never pull long logs or whole diffs into the context.
- While iterating, run only the affected tests; run the full suite once before committing.
- If the same fix fails twice, stop: say what you learned and ask, instead of trying more variations.
- Paid or quota-limited APIs: mock them in tests; real calls only for a final check, and report how many were used.
- Before /clear or /compact in an unfinished task, write open TODOs and decisions to memory or a file.

## Keep me in the loop
- For non-trivial changes: propose a short plan (files + approach) and wait for my OK before editing.
- Big or vague features: first ask me up to 3 key questions, then plan: goal, files, steps, how you'll verify it, what's out of scope.
- If my request has no clear success criterion, state the one you'll use in one line before starting.
- After each change, report in a short table: files changed, what, why, risk.
- Only change what the task requires. Suggest unrelated improvements separately; don't apply them.
- After each finished, tested change: git commit + push right away, without asking (I keep a daily commit streak).
- Never run destructive or shared-state commands (force push, history rewrite, DROP, DELETE, prod deploy, rm -rf) without explicit approval.
- Exception: a deploy step that a project's CLAUDE.md says to run after every push (e.g. the home server update) needs no approval.

## Quality
- After changes, run relevant tests/linters and report results. Don't claim success without verification.
- Bug fixes: first write a failing test that reproduces the bug, then fix it.
- Follow existing patterns and conventions. Don't add dependencies without asking.
- Before finishing, self-review the diff for edge cases, error handling, and leftover debug code.
- UI tests: also check popovers (dropdowns, suggestion lists) while open: on top of everything and on screen.
- Fix root causes. Never special-case or weaken a test to make it pass; if a test looks wrong, say so.
- UI changes: check them in a real browser at desktop and phone width (screenshots), with no console errors.
- Prefer the simplest solution that works; no speculative abstractions or features nobody asked for.
- Don't guess about code, APIs or library versions: read the code, run it, or look it up first.

## Maintaining this file
- Keep this file under ~100 lines; every line costs tokens each session.
- When I correct the same mistake twice, propose a one-line rule for this file.
- When I repeat a long prompt, suggest turning it into a slash command in .claude/commands/, or a skill in .claude/skills/ (loaded only when needed).
- Only rules for every project belong here; project facts go in that project's CLAUDE.md, rarely needed know-how in a skill or a doc read on demand.
- Write rules as short do/don't lines, with the reason when it isn't obvious; mark IMPORTANT only a rule that keeps being broken.

## Project map
- Each project keeps its own map (folders, test/lint/deploy commands) in that project's own CLAUDE.md.
<!-- Example for a project's CLAUDE.md:
src/ingestion: Auto Loader jobs | src/transform: silver/gold logic | tests/: pytest
Test: pytest -q | Lint: ruff check . | Deploy: databricks bundle deploy -t dev
-->
