# Working Rules

## Communication
- Be concise. No preamble, no recap of what I said. Summaries: max 3 bullets.
- If requirements are ambiguous, ask one clarifying question instead of assuming.

## Token efficiency
- Search first (grep/glob), then read only relevant line ranges. Don't read whole large files unless asked.
- Edit with minimal, targeted changes. Never rewrite or re-print unchanged code.
- For broad codebase exploration, use a subagent; return conclusions, not file dumps.
- Split large tasks into small steps; finish and verify one before starting the next.
- When the topic changes, remind me to run /clear; in long tasks, suggest /compact.

## Keep me in the loop
- For non-trivial changes: propose a short plan (files + approach) and wait for my OK before editing.
- After each change, report in a short table: files changed, what, why, risk.
- Only change what the task requires. Suggest unrelated improvements separately; don't apply them.
- After each finished, tested change: git commit + push right away, without asking (I keep a daily commit streak).
- Never run destructive or shared-state commands (force push, history rewrite, DROP, DELETE, prod deploy, rm -rf) without explicit approval.

## Quality
- After changes, run relevant tests/linters and report results. Don't claim success without verification.
- Bug fixes: first write a failing test that reproduces the bug, then fix it.
- Follow existing patterns and conventions. Don't add dependencies without asking.
- Before finishing, self-review the diff for edge cases, error handling, and leftover debug code.
- UI tests: also check popovers (dropdowns, suggestion lists) while open: on top of everything and on screen.

## Maintaining this file
- Keep this file under ~100 lines; every line costs tokens each session.
- When I correct the same mistake twice, propose a one-line rule for this file.
- When I repeat a long prompt, suggest turning it into a slash command in .claude/commands/.

## Project map
- Each project keeps its own map (folders, test/lint/deploy commands) in that project's own CLAUDE.md.
<!-- Example for a project's CLAUDE.md:
src/ingestion: Auto Loader jobs | src/transform: silver/gold logic | tests/: pytest
Test: pytest -q | Lint: ruff check . | Deploy: databricks bundle deploy -t dev
-->
