/**
 * Validaciones del formulario de análisis según §4.2 (P03) y contrato PhishGuard-AI.
 */

export const MAX_ASUNTO_LEN = 998;
export const MAX_CUERPO_LEN = 20000;
export const MAX_CABECERAS_LEN = 10000;
export const MAX_EML_SIZE_BYTES = 25 * 1024 * 1024;
export const MAX_IMAGE_SIZE_BYTES = 10 * 1024 * 1024;
export const ALLOWED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export const MAX_SEARCH_QUERY_LEN = 200;
export const MAX_PAGINA = 10000;

export interface FormErrorsModoPegar {
  remitente?: string;
  destinatario?: string;
  asunto?: string;
  cuerpo?: string;
  cabeceras?: string;
}

export interface FormErrorsModoMuestra {
  muestra_id?: string;
}

export interface FormErrorsModoEml {
  archivo?: string;
}

export interface FormErrorsModoImagen {
  archivo?: string;
}

export interface FormErrorsModoEnlace {
  enlace?: string;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const CASOS_MUESTRA_VALIDOS = [
  'phishing-credenciales',
  'bec-transferencia',
  'factura-adjunta',
  'boletin-interno',
] as const;

export const BACKEND_MUESTRA_IDS = ['ai_agent', 'benign', 'malicious'] as const;

export type MuestraValidaId = (typeof CASOS_MUESTRA_VALIDOS)[number];

export function isEmailValid(email: string): boolean {
  if (!email || email.length > 254) return false;
  return EMAIL_REGEX.test(email.trim());
}

export function validateModoPegar(values: {
  remitente: string;
  sinRemitente?: boolean;
  destinatario?: string;
  asunto: string;
  cuerpo: string;
  cabeceras?: string;
}): {
  isValid: boolean;
  errors: FormErrorsModoPegar;
  firstErrorField?: keyof FormErrorsModoPegar;
} {
  const errors: FormErrorsModoPegar = {};

  const remitenteTrim = values.remitente?.trim() ?? '';
  if (!values.sinRemitente && (!remitenteTrim || !isEmailValid(remitenteTrim))) {
    errors.remitente = 'Ingrese un correo válido, por ejemplo nombre@dominio.com.';
  }

  const destinatarioTrim = values.destinatario?.trim() ?? '';
  if (destinatarioTrim && !isEmailValid(destinatarioTrim)) {
    errors.destinatario = 'Ingrese un correo de destinatario válido.';
  }

  const asuntoTrim = values.asunto?.trim() ?? '';
  if (!asuntoTrim || asuntoTrim.length < 1 || asuntoTrim.length > MAX_ASUNTO_LEN) {
    errors.asunto = `El asunto es obligatorio (máx. ${MAX_ASUNTO_LEN} caracteres).`;
  }

  const cuerpo = values.cuerpo ?? '';
  if (!cuerpo.trim() || cuerpo.length < 1 || cuerpo.length > MAX_CUERPO_LEN) {
    errors.cuerpo = 'El cuerpo es obligatorio (máx. 20 000 caracteres).';
  }

  const cabeceras = values.cabeceras ?? '';
  if (cabeceras.length > MAX_CABECERAS_LEN) {
    errors.cabeceras = 'Las cabeceras superan 10 000 caracteres.';
  }

  const errorKeys = Object.keys(errors) as (keyof FormErrorsModoPegar)[];
  const isValid = errorKeys.length === 0;

  return {
    isValid,
    errors,
    firstErrorField: errorKeys[0],
  };
}

export function validateModoMuestra(
  muestraId: string,
  availableIds?: string[],
): {
  isValid: boolean;
  errors: FormErrorsModoMuestra;
} {
  const errors: FormErrorsModoMuestra = {};
  const trimmed = muestraId?.trim() ?? '';

  const isAllowed = availableIds
    ? availableIds.includes(trimmed)
    : (CASOS_MUESTRA_VALIDOS as readonly string[]).includes(trimmed) ||
      (BACKEND_MUESTRA_IDS as readonly string[]).includes(trimmed);

  if (!trimmed || !isAllowed) {
    errors.muestra_id = 'Seleccione un caso de ejemplo válido.';
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
  };
}

export function validateModoEml(file: File | null): {
  isValid: boolean;
  errors: FormErrorsModoEml;
} {
  const errors: FormErrorsModoEml = {};

  if (!file) {
    errors.archivo = 'Seleccione un archivo .eml para analizar.';
  } else if (!file.name.toLowerCase().endsWith('.eml')) {
    errors.archivo = 'El archivo debe tener extensión .eml.';
  } else if (file.size <= 0) {
    errors.archivo = 'El archivo .eml está vacío.';
  } else if (file.size > MAX_EML_SIZE_BYTES) {
    errors.archivo = 'El archivo .eml supera el límite máximo de 25 MB.';
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
  };
}

export function validateModoImagen(file: File | null): {
  isValid: boolean;
  errors: FormErrorsModoImagen;
} {
  const errors: FormErrorsModoImagen = {};

  if (!file) {
    errors.archivo = 'Seleccione o pegue una imagen del correo.';
  } else {
    const nameLower = file.name.toLowerCase();
    const hasAllowedExt =
      nameLower.endsWith('.png') ||
      nameLower.endsWith('.jpg') ||
      nameLower.endsWith('.jpeg') ||
      nameLower.endsWith('.webp');
    const hasAllowedType = (ALLOWED_IMAGE_TYPES as readonly string[]).includes(file.type);

    if (!hasAllowedType && !hasAllowedExt) {
      errors.archivo = 'Formato no soportado. Use PNG, JPG o WEBP.';
    } else if (file.size <= 0) {
      errors.archivo = 'La imagen seleccionada está vacía.';
    } else if (file.size > MAX_IMAGE_SIZE_BYTES) {
      errors.archivo = 'La imagen supera el límite máximo de 10 MB.';
    }
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
  };
}

export function extractUrlsFromText(raw: string): string[] {
  const matches = raw.match(/https?:\/\/[^\s"'<>]+/gi) ?? [];
  return Array.from(new Set(matches.map((u) => u.trim())));
}

export function validateModoEnlace(rawUrlInput: string): {
  isValid: boolean;
  errors: FormErrorsModoEnlace;
  urls: string[];
} {
  const errors: FormErrorsModoEnlace = {};
  const trimmed = rawUrlInput.trim();
  const normalized =
    trimmed && !/^https?:\/\//i.test(trimmed) && /^[a-z0-9.-]+\.[a-z]{2,}/i.test(trimmed)
      ? `https://${trimmed}`
      : trimmed;
  const urls = extractUrlsFromText(normalized);

  if (!trimmed) {
    errors.enlace = 'Pegue al menos un enlace sospechoso (ej. https://ejemplo.com/acceso).';
  } else if (urls.length === 0) {
    errors.enlace = 'Ingrese una dirección web válida que comience por https:// o http://.';
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
    urls,
  };
}
