# COAMO — Informe de actualización (auditoría, optimización funcional y actualización metodológica)

Servicio de Farmacia · Hospital (Universitario) de Valme · Consultas Externas · Creado por Ramón Morillo · diciembre 2026

Rama de trabajo: `claude/vibrant-dirac-lj1vd4` (no se ha intervenido sobre producción).
Este informe distingue **datos objetivos** (qué se ejecutó y qué resultó), **interpretación** y **decisiones pendientes**.
No contiene declaración genérica de éxito: cada punto indica su estado y la prueba que lo respalda.

## 1. Garantías de seguridad respetadas

| Restricción | Cumplimiento |
|---|---|
| Sin operaciones destructivas sobre datos clínicos reales | Ninguna conexión a Supabase real. Las variables retiradas **no se borran** de la BD. |
| Sin datos reales de pacientes en pruebas | Pruebas con datos sintéticos (Vitest), PostgreSQL 16 efímero local y API simulada en memoria (E2E). |
| Sin migraciones desplegadas en producción | Las 3 migraciones nuevas + la de activación están en `db/pending/`, **sin aplicar**, con `.down.sql`. |
| Sin servicios externos / APIs de pago | Ninguno añadido. |
| Sin pesos ni cortes inventados | Cortes 28/20 y pesos de v2.0 intactos; v2.1 solo **retira** `low_qol`. |
| Sin cuestionario protegido reconstruido | EQ-5D-3L: solo infraestructura; el PDF oficial no está en el repositorio. |
| Activación | **Actualización 09/12/2026 (decisión del IP):** criterios ampliados (`ELIG-v2-transition`) y modelo `CMO-COAG-SEFH-v2.1` ACTIVADOS en el código; en BD la activación es una migración separada (`db/pending/activation/20261209123000_…`), también sin aplicar. La gestión ante el CEIm corre a cargo del IP. |

## 2. Matriz de trazabilidad (requisito → implementación → prueba → estado)

