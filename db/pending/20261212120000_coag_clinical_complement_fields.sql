-- COAMO · Campos complementarios condicionales de los datos clínicos (12/12/2026)
--
-- ESTADO: PENDIENTE. NO aplicada. Debe copiarse a ramonmorillo/dermapex (supabase/migrations/) con este mismo nombre,
-- pasar scripts/test-db.sh y aplicarse con autorización expresa y copia de seguridad previa.
-- DEPENDE de 20261209120000_coag_clinical_vwd_variables (columna mucocutaneous_bleeding): se aplica después de ella.
--
-- Qué resuelve (observaciones del investigador colaborador): cuatro detalles opcionales que solo se registran cuando la
-- variable principal es «Sí»:
--   infection_from_blood_products → infection_from_blood_products_detail (texto: enfermedad/es)
--   hemophilic_arthropathy        → hemophilic_arthropathy_joints        (texto: articulación/es)
--   polypharmacy                  → polypharmacy_count                   (entero ≥ 1: número de medicamentos)
--   mucocutaneous_bleeding        → mucocutaneous_bleeding_sites         (texto: localización/es; EVW)
--
-- Carácter: ADITIVA y no destructiva. Cuatro columnas anulables (NULL = sin dato; los registros históricos quedan
-- intactos y vacíos: no se inventa ningún valor), CHECK con el mismo patrón que target_joint_detail
-- (coag_ca_target_joint_detail: el detalle solo existe con la variable principal en «Sí») y permisos de columna.
-- NO se sustituye ninguna función ni trigger: la auditoría (trg_coag_clinical_audit) conserva el valor anterior y el
-- nuevo de cada cambio, y las reglas de diagnóstico (enforce_clinical_assessment) siguen como están: la localización de
-- sangrados mucocutáneos solo puede existir si mucocutaneous_bleeding es «Sí», y esa variable ya está restringida a EVW.
-- Sin umbral clínico nuevo: no se acota el número de medicamentos más allá de ser un entero positivo.
-- Reversión: ver 20261212120000_coag_clinical_complement_fields.down.sql

begin;

alter table public.coag_clinical_assessments add column if not exists infection_from_blood_products_detail text;
alter table public.coag_clinical_assessments add column if not exists hemophilic_arthropathy_joints text;
alter table public.coag_clinical_assessments add column if not exists polypharmacy_count integer;
alter table public.coag_clinical_assessments add column if not exists mucocutaneous_bleeding_sites text;

comment on column public.coag_clinical_assessments.infection_from_blood_products_detail is
  'Enfermedad o enfermedades infecciosas por hemoderivados (texto libre, 1-300). Solo con infection_from_blood_products = true. NULL = sin dato.';
comment on column public.coag_clinical_assessments.hemophilic_arthropathy_joints is
  'Articulación o articulaciones afectadas por la artropatía hemofílica (texto libre, 1-300). Solo con hemophilic_arthropathy = true. NULL = sin dato.';
comment on column public.coag_clinical_assessments.polypharmacy_count is
  'Número de medicamentos (entero ≥ 1). Solo con polypharmacy = true. NULL = sin dato. La definición de polifarmacia del protocolo (≥5) se avisa en la interfaz, no se impone aquí.';
comment on column public.coag_clinical_assessments.mucocutaneous_bleeding_sites is
  'Localización o localizaciones de los sangrados mucocutáneos (texto libre, 1-300). Solo con mucocutaneous_bleeding = true (variable de EVW). NULL = sin dato.';

-- Idempotente: se recrean con el mismo nombre.
alter table public.coag_clinical_assessments drop constraint if exists coag_ca_infection_detail;
alter table public.coag_clinical_assessments drop constraint if exists coag_ca_infection_detail_len;
alter table public.coag_clinical_assessments drop constraint if exists coag_ca_arthropathy_joints;
alter table public.coag_clinical_assessments drop constraint if exists coag_ca_arthropathy_joints_len;
alter table public.coag_clinical_assessments drop constraint if exists coag_ca_polypharmacy_count;
alter table public.coag_clinical_assessments drop constraint if exists coag_ca_mucocutaneous_sites;
alter table public.coag_clinical_assessments drop constraint if exists coag_ca_mucocutaneous_sites_len;

alter table public.coag_clinical_assessments
  add constraint coag_ca_infection_detail check (infection_from_blood_products IS TRUE OR infection_from_blood_products_detail IS NULL),
  add constraint coag_ca_infection_detail_len check (infection_from_blood_products_detail IS NULL OR length(trim(both from infection_from_blood_products_detail)) between 1 and 300),
  add constraint coag_ca_arthropathy_joints check (hemophilic_arthropathy IS TRUE OR hemophilic_arthropathy_joints IS NULL),
  add constraint coag_ca_arthropathy_joints_len check (hemophilic_arthropathy_joints IS NULL OR length(trim(both from hemophilic_arthropathy_joints)) between 1 and 300),
  add constraint coag_ca_polypharmacy_count check (polypharmacy_count IS NULL OR (polypharmacy IS TRUE AND polypharmacy_count >= 1)),
  add constraint coag_ca_mucocutaneous_sites check (mucocutaneous_bleeding IS TRUE OR mucocutaneous_bleeding_sites IS NULL),
  add constraint coag_ca_mucocutaneous_sites_len check (mucocutaneous_bleeding_sites IS NULL OR length(trim(both from mucocutaneous_bleeding_sites)) between 1 and 300);

grant insert (infection_from_blood_products_detail, hemophilic_arthropathy_joints, polypharmacy_count, mucocutaneous_bleeding_sites),
      update (infection_from_blood_products_detail, hemophilic_arthropathy_joints, polypharmacy_count, mucocutaneous_bleeding_sites)
  on public.coag_clinical_assessments to authenticated;

commit;
