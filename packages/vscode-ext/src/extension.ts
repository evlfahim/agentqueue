import { smokeTest } from '@agentqueue/core';

export function activate(): void {
  const r = smokeTest();
  console.log('AgentQueue extension activated:', r.message);
}

export function deactivate(): void {}
