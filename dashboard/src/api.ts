// Client de l'API AutoScaler (lecture seule).
// Le navigateur n'appelle que /api/... : Vite relaie vers Spring Boot (8085).

export type Action = 'SCALE_UP' | 'SCALE_DOWN' | 'NO_ACTION';
export type Health = 'UP' | 'DOWN' | 'UNKNOWN';

export interface Decision {
  timestamp: string;
  action: Action;
  cpu: number | null;
  replicasBefore: number | null;
  replicasAfter: number | null;
  reason: string;
  error: boolean;
}

export interface Overview {
  generatedAt: string;
  autoscaler: {
    status: Health;
    mode: 'DOCKER' | 'SIMULATION';
    service: string;
    cpuHigh: number;
    cpuLow: number;
    minReplicas: number;
    maxReplicas: number;
    cooldownSeconds: number;
    checkIntervalSeconds: number;
    schedulerEnabled: boolean;
    lastScaleTime: string | null;
    cooldownRemainingSeconds: number;
    lastDecision: Decision | null;
  };
  prometheus: { status: Health; error?: string };
  exporter: { status: Health; error?: string };
  cpu: {
    value: number | null;
    error?: string;
    containers: { container: string; cpu: number }[];
  };
  replicas: {
    desired: number | null;
    running: number | null;
    runningError?: string;
    min: number;
    max: number;
  };
}

export interface Point {
  time: number; // secondes Unix
  value: number;
}

export type RangeCode = '15m' | '1h' | '6h' | '24h';

export interface History {
  range: RangeCode;
  stepSeconds: number;
  start: string;
  end: string;
  cpu: Point[];
  replicas: Point[];
}

const TIMEOUT_MS = 8000;

async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  let response: Response;
  try {
    response = await fetch(path, { headers: { Accept: 'application/json' }, signal: combined });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new Error('API AutoScaler injoignable (port 8085)');
  }
  if (!response.ok) {
    let message = `Erreur HTTP ${response.status}`;
    try {
      const body = await response.json();
      if (body?.error) message = body.error;
    } catch {
      // le proxy Vite renvoie du texte quand Spring Boot est arrêté
      if (response.status >= 500) message = 'API AutoScaler injoignable (port 8085)';
    }
    throw new Error(message);
  }
  return response.json() as Promise<T>;
}

export const api = {
  overview: (signal?: AbortSignal) => getJson<Overview>('/api/dashboard/overview', signal),
  history: (range: RangeCode, signal?: AbortSignal) =>
    getJson<History>(`/api/dashboard/history?range=${range}`, signal),
  decisions: (limit: number, signal?: AbortSignal) =>
    getJson<Decision[]>(`/api/scaling/history?limit=${limit}`, signal),
};
