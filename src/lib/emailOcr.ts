import { MAX_ASUNTO_LEN, MAX_CUERPO_LEN, isEmailValid } from './validation';

export interface OcrBbox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface OcrWordInfo {
  text: string;
  confidence: number;
  bbox?: OcrBbox;
}

export interface OcrLineInfo {
  text: string;
  confidence: number;
  bbox?: OcrBbox;
  words?: OcrWordInfo[];
}

export interface OcrExtractionResult {
  text: string;
  confidence: number;
  lines: OcrLineInfo[];
  imageWidth?: number;
  imageHeight?: number;
}

export interface ParsedOcrEmail {
  remitente: string;
  destinatario: string;
  asunto: string;
  cuerpo: string;
  textoCrudo: string;
  advertencias: string[];
  confianza?: number;
}

export interface OcrProgress {
  status: string;
  progress: number;
}

const EMAIL_IN_TEXT_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;
const FOLDER_BADGE_REGEX =
  /\s+(?:recibidos|inbox|spam|enviados|sent|importante|important|promociones|promotions|notificaciones|updates|social)$/i;

const UI_ACTION_LINE_REGEX =
  /^(?:recibidos|inbox|responder|responder a todos|reenviar|reply|reply all|forward|eliminar|archivar|spam|destacados|enviados|mostrar texto citado|show quoted text|traducir mensaje)$/i;

const TRAILING_ICON_CHAR_REGEX = /\s+[*+~•»©®°|]+$/;

