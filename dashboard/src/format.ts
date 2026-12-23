import type { Action } from './api';

const pct = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const int = new Intl.NumberFormat('fr-FR');

export function formatPercent(value: number | null | undefined): string {
  return value == null || !Number.isFinite(value) ? '—' : `${pct.format(value)} %`;
}

export function formatInt(value: number | null | undefined): string {
  return value == null ? '—' : int.format(value);
}

export function formatTime(date: Date | string | number): string {
  return new Date(date).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function formatDateTime(date: Date | string | number): string {
  return new Date(date).toLocaleString('fr-FR', {
    day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
}

/** « il y a 4 s », « il y a 2 min », « il y a 3 h ». */
export function formatAgo(fromMs: number, nowMs: number): string {
  const s = Math.max(0, Math.round((nowMs - fromMs) / 1000));
  if (s < 60) return `il y a ${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `il y a ${m} min`;
  return `il y a ${Math.floor(m / 60)} h`;
}

export const ACTION_LABEL: Record<Action, string> = {
  SCALE_UP: 'SCALE UP',
  SCALE_DOWN: 'SCALE DOWN',
  NO_ACTION: 'NO ACTION',
};

export type CpuZone = 'high' | 'normal' | 'low' | 'unknown';

/** Position du CPU par rapport aux seuils (strictement > / <, comme l'AutoScaler). */
export function cpuZone(cpu: number | null | undefined, low: number, high: number): CpuZone {
  if (cpu == null || !Number.isFinite(cpu)) return 'unknown';
  if (cpu > high) return 'high';
  if (cpu < low) return 'low';
  return 'normal';
}

/** Nom court d'un conteneur Swarm : « autoscalelab_app.2.k3j… » → « réplica 2 ». */
export function replicaLabel(container: string): string {
  const match = /\.(\d+)\./.exec(container);
  return match ? `Réplica ${match[1]}` : container;
}

/**
 * Découpe une série en segments continus : un trou plus grand que
 * `maxGapSeconds` (exporteur arrêté, PC en veille) n'est pas relié par une ligne.
 */
export function splitOnGaps<T extends { time: number }>(points: T[], maxGapSeconds: number): T[][] {
  const segments: T[][] = [];
  let current: T[] = [];
  for (const p of points) {
    const prev = current[current.length - 1];
    if (prev && p.time - prev.time > maxGapSeconds) {
      segments.push(current);
      current = [];
    }
    current.push(p);
  }
  if (current.length) segments.push(current);
  return segments;
}

/** Graduations « rondes » entre 0 et max. */
export function niceTicks(max: number, count = 4): number[] {
  if (!(max > 0)) return [0];
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const ticks: number[] = [];
  for (let v = 0; v <= max + 1e-9; v += step) ticks.push(Math.round(v * 1000) / 1000);
  return ticks;
}
