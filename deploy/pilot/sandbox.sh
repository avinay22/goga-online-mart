#!/bin/bash
# Use a clean, dedicated Ubuntu sandbox VM. No access to the real pilot database.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
config=/etc/nijomart-sandbox/host.env
[[ $EUID == 0 && $(stat -c '%u:%a' "$config") == 0:600 ]] || { echo "Expected root-only sandbox configuration"; exit 1; }
export PILOT_RELEASE="sandbox-$(git rev-parse --verify HEAD)"
dc(){ docker compose -p nijomart-sandbox --env-file "$config" -f compose.pilot.yml -f compose.sandbox.yml "$@"; }
case "${1:-}" in
  stop) dc stop; exit ;;
  check|start) ;;
  *) echo "Usage: sandbox.sh check|start|stop"; exit 1 ;;
esac
[[ -z $(git status --porcelain) ]] || { echo "Expected a clean checkout"; exit 1; }
dc build backend web
dc config --format json | docker run --rm -i --network none \
  -v "$PWD/deploy/pilot/guard.mjs:/guard.mjs:ro" "nijomart-pilot-api:$PILOT_RELEASE" node /guard.mjs --sandbox
dc run --rm --no-deps edge caddy validate --config /etc/caddy/Caddyfile
if [[ $1 == start ]]; then
  trap 'dc stop edge || true' ERR
  dc up --no-build -d --wait --wait-timeout 300
fi
