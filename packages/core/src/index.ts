export const CORE_VERSION = '0.1.0';

export interface SmokeResult {
  ok: boolean;
  message: string;
}

export function smokeTest(): SmokeResult {
  return { ok: true, message: '@agentqueue/core smoke test passed' };
}
