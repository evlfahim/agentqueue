export interface Task {
  id: string; title: string; description: string; status: string; priority: number;
  riskLevel: string; budgetUsd: number | null; createdAt: string; updatedAt: string;
  startedAt: string | null; finishedAt: string | null; error: string | null;
}
export interface Run {
  id: string; taskId: string; attempt: number; kind: string; status: string;
  inputSnapshot: Record<string, unknown>; envSnapshot: Record<string, unknown>;
  output: string | null; error: string | null; startedAt: string; finishedAt: string | null;
}
export interface Cost {
  id: string; runId: string; taskId: string; inputTokens: number; outputTokens: number;
  totalTokens: number; costUsd: number; model: string | null; recordedAt: string;
}
export interface QueueEvent { id: string; taskId: string; type: string; message: string; data: Record<string, unknown> | null; createdAt: string; }
export interface Approval { id: string; taskId: string; action: string; reviewer: string; comment: string | null; createdAt: string; }
export interface CostSummary { totalUsd: number; totalTokens: number; runs: number; budgetUsd: number | null; remainingUsd: number | null; exceeded: boolean; }
export interface ReplayDiff {
  originalRunId: string; replayRunId: string;
  inputDiff: Record<string, { original: unknown; replay: unknown }>;
  envDiff: Record<string, { original: unknown; replay: unknown }>;
  outputDiff: { original: string | null; replay: string | null; changed: boolean };
  errorDiff: { original: string | null; replay: string | null; changed: boolean };
  statusDiff: { original: string; replay: string; changed: boolean };
}
export interface TaskDetail {
  task: Task; runs: Run[]; costs: Cost[]; events: QueueEvent[]; approvals: Approval[];
  costSummary: CostSummary; replayDiff: ReplayDiff | null;
}

async function j<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `HTTP ${res.status}`);
  return data as T;
}

export const api = {
  listTasks: async (status?: string) => j<{ tasks: Task[] }>(await fetch(`/api/tasks${status ? `?status=${status}` : ''}`)).then(d => d.tasks),
  getTask: async (id: string) => j<TaskDetail>(await fetch(`/api/tasks/${id}`)),
  createTask: async (body: { title: string; description?: string; priority?: number; riskLevel?: string; budgetUsd?: number | null }) =>
    j<{ task: Task }>(await fetch('/api/tasks', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).then(d => d.task),
  act: async (id: string, action: string, body?: unknown) =>
    j<{ task: Task }>(await fetch(`/api/tasks/${id}/${action}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) })).then(d => d.task),
  recordCost: async (id: string, body: { inputTokens: number; outputTokens: number; costUsd: number; model?: string }) =>
    j<{ cost: Cost; costSummary: CostSummary }>(await fetch(`/api/tasks/${id}/cost`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })),
  replay: async (id: string, body?: { output?: string; envSnapshot?: Record<string, unknown> }) =>
    j<{ replay: { task: Task; run: Run; originalRun: Run }; diff: ReplayDiff }>(await fetch(`/api/tasks/${id}/replay`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) })),
};
