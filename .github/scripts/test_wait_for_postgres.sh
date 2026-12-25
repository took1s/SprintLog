#!/usr/bin/env bash
# Das postgres-Image startet beim ersten Mal zwei Server: einen temporären für die Einrichtung (nur Socket)
# und danach den richtigen. Ein langsames Init-Skript hält den temporären Server hier 5 s offen;
# wait_for_postgres.sh darf ihn nicht für bereit halten (Ursache der roten Backups Nr. 55, 58 und 60).
set -euo pipefail
cd "$(dirname "$0")"
name=wait-test-$$
init=$(mktemp -d)
trap 'docker rm -f "$name" > /dev/null 2>&1 || true; rm -rf "$init"' EXIT
echo 'sleep 5' > "$init/slow.sh"
chmod -R a+rX "$init"

docker pull -q postgres:17-alpine
docker run -d --name "$name" -e POSTGRES_PASSWORD=test -v "$init:/docker-entrypoint-initdb.d:ro" postgres:17-alpine > /dev/null
bash wait_for_postgres.sh "$name"
# Der temporäre Server hat listen_addresses = '' (leer), der richtige '*'
listen=$(docker exec "$name" psql -U postgres -X -At -c 'SHOW listen_addresses')
if [ "$listen" != "*" ]; then
  echo "::error title=wait_for_postgres::Temporärer Server für bereit gehalten (listen_addresses='$listen')"
  exit 1
fi
echo "OK: erst nach dem Start des richtigen Servers bereit"
