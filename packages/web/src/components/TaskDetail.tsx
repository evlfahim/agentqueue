import { useState } from 'react';
import { api, type TaskDetail, type CostSummary } from '../api';

interface Props {
  detail: TaskDetail;
  onAction: (id: string, action: string, body?: unknown) => void;
  onRefresh: () => void;
}

export function TaskDetailView({ detail, onAction, onRefresh }: Props) {
  const { task, runs, costs, events, approvals, costSummary, replayDiff } = detail;
  const [reviewer, setReviewer] = useState('');
  const [comment, setComment] = useState('');
  const [costInput, setCostInput] = useState({ inputTokens: 0, outputTokens: 0, costUsd: 0, model: '' });
  const [replayOutput, setReplayOutput] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const act = async (action: string, body?: unknown) => {
    setBusy(true); setErr(null);
    try { await api.act(task.id, action, body); onRefresh(); }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };

  const recordCost = async () => {
    setBusy(true); setErr(null);
    try {
      await api.recordCost(task.id, { ...costInput, model: costInput.model || undefined });
      setCostInput({ inputTokens: 0, outputTokens: 0, costUsd: 0, model: '' });
      onRefresh();
    } catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };

  const doReplay = async () => {
    setBusy(true); setErr(null);
    try { await api.replay(task.id, { output: replayOutput || undefined }); setReplayOutput(''); onRefresh(); }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };

  const status = task.status;
  const canDequeue = status === 'queued';
  const canComplete = status === 'running';
  const canFail = status === 'running' || status === 'paused';
  const canPause = status !== 'completed' && status !== 'failed' && status !== 'cancelled';
  const canResume = status === 'paused';
  const canCancel = status !== 'completed' && status !== 'failed' && status !== 'cancelled';
  const canApproval = status === 'running' || status === 'queued';
  const canDecide = status === 'pending_approval';

  return (
    <div className="detail">
      <div className="detail-head">
        <div>
          <h2>{task.title}</h2>
          {task.description && <p className="desc">{task.description}</p>}
          <div className="meta">
            <span className="badge">{status}</span>
            <span>priority {task.priority}</span>
            <span>risk {task.riskLevel}</span>
            <span>created {new Date(task.createdAt).toLocaleString()}</span>
          </div>
        </div>
      </div>

      {err && <div className="banner error">{err}</div>}

      <section className="card">
        <h3>Actions</h3>
        <div className="actions">
          {canDequeue && <button disabled={busy} onClick={() => act('dequeue')}>Dequeue</button>}
          {canComplete && <button disabled={busy} onClick={() => act('complete')}>Complete</button>}
          {canFail && <button disabled={busy} onClick={() => act('fail', { error: 'failed' })}>Fail</button>}
          {canPause && <button disabled={busy} onClick={() => act('pause')}>Pause</button>}
          {canResume && <button disabled={busy} onClick={() => act('resume')}>Resume</button>}
          {canCancel && <button disabled={busy} onClick={() => act('cancel')}>Cancel</button>}
          {canApproval && <button disabled={busy} onClick={() => act('request-approval')}>Request approval</button>}
        </div>
        {canDecide && (
          <div className="approval-box">
            <input placeholder="Reviewer name" value={reviewer} onChange={e => setReviewer(e.target.value)} />
            <input placeholder="Comment (optional)" value={comment} onChange={e => setComment(e.target.value)} />
            <button disabled={busy || !reviewer.trim()} onClick={() => act('approve', { reviewer, comment: comment || undefined })}>Approve</button>
            <button disabled={busy || !reviewer.trim()} onClick={() => act('reject', { reviewer, comment: comment || undefined })}>Reject</button>
          </div>
        )}
      </section>

      <section className="card">
        <h3>Cost</h3>
        <CostView summary={costSummary} />
        <div className="cost-form">
          <input type="number" min="0" placeholder="input tokens" value={costInput.inputTokens || ''} onChange={e => setCostInput({ ...costInput, inputTokens: Number(e.target.value) })} />
          <input type="number" min="0" placeholder="output tokens" value={costInput.outputTokens || ''} onChange={e => setCostInput({ ...costInput, outputTokens: Number(e.target.value) })} />
          <input type="number" min="0" step="0.0001" placeholder="cost $" value={costInput.costUsd || ''} onChange={e => setCostInput({ ...costInput, costUsd: Number(e.target.value) })} />
          <input placeholder="model (optional)" value={costInput.model} onChange={e => setCostInput({ ...costInput, model: e.target.value })} />
          <button disabled={busy} onClick={recordCost}>Record cost</button>
        </div>
        {costs.length > 0 && (
          <ul className="cost-list">
            {costs.map(c => (
              <li key={c.id}>${c.costUsd.toFixed(4)} · {c.totalTokens} tok {c.model ? `· ${c.model}` : ''}</li>
            ))}
          </ul>
        )}
      </section>

      <section className="card">
        <h3>Replay</h3>
        <div className="replay-form">
          <input placeholder="Replay output (optional)" value={replayOutput} onChange={e => setReplayOutput(e.target.value)} />
          <button disabled={busy} onClick={doReplay}>Replay</button>
        </div>
        {replayDiff && (
          <div className="diff">
            <div><strong>Output:</strong> {replayDiff.outputDiff.changed ? 'changed' : 'identical'}</div>
            <div><strong>Status:</strong> {replayDiff.statusDiff.changed ? 'changed' : 'identical'}</div>
            <div><strong>Env diffs:</strong> {Object.keys(replayDiff.envDiff).length}</div>
            <div><strong>Input diffs:</strong> {Object.keys(replayDiff.inputDiff).length}</div>
          </div>
        )}
        {runs.length > 0 && (
          <ul className="run-list">
            {runs.map(r => (
              <li key={r.id}>#{r.attempt} {r.kind} · {r.status} · {new Date(r.startedAt).toLocaleString()}{r.output ? ` · ${r.output.slice(0, 120)}` : ''}</li>
            ))}
          </ul>
        )}
      </section>

      <section className="card">
        <h3>Approvals</h3>
        {approvals.length === 0 ? <div className="empty small">No approvals yet.</div> : (
          <ul className="approval-list">
            {approvals.map(a => (
              <li key={a.id}><strong>{a.action}</strong> by {a.reviewer} · {new Date(a.createdAt).toLocaleString()}{a.comment ? ` — ${a.comment}` : ''}</li>
            ))}
          </ul>
        )}
      </section>

      <section className="card">
        <h3>Events</h3>
        {events.length === 0 ? <div className="empty small">No events.</div> : (
          <ul className="event-list">
            {events.map(e => (
              <li key={e.id}><span className="evt-type">{e.type}</span> {e.message} <span className="evt-time">{new Date(e.createdAt).toLocaleString()}</span></li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function CostView({ summary }: { summary: CostSummary }) {
  return (
    <div className="cost-summary">
      <div><strong>${summary.totalUsd.toFixed(4)}</strong><span>total</span></div>
      <div><strong>{summary.totalTokens}</strong><span>tokens</span></div>
      <div><strong>{summary.runs}</strong><span>entries</span></div>
      {summary.budgetUsd != null && (
        <div className={summary.exceeded ? 'exceeded' : ''}>
          <strong>${summary.remainingUsd?.toFixed(4)}</strong><span>remaining / ${summary.budgetUsd.toFixed(2)}</span>
        </div>
      )}
    </div>
  );
}
