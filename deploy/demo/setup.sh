#!/bin/sh
# One-time setup of the SignalBox demo. Safe to run again: it skips whatever is already done.
set -e
cd "$(dirname "$0")"
[ -f .env ] || { echo "Copy .env.example to .env and fill it in first."; exit 1; }
mkdir -p media/movies media/tv signalbox radarr sonarr
# SignalBox runs as user 10001; Radarr, Sonarr and the setup step as 1000
chown -R 10001:10001 signalbox
chown -R 1000:1000 media radarr sonarr
docker compose up -d
echo "Waiting for SignalBox to start…"
for i in $(seq 1 60); do
  wget -q -O /dev/null http://127.0.0.1:1111/healthz 2>/dev/null && break
  sleep 2
done
# The one-time code SignalBox prints the first time it starts (empty once it's set up)
code=$(docker compose logs signalbox 2>/dev/null | grep -o 'setup code: *[0-9]\{4\} [0-9]\{4\}' | tail -1 | grep -o '[0-9]\{4\} [0-9]\{4\}' | tr -d ' ' || true)
SETUP_CODE="$code" docker compose --profile setup run --rm -e SETUP_CODE="$code" setup node setup.mjs
