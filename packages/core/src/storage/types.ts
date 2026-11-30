export type TaskStatus =
  | 'queued' | 'running' | 'pending_approval' | 'approved' | 'rejected'
  | 'completed' | 'failed' | 'cancelled' | 'paused';

export type RiskLevel = 'low' | 'medium' | 'high';
export type RunStatus = 'running' | 'completed' | 'failed' | 'cancelled';
export type RunKind = 'original' | 'replay';
export type ApprovalAction = 'approve' | 'reject' | 'edit';

export interface Task {
  id: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: number;
  riskLevel: RiskLevel;
  budgetUsd: number | null;
  createdAt: string;
  updatedAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  error: string | null;
}

export interface Approval {
  id: string;
  taskId: string;
  action: ApprovalAction;
  reviewer: string;
  comment: string | null;
  createdAt: string;
}

export interface Run {
  id: string;
  taskId: string;
  attempt: number;
  kind: RunKind;
  status: RunStatus;
  inputSnapshot: Record<string, unknown>;
  envSnapshot: Record<string, unknown>;
  output: string | null;
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
}

export interface Cost {
  id: string;
  runId: string;
  taskId: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  costUsd: number;
  model: string | null;
  recordedAt: string;
}

export interface QueueEvent {
  id: string;
  taskId: string;
  type: string;
  message: string;
  data: Record<string, unknown> | null;
  createdAt: string;
}

export interface NewTask {
  id: string;
  title: string;
  description?: string;
  priority?: number;
  riskLevel?: RiskLevel;
  budgetUsd?: number | null;
  createdAt?: string;
}

export const TASK_STATUSES: readonly TaskStatus[] = [
  'queued', 'running', 'pending_approval', 'approved', 'rejected',
  'completed', 'failed', 'cancelled', 'paused',
];

export function isTaskStatus(value: string): value is TaskStatus {
  return (TASK_STATUSES as readonly string[]).includes(value);
}
