import { useState } from 'react';
import type { Decision } from '../api';
import { ACTION_LABEL, formatPercent, formatTime } from '../format';

interface Props {
  decisions: Decision[] | null;
  error: string | null;
}

/** Historique des décisions (mémoire de l'AutoScaler : 200 dernières). */
export function DecisionsTable({ decisions, error }: Props) {
  const [onlyChanges, setOnlyChanges] = useState(false);
  const rows = (decisions ?? []).filter((d) => !onlyChanges || d.action !== 'NO_ACTION' || d.error);
  const counts = (decisions ?? []).reduce(
    (acc, d) => ({ ...acc, [d.action]: (acc[d.action] ?? 0) + 1 }),
    {} as Record<string, number>,
  );

  return (
    <div className="card">
      <div className="card-head">
        <div>
          <h3>Historique des décisions</h3>
          <p className="muted small">
            Depuis le démarrage de l’AutoScaler · {counts.SCALE_UP ?? 0} SCALE UP ·{' '}
            {counts.SCALE_DOWN ?? 0} SCALE DOWN · {counts.NO_ACTION ?? 0} NO ACTION
          </p>
        </div>
        <label className="toggle">
          <input type="checkbox" checked={onlyChanges} onChange={(e) => setOnlyChanges(e.target.checked)} />
          Scaling et erreurs uniquement
        </label>
      </div>

      {error && <p className="tile-error">Historique indisponible : {error}</p>}

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Heure</th>
              <th>Décision</th>
              <th className="num">CPU</th>
              <th className="num">Réplicas</th>
              <th>Raison</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((d) => (
              <tr key={d.timestamp} className={d.action !== 'NO_ACTION' ? 'row-change' : ''}>
                <td className="mono">{formatTime(d.timestamp)}</td>
                <td>
                  <span className={`decision-badge small action-${d.error ? 'error' : d.action.toLowerCase()}`}>
                    {d.error ? '⚠ ' : ''}{ACTION_LABEL[d.action]}
                  </span>
                </td>
                <td className="num">{formatPercent(d.cpu)}</td>
                <td className="num">{d.replicasBefore ?? '—'} → {d.replicasAfter ?? '—'}</td>
                <td className="reason">{d.reason}</td>
              </tr>
            ))}
            {!rows.length && (
              <tr><td colSpan={5} className="muted empty-row">
                {decisions == null ? 'Chargement…' : 'Aucune décision à afficher.'}
              </td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