| Sec. | Requisito | Implementación (archivos) | Prueba ejecutada | Estado |
|---|---|---|---|---|
| 3 | Elegibilidad «≥18 o transición documentada», estados ≥18 / <18+transición / <18 sin transición / <18 pendiente | `src/domain/study.ts` (`inclusionGaps`, `ageCriterion`), `stratificationModel.ts` (`ELIGIBILITY_VERSIONS`), `PatientDetailPage.tsx`, migración `20261209121000` | `tests/study.test.ts`; SQL `10_eligibility_transition.sql` (bandera off y on) | **IMPLEMENTADO Y ACTIVADO en código por decisión del IP** (CEIm: gestión del IP; en BD requiere aplicar migraciones + activación) |
| 3 | Sin doble registro de la transición (elegibilidad → estratificación) | `suggestFromClinical(…, eligibility)` propone `transition` desde `inc_pediatric_transition` | `tests/stratificationVersions.test.ts` | IMPLEMENTADO Y VALIDADO (con v2 activa; hoy inactiva) |
| 3 | Elegibilidad separada del consentimiento; el de adultos no se asume para menores | `minor_consent_documented` exigido en la rama de menores | SQL: «<18 con transición pero SIN consentimiento de menores: no elegible» | IMPLEMENTADO, PENDIENTE DE VALIDACIÓN (HIP/CI de menores no aportado) |
| 3 | Versión de criterios y no reevaluar retrospectivamente | `eligibility_criteria_version` fijada por BD; trigger que bloquea cambios tras el cribado | SQL: «incluido con v1 conserva v1», «no se reevalúa retrospectivamente» | IMPLEMENTADO Y VALIDADO (en PostgreSQL local) |
| 4 | Retirar 30 variables de la interfaz sin borrarlas | `clinicalSchema.ts` (`retired`, `R_SOCIO/R_COMORB/R_CLIN/R_TTO/R_RES`) | `tests/clinicalSchema.test.ts` (27) | IMPLEMENTADO Y VALIDADO |
| 4 | «Enfermedad infecciosa por hemoderivados» pasa a clínicas, mismo identificador | `infection_from_blood_products` en sección `clinical` | `tests/clinicalSchema.test.ts` | IMPLEMENTADO Y VALIDADO |
| 4 | Formulario dinámico por patología (hemofilia / EVW) | `fieldApplies`, `fieldOffered`; `ClinicalAssessmentPage.tsx` | `tests/clinicalSchema.test.ts`; SQL `30_clinical_vwd_variables.sql` | IMPLEMENTADO, PENDIENTE DE VALIDACIÓN (variables EVW provisionales) |
| 4 | Estados «No» / «No registrado» / «No aplicable» | `fieldState`, `formatClinicalValue` | `tests/clinicalSchema.test.ts` | IMPLEMENTADO Y VALIDADO |
| 4 | Dependencias de las variables retiradas (régimen → VERITAS) | `questionnaireService.getTreatmentContext` + `regimenFromStratificationAnswers` | `tests/veritasInterpretation.test.ts`, `tests/stratificationVersions.test.ts` | IMPLEMENTADO Y VALIDADO |
| 4 | Diccionario versionado, exportación histórica | `CLINICAL_SCHEMA_VERSION='coamo-clinical-2'`, `researchExport/*` (`aplicabilidad`, `estado_variable`) | `tests` de exportación (275 pasan) | IMPLEMENTADO Y VALIDADO |
| 5 | Edad adaptada a la transición | `computeStratification` v2.1 (edad 0 pts, transición +4) | `tests/stratificationVersions.test.ts` (21); SQL `20_strat_model_versions.sql` | IMPLEMENTADO Y ACTIVADO en código por decisión del IP (requiere migración de activación) |
| 5 | Retirar calidad de vida si no está justificada | v2.1 sin `low_qol` (máx. 58) | ídem | IMPLEMENTADO Y ACTIVADO en código por decisión del IP (requiere migración de activación) |
| 5 | Revisión matemática de puntuaciones y niveles | `stratificationAnalysis.ts` (`scoreRanges`, `validateCutoffs`, `answersForScore`) | `tests/stratificationVersions.test.ts` | IMPLEMENTADO Y VALIDADO |
| 5 | Configuración en una única fuente | `stratificationModel.ts` | `tests/stratificationVersions.test.ts` | IMPLEMENTADO Y VALIDADO |
| 5 | Tabla comparativa y versionado sin recalcular históricos | `compareVersions`; SQL `enforce_stratification` conserva `old.model_version` | SQL: «una corrección conserva la versión de la fila (v2.1)» | IMPLEMENTADO Y VALIDADO |
| 5 | Revisar el rango del nivel 3 / cortes | No modificado (sin valores documentados) | — | **NO IMPLEMENTADO, CON JUSTIFICACIÓN** |
| 6 | Auditar y renombrar «Prever» | «Planificar» con ayuda (`aria-describedby`) y `title`; `interventions.ts` | E2E `evolution-library.smoke.cjs` | IMPLEMENTADO Y VALIDADO |
| 7.1 | Descarga en papel EQ-5D-3L | Infraestructura `EQ5D3L_OFFICIAL_PAPER` + `officialPaperUrl`; botón condicionado a `available` | `tests/eq5d3lPaper.test.ts` (4); E2E | **BLOQUEADO POR DOCUMENTACIÓN** (no hay PDF oficial autorizado) |
| 7.2 | Texto VERITAS-PRN/PRO «Rango: 24–120 puntos. Una mayor puntuación indica una menor adherencia al tratamiento.» en todas las capas | `VERITAS_INTERPRETATION_TEXT`; tarjeta, formulario, evolución, exportación, diccionario | `tests/veritasInterpretation.test.ts`, `evasafVeritasDirection.test.ts`; E2E | IMPLEMENTADO Y VALIDADO |
| 7.2 | Auditar VERITAS sin cambiar algoritmos | Solo cambio de texto; puntuación no tocada | `questionnaireScoring`, `questionnaireIntegrity` pasan | IMPLEMENTADO Y VALIDADO |
| 8 | Migraciones versionadas, reversibles, no destructivas | 3 SQL + 3 `.down.sql` en `db/pending/` | `run_canonical.sh`: aplica, regresión canónica, rollback y reaplicación | IMPLEMENTADO Y VALIDADO (local); **no aplicadas** |
| 9 | Exportaciones/informes con diccionario actualizado | `researchExport/{spec,bundle,datasets}.ts`; `docs/EXPORTACION_INVESTIGACION.md` | Vitest exportación + E2E ZIP | IMPLEMENTADO Y VALIDADO |
| 10 | Pruebas funcionales y de regresión | Ver §4 | Ejecutadas | IMPLEMENTADO Y VALIDADO |
| 11 | Mejoras de UX | Avisos EVW, sección de históricos retirados, ayuda de «Planificar» | E2E (1280 px) | IMPLEMENTADO, PENDIENTE DE VALIDACIÓN (390 px no ejecutado) |

