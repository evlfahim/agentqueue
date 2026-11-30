# AgentQueue

Local-first queue for AI agent tasks with approvals, cost and replay.

## Layout
- `packages/core` — framework-free core (queue, approvals, cost, replay, storage)
- `packages/web` — local web dashboard (Vite/React)
- `packages/vscode-ext` — VS Code extension

## Quickstart
```sh
pnpm install
pnpm build
pnpm test
```

## Scripts
- `pnpm build` — build all packages
- `pnpm test` — run vitest in all packages
- `pnpm typecheck` — typecheck all packages
