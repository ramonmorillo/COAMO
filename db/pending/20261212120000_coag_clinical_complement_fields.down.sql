-- Reversión de 20261212120000_coag_clinical_complement_fields.sql
-- Se pierden SOLO los valores de los cuatro campos complementarios registrados tras la migración (la auditoría
-- coag_audit_log conserva su historial). No toca ninguna otra columna.
begin;
revoke insert (infection_from_blood_products_detail, hemophilic_arthropathy_joints, polypharmacy_count, mucocutaneous_bleeding_sites),
       update (infection_from_blood_products_detail, hemophilic_arthropathy_joints, polypharmacy_count, mucocutaneous_bleeding_sites)
  on public.coag_clinical_assessments from authenticated;
alter table public.coag_clinical_assessments
  drop constraint if exists coag_ca_infection_detail, drop constraint if exists coag_ca_infection_detail_len,
  drop constraint if exists coag_ca_arthropathy_joints, drop constraint if exists coag_ca_arthropathy_joints_len,
  drop constraint if exists coag_ca_polypharmacy_count,
  drop constraint if exists coag_ca_mucocutaneous_sites, drop constraint if exists coag_ca_mucocutaneous_sites_len;
alter table public.coag_clinical_assessments
  drop column if exists infection_from_blood_products_detail, drop column if exists hemophilic_arthropathy_joints,
  drop column if exists polypharmacy_count, drop column if exists mucocutaneous_bleeding_sites;
commit;
