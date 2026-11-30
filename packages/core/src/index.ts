export const CORE_VERSION = '0.1.0';

export interface SmokeResult {
  ok: boolean;
  message: string;
}

export function smokeTest(): SmokeResult {
  return { ok: true, message: '@agentqueue/core smoke test passed' };
}

export * from './storage/types.js';
export * from './storage/migrations.js';
export { migrate, currentMigration } from './storage/migrate.js';
export { QueueDatabase } from './storage/database.js';
export { QueueEngine } from './queue/engine.js';
export type { EnqueueInput, DequeueResult, ApprovalInput, CostInput, ReplayResult, ReplayDiff } from './queue/engine.js';
export type { AgentAdapter, AgentTaskRequest } from './adapters/types.js';
export { CliAgentAdapter, parseCommandLine } from './adapters/cli-agent.js';
export { buildHistory, renderMarkdown } from './export/history.js';
export type { HistoryExport, TaskHistory } from './export/history.js';