## 3. Decisiones tomadas y decisiones pendientes

**Interpretaciones que deben confirmarse (mías, no del protocolo):**
1. «Gravedad de la enfermedad» se interpretó como `hemophilia_severity` y `vwd_type` (ambas retiradas). **Confirmar.** Ojo: ambas puntúan en el modelo CMO; la estratificación sigue preguntándolas al profesional, pero ya no se proponen desde los datos clínicos.
2. Las variables EVW (`mucocutaneous_bleeding`, `anemia_iron_deficiency`) son booleanas y **provisionales**: el protocolo no las define.
3. Menor en transición (v2.1): edad = 0 puntos (peso ya definido por el modelo) y transición = +4. **Confirmado por el IP (09/12/2026).**

**Pendientes (requieren decisión externa):**
- CEIm (enmienda y HIP/CI de menores): gestión del IP. Queda constancia de que la herramienta ya acepta menores en transición con la BD activada.
- Revisión de cortes/nivel 3 con datos de validación (no modificados).
- PDF oficial EQ-5D-3L (papel): lo aportará el IP; hasta entonces, bloqueado por documentación.
- Aplicar las migraciones en la BD (COAMO y DERMAPEX son proyectos distintos que comparten Supabase: las migraciones solo tocan objetos `coag_*`; el historial canónico vive en el repositorio `dermapex`, que solo se usa aquí como esquema de regresión) con copia de seguridad y autorización.

**Hallazgo de metodología (para el IP):** retirar `low_qol` solo reclasifica a los pacientes con calidad de vida = «Sí» cuya puntuación v2.0 es exactamente 28 (P1→P2) o 20 (P2→P3). Con v2.1 los rangos son P3 0–19, P2 20–27, P1 28–58. Cambiar los cortes es una decisión clínica, no técnica.

## 4. Pruebas realmente ejecutadas (09/12/2026)

| Prueba | Resultado |
|---|---|
| `npx tsc -b` | Sin errores |
| `npx vitest run` | 20 archivos pasan, 1 omitido; **275 tests pasan, 4 omitidos** (los omitidos ya lo estaban). Tras la activación, las baterías históricas se fijan explícitamente a v2.0/ELIG-v1 |
| `npm run build` | Correcto (aviso de tamaño de chunk, preexistente) |
| `bash db/pending/tests/run.sh` (migración 22/11) | «TODAS LAS PRUEBAS SUPERADAS» |
| `DERMAPEX_DIR=… bash db/pending/tests/run_canonical.sh` | Exit 0; 0 líneas con `FALLO`/`ERROR`. 33 migraciones canónicas + 3 nuevas + batería canónica completa (16 ficheros, 10–97) + 3 ficheros propios (eligibilidad 21 aserciones, versiones del modelo 17, EVW 6; todas OK) + `.down` en orden inverso (esquema restaurado) + reaplicación + migración de activación aplicada, probada (menor en transición incluido y estratificado con v2.1) y revertida |
| E2E Playwright (API simulada, 1280 px): `agenda-export`, `evolution-library`, `questionnaires` | 19 + 38 + 48 comprobaciones OK, exit 0 en las tres (tras la activación; `questionnaires` se adaptó a v2.1: ya no hay pregunta de calidad de vida) |

**No ejecutado (honestidad):** E2E a 390 px (móvil); pruebas contra una base Supabase real (la RLS/triggers se validaron solo en PostgreSQL 16 local con el esquema canónico); validación clínica de las variables EVW.

## 5. Registro de errores encontrados y corregidos durante el trabajo

| Error | Causa | Corrección |
|---|---|---|
| «Versión … desconocida: 0» | `.map(priorityForScore)` pasaba el índice como versión | `priorityForScoreIn(version, score)` |
| TS2367 / TS2451 | Tipos literales de constantes de versión; bloque duplicado | Tipado `string`; eliminado duplicado |
| 6 tests clínicos fallaban | Esperado: variables retiradas | Batería reescrita (27 tests) |
| `answersForScore` voraz fallaba en 58 | Algoritmo voraz | Programación dinámica |
| SQL v2.1: `<18` sin transición no daba «pediátrico» | `NULL` en la condición (`not (… and NULL)`) | `coalesce(… = 'yes', false)`; **detectado por la prueba SQL** |
| Test SQL EVW pasaba por la razón equivocada (clave duplicada) | Fixture mal planteado | Prueba reescrita como `update` |

## 6. Archivos principales modificados / creados

