// Résultats ENREGISTRÉS de la démonstration réelle du 6 novembre 2026
// (logs de l'AutoScaler + résumé k6). Ce ne sont PAS des données en temps réel :
// le dashboard les affiche dans une section séparée, clairement étiquetée.
// Source : README.md, section 7.

export const demo = {
  date: '6 novembre 2026',
  command: 'k6 run load-testing/ramp-test.js',
  profile: '0 → 50 → 200 VUs, plateau de 5 min, 7 min 30 s au total',
  config: 'Mode réel (profil swarm), 3 réplicas max, seuils 75 % / 30 %, cooldown 60 s',
  k6: {
    requests: 2_312_142,
    requestsPerSecond: 5_138,
    failures: 22,
    failureRate: '0,00 %',
    avgMs: 30.9,
    p95Ms: 82.6,
    maxVus: 200,
  },
  baseline: {
    label: 'Même charge avec 1 seul réplica (test précédent)',
    requestsPerSecond: 1_620,
    avgMs: 98,
  },
  timeline: [
    { time: '22:45:13', event: 'Début de la charge k6', replicas: '1', kind: 'info' },
    { time: '22:45:35', event: 'SCALE UP · CPU 100,7 %', replicas: '1 → 2', kind: 'up' },
    { time: '22:46:37', event: 'SCALE UP · CPU 101,2 %', replicas: '2 → 3', kind: 'up' },
    { time: '22:46:52', event: 'Limite max atteinte (CPU 68–106 %)', replicas: '3', kind: 'info' },
    { time: '22:52:50', event: 'Fin de la charge k6', replicas: '3', kind: 'info' },
    { time: '22:53:04', event: 'SCALE DOWN · CPU 0 %', replicas: '3 → 2', kind: 'down' },
    { time: '22:54:05', event: 'SCALE DOWN · CPU 0 %', replicas: '2 → 1', kind: 'down' },
    { time: '22:54:21', event: 'Limite min atteinte', replicas: '1', kind: 'info' },
  ],
} as const;
