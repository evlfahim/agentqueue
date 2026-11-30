import type { Task } from '../api';

const STATUS_CLASS: Record<string, string> = {
  queued: 'st-queued', running: 'st-running', pending_approval: 'st-pending',
  approved: 'st-approved', rejected: 'st-rejected', completed: 'st-completed',
  failed: 'st-failed', cancelled: 'st-cancelled', paused: 'st-paused',
};

export function TaskList({ tasks, selectedId, onSelect }: { tasks: Task[]; selectedId: string | null; onSelect: (id: string) => void }) {
  if (tasks.length === 0) return <div className="empty small">No tasks.</div>;
  return (
    <ul className="task-list">
      {tasks.map(t => (
        <li key={t.id} className={selectedId === t.id ? 'task selected' : 'task'} onClick={() => onSelect(t.id)}>
          <div className="task-title">{t.title}</div>
          <div className="task-meta">
            <span className={`badge ${STATUS_CLASS[t.status] ?? ''}`}>{t.status}</span>
            <span className="risk">{t.riskLevel}</span>
            {t.budgetUsd != null && <span className="budget">${t.budgetUsd.toFixed(2)}</span>}
          </div>
        </li>
      ))}
    </ul>
  );
}
