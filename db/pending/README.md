# Migraciones pendientes de COAMO (no aplicadas)

El historial canónico de migraciones del proyecto Supabase compartido vive en `ramonmorillo/dermapex`
(`supabase/migrations/`). Esta sesión no tenía acceso de escritura a ese repositorio, por lo que las migraciones nuevas
se dejan aquí, **probadas pero sin aplicar**, para trasladarlas allí.

| Fichero | Tablas / funciones | Tipo | Estado |
|---|---|---|---|
| `20261122120000_coag_interventions_planning.sql` | `public.coag_interventions` (+2 columnas, 2 índices, permisos de columna); `coag_private.enforce_intervention()` | Aditiva, idempotente | Probada en PostgreSQL 16 local (24 aserciones). **No aplicada** |
| `20261122120000_coag_interventions_planning.down.sql` | Reversión | Destructiva solo para lo añadido | Ejecutada en la batería local |
| `20261209120000_coag_clinical_vwd_variables.sql` (+`.down`) | `coag_clinical_assessments` (+2 columnas booleanas EVW, permisos); `enforce_clinical_assessment()` | Aditiva | Probada sobre el esquema canónico. **No aplicada** |
| `20261209121000_coag_eligibility_transition.sql` (+`.down`) | `coag_inclusions` (+3 columnas); `coag_private.coag_config`, `eligibility_extended_enabled()`, `inclusion_ready()`, trigger de versión de criterios | Aditiva; **bandera apagada por defecto** | Probada con bandera apagada y encendida. **No aplicada. No activa** |
| `20261209122000_coag_strat_model_versions.sql` (+`.down`) | `strat_model_active/strat_spec_v/strat_priority_v/stratification_result_v`; `enforce_stratification()` versionada | Aditiva; v2.0 sigue activa, v2.1 preparada | Probada (equivalencia v2.0, v2.1, conservación de versión). **No aplicada** |
| `20261212120000_coag_clinical_complement_fields.sql` (+`.down`) | `coag_clinical_assessments` (+4 columnas: 3 textos y 1 entero, 7 CHECK, permisos de columna) | Aditiva; sin funciones ni triggers nuevos; **depende de `20261209120000`** | Probada en PostgreSQL 16 local con tabla mínima (CHECK, históricos intactos, down y reaplicación). Prueba canónica `40_…sql` escrita, **no ejecutada** (requiere el repo `dermapex`). **APLICADA el 12/12/2026 en el proyecto Supabase `dermapex`** (datos de prueba, 5 filas intactas); falta trasladar el fichero a `dermapex/supabase/migrations/` para que el historial canónico coincida |

**Activación (decisión del IP 09/12/2026):** `activation/20261209123000_coag_activate_extended_eligibility_and_cmo_v21.sql` (+`.down`) pone la bandera en `on` y `strat_model_active()` = v2.1. Se aplica tras las tres anteriores y antes de publicar el frontend activado. COAMO y DERMAPEX son proyectos distintos que comparten Supabase: estas migraciones solo tocan objetos `coag_*`.

Orden de aplicación: las tres de `20261209…` en orden de nombre (son independientes entre sí) y **después** `20261212120000_…` (usa `mucocutaneous_bleeding` de la `20261209120000`). El frontend degrada sin ellas
(sondeo de columnas, aviso en el formulario EVW, criterios ampliados no escritos, exportación con `fallbackColumns`).

## Pruebas

```bash
bash db/pending/tests/run.sh
```

Crea un clúster PostgreSQL efímero, carga `tests/stub_schema.sql` (reconstrucción **mínima** de las tablas implicadas a
partir de los metadatos de producción consultados en solo lectura el 22/11/2026; no sustituye a `scripts/test-db.sh` de
DERMAPEX), comprueba que los registros previos no cambian, aplica la migración dos veces (idempotencia) y ejecuta la
secuencia de trazabilidad de la fase 5.4.

### Prueba sobre el esquema canónico real (migraciones 20261209…)

```bash
DERMAPEX_DIR=/ruta/a/ramonmorillo/dermapex bash db/pending/tests/run_canonical.sh
```

PostgreSQL 16 efímero local → stubs + todas las migraciones canónicas + las pendientes → batería canónica completa de
DERMAPEX/COAMO (regresión) → pruebas propias (`tests/canonical/*.sql`, cada una con rollback) → `.down` en orden inverso,
comprobación del esquema y reaplicación. No toca ninguna base real ni usa datos de pacientes.

## Procedimiento de paso a producción (requiere autorización expresa)

1. Copiar la migración a `ramonmorillo/dermapex/supabase/migrations/` (mismo nombre) en una rama homónima de la de COAMO y
   añadir sus pruebas a `db-tests/` (pueden partir de `tests/run_tests.sql`); la CI de COAMO usa esa rama en el job `export`.
2. Copia de seguridad / punto de restauración del proyecto compartido.
3. Registros afectados antes de aplicar: `select count(*), count(*) filter (where status = 'planned') from public.coag_interventions;`
   (ninguno cambia: las columnas nuevas quedan vacías).
4. Aplicar la migración **antes** de publicar el frontend (lección del 03/11/2026). El frontend funciona igualmente sin ella:
   detecta las columnas ausentes, oculta la planificación y avisa; la exportación las deja vacías con aviso.
5. Verificar: columnas y permisos (`has_column_privilege('authenticated', …)`), RLS sin cambios, `coag_app_gate` presente,
   y prueba funcional revertida (prever → realizar en visita posterior → comprobar el registro de origen intacto).
6. Avisos de seguridad de Supabase (`get_advisors`) sin hallazgos nuevos.

No toca tablas, funciones ni políticas de DERMAPEX ni de otros proyectos.
