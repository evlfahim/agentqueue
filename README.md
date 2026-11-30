# AgentQueue

Local-first queue for AI agent tasks with approvals, cost and replay.

## Layout
- `packages/core` — framework-free core (queue, approvals, cost, replay, storage)
- `packages/cli` — `agentqueue` CLI wrapping core
- `packages/web` — local web dashboard (Vite/React + Fastify)
- `packages/vscode-ext` — VS Code extension

## Quickstart
```sh
pnpm install
pnpm build
pnpm test
```

## CLI
```sh
# enqueue a task
node packages/cli/dist/cli.js enqueue --title "summarize repo" --risk medium --budget 0.50
# list tasks
node packages/cli/dist/cli.js list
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

## Web dashboard
```sh
cd packages/web
pnpm server   # Fastify API + static dashboard on http://127.0.0.1:4747
```

## Scripts
- `pnpm build` — build all packages
- `pnpm test` — run vitest in all packages
- `pnpm typecheck` — typecheck all packages

## Agent adapters

`@agentqueue/core` exports an `AgentAdapter` interface and a `CliAgentAdapter` for any agent CLI:

```ts
import { CliAgentAdapter, QueueEngine, QueueDatabase } from '@agentqueue/core';
const engine = new QueueEngine(new QueueDatabase('agentqueue.db'));
const adapter = new CliAgentAdapter(engine);
const task = adapter.enqueueFromCommand('my-agent "fix the bug" --verbose');
```

CLI equivalent: `agentqueue enqueue-command "my-agent fix the bug" [--title ...] [--risk low|medium|high] [--budget <usd>]`.

## VS Code extension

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
