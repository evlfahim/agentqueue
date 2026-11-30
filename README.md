# AgentQueue

**A local-first queue that turns AI agent work into reviewable, costed, replayable tasks instead of ephemeral chat messages.**

AgentQueue keeps every agent task in a durable local SQLite database, gates risky actions behind human approval, tracks tokens and cost per run, and lets you replay any task and diff it against the original — so agent work is auditable, reviewable and re-runnable instead of lost in a chat scroll.

## Why it is better than the alternatives

| Tool | Durable queue | Approval gates | Cost/token tracking | Replay + diff | Review inbox |
| --- | --- | --- | --- | --- | --- |
| Chat-only agent sessions | ❌ | ❌ | ❌ | ❌ | ❌ |
| OpenBot | ✅ | ❌ | ❌ | ❌ | ❌ |
| block/agent-task-queue | ✅ (concurrency) | ❌ | ❌ | ❌ | ❌ |
| TeamCity CLI | CI-focused | ❌ | ❌ | ❌ | ❌ |
| **AgentQueue** | ✅ | ✅ | ✅ | ✅ | ✅ |

## Features

- **Persistent local queue** (SQLite) — FIFO, pause/resume/cancel, crash-safe recovery on startup
- **Human approval gates** — risky actions (commands, file writes, network) wait for approve/reject with reviewer + timestamp
- **Cost & token tracking** — per-run tokens/cost, per-task budgets, budget-exceeded events
- **Full replay** — re-run a task with recorded inputs/env snapshot and diff against the original
- **Review inbox** — approve/reject/edit each task with diffs and logs
- **Web dashboard + VS Code extension** — thin wrappers over the same core
- **Agent adapters** — any agent CLI can enqueue work via an `AgentAdapter` interface
- **Exportable run history** — JSON/Markdown for audit

## Install and run

Requires Node >= 20 and pnpm.

```sh
pnpm install
pnpm build
pnpm test
```

### CLI

```sh
# enqueue a task
node packages/cli/dist/cli.js enqueue --title "summarize repo" --risk medium --budget 0.50
# list tasks
node packages/cli/dist/cli.js list
# dequeue the next queued task (FIFO) and start it
node packages/cli/dist/cli.js dequeue
# show a task (runs, approvals, costs, events)
node packages/cli/dist/cli.js show <id> --json
# approve / reject a pending_approval task
node packages/cli/dist/cli.js approve <id> --reviewer alice --comment "looks good"
# replay a task and diff vs the original
node packages/cli/dist/cli.js replay <id> --output "new output"
# cost summary
node packages/cli/dist/cli.js cost <id>
# export run history (JSON or Markdown) for audit
node packages/cli/dist/cli.js export --format markdown --out history.md
node packages/cli/dist/cli.js export --format json --status completed
```

Set `AGENTQUEUE_DB` (or pass `--db <path>`) to choose the database file (default `./agentqueue.db`).

### Web dashboard

```sh
cd packages/web
pnpm server   # Fastify API + static dashboard on http://127.0.0.1:4747
```

The dashboard shows the review inbox (approve/reject), task detail with logs and diffs, cost view, and a replay button. Set `AGENTQUEUE_PORT` to change the port. Note the server needs `pnpm install` and `pnpm build` first; boot takes a few seconds.

### VS Code extension

`packages/vscode-ext` (`agentqueue-vscode`) wraps `@agentqueue/core` in the VS Code extension host.

Commands (Command Palette):
- `AgentQueue: Enqueue Task` — prompts for a title and enqueues
- `AgentQueue: Approve Task` — picks a pending-approval task and approves it
- `AgentQueue: Replay Task` — picks a task and replays it
- `AgentQueue: Show Dashboard` — opens a webview with the task list (approve/replay buttons)
- `AgentQueue: Refresh Status` — refreshes the status bar

A status bar item shows `Queued: N · Approval: M` and opens the dashboard on click.