- Dominio: `clinicalSchema.ts`, `stratification.ts`, `study.ts`, **nuevos** `stratificationModel.ts`, `stratificationAnalysis.ts`.
- Servicios: `patientService.ts`, `questionnaireService.ts`, `researchExport/{spec,bundle,datasets}.ts`.
- UI: `ClinicalAssessmentPage`, `PatientDetailPage`, `StratificationPage`, `InterventionsPage`, `ProjectPage`, `PatientQuestionnairesCard`, `QuestionnaireFormPage`, `QuestionnaireEvolutionPage`.
- Constantes: `constants/documents.ts` (EQ-5D-3L).
- BD (pendiente): `db/pending/20261209{120000,121000,122000}_*.sql` + `.down.sql`; `db/pending/tests/run_canonical.sh`, `tests/canonical/*.sql`.
- Tests: `clinicalSchema`, `stratificationVersions`, `study`, `veritasInterpretation`, `evasafVeritasDirection`, `eq5d3lPaper`; E2E actualizados.
- Docs: `ESTRATIFICACION_CMO.md`, `CUESTIONARIOS.md`, `EXPORTACION_INVESTIGACION.md`, `db/pending/README.md`.

## 7. Despliegue y reversión (requiere autorización expresa)

1. Copiar las 3 migraciones `20261209…` a `ramonmorillo/dermapex/supabase/migrations/` y pasar `scripts/test-db.sh`.
2. Copia de seguridad / punto de restauración del proyecto compartido.
3. Aplicar **antes** de publicar el frontend (el frontend degrada sin ellas: sondeo de columnas, aviso EVW, criterios ampliados no escritos, exportación con `fallbackColumns`).
4. Verificar: columnas y permisos, RLS y `coag_app_gate` sin cambios, `eligibility_extended = 'off'`, `strat_model_active() = 'CMO-COAG-SEFH-v2.0'`.
5. Reversión: ejecutar los `.down.sql` en orden inverso. Solo se pierden los valores escritos en las columnas nuevas tras aplicar.
6. **Activación (orden obligatorio):** aplicar las tres migraciones `20261209120000/121000/122000`; después `db/pending/activation/20261209123000_…sql` (bandera `on` y `strat_model_active()` = v2.1); **solo entonces** publicar este frontend (ya trae `ACTIVE_ELIGIBILITY_VERSION = 'ELIG-v2-transition'` y `ACTIVE_STRATIFICATION_MODEL = 'CMO-COAG-SEFH-v2.1'`). Publicar el frontend antes provocaría errores al leer/escribir las columnas ampliadas. Reversión: su `.down.sql` y volver las constantes.

## 8. Changelog

- Datos clínicos simplificados (30 variables retiradas de la UI, conservadas en BD y exportación), formulario dinámico por patología, tres estados de variable, diccionario `coamo-clinical-2`.
- Registro único de versiones del modelo CMO; v2.1 **activada** (decisión del IP 09/12/2026).
- Elegibilidad ampliada (transición) **activada** en código; migración de activación separada.
- «Prever» → «Planificar» con ayuda accesible.
- Texto VERITAS-PRN/PRO unificado; infraestructura EQ-5D-3L en papel (pendiente del documento oficial).
- 3 migraciones aditivas con reversión y arnés de pruebas sobre el esquema canónico.

---

# Actualización incremental 12/12/2026 — campos complementarios condicionales y verificación del EQ-5D-3L

Servicio de Farmacia · Hospital (Universitario) de Valme · Consultas Externas · Creado por Ramón Morillo · diciembre 2026

