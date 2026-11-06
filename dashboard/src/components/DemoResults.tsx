import { demo } from '../data/demo';
import { formatInt } from '../format';

const num = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });

/** Résultats enregistrés de la démonstration k6 (section distincte, pas en temps réel). */
export function DemoResults() {
  const speedup = demo.k6.requestsPerSecond / demo.baseline.requestsPerSecond;

  return (
    <section className="section" aria-labelledby="demo-title">
      <div className="section-head">
        <div>
          <h2 id="demo-title">Démonstration k6 du {demo.date}</h2>
          <p className="muted">{demo.config}</p>
        </div>
        <span className="recorded-badge">Résultats enregistrés · pas en temps réel</span>
      </div>

      <div className="grid grid-4">
        <div className="card tile">
          <div className="tile-title">Requêtes</div>
          <div className="hero">{formatInt(demo.k6.requests)}</div>
          <p className="muted small">≈ {formatInt(demo.k6.requestsPerSecond)} req/s · jusqu’à {demo.k6.maxVus} VUs</p>
        </div>
        <div className="card tile">
          <div className="tile-title">Échecs HTTP</div>
          <div className="hero zone-normal">{demo.k6.failureRate}</div>
          <p className="muted small">{demo.k6.failures} sur {formatInt(demo.k6.requests)} · seuil &lt; 5 % ✓</p>
        </div>
        <div className="card tile">
          <div className="tile-title">Temps de réponse</div>
          <div className="hero">{num.format(demo.k6.avgMs)}<span className="hero-unit"> ms</span></div>
          <p className="muted small">moyenne · p95 {num.format(demo.k6.p95Ms)} ms</p>
        </div>
        <div className="card tile">
          <div className="tile-title">Gain du scaling</div>
          <div className="hero">×{num.format(speedup)}</div>
          <p className="muted small">
            débit avec 3 réplicas vs {formatInt(demo.baseline.requestsPerSecond)} req/s
            et {demo.baseline.avgMs} ms avec 1 réplica
          </p>
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <div>
            <h3>Chronologie réelle</h3>
            <p className="muted small">{demo.command} · {demo.profile}</p>
          </div>
        </div>
        <ol className="timeline">
          {demo.timeline.map((step) => (
            <li key={step.time} className={`tl-${step.kind}`}>
              <span className="mono">{step.time}</span>
              <span className="tl-dot" aria-hidden="true" />
              <span className="tl-event">{step.event}</span>
              <span className="tl-replicas">{step.replicas} réplica{step.replicas === '1' ? '' : 's'}</span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
