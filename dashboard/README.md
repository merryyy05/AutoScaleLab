# AutoScaleLab - Dashboard web

Dashboard React + TypeScript + Vite (thème sombre, responsive) qui montre le
fonctionnement d'AutoScaleLab en temps réel pendant la présentation.

http://localhost:5173

## Ce qu'il affiche

| Zone | Source | Actualisation |
|---|---|---|
| État de l'AutoScaler, de Prometheus et de l'exporteur | `GET /api/dashboard/overview` | 5 s |
| CPU moyen actuel, CPU de chaque réplica, position par rapport aux seuils | Prometheus, via l'AutoScaler | 5 s |
| Réplicas actifs / maximum autorisé, réplicas demandés au dernier cycle | Prometheus (exporteur) + AutoScaler | 5 s |
| Seuils SCALE UP / SCALE DOWN, limites, cooldown restant | Configuration de l'AutoScaler | 5 s |
| Graphique CPU avec les seuils (15 min, 1 h, 6 h, 24 h) | `GET /api/dashboard/history` | 5 s |
| Graphique des réplicas dans le temps | `GET /api/dashboard/history` | 5 s |
| Historique des décisions SCALE UP / SCALE DOWN / NO ACTION | `GET /api/scaling/history` | 5 s |
| Résultats de la démonstration k6 du 6 novembre 2026 | `src/data/demo.ts` | **Enregistrés**, pas en temps réel |

Les résultats k6 sont dans une section séparée, marquée « Résultats
enregistrés · pas en temps réel ». Toutes les autres valeurs viennent des API
réelles. Les graphiques ne relient pas les périodes sans mesure (exporteur
arrêté, PC en veille).

Ouvrir directement une période : http://localhost:5173/?range=6h

## Prérequis

- Node.js 20.19 ou plus (testé avec Node 22) et npm
- La chaîne AutoScaleLab démarrée (voir le `README.md` principal) :
  stack Swarm, exporteur (8000), Prometheus (9090), **AutoScaler (8085)**

## Lancement

Depuis la racine du projet, dans PowerShell :

```powershell
cd dashboard
npm install        # la première fois seulement
npm run dev
```

Puis ouvrir http://localhost:5173.

Si l'AutoScaler tourne ailleurs que sur `localhost:8085` :

```powershell
$env:AUTOSCALER_URL = "http://autre-machine:8085"; npm run dev
```

Version optimisée (build de production servi par Vite, même proxy) :

```powershell
npm run build
npm run preview
```

## Sécurité

```
Navigateur ──/api/...──► Vite :5173 ──proxy──► AutoScaler :8085 ──PromQL fixe──► Prometheus :9090
                                                      (aucun accès Docker depuis le dashboard)
```

- Le navigateur n'appelle **que** `/api/...` sur le port 5173. Vite relaie vers
  l'AutoScaler. Prometheus et Docker ne sont jamais exposés au navigateur.
- Les routes du dashboard sont **en lecture seule** (GET). Elles ne déclenchent
  aucun scaling et n'exécutent aucune commande Docker.
- Les requêtes PromQL sont **fixes**, écrites côté Spring Boot. Le navigateur
  ne choisit que la période, dans une liste fermée (`15m`, `1h`, `6h`, `24h`).
  Toute autre valeur est refusée (400).
- CORS : seule l'origine `http://localhost:5173` peut lire l'API, et
  uniquement en GET. Un `POST /api/scaling/check` envoyé par une page web est
  refusé (403). Les origines se règlent avec `dashboard.allowed-origins`.

## États indisponibles

| Situation | Affichage |
|---|---|
| AutoScaler arrêté | Bandeau rouge « API AutoScaler injoignable », badge « Déconnecté », valeurs en direct remplacées par « — » |
| Prometheus arrêté | Carte Prometheus « Hors service », exporteur « Inconnu », CPU et réplicas « — » |
| Exporteur arrêté | Carte exporteur « Hors service », « Aucune métrique CPU (exporteur arrêté ?) » |
| Aucune mesure sur la période | « Aucune mesure … sur cette période » dans le graphique |

Le dashboard réessaie toutes les 5 s et repasse « En direct » dès que l'API répond.

## Tests

```powershell
npm test           # tests unitaires (Vitest) : seuils, formatage, trous dans les séries
npm run build      # vérification TypeScript + build de production
```

Les routes Spring Boot du dashboard sont testées dans `autoscaler/`
(`DashboardServiceTest`, `PrometheusReaderTest`, `DashboardApiTests`, `ScalingHistoryTest`).

## Structure

| Fichier | Rôle |
|---|---|
| `src/api.ts` | Types et appels à l'API (délai maximum de 8 s) |
| `src/usePolling.ts` | Rafraîchissement toutes les 5 s, sans appels qui se chevauchent |
| `src/App.tsx` | Mise en page du dashboard |
| `src/components/` | Cartes d'état, tuiles en direct, graphique SVG, tableau des décisions, résultats k6 |
| `src/data/demo.ts` | Résultats enregistrés de la démonstration |
| `vite.config.ts` | Port 5173 et proxy `/api` vers l'AutoScaler |
