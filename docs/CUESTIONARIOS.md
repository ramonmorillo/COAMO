# COAMO · Cuestionarios V0/VF — documentación técnica e informe de limitaciones

Estado: implementado en frontend (este repositorio) y en el historial canónico de migraciones (`ramonmorillo/dermapex`,
`supabase/migrations/20261026120000_coag_questionnaires.sql` + `db-tests/70_coag_questionnaires.sql`).
**Migración aplicada en Supabase** (`coag_questionnaires`, versión registrada 20261026161652; comprobado el 28/10/2026): ver §8.
**VERITAS (03/11/2026)**: claves de puntuación aportadas por el IP e implementadas (frontend y migración `20261103120000_coag_veritas_scoring.sql` de `ramonmorillo/dermapex`, **aplicada en Supabase el 03/11/2026**, versión registrada 20261103084636; §9).

## 1. Fuentes y clasificación de los documentos

| Documento aportado | Clasificación | Versión registrada | Fuente de la puntuación |
|---|---|---|---|
| CUESTIONARIO_IEXPAC.docx | Escala (PREM), **variable principal** | `IEXPAC-COAMO-2026-10-14` | Protocolo COAMO p. 10 (transcrito en blueprint §10.1). El documento no la incluye |
| EQ-5D-3L_autoadministrado.docx | Escala (PROM), modalidad autoadministrada | `EQ-5D-3L-ES-ES-v2.0-self` (pie: «Spain (Spanish) v2.0») | Perfil y EVA: definición del instrumento. **Sin índice** |
| EQ-5D-3L_administrado_por_profesional.docx | **Mismo instrumento**, modalidad entrevista | `EQ-5D-3L-ES-ES-v1.0-interviewer` (pie: «Spain (Spanish) v1.0») | Igual |
| PROYECTO_EVASAF.docx (14/10/2026) → PROYECTO_EVASAF.pdf (31/10/2026, vigente) | Encuesta validada de satisfacción (Monje-Agudo 2015) | `EVASAF-FarmHosp2015-10it` (mismos 10 ítems) | Solo escala de ítem 1-5; **sin total**. El documento vigente añade «Comentarios:» (texto libre, no puntúa) |
| VERITAS-PRN.docx + VERITAS-PRN_puntuación.docx | Escala de adherencia (tratamiento a demanda) | `VERITAS-PRN-ES-COAMO-2026-10-14` (textos idénticos) | Documento de puntuación (IP, 03/11/2026); Duncan 2010, PMID 19754842 |
| VERITAS-Pro.docx + VERITAS-Pro_puntuación.docx | Escala de adherencia (tratamiento profiláctico) | `VERITAS-Pro-ES-COAMO-2026-10-27` (textos idénticos) | Documento de puntuación (IP, 03/11/2026); Duncan 2010, PMID 19925631 |

Los PDF «VERITAS-PRN/Pro cuestionario» (03/11/2026) son las hojas de cumplimentación (sin códigos) con la referencia; se usan como formato imprimible de referencia (§10).

Ninguno de los seis documentos es un formulario de datos del estudio: son instrumentos. Los metadatos de la administración
(fecha, modalidad, origen, estado, motivo) son variables técnicas de COAMO, no del instrumento.

## 2. Modelo de datos (`public.coag_questionnaire_administrations`)

Una fila = un instrumento administrado en una visita V0 (`baseline`) o VF (`final`). `unique (visit_id, instrument_code)`.
Vinculación: visita → paciente seudonimizado → centro (FK; el centro y el paciente no pueden cambiar).

| Columna | Contenido | Quién la escribe |
|---|---|---|
| `instrument_code` | IEXPAC, EQ5D3L, EVASAF, VERITAS_PRN, VERITAS_PRO | Cliente (inmutable) |
| `instrument_version` | Según instrumento y modalidad | **BD** |
| `status` | pending, in_progress, completed, not_applicable, not_done | Cliente |
| `status_reason_code` / `_detail` | Motivo (obligatorio en no aplicable / no realizado) | Cliente |
| `administration_mode` | self, assisted, interviewer (EQ-5D: solo self/interviewer) | Cliente |
| `data_source` | electronic, paper | Cliente |
| `administration_date` | Fecha (no futura) | Cliente |
| `responses` | `{ítem: entero}`; clave ausente = no respondido | Cliente (validado por la BD) |
| `item_applicability` | IEXPAC 12-15: condición cumplida sí/no | Cliente |
| `scores`, `scoring_version` | Derivados | **BD** |
| `revision` | +1 en cada cambio; control de concurrencia | **BD** |
| `correction_reason` → `last_correction_reason`, `last_corrected_at/by` | Motivo obligatorio para modificar un completado | Cliente → **BD** |
| `created_by`, `updated_by`, `completed_at`, fechas | Autoría y sellos | **BD** |

