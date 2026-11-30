#!/usr/bin/env node
import { writeFileSync } from 'node:fs';
import { QueueDatabase, QueueEngine, CliAgentAdapter, buildHistory, renderMarkdown } from '@agentqueue/core';
import { isTaskStatus } from '@agentqueue/core';
import type { Task, TaskStatus } from '@agentqueue/core';

const USAGE = `agentqueue — local-first queue for AI agent tasks

Usage: agentqueue <command> [options]

Commands:
  enqueue-command <command-line> [--title <t>] [--description <d>] [--priority <n>] [--risk low|medium|high] [--budget <usd>]
  enqueue --title <t> [--description <d>] [--priority <n>] [--risk low|medium|high] [--budget <usd>] [--id <id>]
  list [--status <status>] [--limit <n>] [--json]
  show <id> [--json]
  approve <id> --reviewer <name> [--comment <c>]
  reject <id> --reviewer <name> [--comment <c>]
  replay <id> [--output <text>] [--json]
  cost <id> [--json]
  events <id> [--json]
  export [--format json|markdown] [--status <status>] [--limit <n>] [--out <file>]
  dequeue
  pause <id> | resume <id> | cancel <id> | complete <id> [--output <text>] | fail <id> --error <msg>
  recover
  help

Options:
  --db <path>   database path (default: $AGENTQUEUE_DB or ./agentqueue.db)
  --json        machine-readable JSON output
`;

interface ParsedArgs {
  positional: string[];
  flags: Record<string, string | boolean>;
}

function parseArgs(argv: string[]): ParsedArgs {
  const positional: string[] = [];
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) flags[key] = true;
      else { flags[key] = next; i++; }
    } else positional.push(a);
  }
  return { positional, flags };
}

function flagStr(flags: Record<string, string | boolean>, key: string): string | undefined {
  const v = flags[key];
  return typeof v === 'string' ? v : undefined;
}
function flagNum(flags: Record<string, string | boolean>, key: string): number | undefined {
  const v = flagStr(flags, key);
  if (v === undefined) return undefined;
  const n = Number(v);
  if (Number.isNaN(n)) throw new Error(`--${key} must be a number, got "${v}"`);
  return n;
}

function dbPath(flags: Record<string, string | boolean>): string {
  return flagStr(flags, 'db') ?? process.env.AGENTQUEUE_DB ?? './agentqueue.db';
}

function parseStatus(value: string | undefined, flag = '--status'): TaskStatus | undefined {
  if (value === undefined) return undefined;
  if (!isTaskStatus(value)) {
    throw new Error(`invalid ${flag} "${value}" — must be one of: ${['queued','running','pending_approval','approved','rejected','completed','failed','cancelled','paused'].join(', ')}`);
  }
  return value;
}

function fmtTask(t: Task): string {
  return `${t.id}  [${t.status}]  ${t.title}  (priority ${t.priority}, risk ${t.riskLevel})`;
}

function printJson(out: (s: string) => void, v: unknown): void { out(JSON.stringify(v, null, 2)); }

