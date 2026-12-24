# COAMO · Exportación de investigación

Pantalla `#/export` (menú «Exportación»). Motor en `src/services/researchExport/`, adaptado del de DERMAPEX
(commit 6b8560c de `ramonmorillo/dermapex`) al modelo de datos COAMO. Formato `coamo-export-1.0`.

## 1. Garantías

| Garantía | Cómo se consigue | Prueba |
|---|---|---|
| Completa | Lectura paginada (500 filas) con orden estable y recuento exacto antes y después; si no cuadra, se cancela | `tests/researchExport.test.ts` (corte a 1000/100 filas, truncado, cambio concurrente, orden inestable) |
| Fiel | Tablas raw con los valores almacenados; textos sin alterar (saltos de línea, comillas, `;`) | comparación valor a valor CSV ↔ origen en ambos dialectos |
| Verificada | Relectura de cada CSV celda a celda; relectura del ZIP (CRC) y huellas SHA-256 en `manifest.json` | ídem |
| Ámbito correcto | La RLS decide: investigador → sus centros; coordinación → todos; cuenta sin acceso COAMO → nada | `tests/researchExport.db.test.ts` contra el esquema real |
| Importable en SPSS | `.sps` por fichero con tipos, anchuras, etiquetas de variable y de valor | `scripts/validate-export-spss.py` con GNU PSPP (job `export` del CI) |

Ausente = celda vacía (nunca 0 ni −999). Las puntuaciones son las guardadas por la BD (`scores` de los cuestionarios,
`score`/`model_priority`/`final_priority` de la estratificación): **la exportación no recalcula nada clínico**.

## 2. Contenido del ZIP

- `raw/`: `centros`, `pacientes`, `inclusion`, `visitas`, `datos_clinicos`, `cuestionarios_registros`, `estratificaciones`,
  `calendario_final` (vista `coag_patient_schedule`), `evolucion_farmaceutica` (texto, revisión y fechas), `catalogo_actuaciones` (Tablas 5-6 del modelo CMO) y `actuaciones`
  (registros de AF: estado, fecha, ámbito, prioridad vigente, «recomendada», seguimiento).
- `analisis/long_visitas`: una fila por visita o contacto (estado, modalidad, días desde la basal, estratificación y
  estado/derivados de cada instrumento; `evolucion_farmaceutica_registrada` y `_revisiones`; `actuaciones_realizadas` y
  `actuaciones_previstas`, que no cuentan las recomendadas ni las anuladas).
- `analisis/wide_pacientes`: una fila por paciente; sufijos `_v0` (basal) y `_vf` (final): datos clínicos del protocolo
  (pp. 10-12), estratificación, cuestionarios e ítems IEXPAC; cambios `iexpac_global_cambio_vf_v0` (variable principal),
  `eq5d_eva_cambio_vf_v0`, `cmo_puntuacion_cambio_vf_v0`, `vprn_total_cambio_vf_v0` y `vpro_total_cambio_vf_v0`
  (VERITAS: negativo = hacia mayor adherencia), **solo en pares completos**. Totales `vprn_total_v0/vf`, `vpro_total_v0/vf`.
- `analisis/evolucion` (22/11/2026): una fila por visita × indicador (IEXPAC global, EQ-5D EVA, EVASAF suma descriptiva,
  VERITAS-PRN/Pro total, puntuación y prioridad CMO) con fecha de observación, versión del instrumento/cálculo, dirección de
  interpretación, motivo de ausencia y diferencia frente a la basal **solo con la misma versión**.
- `raw/actuaciones` incluye `planned_date`, `origin_intervention_id`, `estado_seguimiento` y `realizada_en_registro_id`
  (vacías hasta aplicar la migración `db/pending/20261122120000_coag_interventions_planning.sql`; la exportación avisa).
- Excel: hoja `indice` (bloques Pacientes, Visitas, Estratificación, Actuaciones, Cuestionarios, Evolución, Diccionario) y
  `stratification_rules` en metadatos. Formato «Excel España»: apóstrofo reversible ante textos que empiezan por = + - @.
- `analisis/cuestionarios_items`: una fila por ítem (código de respuesta, aplicabilidad de los condicionados IEXPAC y
  `puntos` del ítem según la clave VERITAS, calculados por la BD con `coamo-q-2`).
- `analisis/estratificaciones_respuestas`: una fila por pregunta del modelo (respuesta, puntos del modelo, propuesta desde
  los datos clínicos y si coincide).
- `analisis/incidencias_integridad`: errores (huérfanos, duplicados, datos clínicos fuera de basal/final, valores no
  previstos) y valores a revisar (citas vencidas, final fuera de ventana, fechas futuras, cronología).
- `diccionario_variables.csv`, `.sps` por fichero, `coamo_export.xlsx`, `coamo_export.json`, `LEEME.txt`, `manifest.json`
  (incluye título del estudio y nº de registro del CEIm).

## 3. Columnas que no se exportan

