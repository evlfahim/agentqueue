import * as vscode from 'vscode';
import * as path from 'node:path';
import * as os from 'node:os';
import * as fs from 'node:fs';
import { QueueService } from './queue-service.js';

let service: QueueService | undefined;
let statusBar: vscode.StatusBarItem | undefined;

function dbPath(): string {
  const cfg = vscode.workspace.getConfiguration('agentqueue');
  const configured = cfg.get<string>('dbPath');
  if (configured) return configured;
  const dir = path.join(os.homedir(), '.agentqueue');
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, 'agentqueue.db');
}

function getService(): QueueService {
  if (!service) service = new QueueService(dbPath());
  return service;
}

function refreshStatusBar(): void {
  if (!statusBar) return;
  try {
    const c = getService().counts();
    statusBar.text = `$(list-filter) AgentQueue: ${c.queued} queued · ${c.pendingApproval} approval`;
    statusBar.tooltip = `Queued: ${c.queued}\nRunning: ${c.running}\nPending approval: ${c.pendingApproval}\nTotal: ${c.total}`;
    statusBar.command = 'agentqueue.showDashboard';
  } catch (err) {
    statusBar.text = '$(warning) AgentQueue: error';
    statusBar.tooltip = String(err);
  }
}

function dashboardHtml(tasks: { id: string; title: string; status: string }[]): string {
  const rows = tasks.map(t => `<tr><td>${escapeHtml(t.title)}</td><td><span class="badge">${escapeHtml(t.status)}</span></td><td><button data-id="${escapeHtml(t.id)}" class="approve">Approve</button><button data-id="${escapeHtml(t.id)}" class="replay">Replay</button></td></tr>`).join('');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    body { font-family: var(--vscode-font-family); color: var(--vscode-foreground); padding: 12px; }
    table { width: 100%; border-collapse: collapse; }
    td, th { text-align: left; padding: 6px 4px; border-bottom: 1px solid var(--vscode-panel-border); }
    .badge { background: var(--vscode-badge-background); color: var(--vscode-badge-foreground); padding: 1px 6px; border-radius: 8px; font-size: 11px; }
    button { background: var(--vscode-button-background); color: var(--vscode-button-foreground); border: none; padding: 3px 10px; border-radius: 4px; cursor: pointer; margin-right: 4px; }
    button:hover { background: var(--vscode-button-hoverBackground); }
  </style></head><body>
    <h2>AgentQueue</h2>
    <table><thead><tr><th>Task</th><th>Status</th><th>Actions</th></tr></thead><tbody>${rows || '<tr><td colspan="3">No tasks yet.</td></tr>'}</tbody></table>
    <script>
      const vscode = acquireVsCodeApi();
      document.querySelectorAll('button.approve').forEach(b => b.addEventListener('click', () => vscode.postMessage({ type: 'approve', id: b.dataset.id })));
      document.querySelectorAll('button.replay').forEach(b => b.addEventListener('click', () => vscode.postMessage({ type: 'replay', id: b.dataset.id })));
    </script>
  </body></html>`;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

export function activate(context: vscode.ExtensionContext): void {
  statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  statusBar.show();
  refreshStatusBar();

  const enqueue = vscode.commands.registerCommand('agentqueue.enqueue', async () => {
    const title = await vscode.window.showInputBox({ prompt: 'Task title', placeHolder: 'e.g. Summarize the release notes' });
    if (!title) return;
    const svc = getService();
    const task = svc.enqueue(title);
    vscode.window.showInformationMessage(`AgentQueue: enqueued "${task.title}"`);
    refreshStatusBar();
  });

  const approve = vscode.commands.registerCommand('agentqueue.approve', async () => {
    const svc = getService();
    const pending = svc.pendingApprovals();
    if (!pending.length) { vscode.window.showInformationMessage('AgentQueue: no tasks pending approval'); return; }
    const pick = await vscode.window.showQuickPick(pending.map(t => ({ label: t.title, description: t.id, detail: t.status })), { placeHolder: 'Select a task to approve' });
    if (!pick) return;
    const reviewer = vscode.workspace.getConfiguration('agentqueue').get<string>('reviewer') || 'vscode-user';
    svc.approve(pick.description!, reviewer);
    vscode.window.showInformationMessage(`AgentQueue: approved "${pick.label}"`);
    refreshStatusBar();
  });

  const replay = vscode.commands.registerCommand('agentqueue.replay', async () => {
    const svc = getService();
    const tasks = svc.list(undefined, 20);
    if (!tasks.length) { vscode.window.showInformationMessage('AgentQueue: no tasks to replay'); return; }
    const pick = await vscode.window.showQuickPick(tasks.map(t => ({ label: t.title, description: t.id, detail: t.status })), { placeHolder: 'Select a task to replay' });
    if (!pick) return;
    try {
      const r = svc.replay(pick.description!);
      vscode.window.showInformationMessage(`AgentQueue: replayed "${pick.label}" (run ${r.runId.slice(0, 8)})`);
    } catch (err) {
      vscode.window.showErrorMessage(`AgentQueue replay failed: ${err instanceof Error ? err.message : String(err)}`);
    }
    refreshStatusBar();
  });

  const dashboard = vscode.commands.registerCommand('agentqueue.showDashboard', () => {
    const panel = vscode.window.createWebviewPanel('agentqueueDashboard', 'AgentQueue', vscode.ViewColumn.One, { enableScripts: true });
    const render = () => {
      const svc = getService();
      const tasks = svc.list(undefined, 50).map(t => ({ id: t.id, title: t.title, status: t.status }));
      panel.webview.html = dashboardHtml(tasks);
    };
    render();
    panel.webview.onDidReceiveMessage(async (msg) => {
      const svc = getService();
      if (msg?.type === 'approve') {
        const reviewer = vscode.workspace.getConfiguration('agentqueue').get<string>('reviewer') || 'vscode-user';
        try { svc.approve(msg.id, reviewer); } catch (err) { vscode.window.showErrorMessage(String(err)); }
        render(); refreshStatusBar();
      } else if (msg?.type === 'replay') {
        try { svc.replay(msg.id); } catch (err) { vscode.window.showErrorMessage(String(err)); }
        render(); refreshStatusBar();
      } else if (msg?.type === 'refresh') {
        render();
      }
    });
    panel.onDidDispose(() => { /* nothing to clean up */ });
  });

  const refresh = vscode.commands.registerCommand('agentqueue.refresh', () => refreshStatusBar());

  context.subscriptions.push(enqueue, approve, replay, dashboard, refresh, statusBar);
}

export function deactivate(): void {
  service?.close();
  service = undefined;
}
