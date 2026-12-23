import { useCallback, useState } from 'react';
import { api, type RangeCode } from './api';
import { usePolling, useNow } from './usePolling';
import { formatAgo, formatInt, formatPercent, formatTime } from './format';
import { StatusCard } from './components/StatusCard';
import { CpuTile, LastDecisionTile, ReplicasTile, RulesTile } from './components/LiveTiles';
import { TimeChart } from './components/TimeChart';
import { DecisionsTable } from './components/DecisionsTable';
import { DemoResults } from './components/DemoResults';

const REFRESH_MS = 5000;
const RANGES: { code: RangeCode; label: string }[] = [
  { code: '15m', label: '15 min' },
  { code: '1h', label: '1 h' },
  { code: '6h', label: '6 h' },
  { code: '24h', label: '24 h' },
];
/** Période de départ : ?range=6h dans l'URL (sinon 15 min). */
function initialRange(): RangeCode {
  const param = new URLSearchParams(window.location.search).get('range');
  return RANGES.some((r) => r.code === param) ? (param as RangeCode) : '15m';
}

const CPU_COLOR = 'var(--series-1)';
const REPLICAS_COLOR = 'var(--series-2)';

export default function App() {
  const [range, setRange] = useState<RangeCode>(initialRange);
  const now = useNow();

  const overview = usePolling(useCallback((s: AbortSignal) => api.overview(s), []), REFRESH_MS);
  const history = usePolling(useCallback((s: AbortSignal) => api.history(range, s), [range]), REFRESH_MS, [range]);
  const decisions = usePolling(useCallback((s: AbortSignal) => api.decisions(100, s), []), REFRESH_MS);

  const o = overview.data;
  // « En direct » seulement si la dernière réponse est récente et sans erreur.
  const live = !!o && !overview.error && overview.updatedAt != null && now - overview.updatedAt < 3 * REFRESH_MS;
  const apiDown = !!overview.error;

  const cfg = o?.autoscaler;
  const h = history.data;
  const start = h ? Date.parse(h.start) / 1000 : now / 1000 - 900;
  const end = h ? Date.parse(h.end) / 1000 : now / 1000;
  const gap = h ? Math.max(45, h.stepSeconds * 3) : 45;

  const cpuMaxSeen = Math.max(0, ...(h?.cpu.map((p) => p.value) ?? []));
  const cpuYMax = Math.max(100, Math.ceil(cpuMaxSeen / 25) * 25);
  const maxReplicas = cfg?.maxReplicas ?? 3;
  const replicasMaxSeen = Math.max(0, ...(h?.replicas.map((p) => p.value) ?? []));
  const replicasYMax = Math.max(maxReplicas, Math.ceil(replicasMaxSeen));

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <svg viewBox="0 0 32 32" width="30" height="30" aria-hidden="true">
            <rect width="32" height="32" rx="8" fill="var(--surface-2)" />
            <path d="M7 23 13 15l5 4 7-10" stroke="var(--series-1)" strokeWidth="3" fill="none"
              strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <div>
            <h1>AutoScaleLab</h1>
            <p className="muted small">Autoscaling Docker Swarm piloté par Prometheus</p>
          </div>
        </div>
        <div className="topbar-right">
          {cfg && (
            <span className={`mode-badge mode-${cfg.mode.toLowerCase()}`}>
              {cfg.mode === 'DOCKER' ? 'Mode réel · Docker Swarm' : 'Mode simulation'}
            </span>
          )}
          <span className={`live-badge ${live ? 'is-live' : 'is-stale'}`} role="status">
            <span className="live-dot" aria-hidden="true" />
            {live
              ? `En direct · ${formatAgo(overview.updatedAt!, now)}`
              : overview.loading && !o ? 'Connexion…' : 'Déconnecté'}
          </span>
        </div>
      </header>

      {apiDown && (
        <div className="banner" role="alert">
          <strong>API AutoScaler injoignable.</strong> {overview.error}.{' '}
          {overview.updatedAt
            ? `Les valeurs en direct sont masquées ; dernière réponse reçue à ${formatTime(overview.updatedAt)}.`
            : 'Démarrez l’AutoScaler (port 8085) : voir dashboard/README.md.'}
          {' '}Nouvelle tentative toutes les 5 s.
        </div>
      )}

      <main>
        <section className="section" aria-labelledby="status-title">
          <div className="section-head">
            <h2 id="status-title">État des composants</h2>
            {o && <span className="muted small">Mesures du {formatTime(o.generatedAt)}</span>}
          </div>
          <div className="grid grid-3">
            <StatusCard name="AutoScaler" port="Spring Boot · port 8085"
              status={apiDown ? 'DOWN' : o ? 'UP' : 'UNKNOWN'}
              detail={apiDown ? overview.error! : o
                ? `${o.autoscaler.mode === 'DOCKER' ? 'Commandes Docker réelles' : 'Simulation, aucune commande Docker'} · cycle toutes les ${o.autoscaler.checkIntervalSeconds} s`
                : 'En attente de réponse…'} />
            <StatusCard name="Prometheus" port="port 9090 · scrape 15 s"
              status={live ? o!.prometheus.status : 'UNKNOWN'}
              detail={!live ? 'Inconnu tant que l’AutoScaler ne répond pas'
                : o!.prometheus.error ?? 'Requêtes PromQL réussies'} />
            <StatusCard name="Exporteur Docker" port="docker_exporter.py · port 8000"
              status={live ? o!.exporter.status : 'UNKNOWN'}
              detail={!live ? 'Inconnu tant que l’AutoScaler ne répond pas'
                : o!.exporter.error ?? `${formatInt(o!.replicas.running)} conteneur(s) mesuré(s)`} />
          </div>
        </section>

        <section className="section" aria-labelledby="live-title">
          <div className="section-head">
            <h2 id="live-title">En direct</h2>
            <span className="muted small">Actualisation automatique toutes les 5 s</span>
          </div>
          <div className="grid grid-4">
            <CpuTile o={o} live={live} />
            <ReplicasTile o={o} live={live} />
            <RulesTile o={o} live={live} />
            <LastDecisionTile o={o} live={live} now={now} />
          </div>
        </section>

        <section className="section" aria-labelledby="history-title">
          <div className="section-head">
            <div>
              <h2 id="history-title">Historique Prometheus</h2>
              <p className="muted small">
                Les lignes sont interrompues quand aucune mesure n’existe (exporteur arrêté, PC en veille).
              </p>
            </div>
            <div className="segmented" role="group" aria-label="Période">
              {RANGES.map((r) => (
                <button key={r.code} type="button" aria-pressed={range === r.code}
                  className={range === r.code ? 'active' : ''} onClick={() => setRange(r.code)}>
                  {r.label}
                </button>
              ))}
            </div>
          </div>

          {history.error && (
            <p className="tile-error">Historique indisponible : {history.error}</p>
          )}

          <div className="grid grid-2">
            <div className="card">
              <div className="card-head">
                <div>
                  <h3>CPU moyen des réplicas</h3>
                  <p className="muted small">avg(docker_container_cpu_percent) · {h ? `pas de ${h.stepSeconds} s` : '—'}</p>
                </div>
                <div className="legend-value">
                  <i style={{ background: CPU_COLOR }} />
                  {live ? formatPercent(o?.cpu.value) : '—'}
                </div>
              </div>
              <TimeChart
                points={h?.cpu ?? []} start={start} end={end} yMax={cpuYMax}
                color={CPU_COLOR} area maxGapSeconds={gap}
                thresholds={cfg ? [
                  { value: cfg.cpuHigh, label: `SCALE UP > ${cfg.cpuHigh} %`, tone: 'up' },
                  { value: cfg.cpuLow, label: `SCALE DOWN < ${cfg.cpuLow} %`, tone: 'down' },
                ] : []}
                formatValue={(v) => `${Math.round(v)} %`}
                ariaLabel="Graphique du CPU moyen des réplicas avec les seuils de scaling"
                emptyMessage={history.loading && !h ? 'Chargement…' : 'Aucune mesure CPU sur cette période'}
              />
            </div>

            <div className="card">
              <div className="card-head">
                <div>
                  <h3>Réplicas actifs</h3>
                  <p className="muted small">autoscalelab_exporter_containers · max autorisé {maxReplicas}</p>
                </div>
                <div className="legend-value">
                  <i style={{ background: REPLICAS_COLOR }} />
                  {live ? formatInt(o?.replicas.running) : '—'}
                </div>
              </div>
              <TimeChart
                points={h?.replicas ?? []} start={start} end={end} yMax={replicasYMax}
                yTicks={Array.from({ length: replicasYMax + 1 }, (_, i) => i)}
                color={REPLICAS_COLOR} step maxGapSeconds={gap}
                formatValue={(v) => `${Math.round(v)}`}
                ariaLabel="Graphique du nombre de réplicas actifs dans le temps"
                emptyMessage={history.loading && !h ? 'Chargement…' : 'Aucune mesure de réplicas sur cette période'}
              />
            </div>
          </div>
        </section>

        <section className="section" aria-labelledby="decisions-title">
          <h2 id="decisions-title" className="visually-hidden">Décisions</h2>
          <DecisionsTable decisions={decisions.data} error={decisions.error} />
        </section>

        <DemoResults />
      </main>

      <footer className="footer muted small">
        AutoScaleLab · Dashboard en lecture seule : il ne déclenche aucun scaling et n’accède jamais à Docker.
      </footer>
    </div>
  );
}
