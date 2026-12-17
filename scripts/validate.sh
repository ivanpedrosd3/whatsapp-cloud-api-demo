#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
docker info >/dev/null
project="portfolio-wa-g2-$(date +%Y%m%d%H%M%S)-$$"
cleanup(){
  # This name is unique to this invocation; do not affect the normal demo or other projects.
  docker compose -p "$project" -f compose.validation.yaml down --volumes --remove-orphans >/dev/null 2>&1 || true
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
docker compose -p "$project" -f compose.validation.yaml up --build --abort-on-container-exit --exit-code-from validation
