// Registro documental del estudio COAMO (sección «Proyecto» → «Documentación y cuestionarios»).
// Jerarquía: 1) documentos aprobados por el CEIm (dictamen 2026-0810-1, 21/10/2026); 2) documentos
// aportados por el IP para su uso en la herramienta; 3) publicaciones. Una publicación NO prevalece sobre el
// protocolo aprobado. Solo se registra lo que consta en los documentos aportados: nada se completa por analogía.
//
// Custodia: los documentos del estudio (protocolo, HIP/CI, memoria) NO se publican en la aplicación ni en el
// repositorio (ambos son públicos: GitHub Pages y GitHub). Se muestran su identificación y estado; el original
// lo custodia el promotor. Su publicación requiere un almacenamiento autenticado (pendiente de decisión).

import type { InstrumentCode } from '../domain/questionnaires/instruments';

export type ApprovalStatus = 'ceim_approved' | 'investigators_decision' | 'not_provided' | 'published';

export const APPROVAL_STATUS_LABEL: Record<ApprovalStatus, string> = {
  ceim_approved: 'Aprobado por el CEIm (vigente)',
  investigators_decision: 'En uso por decisión de los investigadores (03/11/2026): sustituye a Morisky-Green del protocolo aprobado',
  not_provided: 'No aportado a la herramienta',
  published: 'Publicación (referencia)',
};

export type StudyDocument = { id: string; title: string; version: string; status: ApprovalStatus; custody: string };

export const STUDY_DOCUMENTS: StudyDocument[] = [
  { id: 'protocol', title: 'Protocolo del estudio', version: 'Protocolo de 30/08/2026 (el dictamen no indica número de versión)', status: 'ceim_approved',
    custody: 'Promotor. No se publica en la aplicación.' },
  { id: 'hip_ci', title: 'Hoja de información al paciente y consentimiento informado (adultos)', version: 'Versión 2 de 25/09/2026', status: 'ceim_approved',
    custody: 'Promotor y centros. El consentimiento firmado se custodia en el centro (fuera de COAMO); en la herramienta solo se registran fecha y versión.' },
  { id: 'memoria', title: 'Memoria del proyecto', version: '—', status: 'not_provided', custody: 'Pendiente de aportar e indicar si es de difusión interna.' },
  { id: 'article', title: 'Artículo del protocolo y anexos', version: '—', status: 'not_provided',
    custody: 'Pendiente de la versión definitiva, su estado editorial y los derechos de distribución.' },
  { id: 'datos_clinicos', title: 'Documento «DATOS CLÍNICOS» (anexo 1 del artículo del protocolo)', version: '—', status: 'not_provided',
    custody: 'Necesario para revisar campo a campo el formulario clínico.' },
];

export type InstrumentLibraryEntry = {
  code: InstrumentCode;
  moments: string;
  status: ApprovalStatus;
  /** Restricciones de reproducción y uso según la documentación aportada. */
  restrictions: string;
  /** Se ofrece versión imprimible generada desde el texto implementado (solo personal autenticado del estudio). */
  printable: boolean;
  /**
   * Documento oficial (PDF) del instrumento aportado por el titular de derechos, servido tal cual (sin modificar
   * ni reconstruir). `available` solo pasa a true cuando el archivo existe en `public/` y está autorizado su uso.
   */
  officialPaper?: OfficialPaperDocument;
};

export type OfficialPaperDocument = {
  /** Ruta relativa a `public/` del archivo oficial esperado. */
  file: string;
  available: boolean;
  /** Qué falta para activarlo. */
  pendingNote: string;
};

/** EQ-5D-3L (papel): hoy NO hay documento autorizado en el repositorio; se deja preparada la infraestructura. */
export const EQ5D3L_OFFICIAL_PAPER: OfficialPaperDocument = {
  file: 'documents/eq-5d-3l-paper-official.pdf',
  available: false,
  pendingNote: 'Documento oficial EQ-5D-3L (versión en papel, español) pendiente de incorporar: requiere la licencia/registro EuroQol y la autorización de uso. Al disponer del archivo, colóquelo en public/documents/ y marque available:true.',
};

/** URL pública del documento oficial, o null si no está disponible (respeta COAMO_BASE_PATH). */
export function officialPaperUrl(doc: OfficialPaperDocument | undefined, baseUrl: string = import.meta.env.BASE_URL ?? '/'): string | null {
  if (!doc || !doc.available) return null;
  return `${baseUrl.replace(/\/?$/, '/')}${doc.file}`;
}

export const INSTRUMENT_LIBRARY: InstrumentLibraryEntry[] = [
  { code: 'IEXPAC', moments: 'V0 (antes de aplicar el modelo CMO) y VF', status: 'ceim_approved',
    restrictions: 'El documento no indica titular de derechos ni condiciones de uso: confirmar con el IP.', printable: true },
  { code: 'EQ5D3L', moments: 'V0 y VF', status: 'ceim_approved',
    restrictions: '© EuroQol Research Foundation. Requiere registro/licencia EuroQol y usar las versiones oficiales (en papel y electrónica): no se genera versión imprimible propia.', printable: false,
    officialPaper: EQ5D3L_OFFICIAL_PAPER },
  { code: 'EVASAF', moments: 'V0 y VF', status: 'ceim_approved',
    restrictions: 'Encuesta publicada (Farm Hosp 2015). Sin restricciones indicadas en el documento aportado. Versión vigente: documento de 31/10/2026 (con «Comentarios»).', printable: true },
  { code: 'VERITAS_PRN', moments: 'V0 y VF, en pacientes con tratamiento a demanda (orientativo; no se impone)', status: 'investigators_decision',
    restrictions: 'Permiso de uso para el estudio confirmado por los investigadores (03/11/2026). Validación de la versión española no acreditada en la documentación aportada.', printable: true },
  { code: 'VERITAS_PRO', moments: 'V0 y VF, en pacientes con profilaxis (orientativo; no se impone)', status: 'investigators_decision',
    restrictions: 'Permiso de uso para el estudio confirmado por los investigadores (03/11/2026). Validación de la versión española no acreditada en la documentación aportada.', printable: true },
];
