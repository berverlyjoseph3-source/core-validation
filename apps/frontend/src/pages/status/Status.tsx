import React, { useEffect, useState } from 'react';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';

interface HealthResponse {
  status: string;
  timestamp: string;
  uptimeSeconds: number;
  environment: string;
  services: { database: string };
}

type CheckState =
  | { kind: 'loading' }
  | { kind: 'ok'; data: HealthResponse }
  | { kind: 'failed'; message: string };

// Proves the browser can reach the API. Open /status after starting both apps.
const StatusPage: React.FC = () => {
  const [state, setState] = useState<CheckState>({ kind: 'loading' });

  useEffect(() => {
    let cancelled = false;

    fetch(`${API_URL}/health`)
      .then((res) => {
        if (!res.ok) throw new Error(`API answered with HTTP ${res.status}`);
        return res.json() as Promise<HealthResponse>;
      })
      .then((data) => !cancelled && setState({ kind: 'ok', data }))
      .catch((err: Error) => !cancelled && setState({ kind: 'failed', message: err.message }));

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <main className="min-h-screen bg-secondary-50 dark:bg-secondary-900 p-8 text-secondary-900 dark:text-white">
      <h1 className="text-2xl font-bold mb-4">UPCATERS status</h1>
      <p className="mb-4 text-secondary-600 dark:text-secondary-400">API: {API_URL}</p>

      {state.kind === 'loading' && <p>Checking the API...</p>}

      {state.kind === 'failed' && (
        <p role="alert" className="text-red-600">
          Could not reach the API: {state.message}
        </p>
      )}

      {state.kind === 'ok' && (
        <dl className="space-y-1">
          <div><dt className="inline font-semibold">Status: </dt><dd className="inline">{state.data.status}</dd></div>
          <div><dt className="inline font-semibold">Database: </dt><dd className="inline">{state.data.services.database}</dd></div>
          <div><dt className="inline font-semibold">Environment: </dt><dd className="inline">{state.data.environment}</dd></div>
          <div><dt className="inline font-semibold">Uptime: </dt><dd className="inline">{state.data.uptimeSeconds}s</dd></div>
        </dl>
      )}
    </main>
  );
};

export default StatusPage;
