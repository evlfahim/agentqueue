# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-12-01

First public release.

### Added
- Persistent local task queue (SQLite) with FIFO ordering, pause/resume/cancel and crash-safe recovery on startup
- Human approval gates: tasks move `pending_approval` -> approved/rejected with recorded reviewer and timestamp
- Per-task cost and token tracking with budgets and budget-exceeded events
- Full replay: re-run a task with recorded inputs/env snapshot and diff against the original
- Review inbox: approve/reject/edit each task with diffs and logs
- Local web dashboard (Vite/React + Fastify): inbox, task detail with logs/diffs, cost view, replay button
- CLI (`agentqueue`): enqueue/list/dequeue/show/approve/reject/replay/cost/export
- Agent adapter interface + CLI-agent adapter (`enqueue-command`) so any agent CLI can enqueue work
- VS Code extension: enqueue/approve/replay commands, webview dashboard, status bar queue count
- Exportable run history (JSON and Markdown) for audit
- Framework-free `@agentqueue/core` package for plugin wrapping
