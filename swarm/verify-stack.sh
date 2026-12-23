#!/usr/bin/env bash
# Vérifie que Nginx tourne dans Swarm et répond (code 200 + page de Nginx).
# Avec --self-healing : arrête le réplica et vérifie que Swarm le recrée.

set -euo pipefail

SERVICE="autoscalelab_app"
# 127.0.0.1 et non localhost : avant Docker 29.8, Swarm bloque les requêtes IPv6 (::1)
URL="${APP_URL:-http://127.0.0.1:8080}"
FILTER="label=com.docker.swarm.service.name=$SERVICE"

# Attend 1/1, aucune mise à jour en cours et une réponse correcte de Nginx.
# $1 (facultatif) : identifiant de l'ancien conteneur, à ne pas accepter.
wait_ready() {
  local old="${1:-}" replicas update answer code problem=""
  for _ in $(seq 1 30); do
    sleep 2
    replicas=$(docker service ls --filter "name=$SERVICE" --format '{{.Replicas}}')
    update=$(docker service inspect "$SERVICE" \
      --format '{{if .UpdateStatus}}{{.UpdateStatus.State}}{{end}}')
    ID=$(docker ps -q --no-trunc --filter "$FILTER")
    # Dernière ligne = code HTTP (000 si aucune réponse), le reste = la page
    answer=$(curl -s -m 3 -w '\n%{http_code}' "$URL" || true)
    code="${answer##*$'\n'}"

    case "$update" in
      updating|paused|rollback_started|rollback_paused)
        problem="mise à jour Swarm non terminée ($update)"; continue ;;
    esac
    if [ "$replicas" != "1/1" ]; then
      problem="réplicas à $replicas au lieu de 1/1"
    elif [ -z "$ID" ] || [ "$ID" = "$old" ] || [[ "$ID" == *$'\n'* ]]; then
      problem="le nouveau conteneur n'est pas encore seul en marche"
    elif [ "$code" != "200" ]; then
      problem="$URL répond avec le code HTTP $code au lieu de 200"
    elif [[ "$answer" != *"Welcome to nginx"* ]]; then
      problem="$URL répond 200, mais ce n'est pas la page de Nginx (port utilisé par une autre application ?)"
    else
      echo "OK : service 1/1, HTTP 200, page Nginx, conteneur ${ID:0:12}"
      return 0
    fi
  done
  echo "ECHEC après 30 essais : $problem" >&2
  docker service ps "$SERVICE" --no-trunc >&2
  return 1
}

if ! docker service inspect "$SERVICE" > /dev/null 2>&1; then
  echo "ECHEC : service $SERVICE introuvable (Docker arrêté ou stack non déployée)." >&2
  exit 1
fi

wait_ready

if [ "${1:-}" = "--self-healing" ]; then
  OLD_ID="$ID"
  echo "Arrêt du réplica ${OLD_ID:0:12}..."
  docker stop "$OLD_ID" > /dev/null
  wait_ready "$OLD_ID"
  echo "Self-healing OK : ${OLD_ID:0:12} remplacé par ${ID:0:12}"
fi