function cleanOcrEmailToken(raw: string): string {
  return raw
    .trim()
    .replace(/^[.[<("']+/, '')
    .replace(/[\]>)"',;.:]+$/, '');
}

function extractFirstEmail(text: string): string {
  const repaired = text
    .replace(
      /([a-zA-Z0-9._%+-]+)\s*[©®]\s*([a-zA-Z0-9.-]+\.(?:edu\.co|com\.co|gov\.co|edu|com|org|net|gov|gob|co|es|io|mx|ar|cl|pe)\b)/gi,
      '$1@$2',
    )
    .replace(/\s*@\s*/g, '@')
    .replace(/\s*\.\s*(?=(?:edu|com|org|net|gov|gob|mil|co|es|ar|mx|cl|pe)\b)/gi, '.');
  const match = repaired.match(EMAIL_IN_TEXT_REGEX);
  if (!match?.[0]) return '';
  const candidate = cleanOcrEmailToken(match[0]);
  return isEmailValid(candidate) ? candidate : '';
}

function stripTrailingUiArtifacts(line: string): string {
  return line
    .replace(TRAILING_ICON_CHAR_REGEX, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function isNoiseLine(rawLine: string): boolean {
  const line = rawLine.trim();
  if (!line) return true;
  if (UI_ACTION_LINE_REGEX.test(line)) return true;

  // Nunca descartar si contiene un correo electrónico o una URL
  if (EMAIL_IN_TEXT_REGEX.test(line) || /https?:\/\/|www\./i.test(line)) {
    return false;
  }

  // Línea de un único carácter no numérico (ej. "o", "E", "|", "a")
  if (line.length === 1 && !/\d/.test(line)) {
    return true;
  }

  const tokens = line.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;

  const alphaWords4Plus = tokens.filter((t) => {
    const clean = t.replace(/[^a-zA-ZáéíóúüñÁÉÍÓÚÜÑ]/g, '');
    return clean.length >= 4;
  });

  if (alphaWords4Plus.length === 0) {
    const shortOrSymbolTokens = tokens.filter(
      (t) => t.length <= 2 || /^[^a-zA-Z0-9áéíóúüñÁÉÍÓÚÜÑ]+$/.test(t),
    );
    if (tokens.length >= 2 && shortOrSymbolTokens.length >= 2) {
      return true;
    }
    if (tokens.length >= 3) {
      return true;
    }
    if (/^[^a-zA-Z0-9áéíóúüñÁÉÍÓÚÜÑ]+$/.test(line)) {
      return true;
    }
  }

  return false;
}

function isClientSecurityOrDateMeta(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return false;
  if (/^(?:[a-zA-Z]\s+)?cifrado\s+est[aá]ndar\s*\(tls\)\.?$/i.test(trimmed)) return true;
  if (/^(?:[a-zA-Z]\s+)?standard\s+encryption\s*\(tls\)\.?$/i.test(trimmed)) return true;
  if (/^(?:ver detalles de seguridad|view security details)$/i.test(trimmed)) return true;
  if (/^(?:firmado por|enviado por|mailed by|signed by)\s*[:-]?\s*/i.test(trimmed)) return true;
  if (
    /^(?:fecha|date|enviado|sent)\s*[:-]?\s*\d{1,2}\s+[a-zA-Z]{3,}|\d{1,2}:\d{2}/i.test(trimmed) &&
    /^(?:fecha|date|enviado|sent)\b/i.test(trimmed)
  ) {
    return true;
  }
  return false;
}

function isCollapsedSummaryLine(line: string): boolean {
  const trimmed = line.trim();
  if (
    /^(?:para\s+(?:m[ií]|me|cc|cco)\b|to\s+(?:me|cc|bcc)\b)/i.test(trimmed) &&
    !extractFirstEmail(trimmed)
  ) {
    return true;
  }
  if (/\.{2,}.*(?:\d{1,2}:\d{2}|a\.?\s*m\.?|p\.?\s*m\.?)/i.test(trimmed)) {
    return true;
  }
  return false;
}

/**
 * Une líneas donde un correo electrónico quedó partido por ajuste de renglón en móvil
 * (p. ej. "Cco gestudiantes.ingenieriasistemas" + ".d@ucaldas.edu.co").
 */
function stitchWrappedEmailLines(lines: string[]): string[] {
  const stitched: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const current = lines[i] ?? '';
    const next = lines[i + 1];

    if (next !== undefined) {
      const nextCompact = next
        .trim()
        .replace(/([a-zA-Z0-9._%+-]*)\s*[©®@]\s*([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/gi, '$1@$2');
      const curTrim = current.trimEnd();

      const nextIsWrappedEmailTail =
        (/^[.@][^\s]*@[^\s]+\.[a-zA-Z]{2,}$/i.test(nextCompact) ||
          (/^[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/i.test(nextCompact) &&
            /[a-zA-Z0-9._-]+[._-]$/.test(curTrim) &&
            !curTrim.includes('@'))) &&
        !/\s/.test(nextCompact);

      const prevEndsAtSign =
        /@$/.test(curTrim) && /^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/i.test(nextCompact);

      if (nextIsWrappedEmailTail || prevEndsAtSign) {
        stitched.push(`${curTrim}${nextCompact}`);
        i += 1;
        continue;
      }
    }

    stitched.push(current);
  }

  return stitched;
}

/**
 * Fusiona líneas que comparten la misma fila horizontal (tablas de 2 columnas De/Cco partidas en bloques).
 */
function mergeSameRowOcrLines(rawLines: OcrLineInfo[]): OcrLineInfo[] {
  if (rawLines.length <= 1) return rawLines;
  const withBbox = rawLines.filter((l) => l.bbox && l.bbox.y1 > l.bbox.y0);
  if (withBbox.length < 2) {
    return rawLines;
  }

  const withoutBbox = rawLines.filter((l) => !l.bbox || l.bbox.y1 <= l.bbox.y0);
  const sorted = [...withBbox].sort((a, b) => {
    const cyA = (a.bbox!.y0 + a.bbox!.y1) / 2;
    const cyB = (b.bbox!.y0 + b.bbox!.y1) / 2;
    if (Math.abs(cyA - cyB) > 1) return cyA - cyB;
    return a.bbox!.x0 - b.bbox!.x0;
  });

  const rows: OcrLineInfo[][] = [];
  for (const line of sorted) {
    const cy = (line.bbox!.y0 + line.bbox!.y1) / 2;
    const h = Math.max(1, line.bbox!.y1 - line.bbox!.y0);
    const currentRow = rows[rows.length - 1];
    if (currentRow && currentRow.length > 0) {
      const anchor = currentRow[0]!;
      const anchorCy = (anchor.bbox!.y0 + anchor.bbox!.y1) / 2;
      const anchorH = Math.max(1, anchor.bbox!.y1 - anchor.bbox!.y0);
      const tolerance = Math.max(8, Math.min(h, anchorH) * 0.65);
      if (Math.abs(cy - anchorCy) <= tolerance) {
        currentRow.push(line);
        continue;
      }
    }
    rows.push([line]);
  }

  const merged = rows.map((row): OcrLineInfo => {
    if (row.length === 1) return row[0]!;
    const ordered = [...row].sort((a, b) => (a.bbox?.x0 ?? 0) - (b.bbox?.x0 ?? 0));
    const words = ordered.flatMap((part) => part.words ?? []);
    const confidenceAvg = ordered.reduce((sum, part) => sum + part.confidence, 0) / ordered.length;
    const mergedBbox: OcrBbox = {
      x0: Math.min(...ordered.map((p) => p.bbox!.x0)),
      y0: Math.min(...ordered.map((p) => p.bbox!.y0)),
      x1: Math.max(...ordered.map((p) => p.bbox!.x1)),
      y1: Math.max(...ordered.map((p) => p.bbox!.y1)),
    };
    return {
      text: ordered
        .map((p) => p.text.trim())
        .filter(Boolean)
        .join(' '),
      confidence: confidenceAvg,
      bbox: mergedBbox,
      words: words.length > 0 ? words : undefined,
    };
  });

  return withoutBbox.length > 0 ? [...merged, ...withoutBbox] : merged;
}

/**
 * Limpia palabras basura en bordes de línea y líneas de barra de estado/navegación móvil usando coordenadas y confianza.
 */
function cleanOcrLines(extraction: OcrExtractionResult): string[] {
  const rawLines = mergeSameRowOcrLines(extraction.lines ?? []);
  if (!rawLines || rawLines.length === 0) {
    return extraction.text
      .replace(/\r\n?/g, '\n')
      .split('\n')
      .map(stripTrailingUiArtifacts)
      .filter((line) => !isNoiseLine(line));
  }

  const maxBboxY = rawLines.reduce((acc, l) => Math.max(acc, l.bbox?.y1 ?? 0), 0);
  const maxBboxX = rawLines.reduce((acc, l) => Math.max(acc, l.bbox?.x1 ?? 0), 0);
  const imgHeight =
    extraction.imageHeight && extraction.imageHeight > 0 ? extraction.imageHeight : maxBboxY;
  const imgWidth =
    extraction.imageWidth && extraction.imageWidth > 0 ? extraction.imageWidth : maxBboxX;

  const cleaned: string[] = [];

  for (const line of rawLines) {
    const y0 = line.bbox?.y0 ?? 0;
    const y1 = line.bbox?.y1 ?? 0;

    // Filtrar barra de estado superior (hora, batería, íconos) y barra inferior (botones/navegación)
    if (imgHeight > 200) {
      const inTopBar = y1 > 0 && y1 < imgHeight * 0.11;
      const inBottomBar = y0 > imgHeight * 0.87;
      if ((inTopBar || inBottomBar) && line.confidence < 80) {
        continue;
      }
    }

    let lineText = line.text;
    if (Array.isArray(line.words) && line.words.length > 1) {
      const keptWords = [...line.words];
      // Quitar íconos mal leídos al borde derecho (estrella, flecha, tres puntos, emoji)
      while (keptWords.length > 1) {
        const last = keptWords[keptWords.length - 1]!;
        const prev = keptWords[keptWords.length - 2]!;
        const isSmallJunkToken =
          last.text.length <= 2 &&
          (/^[^a-zA-Z0-9]+$/.test(last.text) ||
            last.confidence < 65 ||
            (imgWidth > 0 && (last.bbox?.x0 ?? 0) - (prev.bbox?.x1 ?? 0) > imgWidth * 0.12));

        if (isSmallJunkToken && !EMAIL_IN_TEXT_REGEX.test(last.text)) {
          keptWords.pop();
        } else {
          break;
        }
      }
      lineText = keptWords.map((w) => w.text).join(' ');
    }

    const normalizedLine = stripTrailingUiArtifacts(lineText);
    if (!isNoiseLine(normalizedLine)) {
      cleaned.push(normalizedLine);
    }
  }

  return cleaned;
}

function findEmailInBlock(
  lines: string[],
  startIdx: number,
  maxLookahead = 3,
): { email: string; endIdx: number } | null {
  const limit = Math.min(lines.length - 1, startIdx + maxLookahead);
  for (let j = startIdx; j <= limit; j++) {
    const candidateLine = lines[j]?.trim() ?? '';
    if (
      j > startIdx &&
      /^(?:de|from|remitente|para|to|destinatario|cc|cco|bcc|fecha|date|asunto|subject)\b/i.test(
        candidateLine,
      )
    ) {
      break;
    }
    const email = extractFirstEmail(candidateLine);
    if (email) {
      return { email, endIdx: j };
    }
  }
  return null;
}

function parseCleanedLines(
  cleanedLines: string[],
  rawText: string,
  confianza?: number,
): ParsedOcrEmail {
  const lines = stitchWrappedEmailLines(cleanedLines);
  const consumed = new Set<number>();

  let remitente = '';
  let destinatario = '';
  let asunto = '';
  let headerZoneEnd = -1;
  let firstHeaderIdx = lines.length;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]?.trim() ?? '';
    if (!line) continue;

    // 1. Asunto explícito (Asunto: / Subject: / Tema:)
    if (!asunto) {
      const subjectMatch = line.match(/^(?:asunto|subject|tema)\s*[:-]\s*(.+)$/i);
      if (subjectMatch?.[1]) {
        asunto = subjectMatch[1].trim().slice(0, MAX_ASUNTO_LEN);
        consumed.add(i);
        headerZoneEnd = Math.max(headerZoneEnd, i);
        continue;
      }
    }

    // 2. Bloque Remitente (con o sin ":", o etiqueta sola en su línea)
    if (!remitente) {
      const fromExplicit =
        /^(?:de|from|remitente)\s*[:-]?\s*$/i.test(line) ||
        /^(?:de|from|remitente)\s*[:-]\s*(.+)$/i.test(line) ||
        /^(?:de|from|remitente)\s+(.+)$/i.test(line);
      if (fromExplicit) {
        const found = findEmailInBlock(lines, i, 4);
        if (found) {
          remitente = found.email;
          firstHeaderIdx = Math.min(firstHeaderIdx, i);
          for (let k = i; k <= found.endIdx; k++) {
            consumed.add(k);
          }
          headerZoneEnd = Math.max(headerZoneEnd, found.endIdx);
          i = found.endIdx;
          continue;
        }
      }
    }

    // 3. Bloque Destinatario (Para / To / Cc / Cco / Bcc, con o sin ":" o etiqueta sola)
    // Regla: solo se consume si el bloque contiene un correo válido para no robar líneas del cuerpo como "PARA: TODOS LOS ESTUDIANTES..."
    if (!destinatario) {
      const toExplicit =
        /^(?:para|to|destinatario|cco|cc|bcc)\s*[:-]?\s*$/i.test(line) ||
        /^(?:para|to|destinatario|cco|cc|bcc)\s*[:-]\s*(.+)$/i.test(line) ||
        /^(?:para|to|destinatario|cco|cc|bcc)\s+(.+)$/i.test(line);
      if (toExplicit) {
        const found = findEmailInBlock(lines, i, 3);
        if (found) {
          destinatario = found.email;
          firstHeaderIdx = Math.min(firstHeaderIdx, i);
          for (let k = i; k <= found.endIdx; k++) {
            consumed.add(k);
          }
          headerZoneEnd = Math.max(headerZoneEnd, found.endIdx);
          i = found.endIdx;
          continue;
        }
      }
    }

    // 4. Metadatos de tarjeta de cliente (Fecha, TLS, Ver detalles de seguridad, resumen colapsado)
    if (isClientSecurityOrDateMeta(line)) {
      consumed.add(i);
      headerZoneEnd = Math.max(headerZoneEnd, i);
      continue;
    }

    if (isCollapsedSummaryLine(line)) {
      consumed.add(i);
      firstHeaderIdx = Math.min(firstHeaderIdx, i);
      continue;
    }
  }

  // Fallback remitente si no apareció etiqueta De/From
  if (!remitente) {
    const searchLimit = Math.min(lines.length, 15);
    for (let i = 0; i < searchLimit; i++) {
      if (consumed.has(i)) continue;
      const line = lines[i]?.trim() ?? '';
      const email = extractFirstEmail(line);
      if (email) {
        remitente = email;
        firstHeaderIdx = Math.min(firstHeaderIdx, i);
        if (line.replace(email, '').replace(/[<>():\s]/g, '').length === 0) {
          consumed.add(i);
        }
        break;
      }
    }
  }

  // Fallback destinatario: segundo correo distinto al remitente dentro de la zona de cabeceras
  if (remitente && !destinatario) {
    const headerFallbackLimit =
      headerZoneEnd >= 0 ? Math.min(lines.length, headerZoneEnd + 1) : Math.min(lines.length, 15);
    for (let i = 0; i < headerFallbackLimit; i++) {
      if (consumed.has(i)) continue;
      const line = lines[i]?.trim() ?? '';
      const email = extractFirstEmail(line);
      if (email && email.toLowerCase() !== remitente.toLowerCase()) {
        destinatario = email;
        consumed.add(i);
        headerZoneEnd = Math.max(headerZoneEnd, i);
        break;
      }
    }
  }

  // Extracción de asunto multilínea cuando no hubo "Asunto:" explícito
  const upperLimit = Math.min(lines.length, firstHeaderIdx < lines.length ? firstHeaderIdx : 10);

  if (!asunto) {
    // Prioridad 2: línea en zona superior terminada con badge de carpeta ("Recibidos", "Inbox", etc.)
    for (let i = 0; i < upperLimit; i++) {
      if (consumed.has(i)) continue;
      const line = lines[i]?.trim() ?? '';
      if (FOLDER_BADGE_REGEX.test(line)) {
        const cleanedEnd = line.replace(FOLDER_BADGE_REGEX, '').trim();
        const subjectParts: string[] = [];
        const startIdx = Math.max(0, i - 3);
        for (let k = startIdx; k < i; k++) {
          if (consumed.has(k)) continue;
          const prev = lines[k]?.trim() ?? '';
          if (!prev || isCollapsedSummaryLine(prev) || extractFirstEmail(prev)) continue;
          subjectParts.push(prev);
          consumed.add(k);
        }
        if (cleanedEnd) {
          subjectParts.push(cleanedEnd);
        }
        consumed.add(i);
        asunto = subjectParts
          .join(' ')
          .replace(/\s{2,}/g, ' ')
          .trim()
          .slice(0, MAX_ASUNTO_LEN);
        break;
      }
    }
  }

  // Prioridad 3: primera línea sustancial en la zona superior
  if (!asunto) {
    for (let i = 0; i < Math.min(lines.length, 10); i++) {
      if (consumed.has(i)) continue;
      const line = lines[i]?.trim() ?? '';
      if (line.length < 4 || line.length > 180) continue;
      if (isCollapsedSummaryLine(line) || isClientSecurityOrDateMeta(line)) continue;

      const emailInLine = extractFirstEmail(line);
      if (emailInLine && line.replace(emailInLine, '').replace(/[<>():\s]/g, '').length === 0) {
        continue;
      }

      asunto = line.slice(0, MAX_ASUNTO_LEN);
      consumed.add(i);
      break;
    }
  }

  // Construir cuerpo limpio estrictamente después de la tarjeta de cabeceras (si existió)
  const bodyLines: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (consumed.has(i)) continue;
    if (headerZoneEnd >= 0 && i <= headerZoneEnd) continue;
    const line = lines[i]?.trim() ?? '';
    if (
      !line ||
      isNoiseLine(line) ||
      isCollapsedSummaryLine(line) ||
      isClientSecurityOrDateMeta(line)
    ) {
      continue;
    }
    bodyLines.push(lines[i]!.trimEnd());
  }

  let cuerpo = bodyLines.join('\n').replace(/^\n+/, '').trim();
  if (!cuerpo) {
    cuerpo = lines.join('\n').trim() || rawText.trim();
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
    textoCrudo: rawText.trim(),
    advertencias,
    confianza,
  };
}

/**
 * Sintetiza un correo a partir del resultado estructurado de OCR (bloques, coordenadas y confianza).
 */
export function parseOcrEmailResult(extraction: OcrExtractionResult): ParsedOcrEmail {
  const cleanedLines = cleanOcrLines(extraction);
  return parseCleanedLines(cleanedLines, extraction.text, extraction.confidence);
}

/**
 * Sintetiza remitente, destinatario, asunto y cuerpo a partir de texto plano extraído por OCR.
 */
export function parseOcrEmailText(rawText: string): ParsedOcrEmail {
  const normalized = rawText
    .replace(/\r\n?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  const cleanedLines = normalized
    .split('\n')
    .map(stripTrailingUiArtifacts)
    .filter((line) => !isNoiseLine(line));
  return parseCleanedLines(cleanedLines, normalized);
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

async function getImageDimensions(file: File): Promise<{ width?: number; height?: number }> {
  try {
    if (typeof createImageBitmap === 'function') {
      const bmp = await createImageBitmap(file);
      const dims = { width: bmp.width, height: bmp.height };
      bmp.close();
      return dims;
    }
  } catch {
    // Continuar sin dimensiones explícitas
  }
  return {};
}

async function preprocessImageForOcr(file: File): Promise<{
  source: Blob | string;
  width?: number;
  height?: number;
  preprocessed: boolean;
}> {
  const dims = await getImageDimensions(file);
  if (typeof document === 'undefined' || typeof createImageBitmap !== 'function') {
    return { source: file, ...dims, preprocessed: false };
  }

  let bmp: ImageBitmap | null = null;
  try {
    bmp = await createImageBitmap(file);
    const maxSide = Math.max(bmp.width, bmp.height);
    let scale = 1;
    if (maxSide > 1600) {
      scale = 1600 / maxSide;
    } else if (bmp.width > 0 && bmp.width < 900) {
      scale = Math.min(1.5, 1600 / maxSide);
    }

    const targetW = Math.max(1, Math.round(bmp.width * scale));
    const targetH = Math.max(1, Math.round(bmp.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return { source: file, width: bmp.width, height: bmp.height, preprocessed: false };
    }

    ctx.drawImage(bmp, 0, 0, targetW, targetH);
    const imgData = ctx.getImageData(0, 0, targetW, targetH);
    const data = imgData.data;
    const pixelCount = targetW * targetH;
    const lumValues = new Uint8Array(pixelCount);
    const hist = new Uint32Array(256);
    let sumLum = 0;

    for (let p = 0; p < pixelCount; p++) {
      const idx = p * 4;
      const lum = Math.min(
        255,
        Math.max(
          0,
          Math.round(0.299 * data[idx]! + 0.587 * data[idx + 1]! + 0.114 * data[idx + 2]!),
        ),
      );
      lumValues[p] = lum;
      hist[lum] = (hist[lum] ?? 0) + 1;
      sumLum += lum;
    }

    const avgLum = sumLum / Math.max(1, pixelCount);
    const isDarkTheme = avgLum < 128;

    const p2Target = Math.floor(pixelCount * 0.02);
    const p98Target = Math.floor(pixelCount * 0.98);
    let cum = 0;
    let p2 = 0;
    let p98 = 255;
    let foundLow = false;

    for (let v = 0; v < 256; v++) {
      cum += hist[v] ?? 0;
      if (!foundLow && cum >= p2Target) {
        p2 = v;
        foundLow = true;
      }
      if (cum >= p98Target) {
        p98 = v;
        break;
      }
    }

    // Si la imagen parece bloqueada/uniforme (p. ej. protección anti-canvas), usar original
    if (p98 - p2 < 8) {
      return { source: file, width: bmp.width, height: bmp.height, preprocessed: false };
    }

    const low = isDarkTheme ? 255 - p98 : p2;
    const high = isDarkTheme ? 255 - p2 : p98;
    const span = Math.max(24, high - low);

    for (let p = 0; p < pixelCount; p++) {
      const base = isDarkTheme ? 255 - lumValues[p]! : lumValues[p]!;
      const norm = Math.max(0, Math.min(1, (base - low) / span));
      const boosted = Math.round(Math.pow(norm, 1.15) * 255);
      const idx = p * 4;
      data[idx] = boosted;
      data[idx + 1] = boosted;
      data[idx + 2] = boosted;
      data[idx + 3] = 255;
    }

    ctx.putImageData(imgData, 0, 0);
    const dataUrl = canvas.toDataURL('image/png');
    if (!dataUrl || !dataUrl.startsWith('data:image/png')) {
      return { source: file, width: targetW, height: targetH, preprocessed: false };
    }
    return { source: dataUrl, width: targetW, height: targetH, preprocessed: true };
  } catch {
    return { source: file, ...dims, preprocessed: false };
  } finally {
    bmp?.close();
  }
}

/**
 * Ejecuta OCR estructurado localmente en el navegador sobre una captura de correo.
 */
export async function extractOcrFromImage(
  file: File,
  onProgress?: (info: OcrProgress) => void,
  signal?: AbortSignal,
): Promise<OcrExtractionResult> {
  if (signal?.aborted) {
    throw new DOMException('OCR cancelado', 'AbortError');
  }

  const [{ createWorker }, prepared] = await Promise.all([
    import('tesseract.js'),
    preprocessImageForOcr(file),
  ]);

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

    let result;
    try {
      result = await worker.recognize(prepared.source, {}, { text: true, blocks: true });
    } catch {
      if (!prepared.preprocessed) {
        throw new Error('No se pudo reconocer la imagen con OCR.');
      }
      result = await worker.recognize(file, {}, { text: true, blocks: true });
    }
    if (signal?.aborted) {
      throw new DOMException('OCR cancelado', 'AbortError');
    }

    const lines: OcrLineInfo[] = [];
    const blocks = result.data?.blocks ?? [];
    for (const block of blocks) {
      for (const paragraph of block.paragraphs ?? []) {
        for (const line of paragraph.lines ?? []) {
          lines.push({
            text: line.text ?? '',
            confidence: typeof line.confidence === 'number' ? line.confidence : 0,
            bbox: line.bbox,
            words: Array.isArray(line.words)
              ? line.words.map((w) => ({
                  text: w.text ?? '',
                  confidence: typeof w.confidence === 'number' ? w.confidence : 0,
                  bbox: w.bbox,
                }))
              : undefined,
          });
        }
      }
    }

    return {
      text: result.data?.text ?? '',
      confidence:
        typeof result.data?.confidence === 'number' ? Math.round(result.data.confidence) : 0,
      lines,
      imageWidth: prepared.width,
      imageHeight: prepared.height,
    };
  } finally {
    await worker.terminate();
  }
}

/**
 * Ejecuta OCR localmente y retorna únicamente el texto plano (compatibilidad).
 */
export async function extractTextFromImage(
  file: File,
  onProgress?: (info: OcrProgress) => void,
  signal?: AbortSignal,
): Promise<string> {
  const res = await extractOcrFromImage(file, onProgress, signal);
  return res.text;
}