Reglas (trigger `coag_private.enforce_questionnaire_administration`): solo V0/VF; no en visitas anuladas; ítems y rangos
del documento; condicionados solo con condición cumplida; «no aplicable/no realizado» con motivo y sin respuestas;
«completado» con fecha, modalidad y ≥1 respuesta; corrección de completados solo con motivo; versión y puntuaciones las
fija la BD. Auditoría: `coag_private.write_audit_log` (valor anterior y nuevo, autor, centro, paciente, visita).

RLS: lectura/alta/edición = acceso a la visita (`coag_private.can_access_visit`: centro asignado o coordinación COAMO);
borrado solo coordinación; barrera restrictiva `coag_app_gate` (sin acceso `coag`, nada). Ninguna FK, helper ni log de DERMAPEX.

Concurrencia: el cliente actualiza con `revision = <cargada>`; si otra persona guardó antes, 0 filas → aviso y no se
sobrescribe. Los borradores viven en la BD (estado «en curso»); **nada clínico en localStorage** (verificado en E2E).

## 3. Puntuación e interpretación

| Instrumento | Implementado | No implementado (motivo) |
|---|---|---|
| IEXPAC | Suma ítems 1-11 (11-55) y global = 10 × (suma − 11) / 44 (0-10) solo con 11 ítems; 4 decimales guardados, 2 mostrados | Imputación de ausentes; uso de ítems 12-15 (no definido); clasificación de respondedores con MCID 1 (P p. 13 solo lo usa para el tamaño muestral) |
| EQ-5D-3L | Perfil de 5 dígitos (solo completo); EVA 0-100 independiente; 0 válido | Índice de utilidad (sin tarifa aprobada); suma de dimensiones |
| EVASAF | Ítems 1-5 y completitud | Total o media (ni documento ni protocolo lo definen) |
| VERITAS-PRN | Puntos por ítem (1 máxima – 5 mínima adherencia; invertidos 6, 7, 12, 13, 17, 19, 20, 23); total 24-120 solo con 24 ítems; completitud por bloque. `coamo-q-2` | Subescalas (el documento de puntuación solo define el total); imputación; puntos de corte |
| VERITAS-Pro | Igual; invertidos 6, 7, 11, 13, 14, 16, 17, 18, 19, 20, 23 | Igual |

Comparación V0–VF: Δ = VF − V0 solo para IEXPAC global/suma, EVA y total VERITAS, y solo con ambas mediciones completas; dimensiones
EQ-5D e ítems EVASAF/IEXPAC/VERITAS solo como dirección según el sentido documentado de la escala (VERITAS: menor = más adherencia; un Δ negativo es un cambio favorable). Cambio individual, sin inferencia estadística.
Se avisa si cambian modalidad, versión u origen del dato. Sin umbrales clínicos.

## 4. Pantallas

- Ficha del paciente → **Cuestionarios y resultados comunicados por el paciente** (V0/VF × 5 instrumentos; IEXPAC destacado).
- `#/visits/:visitId/questionnaires/:instrumento` → formulario: modalidad (EQ-5D cambia de texto), progreso, «Sin responder»
  explícito y botón «Borrar respuesta», borrador, completado (avisa si incompleto), corrección con motivo, no aplicable/no
  realizado con motivo, aviso de cambios sin guardar (navegación interna y cierre de pestaña), historial (solo coordinación),
  avisos de aplicabilidad de VERITAS según régimen/diagnóstico/tipo de terapia (orientativos, nunca impuestos).
- `#/patients/:id/questionnaires` → **Evolución de cuestionarios V0–VF**: resumen, pendientes, gráficos por escala, tablas
  de resultados y respuestas individuales; imprimible / PDF (resumen individual).
- `#/questionnaires/export` → CSV (ámbito según RLS).
- Inicio → **Cumplimiento de cuestionarios** (solo recuentos; por centro si se ven varios).

## 5. Exportación

`coamo_cuestionarios_ancho.csv` (paciente × V0/VF, incluso sin visita), `coamo_iexpac_emparejado.csv` (variable principal),
`coamo_diccionario.csv`. Formato estándar (`,` y `.`) o Excel España (`;`, `,` y BOM). Ausente = vacío; estado y motivo en
columnas propias; neutralización de fórmulas; sin texto libre ni UUID. Esquema `coamo-q-export-1`.

## 6. Pruebas (ejecutadas)

