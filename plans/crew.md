# Crew runbook

The main thread is the orchestrator. It does not write app code.

## Roles (T3 `delegate_task`, one child thread each)

| Role | Provider | Model | Effort | Agent definition |
|---|---|---|---|---|
| planner | `claudeAgent` | `claude-opus-5-5` | `effort: medium` | `~/.claude/agents/planner.md` |
| worker | `antigravity` | `gemini-4-neon` | `thought_level: medium` | `~/.claude/agents/worker.md` |
| reviewer | `antigravity` | `gemini-4-neon` | `thought_level: medium` | `~/.claude/agents/reviewer.md` |

Herdr panes are not used, because this session does not run inside Herdr.

## Per phase

1. Orchestrator: `git switch -c phase-<n>-<slug>` from `main`.
2. Planner: reads `plans/readings-app-plan.md` and the design mocks, then writes
   `plans/phase-<n>-<slug>.md`. Reply: the path and a summary in 150 words or less.
3. Worker: carries out the whole phase plan, every step in order. It does not commit, push or switch branches.
   Report: 300 words or less.
4. Reviewer: checks `git diff` against the phase plan, runs the acceptance checks, and does not edit files.
   Verdict: approve, or changes needed with a list (file, problem, expected result).
5. Changes needed: the findings go to the same worker, and the fixes go to the same reviewer. After 3 rounds
   without approval, the orchestrator stops and asks the user.
6. After approval: the orchestrator commits on the phase branch (clear message, no AI attribution) and
   reports to the user. Merging into `main` waits for the user's approval.

## Git

- One branch per phase: `phase-1-scaffold`, `phase-2-core`, `phase-3-library`, `phase-4-reader`,
  `phase-5-search-highlights`, `phase-6-package`.
- Repo identity (local): Abu Bakar Wase, GitHub noreply email. No remote yet, so nothing is pushed.
