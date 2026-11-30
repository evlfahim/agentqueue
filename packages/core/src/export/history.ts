import type { QueueDatabase } from '../storage/database.js';
import type { Task, Run, Cost, Approval, QueueEvent } from '../storage/types.js';

export interface TaskHistory {
  task: Task;
  runs: Run[];
  costs: Cost[];
  approvals: Approval[];
  events: QueueEvent[];
  totalCostUsd: number;
}

export interface HistoryExport {
  generatedAt: string;
  totalTasks: number;
  totalCostUsd: number;
  tasks: TaskHistory[];
}

export function buildHistory(db: QueueDatabase, filter?: { status?: string; limit?: number }): HistoryExport {
  const tasks = db.listTasks({ status: filter?.status as never, limit: filter?.limit ?? 1000 });
  const taskHistories: TaskHistory[] = tasks.map(t => {
    const runs = db.listRuns(t.id);
    const costs = db.listCosts(t.id);
    return {
      task: t,
      runs,
      costs,
      approvals: db.listApprovals(t.id),
      events: db.listEvents(t.id),
      totalCostUsd: db.totalCostUsd(t.id),
    };
  });
  return {
    generatedAt: new Date().toISOString(),
    totalTasks: taskHistories.length,
    totalCostUsd: taskHistories.reduce((s, h) => s + h.totalCostUsd, 0),
    tasks: taskHistories,
  };
}

function fmtUsd(n: number): string { return `$${n.toFixed(4)}`; }

export function renderMarkdown(h: HistoryExport): string {
  const lines: string[] = [];
  lines.push('# AgentQueue Run History');
  lines.push('');
  lines.push(`Generated: ${h.generatedAt}`);
  lines.push(`Tasks: ${h.totalTasks} | Total cost: ${fmtUsd(h.totalCostUsd)}`);
  lines.push('');
  for (const { task, runs, costs, approvals, events, totalCostUsd } of h.tasks) {
    lines.push(`## ${task.title}`);
    lines.push('');
    lines.push(`- ID: \`${task.id}\``);
    lines.push(`- Status: ${task.status}`);
    lines.push(`- Priority: ${task.priority} | Risk: ${task.riskLevel}`);
    lines.push(`- Created: ${task.createdAt}`);
    if (task.finishedAt) lines.push(`- Finished: ${task.finishedAt}`);
    if (task.error) lines.push(`- Error: ${task.error}`);
    if (task.budgetUsd != null) lines.push(`- Budget: ${fmtUsd(task.budgetUsd)}`);
    lines.push(`- Cost: ${fmtUsd(totalCostUsd)}`);
    if (task.description) { lines.push(''); lines.push(task.description); }
    lines.push('');
    if (runs.length) {
      lines.push('### Runs');
      lines.push('');
      lines.push('| # | Kind | Status | Started | Finished |');
      lines.push('|---|------|--------|---------|----------|');
      for (const r of runs) {
        lines.push(`| ${r.attempt} | ${r.kind} | ${r.status} | ${r.startedAt} | ${r.finishedAt ?? '—'} |`);
      }
      lines.push('');
    }
    if (costs.length) {
      lines.push('### Costs');
      lines.push('');
      lines.push('| Tokens (in/out) | Cost | Model |');
      lines.push('|-----------------|------|-------|');
      for (const c of costs) {
        lines.push(`| ${c.inputTokens}/${c.outputTokens} | ${fmtUsd(c.costUsd)} | ${c.model ?? '—'} |`);
      }
      lines.push('');
    }
    if (approvals.length) {
      lines.push('### Approvals');
      lines.push('');
      for (const a of approvals) {
        lines.push(`- **${a.action}** by ${a.reviewer} at ${a.createdAt}${a.comment ? ` — ${a.comment}` : ''}`);
      }
      lines.push('');
    }
    if (events.length) {
      lines.push('### Events');
      lines.push('');
      for (const e of events) {
        lines.push(`- ${e.createdAt} [${e.type}] ${e.message}`);
      }
      lines.push('');
    }
  }
  return lines.join('\n');
}