| Requisito | Prueba | Resultado |
|---|---|---|
| 1 Integridad frente a documentos | `tests/questionnaireIntegrity.test.ts` (literalidad y orden; mutación verificada) | 14/14 |
| 2 Cálculos con ejemplos | `tests/questionnaireScoring.test.ts` + mismos ejemplos en `db-tests/70_*` | OK (TS y SQL) |
| 3-4 Guardado, recuperación, parcial | `db-tests/70_*` (PostgreSQL 16 local) + E2E | OK |
| 5 Corrección y auditoría | `db-tests/70_*` (motivo, revisión, valor anterior/nuevo, concurrencia) + E2E | OK |
| 6 Comparación V0-VF | `tests/questionnaireLongitudinal.test.ts` | OK |
| 7 CSV | `tests/questionnaireLongitudinal.test.ts` + descarga real en E2E | OK |
| 8 Acceso entre centros | `db-tests/70_*` (CI2 no ve/edita/crea en LAFE; anon; borrado) | OK |
| 9 Separación COAMO–DERMAPEX | `db-tests/70_*` (coordinación DERMAPEX sin acceso; nada en `audit_log`) + inventario de `50_*` | OK |
| 10 GitHub Pages | build con `COAMO_BASE_PATH=/COAMO/` + E2E (HashRouter) a 1280 y 390 px | OK |

Totales: Vitest 84/84; baterías SQL 10-70 superadas (70: 43 aserciones); E2E 29/29.
**No verificado**: comportamiento contra el Supabase real (migración ya aplicada, pero sin prueba funcional registrada en producción); lectores de pantalla reales; impresión
en todos los navegadores; importación efectiva en SPSS/R (solo formato).

## 7. Limitaciones y decisiones pendientes (no suplidas con supuestos)

1. **VERITAS-Pro**: documento aportado el 27/10/2026 e implementado (24 ítems literales, 6 bloques); clave de puntuación aportada el
   03/11/2026. Sin pie de versión/copyright ni acreditación de versión española validada. **Incoherencia del documento**: el texto
   introductorio es idéntico al de VERITAS-PRN («piense en un episodio de sangrado habitual…»), aunque los ítems tratan de
   profilaxis; se reproduce literalmente hasta que el IP confirme el texto correcto. Pendiente la migración de BD (§9).
2. **VERITAS-PRN y VERITAS-Pro sustituyen a Morisky-Green** (citado en el protocolo aprobado por el CEIm, P p. 12) por
   **decisión de los investigadores (03/11/2026)**. Morisky-Green nunca tuvo formulario ni datos en COAMO (no hay registros históricos que conservar).
3. **VERITAS-PRN**: sin acreditación de versión española validada ni de permiso de uso; aplicabilidad
   en EVW y terapias no sustitutivas (texto sobre infusiones de factor) pendiente del IP.
4. **IEXPAC**: el documento no indica versión ni algoritmo; uso de ítems 12-15 pendiente del IP.
5. **EQ-5D-3L**: licencia EuroQol y condiciones para cumplimentación electrónica pendientes de confirmar; índice de utilidad
   requiere tarifa aprobada. Versiones distintas por modalidad (v2.0/v1.0) — señaladas al comparar.
6. **EVASAF**: sin regla de total; ítem 2 doble (dos afirmaciones); errata «na X» corregida en el documento vigente (31/10/2026).
   Comentarios en `comments` (migración `20261103140000_coag_evasaf_comments.sql`): vacío en registros anteriores = no recogido.
7. **Repositorio público y bundle público**: los textos de los instrumentos (incluido EQ-5D © EuroQol) quedan accesibles
   en GitHub y en el JavaScript publicado, aunque los datos no. Si las licencias lo impiden, mover los textos a una tabla
   protegida por RLS antes de producción.
8. **Vocabulario de motivos** (no aplicable / no realizado) y definición de «visita completa»: propuestas técnicas a validar.
9. Exportaciones no auditadas (se generan en el navegador); no hay instantánea congelada del dataset.
10. Obligatoriedad por protocolo no impuesta: la app no exige ningún instrumento; el profesional marca «no aplicable».
11. Orden de administración en V0 (IEXPAC antes de aplicar CMO): solo indicado en pantalla.

## 8. Despliegue de la migración (realizado; se conserva el procedimiento como referencia)

Proyecto Supabase compartido `dermapex` (ref. `efjpjponblmdjlhmmiet`); última migración COAMO aplicada: `coag_patients_visits`.

1. Revisar y fusionar el PR de `ramonmorillo/dermapex` (CI ejecuta `scripts/test-db.sh` en PostgreSQL efímero).
2. Copia de seguridad / punto de restauración.
3. Aplicar `supabase/migrations/20261026120000_coag_questionnaires.sql` con el mismo procedimiento que las anteriores
   (SQL Editor o `supabase db push`). Es aditiva: crea una tabla y funciones `coag_*`; no toca tablas DERMAPEX.
