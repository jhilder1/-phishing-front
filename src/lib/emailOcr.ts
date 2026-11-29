import { MAX_ASUNTO_LEN, MAX_CUERPO_LEN, isEmailValid } from './validation';

export interface ParsedOcrEmail {
  remitente: string;
  destinatario: string;
  asunto: string;
  cuerpo: string;
  textoCrudo: string;
  advertencias: string[];
}

export interface OcrProgress {
  status: string;
  progress: number;
}

const EMAIL_IN_TEXT_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;
const UI_NOISE_WORDS = new Set([
  'recibidos',
  'inbox',
  'responder',
  'reenviar',
  'reply',
  'forward',
  'eliminar',
  'archivar',
  'spam',
  'destacados',
  'enviados',
]);

function extractFirstEmail(text: string): string {
  const match = text.match(EMAIL_IN_TEXT_REGEX);
  if (!match?.[0]) return '';
  const candidate = match[0].trim();
  return isEmailValid(candidate) ? candidate : '';
}

function translateOcrStatus(rawStatus: string): string {
  const norm = rawStatus.toLowerCase();
  if (norm.includes('loading tesseract')) return 'Cargando motor OCR en el navegador…';
  if (norm.includes('initializing tesseract')) return 'Inicializando lector de texto…';
  if (norm.includes('loading language')) return 'Descargando diccionario español/inglés…';
  if (norm.includes('initializing api')) return 'Preparando reconocimiento…';
  if (norm.includes('recognizing text')) return 'Extrayendo texto de la captura…';
  return 'Procesando imagen…';
}

/**
 * Sintetiza remitente, destinatario, asunto y cuerpo a partir del texto crudo extraído por OCR.
 */
export function parseOcrEmailText(rawText: string): ParsedOcrEmail {
  const normalized = rawText
    .replace(/\r\n?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  const lines = normalized.split('\n');
  const consumed = new Set<number>();

  let remitente = '';
  let destinatario = '';
  let asunto = '';

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]?.trim() ?? '';
    if (!line) continue;

    if (!remitente) {
      const fromMatch = line.match(/^(?:de|from|remitente)\s*[:-]\s*(.+)$/i);
      if (fromMatch?.[1]) {
        const email = extractFirstEmail(fromMatch[1]);
        if (email) {
          remitente = email;
          consumed.add(i);
          continue;
        }
      }
    }

    if (!destinatario) {
      const toMatch = line.match(/^(?:para|to|destinatario)\s*[:-]\s*(.+)$/i);
      if (toMatch?.[1]) {
        const email = extractFirstEmail(toMatch[1]);
        if (email) {
          destinatario = email;
          consumed.add(i);
          continue;
        }
      }
    }

    if (!asunto) {
      const subjectMatch = line.match(/^(?:asunto|subject|tema)\s*[:-]\s*(.+)$/i);
      if (subjectMatch?.[1]) {
        asunto = subjectMatch[1].trim().slice(0, MAX_ASUNTO_LEN);
        consumed.add(i);
        continue;
      }
    }
  }

  // Fallback estilo Gmail/Outlook cuando no hay prefijos "De:" / "Asunto:"
  if (!remitente) {
    const searchLimit = Math.min(lines.length, 12);
    for (let i = 0; i < searchLimit; i++) {
      if (consumed.has(i)) continue;
      const line = lines[i]?.trim() ?? '';
      const email = extractFirstEmail(line);
      if (email) {
        remitente = email;
        if (line.replace(email, '').replace(/[<>():\s]/g, '').length === 0) {
          consumed.add(i);
        }
        break;
      }
    }
  }

  if (!asunto) {
    for (let i = 0; i < Math.min(lines.length, 10); i++) {
      if (consumed.has(i)) continue;
      const line = lines[i]?.trim() ?? '';
      if (line.length < 4 || line.length > 180) continue;
      if (UI_NOISE_WORDS.has(line.toLowerCase())) continue;

      const emailInLine = extractFirstEmail(line);
      if (emailInLine && line.replace(emailInLine, '').replace(/[<>():\s]/g, '').length === 0) {
        continue;
      }

      asunto = line.slice(0, MAX_ASUNTO_LEN);
      consumed.add(i);
      break;
    }
  }

  const remainingLines = lines.filter((_line, idx) => !consumed.has(idx));
  let cuerpo = remainingLines.join('\n').replace(/^\n+/, '').trim();
  if (!cuerpo) {
    cuerpo = normalized;
  }
  cuerpo = cuerpo.slice(0, MAX_CUERPO_LEN);

  const advertencias: string[] = [];
  if (!remitente) {
    advertencias.push(
      'No se detectó el remitente en la imagen. Ingréselo manualmente antes de analizar.',
    );
  }
  if (!asunto) {
    advertencias.push(
      'No se detectó un asunto claro. Puede escribirlo o ajustarlo antes de enviar.',
    );
  }
  if (cuerpo.trim().length < 10) {
    advertencias.push('Se extrajo poco texto de la imagen. Verifique que la captura sea nítida.');
  }

  return {
    remitente,
    destinatario,
    asunto,
    cuerpo,
    textoCrudo: normalized,
    advertencias,
  };
}

/**
 * Ejecuta OCR localmente en el navegador sobre una imagen de correo usando tesseract.js.
 */
export async function extractTextFromImage(
  file: File,
  onProgress?: (info: OcrProgress) => void,
  signal?: AbortSignal,
): Promise<string> {
  if (signal?.aborted) {
    throw new DOMException('OCR cancelado', 'AbortError');
  }

  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('spa+eng', undefined, {
    logger: (msg) => {
      if (!onProgress) return;
      const pct = typeof msg.progress === 'number' ? Math.round(msg.progress * 100) : 0;
      onProgress({
        status: translateOcrStatus(msg.status || ''),
        progress: Math.max(0, Math.min(100, pct)),
      });
    },
  });

  try {
    if (signal?.aborted) {
      throw new DOMException('OCR cancelado', 'AbortError');
    }
    const result = await worker.recognize(file);
    if (signal?.aborted) {
      throw new DOMException('OCR cancelado', 'AbortError');
    }
    return result.data?.text ?? '';
  } finally {
    await worker.terminate();
  }
}
