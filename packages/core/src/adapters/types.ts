import type { Task, RiskLevel } from '../storage/types.js';

/** A normalized request to enqueue work from any agent. */
export interface AgentTaskRequest {
  title: string;
  description?: string;
  priority?: number;
  riskLevel?: RiskLevel;
  budgetUsd?: number | null;
  /** Raw command line the request came from (e.g. "my-agent --task fix bug"). */
  command?: string;
  /** Free-form metadata recorded on the task event. */
  metadata?: Record<string, unknown>;
}

/**
 * Agent adapter interface. Any agent CLI can enqueue work into the queue
 * by implementing this interface (or using the CLI-agent adapter).
 */
export interface AgentAdapter {
  readonly name: string;
  enqueue(request: AgentTaskRequest): Task;
}
