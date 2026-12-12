#!/usr/bin/env bash
# Prueba las migraciones pendientes de COAMO sobre el esquema CANÓNICO real (copia local de ramonmorillo/dermapex):
#   1) PostgreSQL 16 efímero y local (nunca una base real),
#   2) stubs de Supabase + todas las migraciones canónicas,
#   3) migraciones pendientes de este repositorio (db/pending/*.sql, sin .down),
#   4) toda la batería canónica de DERMAPEX (regresión) y, a continuación, las pruebas propias (db/pending/tests/canonical/*.sql).
# Uso: DERMAPEX_DIR=/ruta/a/dermapex bash db/pending/tests/run_canonical.sh
set -euo pipefail
: "${DERMAPEX_DIR:?Define DERMAPEX_DIR con una copia local de ramonmorillo/dermapex}"
HERE="$(cd "$(dirname "$0")" && pwd)"; PENDING="$(cd "$HERE/.." && pwd)"
BIN=$(ls -d /usr/lib/postgresql/*/bin | tail -1)
TMP=$(mktemp -d)
AS=()
if [ "$(id -u)" = 0 ]; then chown postgres "$TMP"; chmod 755 "$TMP"; AS=(runuser -u postgres --); fi
trap '"${AS[@]}" "$BIN/pg_ctl" -D "$TMP/data" stop -m fast >/dev/null 2>&1 || true; rm -rf "$TMP"' EXIT
"${AS[@]}" "$BIN/initdb" -D "$TMP/data" -U postgres -A trust >/dev/null
"${AS[@]}" "$BIN/pg_ctl" -D "$TMP/data" -o "-k $TMP -p 55433 -c listen_addresses=''" -l "$TMP/log" start >/dev/null
"$BIN/createdb" -h "$TMP" -p 55433 -U postgres coamo_canonical
PSQL=(psql -h "$TMP" -p 55433 -U postgres -d coamo_canonical -v ON_ERROR_STOP=1 -q -X)
"${PSQL[@]}" -f "$DERMAPEX_DIR/db-tests/00_local_supabase_stubs.sql"
for m in "$DERMAPEX_DIR"/supabase/migrations/*.sql; do "${PSQL[@]}" -f "$m" >/dev/null; done
echo "→ esquema canónico aplicado ($(ls "$DERMAPEX_DIR"/supabase/migrations/*.sql | wc -l) migraciones)"
for m in "$PENDING"/2*.sql; do case "$m" in *.down.sql) continue;; esac; echo "→ pendiente $(basename "$m")"; "${PSQL[@]}" -f "$m" >/dev/null; done
# Regresión: TODA la batería canónica (10-97) sobre el esquema ya migrado, en el mismo orden que scripts/test-db.sh de DERMAPEX.
# Debe ir PRIMERO: crea los usuarios/centros de prueba que reutilizan las pruebas propias (y demuestra que las migraciones
# pendientes no rompen nada con las funciones canónicas sustituidas).
for t in "$DERMAPEX_DIR"/db-tests/[1-9]*.sql; do echo "→ regresión canónica $(basename "$t")"; "${PSQL[@]}" -f "$t" 2>&1 | tail -3; done
# Pruebas propias de las migraciones pendientes (cada una revierte sus cambios: begin … rollback).
for t in "$HERE"/canonical/[1-8]*.sql; do [ -e "$t" ] || continue; echo "→ propia $(basename "$t")"; "${PSQL[@]}" -f "$t" 2>&1 | grep -E "FALLO|ERROR|OK" | tail -80; done
# Reversibilidad: se aplican los .down en orden inverso (las 3 migraciones nuevas), se comprueba el estado y se reaplican (idempotencia).
echo "→ reversión (down) de las migraciones 20261209 y 20261212"
for m in $(ls "$PENDING"/20261212*.down.sql "$PENDING"/20261209*.down.sql | sort -r); do "${PSQL[@]}" -f "$m" >/dev/null; done
RES=$("${PSQL[@]}" -At -c "select case when not exists (select 1 from information_schema.columns where table_name in ('coag_clinical_assessments','coag_inclusions') and column_name in ('mucocutaneous_bleeding','anemia_iron_deficiency','infection_from_blood_products_detail','hemophilic_arthropathy_joints','polypharmacy_count','mucocutaneous_bleeding_sites','inc_pediatric_transition','minor_consent_documented','eligibility_criteria_version')) and to_regproc('coag_private.strat_model_active') is null and to_regproc('coag_private.eligibility_extended_enabled') is null then 'OK  down: esquema restaurado' else 'FALLO down' end")
echo "$RES"; case "$RES" in OK*) ;; *) echo "FALLO en la reversión"; exit 1;; esac
for m in $(ls "$PENDING"/20261209*.sql "$PENDING"/20261212*.sql | grep -v '\.down\.sql' | sort); do "${PSQL[@]}" -f "$m" >/dev/null; done
echo "OK  up de nuevo tras el down (reaplicable)"
# Activación (decisión del IP): se aplica, se prueba y se revierte; el esquema vuelve al estado «preparado, no activo».
ACT="$PENDING/activation"
echo "→ activación"; "${PSQL[@]}" -f "$ACT/20261209123000_coag_activate_extended_eligibility_and_cmo_v21.sql" >/dev/null
"${PSQL[@]}" -f "$HERE/canonical/90_activation.sql" 2>&1 | grep -aE "FALLO|ERROR|OK" | cut -c1-200
"${PSQL[@]}" -f "$ACT/20261209123000_coag_activate_extended_eligibility_and_cmo_v21.down.sql" >/dev/null
"${PSQL[@]}" -At -c "select case when not coag_private.eligibility_extended_enabled() and coag_private.strat_model_active() = 'CMO-COAG-SEFH-v2.0' then 'OK  activación revertida' else 'FALLO reversión activación' end"
echo "→ FIN"
