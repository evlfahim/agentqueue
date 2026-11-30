import { smokeTest } from '@agentqueue/core';

export function App() {
  const r = smokeTest();
  return (
    <main style={{ fontFamily: 'system-ui', padding: 24 }}>
      <h1>AgentQueue</h1>
      <p>{r.message}</p>
    </main>
  );
}