Identificadores de profesionales (`created_by`, `updated_by`, `assessed_by`, `last_corrected_by`) y **texto libre**:
`status_reason_detail`, `last_correction_reason` (cuestionarios) y `raised_reason`, `restratification_reason`,
`last_correction_reason` (estratificación). **Excepciones por decisión del investigador (03/11/2026):** se exportan
`evolution_text` (raw/evolucion_farmaceutica) y los comentarios EVASAF (`comments`, `evasaf_comentarios_v0/vf`); el LEEME
avisa de revisar ese texto libre antes de compartir el paquete.
Sí se exportan los textos que son variables del protocolo o campos complementarios de ellas: `hemostatic_agent`, `target_joint_detail` y, desde el 12/12/2026, `infection_from_blood_products_detail`, `hemophilic_arthropathy_joints` y `mucocutaneous_bleeding_sites` (la BD limita su longitud y la interfaz indica no escribir datos identificativos). Junto a `polypharmacy_count` son **campos complementarios opcionales**: solo existen con su variable principal en «Sí»; vacío = sin dato (no «No» ni 0). Figuran en `raw/datos_clinicos` y en WIDE (`…_v0`/`…_vf`) con el diccionario `coamo-clinical-3`; sin la migración `20261212120000` salen vacíos (la lectura de respaldo es de dos niveles y conserva las columnas EVW si esa migración sí está aplicada).

**Decisión pendiente del IP:** el motivo de la elevación de prioridad (`raised_reason`) puede ser relevante para el análisis
de la concordancia modelo/criterio profesional. Si se quiere, se puede exportar tras revisar que no contiene datos
identificativos, o codificarlo en un vocabulario cerrado.

## 4. Diferencias con DERMAPEX

- Momentos del estudio: V0/VF (DERMAPEX: basal, meses 3, 6, 9 y 12).
- Sin medicación, intervenciones ni documentos (COAMO no tiene esos módulos todavía).
- Puntuaciones leídas de la BD en lugar de recalcularse en el cliente.
- El CSV de cuestionarios previo (`#/questionnaires/export`, `coamo-q-export-2`) se mantiene por compatibilidad.

## 5. Limitaciones conocidas

- La descarga se genera en el navegador y **no queda registrada en la auditoría**.
- SPSS recorta los espacios finales de los textos (el CSV conserva el valor exacto).
- La prueba contra el esquema real usa PostgreSQL directamente: la capa HTTP de PostgREST (límite de filas) se prueba con
  el origen simulado. La cabecera `Content-Range` (recuentos) se comprobó en la prueba E2E con API simulada.
- Con muchos datos y lectura secuencial la exportación puede tardar; si alguien registra datos mientras tanto, se cancela
  (por diseño) y hay que repetirla.

## Diccionario de datos: aplicabilidad y estado (09/12/2026)

El diccionario añade `aplicabilidad` (todas / solo HA-HB / solo EVW / retirada de la interfaz) y `estado_variable`
(vigente / retirada con fecha / provisional pendiente de migración). Tres estados de valor: **registrado**, **no registrado**
(vacío en una variable aplicable) y **no aplicable** (fuera del diagnóstico). Las variables retiradas se siguen exportando
con sus datos históricos. `long_visitas` incluye `datos_clinicos_variables_no_aplicables`. Versión del esquema clínico: `coamo-clinical-2`.

## Exportación 1.1: bases para análisis estadístico

En Exportación, elegir «Estadística (recomendada)» o «Completa (auditoría)». La primera contiene WIDE, LONG e ítems de cuestionarios y CMO, sin tablas raw, fechas clínicas exactas, UUID internos ni textos abiertos. Los códigos de paciente y centro, edad y diagnóstico siguen siendo datos seudonimizados, no anónimos. `study_code + visita_numero` enlaza las visitas dentro del mismo ZIP; el número puede variar entre extracciones. Los campos categóricos se restringen a códigos definidos y los desconocidos se dejan vacíos (o se detiene si afectan una clave).

La comprobación `elegibilidad_estado` aplica ELIG-v1-adult18: criterios registrados, edad, sexo y fecha de consentimiento. `cohorte_analitica` identifica candidatos técnicos, no sustituye al plan de análisis estadístico (SAP). `par_temporal_valido` exige una V0 y una VF no anuladas, realizadas, fechas ordenadas, no futuras y ventana confirmada. `par_*_valido` añade cohorte, puntuación válida, número de ítems obligatorios registrado (IEXPAC 11, EQ-5D-3L cinco dimensiones, VERITAS 24), y versiones del instrumento/cálculo conocidas e iguales (CMO: modelo; VERITAS: coamo-q-2). `par_*_estado` explica por qué no es comparable; `delta_*_valido` es VF−V0 solamente si el par cumple. Las diferencias brutas históricas permanecen en la completa; no deben emplearse sin filtro. EVASAF es solo una suma descriptiva no validada y CMO prioridad es ordinal. No se imputan datos. El manifiesto incluye inventario de versiones observadas con recuentos, no presupone que los registros corresponden al modelo actualmente configurado.

En `analisis/` se incluyen tres .sps autocontenidos con la importación: `analisis_descriptivo.sps`, `analisis_datos_perdidos.sps` y `analisis_basal_final.sps`. Ejecutar desde esa carpeta. Proporcionan recuentos de elegibilidad, estados, ausencias y comparación descriptiva sobre pares válidos; las pruebas inferenciales y la población definitiva se fijarán en el SAP (se incluyen líneas comentadas para t pareada y Wilcoxon de IEXPAC). Los scripts se generan para la extracción concreta. El análisis estadístico minimizado no sustituye a la exportación completa para auditoría o revisión de incidencias.
