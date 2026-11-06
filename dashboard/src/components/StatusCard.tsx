import type { Health } from '../api';

const LABEL: Record<Health, string> = { UP: 'Opérationnel', DOWN: 'Hors service', UNKNOWN: 'Inconnu' };
const ICON: Record<Health, string> = { UP: '✓', DOWN: '✕', UNKNOWN: '?' };

interface Props {
  name: string;
  port: string;
  status: Health;
  detail: string;
}

/** État d'un composant : icône + libellé + couleur (jamais la couleur seule). */
export function StatusCard({ name, port, status, detail }: Props) {
  return (
    <div className={`card status-card status-${status.toLowerCase()}`}>
      <div className="status-head">
        <span className="status-icon" aria-hidden="true">{ICON[status]}</span>
        <div>
          <div className="status-name">{name}</div>
          <div className="muted small">{port}</div>
        </div>
        <span className="status-label">{LABEL[status]}</span>
      </div>
      <p className="status-detail">{detail}</p>
    </div>
  );
}
