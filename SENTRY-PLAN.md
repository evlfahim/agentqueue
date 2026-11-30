# AgentQueue

> A local-first queue that turns AI agent work into reviewable, costed, replayable tasks instead of ephemeral chat messages.

Task: AgentQueue: local-first queue for AI agent tasks with approvals, cost and replay; better than chat by making agent work reviewable #productivity #vscode #web _(idea from Jarvis)_

## Why it is better than what exists
- Chat-only agent sessions (no durable review trail)
- OpenBot (queues but no approvals/cost/replay)
- block/agent-task-queue (concurrency only, no review/cost/replay)
- TeamCity CLI (CI-focused, not agent-task-focused)

## Features
- Persistent local task queue (SQLite) with FIFO, pause/resume/cancel and crash-safe state
- Human approval gates before risky actions (commands, file writes, network)
- Per-task cost and token tracking with budgets and alerts
- Full replay: re-run a task with recorded inputs and diff against the original
- Review inbox: approve/reject/edit each task with diffs and logs
- VS Code extension + local web dashboard (review UI)
- Agent adapters (CLI/ACP-style) so any agent CLI can enqueue work
- Exportable run history (JSON/Markdown) for audit

## Stack
TypeScript/Node (SQLite via better-sqlite3, Fastify local server, React/Vite web UI)

## Becoming a plugin
Core logic lives in a framework-free `@agentqueue/core` package (queue, approvals, cost, replay, storage); the VS Code extension and web dashboard are thin wrappers. Wrap as a VS Code extension by importing core in the extension host and exposing commands/webview; wrap as a CLI or other host by calling the same core API.

## Steps
- [x] 1. Scaffold pnpm monorepo (core, web, vscode-ext) with TypeScript, vitest, and a passing smoke test
- [x] 2. Implement core storage layer: SQLite schema for tasks, approvals, costs, runs; add migration runner
- [x] 3. Implement queue engine: enqueue, dequeue, pause/resume/cancel, crash-safe recovery on startup
- [x] 4. Add approval gates: task states pending_approval -> approved/rejected with recorded reviewer and timestamp
- [x] 5. Add cost tracking: record tokens/cost per run, per-task budgets, and budget-exceeded events
- [x] 6. Add replay: store inputs/env snapshot per run, re-run task, produce diff vs original
- [x] 7. Build local web dashboard (Vite/React): inbox, task detail with logs/diffs, cost view, replay button
- [x] 8. Build CLI (agentqueue enqueue/list/approve/replay) wrapping core
- [x] 9. Add agent adapter interface and one CLI-agent adapter (enqueue from any agent command)
- [x] 10. Add VS Code extension: commands to enqueue/approve/replay, webview dashboard, status bar queue count
- [x] 11. Add export: JSON and Markdown run-history export for audit
- [x] 12. Write README with quickstart (CLI + web + VS Code) and plugin-wrapping guide
- [ ] 13. Add a `dequeue` command to the CLI and document it in the README
- [ ] 14. Validate `--status` in `list`/`export` and reject unknown values with a clear error
- [ ] 15. Improve error messages for `approve`/`replay` to hint at the required prior state (e.g. requestApproval/dequeue)
- [ ] 16. Remove the committed packages/web/agentqueue.db* files and gitignore them
