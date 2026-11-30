import { useEffect, useState, useCallback } from 'react';
import { api, type Task, type TaskDetail } from './api';
import { TaskList } from './components/TaskList';
import { TaskDetailView } from './components/TaskDetail';
import { NewTaskForm } from './components/NewTaskForm';

export function App() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<TaskDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<string>('');

  const refresh = useCallback(async () => {
    try {
      const t = await api.listTasks(filter || undefined);
      setTasks(t);
      setError(null);
    } catch (e) { setError((e as Error).message); }
  }, [filter]);

  const loadDetail = useCallback(async (id: string) => {
    try { setDetail(await api.getTask(id)); }
    catch (e) { setError((e as Error).message); }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => { if (selectedId) loadDetail(selectedId); }, [selectedId, loadDetail]);

  const onCreated = async (t: Task) => { setSelectedId(t.id); await refresh(); };
  const onAction = async (id: string, action: string, body?: unknown) => {
    try { await api.act(id, action, body); await refresh(); await loadDetail(id); }
    catch (e) { setError((e as Error).message); }
  };

  return (
    <div className="app">
      <header>
        <h1>AgentQueue</h1>
        <span className="tag">local-first agent task queue</span>
      </header>
      {error && <div className="banner error">{error}</div>}
      <div className="layout">
        <aside>
          <NewTaskForm onCreated={onCreated} />
          <div className="filters">
            {['', 'queued', 'running', 'pending_approval', 'paused', 'completed', 'failed'].map(s => (
              <button key={s || 'all'} className={filter === s ? 'chip active' : 'chip'} onClick={() => setFilter(s)}>{s || 'all'}</button>
            ))}
          </div>
          <TaskList tasks={tasks} selectedId={selectedId} onSelect={setSelectedId} />
        </aside>
        <main>
          {selectedId && detail ? (
            <TaskDetailView detail={detail} onAction={onAction} onRefresh={() => loadDetail(selectedId)} />
          ) : (
            <div className="empty">Select a task to review it, or enqueue a new one.</div>
          )}
        </main>
      </div>
    </div>
  );
}