4. Verificar: `select count(*) from public.coag_questionnaire_administrations;` (0) y que la tabla tiene RLS y `coag_app_gate`.
5. Fusionar el PR de COAMO (despliegue a GitHub Pages). El frontend sin la migración muestra error al abrir cuestionarios;
   el resto de la app no se ve afectado.

Reversión (solo sin datos reales): `drop table public.coag_questionnaire_administrations;` y las funciones
`coag_private.questionnaire_*` / `enforce_questionnaire_administration`.

## 9. VERITAS-PRN y VERITAS-Pro: puntuación y desbloqueo (migración `20261103120000_coag_veritas_scoring.sql`)

**Causa del mensaje «VERITAS-Pro no tiene versión aprobada en COAMO (documento fuente no aportado): no se admiten respuestas»**:
un bloqueo explícito del trigger `coag_private.enforce_questionnaire_administration()` (migración 20261026120000), introducido
porque entonces no existía documento. La migración prevista en la versión anterior de esta sección nunca se creó. No era un
problema de permisos ni de frontend (el formulario ya validaba 1-5).

La migración nueva (repositorio `ramonmorillo/dermapex`, rama `claude/elegant-johnson-uk5quo`):

1. Admite `q1`–`q24` (1-5) para VERITAS_PRO y fija su versión; retira el bloqueo. Resto de validaciones intactas.
2. `coag_private.veritas_reversed_items()` y `questionnaire_scores()`: `item_scores`, `total` (24-120, solo con 24 ítems),
   `direction = lower_is_more_adherent`, `scoring_status`, `subscale_scores = null`. `scoring_version = 'coamo-q-2'` solo para VERITAS.
3. Recalcula los derivados de los registros VERITAS existentes (en producción, 3 VERITAS-PRN completados a 03/11/2026, consulta de
   solo lectura): no cambia respuestas; incrementa `revision` y queda auditado. Un formulario abierto en ese momento recibirá el aviso
   de concurrencia y deberá recargarse.
4. Pruebas: `db-tests/71_coag_veritas_scoring.sql` (16 aserciones; mismos ejemplos que `tests/questionnaireScoring.test.ts`) y
   ajuste de `70_*`. Ejecutado en PostgreSQL 16 local: 463 aserciones, todas superadas.

**Despliegue (realizado el 03/11/2026)**: migración aplicada en Supabase como `coag_veritas_scoring` (versión registrada
20261103084636). Verificación en producción: los 3 VERITAS-PRN existentes recalculados (totales 64, 68 y 88, iguales al cálculo
independiente con `scoring.ts`), respuestas intactas (huella MD5 igual a la instantánea previa), revisión 1 → 2 y una entrada de
auditoría por registro; IEXPAC, EQ-5D-3L y EVASAF siguen en `coamo-q-1`. Prueba funcional revertida (sin rastro): VERITAS-Pro
admitido, todo «Siempre» = 68, ítem 11 invertido = 5. Si la migración faltara, VERITAS-Pro se rechazaría y los totales
aparecerían como «pendiente de recalcular» (nunca se calcula un total en el navegador para guardarlo).
Exportación: `coamo-q-export-3` (`vprn_total`, `vpro_total`, `*_scoring_version`); exportación de investigación: `vprn_total_v0/vf`,
`vpro_total_v0/vf`, cambios VF − V0 y columna `puntos` en `cuestionarios_items`.
Los registros previos de VERITAS-Pro «no aplicable» con motivo `source_document_unavailable` siguen siendo válidos: revisar si deben reabrirse.

## Actualización 09/12/2026

- **Texto de interpretación de VERITAS-PRN/PRO (definitivo, en todas las capas):** «Rango: 24–120 puntos. Una mayor puntuación indica una menor
  adherencia al tratamiento.» Fuente única: `VERITAS_INTERPRETATION_TEXT` (`src/domain/questionnaires/instruments.ts`). Cambio solo de texto:
  los algoritmos de puntuación (ítems invertidos, 24–120, sin imputación) no se han modificado y siguen cubiertos por
  `questionnaireScoring`, `questionnaireIntegrity` y `veritasInterpretation`.
- **Dependencia VERITAS ↔ régimen:** al retirar «régimen de tratamiento» del formulario clínico, el contexto de tratamiento se
  obtiene del dato clínico histórico y, si falta, de la respuesta `prophylaxis` de la estratificación más reciente.
- **EQ-5D-3L en papel:** versión 3L (no 5L). No se genera ni redistribuye texto protegido. Infraestructura lista
  (`EQ5D3L_OFFICIAL_PAPER` en `src/constants/documents.ts`); el enlace de descarga solo aparece cuando `available: true` y el
  PDF oficial existe en `public/documents/`. **Hoy no existe documento autorizado: BLOQUEADO POR DOCUMENTACIÓN.**
