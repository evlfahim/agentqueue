import { useState } from 'react';
import { api, type Task } from '../api';

export function NewTaskForm({ onCreated }: { onCreated: (t: Task) => void }) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState(0);
  const [riskLevel, setRiskLevel] = useState('low');
  const [budget, setBudget] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setBusy(true); setErr(null);
    try {
      const t = await api.createTask({
        title: title.trim(), description: description.trim() || undefined,
        priority, riskLevel, budgetUsd: budget ? Number(budget) : null,
      });
      setTitle(''); setDescription(''); setPriority(0); setRiskLevel('low'); setBudget('');
      onCreated(t);
    } catch (e2) { setErr((e2 as Error).message); }
    finally { setBusy(false); }
  };

  return (
    <form className="new-task" onSubmit={submit}>
      <h2>New task</h2>
      <input placeholder="Title" value={title} onChange={e => setTitle(e.target.value)} required />
      <textarea placeholder="Description (optional)" value={description} onChange={e => setDescription(e.target.value)} rows={2} />
      <div className="row">
        <label>Priority <input type="number" value={priority} onChange={e => setPriority(Number(e.target.value))} /></label>
        <label>Risk
          <select value={riskLevel} onChange={e => setRiskLevel(e.target.value)}>
            <option>low</option><option>medium</option><option>high</option>
          </select>
        </label>
        <label>Budget $ <input type="number" step="0.01" min="0" value={budget} onChange={e => setBudget(e.target.value)} placeholder="—" /></label>
      </div>
      {err && <div className="err">{err}</div>}
      <button type="submit" disabled={busy || !title.trim()}>{busy ? 'Enqueuing…' : 'Enqueue'}</button>
    </form>
  );
}