Settings:
- `agentqueue.dbPath` — SQLite path (default `~/.agentqueue/agentqueue.db`)
- `agentqueue.reviewer` — reviewer name recorded on approvals

Build: `pnpm --filter agentqueue-vscode build`. Tests: `pnpm --filter agentqueue-vscode test`.

## Tests

```sh
pnpm test          # vitest across all packages
pnpm typecheck     # typecheck all packages
```

## Core API

`@agentqueue/core` is framework-free. Typical usage:

```ts
import { QueueDatabase, QueueEngine } from '@agentqueue/core';

const db = new QueueDatabase('agentqueue.db');
const engine = new QueueEngine(db);

const task = engine.enqueue({ title: 'summarize repo', riskLevel: 'medium', budgetUsd: 0.5 });
const dequeued = engine.dequeue();          // FIFO; creates a run
engine.requestApproval(task.id);            // -> pending_approval
engine.approve(task.id, { reviewer: 'alice', comment: 'ok' });
engine.recordCost(task.id, { inputTokens: 1200, outputTokens: 300, costUsd: 0.01 });
engine.complete(task.id, 'done');
const summary = engine.costSummary(task.id);
const replay = engine.replay(task.id, { output: 'new output' });
const diff = engine.replayDiff(task.id);
```

Engine methods: `enqueue`, `dequeue`, `complete`, `fail`, `pause`, `resume`, `cancel`, `recover` (crash-safe startup), `requestApproval`, `approve`, `reject`, `recordCost`, `costSummary`, `listApprovals`, `list`, `get`, `replay`, `replayDiff`.

## Agent adapters

`@agentqueue/core` exports an `AgentAdapter` interface and a `CliAgentAdapter` for any agent CLI:

```ts
import { CliAgentAdapter, QueueEngine, QueueDatabase } from '@agentqueue/core';
const engine = new QueueEngine(new QueueDatabase('agentqueue.db'));
const adapter = new CliAgentAdapter(engine);
const task = adapter.enqueueFromCommand('my-agent "fix the bug" --verbose');
```

CLI equivalent: `agentqueue enqueue-command "my-agent fix the bug" [--title ...] [--risk low|medium|high] [--budget <usd>]`.

Any agent can enqueue work by implementing `AgentAdapter` (`{ name, enqueue(request: AgentTaskRequest): Task }`) or by calling `engine.enqueue(...)` directly.

## Export

`buildHistory(db, filter?)` + `renderMarkdown(history)` produce audit-ready run history (JSON or Markdown). CLI: `agentqueue export --format json|markdown [--status <s>] [--limit <n>] [--out <file>]`.

## Becoming a plugin

Core logic lives in `@agentqueue/core` and has no dependency on VS Code, Fastify, React or the CLI. To wrap it as a plugin:

1. **Depend on core**: `pnpm add @agentqueue/core` (or `npm install @agentqueue/core`).
2. **Create a database + engine** once at host startup (e.g. extension activate, CLI bootstrap, server boot):
   ```ts
   const db = new QueueDatabase(dbPath);
   const engine = new QueueEngine(db);
   engine.recover(); // crash-safe: reset stale running tasks
   ```
3. **Expose host-specific UI** (commands, webview, routes, status bar) that call the engine. Keep all queue logic in core; the host only translates user input into engine calls and renders results.
4. **Close the database** on shutdown (`db.close()`).

Examples in this repo:
- **CLI** (`packages/cli`) — thin argument parser over `QueueEngine`.
- **Web dashboard** (`packages/web`) — Fastify API routes + React UI over the same engine.
- **VS Code extension** (`packages/vscode-ext`) — `QueueService` wraps the engine; `extension.ts` registers commands and a webview.

To build your own host (e.g. a Slack bot, a CI step, another editor), copy the pattern from any of the three packages: instantiate `QueueDatabase` + `QueueEngine`, call engine methods, render output.

## License

MIT