**Datos objetivos**
- Cuatro campos opcionales de aparición condicional (solo con la variable principal en «Sí»): detalle de enfermedad infecciosa por hemoderivados, articulaciones con artropatía hemofílica, **número de medicamentos** (entero ≥ 1) y localización de sangrados mucocutáneos (EVW). Esquema `coamo-clinical-3`.
- Reutiliza el patrón ya existente de `target_joint_detail` (`requires`, CHECK «padre IS TRUE OR detalle IS NULL»). La tabla clínica **ya tiene auditoría** (`trg_coag_clinical_audit`, consulta de solo lectura del 12/12/2026): un detalle vaciado queda en `coag_audit_log`. Antes de vaciar un detalle ya guardado la interfaz pide confirmación.
- Migración `db/pending/20261212120000_coag_clinical_complement_fields.sql` (+`.down`): 4 columnas anulables, 7 CHECK, permisos de columna. Sin funciones ni triggers nuevos. **APLICADA el 12/12/2026** en el proyecto Supabase `dermapex` por indicación del IP (los datos actuales son de prueba y se eliminarán antes del estudio). Verificado tras aplicar: 5 filas previas intactas con las 4 columnas nuevas vacías, 7 CHECK y permisos de columna presentes, RLS activa y 3 triggers (incluida la auditoría) sin cambios, avisos de seguridad sin hallazgos nuevos. No se hizo copia de seguridad (sin acceso a `pg_dump` ni a los backups del panel; datos de prueba). El historial canónico (`dermapex/supabase/migrations/`) aún no contiene el fichero: trasladarlo. Depende de `20261209120000` (en la consulta de solo lectura `mucocutaneous_bleeding` ya existe en la BD).
- Exportación: las columnas nuevas salen en `raw/datos_clinicos` y WIDE; lectura de respaldo en **dos niveles** (si falta solo esta migración se conservan las columnas EVW).
- **EQ-5D-3L: sin cambios de código.** Ya estaban implementadas ambas modalidades (autoadministrada v2.0 y por entrevista v1.0), con modalidad, fecha, visita, estado, perfil de 5 dígitos, EVA 0-100 y sin índice de utilidad. Se verificaron mecánicamente 66 cadenas (instrucciones, enunciados, opciones, EVA, pies) contra los dos PDF aportados: 0 discrepancias.

**Interpretación / decisiones que adopté (confirmar)**
1. Polifarmacia: se usa la definición ya recogida en el esquema (≥5, P p. 11). La incoherencia (Sí con <5 medicamentos) es un **aviso no bloqueante**, no un error: bloquear forzaría a cambiar una respuesta clínica del profesional.
2. Textos: máximo 300 caracteres (la BD usa 80 para la articulación diana y 120 para el agente); es una elección técnica, no del protocolo.
3. Ningún campo complementario es obligatorio (el protocolo transcrito no lo establece).
4. La lectura de respaldo de la exportación es de dos niveles; para los textos nuevos se mantiene la política de exportarlos íntegros (como `target_joint_detail`).

**Pendiente — autorización EuroQol (requisito NO cumplido en la documentación disponible)**
- No consta en el repositorio licencia ni autorización de EuroQol para **digitalizar ni distribuir** el EQ-5D-3L. `docs/CUESTIONARIOS.md` ya lo recoge como pendiente.
- Hallazgo: el texto íntegro de ambas versiones **ya está en el código** (`src/domain/questionnaires/instruments.ts`, `tests/fixtures/source/eq5d3l_*.txt`) y por tanto en el repositorio público y en el bundle de GitHub Pages, anterior a esta actualización. No se ha retirado (sería disruptivo y no se pidió) ni se ha añadido nada nuevo. **Decisión del IP**: obtener la autorización/licencia de EuroQol, o retirar el texto del bundle público hasta tenerla.

**Pruebas ejecutadas el 12/12/2026**
| Prueba | Resultado |
|---|---|
| `npx tsc -b` | Sin errores |
| `npx vitest run` | 20 archivos pasan, 1 omitido; **288 pasan**, 4 omitidos (base: 276; +12 nuevos) |
| `npx vite build` | Correcto |
| E2E `agenda-export`, `evolution-library`, `questionnaires` | 19 / 38 / 48 OK (idéntico a la línea base) |
| E2E nuevo `clinical-complements` (API simulada, 1280 px) | 24 comprobaciones OK: aparición/ocultación, recuperación, persistencia, Sí→No con confirmación, validación, saneado, EVW, sin errores de consola |
| Migración en PostgreSQL 16 local con **tabla mínima** | 7/7 rechazos esperados, históricos intactos, `.down` y reaplicación OK |
| Verificación EQ-5D-3L frente a los PDF | 66 cadenas, 0 discrepancias |

**No ejecutado (honestidad):** prueba SQL canónica `40_clinical_complement_fields.sql` y `run_canonical.sh` (requieren el repositorio `dermapex`, no accesible); E2E a 390 px; pruebas contra la BD real (solo consulta de catálogo, sin escrituras); RLS no re-validada; el algoritmo de estratificación no se tocó (sus pruebas siguen pasando).

**Despliegue:** la migración ya está en la BD; falta copiarla a `dermapex/supabase/migrations/` y pasar `scripts/test-db.sh`. Después se puede publicar el frontend. Antes del inicio del estudio hay que eliminar los datos de prueba (acción separada, no realizada).
