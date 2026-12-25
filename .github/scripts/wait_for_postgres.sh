#!/usr/bin/env bash
# Wartet, bis der PostgreSQL-Container $1 bereit ist (höchstens $2 Sekunden, Standard 30).
set -euo pipefail
container=$1
seconds=${2:-30}
for _ in $(seq 1 "$seconds"); do
  if docker exec "$container" pg_isready -U postgres -q; then exit 0; fi
  sleep 1
done
echo "::error title=PostgreSQL::Container $container nach $seconds s nicht bereit"
docker logs --tail 20 "$container"
exit 1
