import type { QueueEngine } from '../queue/engine.js';
import type { Task } from '../storage/types.js';
import type { AgentAdapter, AgentTaskRequest } from './types.js';

/** Split a command line into argv, honoring single/double quotes. */
export function parseCommandLine(line: string): string[] {
  const args: string[] = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line)) !== null) {
    args.push(m[1] ?? m[2] ?? m[3]);
  }
  return args;
}

/**
 * Adapter for any agent CLI invoked from a shell. It parses the command line,
 * derives a task title from it, and enqueues the task via the queue engine.
 */
export class CliAgentAdapter implements AgentAdapter {
  readonly name = 'cli-agent';

  constructor(private engine: QueueEngine) {}

  enqueue(request: AgentTaskRequest): Task {
    if (!request.title?.trim()) throw new Error('title is required');
    const description = request.command
      ? `command: ${request.command}${request.description ? `\n${request.description}` : ''}`
      : request.description;
    return this.engine.enqueue({
      title: request.title.trim(),
      description,
      priority: request.priority,
      riskLevel: request.riskLevel,
      budgetUsd: request.budgetUsd,
    });
  }

  /** Enqueue a task directly from a raw command line, e.g. `my-agent "fix the bug"`. */
  enqueueFromCommand(commandLine: string, opts?: { title?: string; description?: string; priority?: number; riskLevel?: 'low' | 'medium' | 'high'; budgetUsd?: number | null }): Task {
    if (!commandLine?.trim()) throw new Error('command line is required');
    const argv = parseCommandLine(commandLine);
    const command = argv[0] ?? commandLine;
    const args = argv.slice(1);
    const title = opts?.title ?? (args.length ? args.join(' ') : command);
    return this.enqueue({
      title,
      description: opts?.description,
      priority: opts?.priority,
      riskLevel: opts?.riskLevel,
      budgetUsd: opts?.budgetUsd,
      command: commandLine.trim(),
    });
  }
}
