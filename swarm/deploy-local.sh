#!/usr/bin/env bash
# Déploie la stack Swarm sur ce PC, uniquement si le CI du commit est vert.
# Usage : bash swarm/deploy-local.sh [branche]   (main par défaut)
# Prérequis : Git Bash, Docker Desktop, Python 3 (lecture de la réponse GitHub).

set -euo pipefail

REPO="merryyy05/AutoScaleLab"
SERVICE="autoscalelab_app"
CPU_MAX=30   # même valeur que autoscaler.cpu-low : au-dessus, le service travaille

stop() { echo "ARRET : $1" >&2; exit 1; }

# Affiche l'état du dernier CI lancé pour CE commit :
# success, failure, cancelled, in_progress, queued... ou "absent".
ci_state() {
  local answer
  answer=$(curl -fsS -m 15 \
    "https://api.github.com/repos/$REPO/actions/workflows/ci.yml/runs?head_sha=$1") || return 1
  printf '%s' "$answer" | python -c '
import json, sys
runs = [r for r in json.load(sys.stdin)["workflow_runs"] if r["head_sha"] == sys.argv[1]]
last = max(runs, key=lambda r: r["run_number"], default=None)
print("absent" if last is None else last["conclusion"] or last["status"])
' "$1" | tr -d '\r'
}

check_git() {
  local branch="$1"
  [ "$(git branch --show-current)" = "$branch" ] \
    || stop "placez-vous d'abord sur la branche $branch (git switch $branch)."
  [ -z "$(git status --porcelain --untracked-files=no)" ] \
    || stop "des fichiers modifiés ne sont pas dans un commit."
  git fetch -q origin main "$branch" || stop "impossible de joindre GitHub."
  git merge --ff-only "origin/$branch" || stop "la branche locale et GitHub ont divergé."
  [ "$(git rev-parse HEAD)" = "$(git rev-parse "origin/$branch")" ] \
    || stop "des commits locaux ne sont pas poussés : le CI ne les a pas testés."
  # Pour une Pull Request, GitHub teste la fusion « branche + main ». Elle est
  # identique au commit déployé seulement si la branche contient déjà main.
  git merge-base --is-ancestor origin/main HEAD \
    || stop "la branche ne contient pas le dernier main : le CI a testé un code différent."
}

check_ci() {
  local state
  state=$(ci_state "$1") \
    || stop "état du CI illisible (Internet, limite de 60 requêtes par heure, ou Python absent)."
  case "$state" in
    success) echo "CI vert." ;;
    absent)  stop "aucun CI trouvé pour ce commit." ;;
    queued|in_progress|waiting|pending|requested) stop "CI en cours ($state) : réessayez ensuite." ;;
    *)       stop "le CI de ce commit n'a pas réussi ($state)." ;;
  esac
}

k6_is_running() {
  local list
  if command -v tasklist > /dev/null; then
    list=$(tasklist //FI "IMAGENAME eq k6.exe" 2> /dev/null || true)
    [[ "$list" == *k6.exe* ]]
  else
    pgrep -x k6 > /dev/null
  fi
}

# Le fichier YAML contient replicas: 1 : déployer sous charge couperait des réplicas.
check_no_load() {
  local replicas id cpu
  if k6_is_running; then stop "k6 est en marche : attendez la fin du test de charge."; fi
  if ! docker service inspect "$SERVICE" > /dev/null 2>&1; then
    echo "Service absent : premier déploiement."
    return 0
  fi
  replicas=$(docker service inspect "$SERVICE" --format '{{.Spec.Mode.Replicated.Replicas}}')
  [ "$replicas" -le 1 ] || stop "$replicas réplicas demandés : attendez le retour à 1."
  id=$(docker ps -q --filter "label=com.docker.swarm.service.name=$SERVICE")
  if [ -n "$id" ]; then
    cpu=$(docker stats --no-stream --format '{{.CPUPerc}}' "$id") || stop "CPU du réplica illisible."
    cpu="${cpu%%.*}"
    [ "${cpu%\%}" -le "$CPU_MAX" ] || stop "CPU à ${cpu%\%} % : le service est en charge."
  fi
  echo "Aucune charge détectée."
}

main() {
  local branch="${1:-main}" sha
  cd "$(dirname "${BASH_SOURCE[0]}")/.."

  echo "1/5 Vérification de Git"
  check_git "$branch"
  sha=$(git rev-parse HEAD)

  echo "2/5 Vérification du CI pour ${sha:0:7}"
  check_ci "$sha"

  echo "3/5 Vérification de Docker et de la charge"
  docker info > /dev/null 2>&1 || stop "Docker Desktop ne répond pas."
  bash swarm/init-swarm.sh || stop "Swarm n'a pas pu être initialisé."
  echo
  check_no_load

  echo "4/5 Déploiement"
  bash swarm/deploy-stack.sh || stop "docker stack deploy a échoué."
  echo

  echo "5/5 Vérification du service"
  bash swarm/verify-stack.sh \
    || stop "déploiement en échec. Pour revenir en arrière : docker service rollback $SERVICE"

  echo "Commit ${sha:0:7} déployé : http://localhost:8080"
}

# Tout est dans main() : git peut mettre ce fichier à jour pendant l'exécution.
main "$@"; exit