export function run(argv: string[], out: (s: string) => void = console.log): number {
  const { positional, flags } = parseArgs(argv);
  const cmd = positional[0];
  const json = flags.json === true;
  try {
    if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h') { out(USAGE); return 0; }
    const db = new QueueDatabase(dbPath(flags));
    const engine = new QueueEngine(db);
    try {
      switch (cmd) {
        case 'enqueue-command': {
          const cmdLine = positional.slice(1).join(' ');
          if (!cmdLine) throw new Error('command line is required, e.g. enqueue-command "my-agent fix the bug"');
          const risk = flagStr(flags, 'risk');
          if (risk && !['low', 'medium', 'high'].includes(risk)) throw new Error('--risk must be low|medium|high');
          const adapter = new CliAgentAdapter(engine);
          const task = adapter.enqueueFromCommand(cmdLine, {
            title: flagStr(flags, 'title'),
            description: flagStr(flags, 'description'),
            priority: flagNum(flags, 'priority'),
            riskLevel: risk as 'low' | 'medium' | 'high' | undefined,
            budgetUsd: flagNum(flags, 'budget') ?? null,
          });
          if (json) printJson(out, task); else out(`Enqueued ${task.id}: ${task.title}`);
          return 0;
        }
        case 'enqueue': {
          const title = flagStr(flags, 'title');
          if (!title) throw new Error('--title is required');
          const risk = flagStr(flags, 'risk');
          if (risk && !['low', 'medium', 'high'].includes(risk)) throw new Error('--risk must be low|medium|high');
          const task = engine.enqueue({
            title,
            description: flagStr(flags, 'description'),
            priority: flagNum(flags, 'priority'),
            riskLevel: risk as 'low' | 'medium' | 'high' | undefined,
            budgetUsd: flagNum(flags, 'budget') ?? null,
            id: flagStr(flags, 'id'),
          });
          if (json) printJson(out, task); else out(`Enqueued ${task.id}: ${task.title}`);
          return 0;
        }
        case 'list': {
          const status = parseStatus(flagStr(flags, 'status'));
          const limit = flagNum(flags, 'limit');
          const tasks = engine.list({ status, limit: limit ?? 50 });
          if (json) printJson(out, tasks);
          else if (tasks.length === 0) out('(no tasks)');
          else for (const t of tasks) out(fmtTask(t));
          return 0;
        }
        case 'show': {
          const id = positional[1];
          if (!id) throw new Error('show requires a task id');
          const task = engine.get(id);
          if (!task) throw new Error(`task ${id} not found`);
          if (json) {
            printJson(out, { task, runs: db.listRuns(id), approvals: db.listApprovals(id), costs: db.listCosts(id), events: db.listEvents(id), costSummary: engine.costSummary(id) });
          } else {
            out(fmtTask(task));
            out(`  description: ${task.description || '(none)'}`);
            out(`  created: ${task.createdAt}  updated: ${task.updatedAt}`);
            if (task.error) out(`  error: ${task.error}`);
            const runs = db.listRuns(id);
            for (const r of runs) out(`  run ${r.id} [${r.kind}/${r.status}] attempt ${r.attempt} started ${r.startedAt}`);
            const summary = engine.costSummary(id);
            out(`  cost: $${summary.totalUsd.toFixed(4)} / ${summary.totalTokens} tokens (budget ${summary.budgetUsd ?? 'none'})`);
          }
          return 0;
        }
        case 'approve': case 'reject': {
          const id = positional[1];
          if (!id) throw new Error(`${cmd} requires a task id`);
          const reviewer = flagStr(flags, 'reviewer');
          if (!reviewer) throw new Error('--reviewer is required');
          const input = { reviewer, comment: flagStr(flags, 'comment') ?? null };
          const existing = engine.get(id);
          if (!existing) throw new Error(`task ${id} not found`);
          let task;
          try {
            task = cmd === 'approve' ? engine.approve(id, input) : engine.reject(id, input);
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            let hint = '';
            if (existing.status === 'queued' || existing.status === 'running') {
              hint = ` — request approval first (task must be pending_approval; call requestApproval via the core API or web UI)`;
            } else if (existing.status === 'approved' || existing.status === 'rejected') {
              hint = ` — task is already ${existing.status}`;
            } else {
              hint = ` — task is ${existing.status}; only pending_approval tasks can be ${cmd}d`;
            }
            throw new Error(`${msg}${hint}`);
          }
          if (!task) throw new Error(`task ${id} not found`);
          if (json) printJson(out, task); else out(`${cmd === 'approve' ? 'Approved' : 'Rejected'} ${task.id}: ${task.title}`);
          return 0;
        }
        case 'replay': {
          const id = positional[1];
          if (!id) throw new Error('replay requires a task id');
          const existing = engine.get(id);
          if (!existing) throw new Error(`task ${id} not found`);
          let result;
          try {
            result = engine.replay(id, { output: flagStr(flags, 'output') });
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            const hint = /no original run/.test(msg)
              ? ` — dequeue the task first (agentqueue dequeue) to create an original run`
              : '';
            throw new Error(`${msg}${hint}`);
          }
          const diff = engine.replayDiff(id, result.run.id);
          if (json) printJson(out, { run: result.run, diff });
          else {
            out(`Replayed ${id} as run ${result.run.id} (attempt ${result.run.attempt})`);
            out(`  output changed: ${diff.outputDiff.changed}  status changed: ${diff.statusDiff.changed}`);
          }
          return 0;
        }
        case 'cost': {
          const id = positional[1];
          if (!id) throw new Error('cost requires a task id');
          const summary = engine.costSummary(id);
          if (json) printJson(out, summary);
          else out(`total $${summary.totalUsd.toFixed(4)}, ${summary.totalTokens} tokens, ${summary.runs} cost entries, budget ${summary.budgetUsd ?? 'none'}${summary.exceeded ? ' (EXCEEDED)' : ''}`);
          return 0;
        }
        case 'events': {
          const id = positional[1];
          if (!id) throw new Error('events requires a task id');
          const events = db.listEvents(id);
          if (json) printJson(out, events);
          else for (const e of events) out(`${e.createdAt}  [${e.type}]  ${e.message}`);
          return 0;
        }
        case 'export': {
          const format = flagStr(flags, 'format') ?? 'markdown';
          const status = parseStatus(flagStr(flags, 'status'));
          const limit = flagNum(flags, 'limit');
          const history = buildHistory(db, { status, limit });
          const text = format === 'json' ? JSON.stringify(history, null, 2) : renderMarkdown(history);
          const outFile = flagStr(flags, 'out');
          if (outFile) {
            writeFileSync(outFile, text);
            out(`exported ${history.totalTasks} task(s) to ${outFile}`);
          } else {
            out(text);
          }
          return 0;
        }
        case 'pause': case 'resume': case 'cancel': {
          const id = positional[1];
          if (!id) throw new Error(`${cmd} requires a task id`);
          const task = cmd === 'pause' ? engine.pause(id) : cmd === 'resume' ? engine.resume(id) : engine.cancel(id);
          if (!task) throw new Error(`task ${id} not found`);
          if (json) printJson(out, task); else out(`${cmd}: ${task.id} -> ${task.status}`);
          return 0;
        }
        case 'complete': {
          const id = positional[1];
          if (!id) throw new Error('complete requires a task id');
          const task = engine.complete(id, flagStr(flags, 'output'));
          if (!task) throw new Error(`task ${id} not found`);
          if (json) printJson(out, task); else out(`completed ${task.id}`);
          return 0;
        }
        case 'fail': {
          const id = positional[1];
          if (!id) throw new Error('fail requires a task id');
          const error = flagStr(flags, 'error');
          if (!error) throw new Error('--error is required');
          const task = engine.fail(id, error);
          if (!task) throw new Error(`task ${id} not found`);
          if (json) printJson(out, task); else out(`failed ${task.id}: ${error}`);
          return 0;
        }
        case 'dequeue': {
          const result = engine.dequeue();
          if (!result) { out('(no queued tasks)'); return 0; }
          if (json) printJson(out, result);
          else out(`Dequeued ${result.task.id}: ${result.task.title} (run ${result.run.id})`);
          return 0;
        }
        case 'recover': {
          const r = engine.recover();
          if (json) printJson(out, r); else out(`recovered ${r.recovered} task(s): ${r.taskIds.join(', ') || '(none)'}`);
          return 0;
        }
        default:
          out(`Unknown command: ${cmd}\n\n${USAGE}`);
          return 2;
      }
    } finally {
      db.close();
    }
  } catch (err) {
    console.error(`error: ${err instanceof Error ? err.message : String(err)}`);
    return 1;
  }
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain) process.exit(run(process.argv.slice(2)));
