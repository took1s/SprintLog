#!/usr/bin/env bash
# count_rows.sql muss auf jedem Server dieselbe Reihenfolge liefern, sonst meldet der Restore-Test
# abweichende Zeilenzahlen, obwohl alles stimmt (Quelle und Test-Container sortieren verschieden).
set -euo pipefail
cd "$(dirname "$0")"
name=count-test-$$
out=$(mktemp -d)
trap 'docker rm -f "$name" > /dev/null 2>&1 || true; rm -rf "$out"' EXIT

docker run -d --name "$name" -e POSTGRES_PASSWORD=test -v "$PWD:/s:ro" postgres:17-alpine > /dev/null
bash wait_for_postgres.sh "$name"

fill='CREATE TABLE "Workouts"(id int); CREATE TABLE "__EFMigrationsHistory"(id int); CREATE TABLE "AthleteDays"(id int);
      INSERT INTO "Workouts" SELECT generate_series(1, 3); INSERT INTO "__EFMigrationsHistory" VALUES (1);'
create() { docker exec "$name" psql -U postgres -X -q -v ON_ERROR_STOP=1 -c "CREATE DATABASE $1 TEMPLATE template0 $2"
           docker exec "$name" psql -U postgres -X -q -v ON_ERROR_STOP=1 -d "$1" -c "$fill"; }
count() { docker exec "$name" sh -c "psql -U postgres -d $1 -X -At -v ON_ERROR_STOP=1 -c \"\$(psql -U postgres -d $1 -X -At -f /s/count_rows.sql)\""; }

create plain "LOCALE 'C'"
create icu "LOCALE_PROVIDER icu ICU_LOCALE 'en-US' LOCALE 'C'"
count plain > "$out/plain.txt"
count icu > "$out/icu.txt"

expected=$'AthleteDays|0\nWorkouts|3\n__EFMigrationsHistory|1'
for db in plain icu; do
  if [ "$(cat "$out/$db.txt")" != "$expected" ]; then
    echo "::error title=count_rows ($db)::$(tr '\n' ' ' < "$out/$db.txt")"
    exit 1
  fi
done
echo "OK: gleiche Reihenfolge und Zeilenzahlen bei beiden Sortierungen"
