import type { Overview } from '../api';
import { ACTION_LABEL, cpuZone, formatAgo, formatPercent, formatTime, replicaLabel } from '../format';

const ZONE_TEXT = {
  high: 'Au-dessus du seuil SCALE UP',
  normal: 'Dans la plage normale',
  low: 'Sous le seuil SCALE DOWN',
  unknown: 'Mesure indisponible',
} as const;

interface TileProps {
  o: Overview | null;
  live: boolean;
}

/** CPU moyen des réplicas, avec sa position par rapport aux seuils. */
export function CpuTile({ o, live }: TileProps) {
  const cfg = o?.autoscaler;
  const value = live ? o?.cpu.value ?? null : null;
  const low = cfg?.cpuLow ?? 30;
  const high = cfg?.cpuHigh ?? 75;
  const zone = cpuZone(value, low, high);
  const scale = Math.max(100, value ?? 0);
  const error = !live ? 'Connexion à l’AutoScaler perdue' : o?.cpu.error;

  return (
    <div className="card tile">
      <div className="tile-title">CPU moyen des réplicas</div>
      <div className={`hero zone-${zone}`}>{formatPercent(value)}</div>
      <div className={`zone-text zone-${zone}`}>
        <span aria-hidden="true">{zone === 'high' ? '▲' : zone === 'low' ? '▼' : zone === 'normal' ? '●' : '○'}</span>
        {ZONE_TEXT[zone]}
      </div>

      <div className="meter" aria-hidden="true">
        <div className="meter-fill" style={{ width: `${((value ?? 0) / scale) * 100}%` }} />
        <div className="meter-mark" style={{ left: `${(low / scale) * 100}%` }}><span>{low} %</span></div>
        <div className="meter-mark" style={{ left: `${(high / scale) * 100}%` }}><span>{high} %</span></div>
      </div>

      {error && <p className="tile-error">{error}</p>}

      {live && o && o.cpu.containers.length > 0 && (
        <ul className="replica-cpu">
          {[...o.cpu.containers]
            .sort((a, b) => a.container.localeCompare(b.container))
            .map((c) => (
              <li key={c.container} title={c.container}>
                <span>{replicaLabel(c.container)}</span>
                <span className="num">{formatPercent(c.cpu)}</span>
              </li>
            ))}
        </ul>
      )}
      <p className="muted small">100 % = 1 cœur, la limite de chaque réplica</p>
    </div>
  );
}

/** Réplicas mesurés par l'exporteur, comparés au maximum autorisé. */
export function ReplicasTile({ o, live }: TileProps) {
  const r = o?.replicas;
  const max = r?.max ?? 0;
  const running = live ? r?.running ?? null : null;
  const desired = live ? r?.desired ?? null : null;
  const error = !live ? 'Connexion à l’AutoScaler perdue' : r?.runningError;

  return (
    <div className="card tile">
      <div className="tile-title">Réplicas actifs</div>
      <div className="hero">
        {running ?? '—'}
        <span className="hero-unit"> / {max || '—'} max</span>
      </div>
      <div className="pips" role="img" aria-label={`${running ?? 'inconnu'} réplicas actifs sur ${max} au maximum`}>
        {Array.from({ length: max }, (_, i) => (
          <span key={i} className={`pip ${running != null && i < running ? 'on' : ''}`} />
        ))}
      </div>
      {error && <p className="tile-error">{error}</p>}
      <dl className="facts">
        <div><dt>Demandés au dernier cycle</dt><dd>{desired ?? '—'}</dd></div>
        <div><dt>Minimum</dt><dd>{r?.min ?? '—'}</dd></div>
        <div><dt>Service</dt><dd className="mono">{o?.autoscaler.service ?? '—'}</dd></div>
      </dl>
      <p className="muted small">Conteneurs mesurés par l’exporteur (Prometheus)</p>
    </div>
  );
}

/** Règles de scaling configurées dans l'AutoScaler (lecture seule). */
export function RulesTile({ o, live }: TileProps) {
  const a = o?.autoscaler;
  const remaining = live ? a?.cooldownRemainingSeconds ?? 0 : 0;
  return (
    <div className="card tile">
      <div className="tile-title">Règles de scaling</div>
      <div className="rule rule-up">
        <span className="rule-tag">▲ SCALE UP</span>
        <span>CPU &gt; <strong>{a ? `${a.cpuHigh} %` : '—'}</strong> → +1 réplica</span>
      </div>
      <div className="rule rule-down">
        <span className="rule-tag">▼ SCALE DOWN</span>
        <span>CPU &lt; <strong>{a ? `${a.cpuLow} %` : '—'}</strong> → −1 réplica</span>
      </div>
      <dl className="facts">
        <div><dt>Limites</dt><dd>{a ? `${a.minReplicas} à ${a.maxReplicas} réplicas` : '—'}</dd></div>
        <div><dt>Cooldown</dt><dd>{a ? `${a.cooldownSeconds} s` : '—'}
          {remaining > 0 && <span className="cooldown"> · encore {remaining} s</span>}</dd></div>
        <div><dt>Vérification</dt><dd>{a ? `toutes les ${a.checkIntervalSeconds} s` : '—'}
          {a && !a.schedulerEnabled && <span className="tile-error"> (boucle désactivée)</span>}</dd></div>
      </dl>
    </div>
  );
}

/** Dernière décision de l'AutoScaler. */
export function LastDecisionTile({ o, live, now }: TileProps & { now: number }) {
  const d = o?.autoscaler.lastDecision;
  return (
    <div className="card tile">
      <div className="tile-title">Dernière décision</div>
      {!d ? (
        <p className="muted">Aucun cycle depuis le démarrage de l’AutoScaler.</p>
      ) : (
        <>
          <div className={`decision-badge action-${d.error ? 'error' : d.action.toLowerCase()}`}>
            {d.error ? '⚠ ' : ''}{ACTION_LABEL[d.action]}
          </div>
          <p className="decision-reason">{d.reason}</p>
          <dl className="facts">
            <div><dt>Heure</dt><dd>{formatTime(d.timestamp)}
              {live && <span className="muted"> · {formatAgo(Date.parse(d.timestamp), now)}</span>}</dd></div>
            <div><dt>Réplicas</dt><dd>{d.replicasBefore ?? '—'} → {d.replicasAfter ?? '—'}</dd></div>
            <div><dt>Dernier scaling</dt><dd>{o?.autoscaler.lastScaleTime ? formatTime(o.autoscaler.lastScaleTime) : 'aucun'}</dd></div>
          </dl>
        </>
      )}
    </div>
  );
}
