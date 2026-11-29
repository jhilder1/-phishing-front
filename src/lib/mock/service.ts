import { ApiError } from '../errors';
import type {
  Analisis,
  AnalisisListItem,
  AnalisisListParams,
  AnalisisListResponse,
  AnalizarPayload,
  FeedbackValor,
  GmailJobEstado,
  IntegracionesEstado,
  MetricasPorDia,
  MetricasResumen,
  MuestraCaso,
  RangoMetricas,
  TopIndicador,
  Veredicto,
} from '../types';
import { toApiSeveridad } from '../verdict';
import { MOCK_SAMPLES } from './samples';
import { generateSeedAnalyses } from './seed';

// Estado simulado en memoria
let mockAnalyses: Analisis[] = generateSeedAnalyses();
let mockGmailStatus: GmailJobEstado = {
  ultimo_ciclo: null,
  pendientes: 0,
  fallidos: 0,
};

export function resetMockAnalyses(): void {
  mockAnalyses = generateSeedAnalyses();
  mockGmailStatus = {
    ultimo_ciclo: null,
    pendientes: 0,
    fallidos: 0,
  };
}

/**
 * Enmascara datos personales según las reglas de §6.3.
 */
export function maskPersonalInfo(text: string): string {
  if (!text) return '';
  // Correo: primera letra + ***@dominio.com
  let masked = text.replace(
    /\b([a-zA-Z0-9])([^@\s]+)@([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})\b/g,
    '$1***@$3',
  );
  // Secuencia de 13 a 19 dígitos (con o sin espacios o guiones)
  masked = masked.replace(/\b(?:\d[ -]*?){13,19}\b/g, '[NÚMERO_OCULTO]');
  return masked;
}

function filterMockAnalyses(params: AnalisisListParams = {}): Analisis[] {
  const { veredicto, severidad, q, desde, hasta } = params;

  let filtered = [...mockAnalyses];

  if (veredicto && veredicto.length > 0) {
    const allowed = new Set<Veredicto>(veredicto);
    filtered = filtered.filter((a) => allowed.has(a.resultado.veredicto));
  }

  if (severidad && severidad.length > 0) {
    const allowedSev = new Set(severidad);
    filtered = filtered.filter((a) => allowedSev.has(toApiSeveridad(a.resultado.nivel_severidad)));
  }

  if (q && q.trim()) {
    const term = q.trim().toLowerCase();
    filtered = filtered.filter((a) => a.correo.asunto.toLowerCase().includes(term));
  }

  if (desde && desde.trim()) {
    const fromTime = new Date(desde).getTime();
    if (!Number.isNaN(fromTime)) {
      filtered = filtered.filter((a) => new Date(a.creado_en).getTime() >= fromTime);
    }
  }

  if (hasta && hasta.trim()) {
    const toTime = new Date(hasta).getTime();
    if (!Number.isNaN(toTime)) {
      filtered = filtered.filter((a) => new Date(a.creado_en).getTime() <= toTime);
    }
  }

  return filtered;
}

export function mockGetSamples(): Promise<MuestraCaso[]> {
  return Promise.resolve([...MOCK_SAMPLES]);
}

export function mockGetMetricsSummary(rango: RangoMetricas = '30d'): Promise<MetricasResumen> {
  const daysCount = rango === '7d' ? 7 : rango === '90d' ? 90 : 30;
  const now = new Date();

  const por_dia: MetricasPorDia[] = [];
  const validDays = new Set<string>();

  for (let d = daysCount - 1; d >= 0; d--) {
    const dayDate = new Date(now.getTime() - d * 24 * 60 * 60 * 1000);
    const dayStr = dayDate.toISOString().slice(0, 10);
    validDays.add(dayStr);

    const itemsOnDay = mockAnalyses.filter((a) => a.creado_en.slice(0, 10) === dayStr);

    por_dia.push({
      fecha: dayStr,
      total: itemsOnDay.length,
      malicioso: itemsOnDay.filter((a) => a.resultado.veredicto === 'malicioso').length,
      sospechoso: itemsOnDay.filter((a) => a.resultado.veredicto === 'sospechoso').length,
      revision_manual: itemsOnDay.filter((a) => a.resultado.veredicto === 'revision_manual').length,
      sin_indicadores: itemsOnDay.filter((a) => a.resultado.veredicto === 'sin_indicadores').length,
    });
  }

  const scoped =
    rango === '7d'
      ? mockAnalyses.filter((a) => validDays.has(a.creado_en.slice(0, 10)))
      : mockAnalyses;

  const total = scoped.length;

  const por_veredicto = {
    malicioso: scoped.filter((a) => a.resultado.veredicto === 'malicioso').length,
    sospechoso: scoped.filter((a) => a.resultado.veredicto === 'sospechoso').length,
    revision_manual: scoped.filter((a) => a.resultado.veredicto === 'revision_manual').length,
    sin_indicadores: scoped.filter((a) => a.resultado.veredicto === 'sin_indicadores').length,
  };

  const por_ruta: Record<string, number> = {
    reglas: scoped.filter((a) => a.resultado.ruta === 'reglas').length,
    heuristica: scoped.filter((a) => a.resultado.ruta === 'heuristica').length,
    ia: scoped.filter((a) => a.resultado.ruta === 'ia').length,
  };

  const noAiCount = (por_ruta.heuristica ?? 0) + (por_ruta.reglas ?? 0);
  const pct_sin_llm = total > 0 ? Number(((noAiCount / total) * 100).toFixed(1)) : 0;

  const totalDuration = scoped.reduce((acc, a) => acc + a.duracion_ms, 0);
  const duracion_media_ms = total > 0 ? Math.round(totalDuration / total) : 0;

  // Top indicadores (§6.2: conteo en maliciosos o sospechosos, desc por conteo, asc por código, máx 5)
  const countMap = new Map<string, { descripcion: string; conteo: number }>();

  for (const a of scoped) {
    if (a.resultado.veredicto === 'malicioso' || a.resultado.veredicto === 'sospechoso') {
      for (const ind of a.resultado.indicadores) {
        const prev = countMap.get(ind.codigo) ?? { descripcion: ind.descripcion, conteo: 0 };
        prev.conteo += 1;
        countMap.set(ind.codigo, prev);
      }
    }
  }

  const top_indicadores: TopIndicador[] = Array.from(countMap.entries())
    .map(([codigo, data]) => ({
      codigo,
      descripcion: data.descripcion,
      conteo: data.conteo,
    }))
    .sort((a, b) => {
      if (b.conteo !== a.conteo) return b.conteo - a.conteo;
      return a.codigo.localeCompare(b.codigo);
    })
    .slice(0, 5);

  const feedbackItems = scoped.filter((a) => a.retroalimentacion != null);
  const fpCount = feedbackItems.filter((a) => a.retroalimentacion === 'falso_positivo').length;
  const tasa_falsos_positivos =
    feedbackItems.length > 0 ? Number(((fpCount / feedbackItems.length) * 100).toFixed(1)) : null;

  const desde = por_dia[0]?.fecha ?? '';
  const hasta = por_dia[por_dia.length - 1]?.fecha ?? '';

  return Promise.resolve({
    rango,
    desde,
    hasta,
    total,
    por_veredicto,
    por_ruta,
    pct_sin_llm,
    duracion_media_ms,
    por_dia,
    top_indicadores,
    tasa_falsos_positivos,
    consultas_vt: scoped.reduce((acc, a) => acc + (a.resultado.urls?.length ?? 0), 0),
    aciertos_cache_pct: 42.0,
    revision_manual_total: por_veredicto.revision_manual,
  });
}

export function mockListAnalyses(params: AnalisisListParams = {}): Promise<AnalisisListResponse> {
  const { pagina = 1, limite = 20 } = params;
  const filtered = filterMockAnalyses(params);

  const total = filtered.length;
  const paginas = Math.ceil(total / limite) || 1;
  const validPagina = Math.max(1, Math.min(pagina, paginas));

  const start = (validPagina - 1) * limite;
  const pagedItems = filtered.slice(start, start + limite);

  const items: AnalisisListItem[] = pagedItems.map((a) => ({
    id: a.id,
    origen: a.origen,
    modo: a.modo,
    creado_en: a.creado_en,
    correo: {
      asunto: a.correo.asunto,
      remitente: a.correo.remitente,
    },
    resultado: {
      veredicto: a.resultado.veredicto,
      score: a.resultado.score,
      nivel_severidad: a.resultado.nivel_severidad,
      ruta: a.resultado.ruta,
    },
    retroalimentacion: a.retroalimentacion ?? null,
  }));

  return Promise.resolve({
    items,
    total,
    pagina: validPagina,
    limite,
    paginas,
  });
}

export function mockGetAnalysis(id: string): Promise<Analisis> {
  const found = mockAnalyses.find((a) => a.id === id);
  if (!found) {
    return Promise.reject(new ApiError(404, 'NO_ENCONTRADO', 'El análisis no fue encontrado.'));
  }
  return Promise.resolve({ ...found });
}

async function readEmlFileText(file: File): Promise<string> {
  if (typeof file.text === 'function') {
    return file.text();
  }
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => resolve('');
    reader.readAsText(file);
  });
}

export async function mockCreateAnalysis(
  payload: AnalizarPayload,
  signal?: AbortSignal,
): Promise<Analisis> {
  if (signal?.aborted) {
    throw new DOMException('Solicitud cancelada', 'AbortError');
  }

  // Simular latencia de análisis (1.2 segundos) para ver el progreso del usuario
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => resolve(), 1200);
    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(new DOMException('Solicitud cancelada', 'AbortError'));
    });
  });

  let remitente = '';
  let asunto = '';
  let cuerpo = '';
  let veredicto: Veredicto;
  let score: number;

  if (payload.modo === 'muestra') {
    const sample = MOCK_SAMPLES.find((s) => s.id === payload.muestra_id);
    if (!sample) {
      throw new ApiError(404, 'NO_ENCONTRADO', 'Muestra no encontrada.');
    }
    remitente = sample.remitente;
    asunto = sample.asunto;
    cuerpo = sample.cuerpo;

    if (sample.id === 'phishing-credenciales' || sample.id === 'bec-transferencia') {
      veredicto = 'malicioso';
      score = sample.id === 'phishing-credenciales' ? 88 : 94;
    } else if (sample.id === 'factura-adjunta') {
      veredicto = 'sospechoso';
      score = 64;
    } else {
      veredicto = 'sin_indicadores';
      score = 12;
    }
  } else if (payload.modo === 'eml') {
    const rawEml = await readEmlFileText(payload.archivo);
    const fromMatch = rawEml.match(/^From:\s*(.+)$/im);
    const subjectMatch = rawEml.match(/^Subject:\s*(.+)$/im);
    remitente = fromMatch?.[1]?.trim() || 'remitente@archivo-eml.local';
    asunto = subjectMatch?.[1]?.trim() || payload.archivo.name;
    cuerpo = rawEml || `Contenido del archivo ${payload.archivo.name}`;

    const lower = `${asunto} ${cuerpo}`.toLowerCase();
    if (lower.includes('urgente') || lower.includes('clave') || lower.includes('verify')) {
      veredicto = 'malicioso';
      score = 86;
    } else if (lower.includes('factura') || lower.includes('http://')) {
      veredicto = 'sospechoso';
      score = 52;
    } else {
      veredicto = 'sin_indicadores';
      score = 15;
    }
  } else {
    remitente = payload.remitente;
    asunto = payload.asunto;
    cuerpo = payload.cuerpo;

    // Regla heurística simple para demo interactiva
    const lower = `${asunto} ${cuerpo}`.toLowerCase();
    if (
      lower.includes('urgente') ||
      lower.includes('bloqueo') ||
      lower.includes('clave') ||
      lower.includes('credenciales') ||
      lower.includes('cuenta')
    ) {
      veredicto = 'malicioso';
      score = 85;
    } else if (lower.includes('factura') || lower.includes('adjunto') || lower.includes('pago')) {
      veredicto = 'sospechoso';
      score = 55;
    } else {
      veredicto = 'sin_indicadores';
      score = 8;
    }
  }

  const hexRandom = Math.random().toString(16).slice(2, 6).padStart(4, '0');
  const now = new Date();
  const id = `6720${Date.now().toString(16).slice(-8)}${hexRandom}`.padEnd(24, '0').slice(0, 24);

  const nuevoAnalisis: Analisis = {
    id,
    origen: 'usuario',
    modo: payload.modo,
    muestra_id: payload.modo === 'muestra' ? payload.muestra_id : undefined,
    creado_en: now.toISOString(),
    duracion_ms: 1200,
    correo: {
      remitente,
      asunto: maskPersonalInfo(asunto),
      cuerpo_enmascarado: maskPersonalInfo(cuerpo),
    },
    resultado: {
      score,
      score_genetico: score,
      ruta: veredicto === 'malicioso' ? 'ia' : 'heuristica',
      es_phishing: veredicto === 'malicioso',
      veredicto,
      nivel_severidad:
        veredicto === 'sin_indicadores'
          ? 'Bajo'
          : veredicto === 'sospechoso'
            ? 'Medio'
            : score >= 90
              ? 'Crítico'
              : 'Alto',
      resumen:
        veredicto === 'malicioso'
          ? 'El análisis detectó indicadores claros de suplantación y urgencia.'
          : veredicto === 'sospechoso'
            ? 'Se detectaron palabras y patrones que requieren comprobación.'
            : 'No se encontraron indicadores de riesgo en el correo analizado.',
      analisis_tecnico:
        'Revisión sintáctica de cabeceras, enlaces y coincidencia de dominio remitente.',
      justificacion_veredicto:
        veredicto === 'malicioso'
          ? 'Presencia de tácticas de ingeniería social para inducción a engaño.'
          : veredicto === 'sospechoso'
            ? 'Score medio por factores contextuales.'
            : 'Sin discrepancias encontradas.',
      indicadores:
        veredicto === 'sin_indicadores'
          ? []
          : [
              { codigo: 'urgencia', descripcion: 'Sentido de urgencia injustificado', peso: 1.5 },
              {
                codigo: 'dominio_externo',
                descripcion: 'Dominio remitente externo o no coincidente',
                peso: 1.2,
              },
            ],
      banderas: [],
      reglas_aplicadas: [],
      verificaciones_incompletas: [],
      autenticacion: {
        spf: veredicto === 'malicioso' ? 'fail' : 'pass',
        dkim: 'none',
        dmarc: veredicto === 'malicioso' ? 'fail' : 'pass',
      },
      urls: [],
      adjuntos: [],
      version_pesos: 'v1',
      version_modelo: 'demo-v1',
      ticket: null,
    },
    accion: {
      ejecutada: null,
      simulada: payload.dry_run ?? true,
    },
    retroalimentacion: null,
  };

  mockAnalyses.unshift(nuevoAnalisis);
  return nuevoAnalisis;
}

export function mockSubmitFeedback(id: string, feedback: FeedbackValor): Promise<Analisis> {
  const index = mockAnalyses.findIndex((a) => a.id === id);
  if (index === -1) {
    return Promise.reject(new ApiError(404, 'NO_ENCONTRADO', 'El análisis no fue encontrado.'));
  }
  const existing = mockAnalyses[index]!;
  const updated: Analisis = { ...existing, retroalimentacion: feedback };
  mockAnalyses[index] = updated;
  return Promise.resolve({ ...updated });
}

export function mockDeleteAnalysis(id: string): Promise<void> {
  const index = mockAnalyses.findIndex((a) => a.id === id);
  if (index === -1) {
    return Promise.reject(new ApiError(404, 'NO_ENCONTRADO', 'El análisis no fue encontrado.'));
  }
  mockAnalyses.splice(index, 1);
  return Promise.resolve();
}

function escapeCsvCell(value: string): string {
  const trimmed = value.trimStart();
  const safe = /^[=+\-@]/.test(trimmed) || /^[\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function mockExportAnalysesCsv(
  params: Omit<AnalisisListParams, 'pagina' | 'limite'> = {},
): Promise<Blob> {
  const rows = filterMockAnalyses(params).slice(0, 5000);
  const header = [
    'id',
    'creado_en',
    'veredicto',
    'nivel_severidad',
    'score',
    'ruta',
    'remitente',
    'asunto',
  ]
    .map(escapeCsvCell)
    .join(',');

  const lines = rows.map((item) =>
    [
      item.id,
      item.creado_en,
      item.resultado.veredicto,
      toApiSeveridad(item.resultado.nivel_severidad),
      String(item.resultado.score),
      item.resultado.ruta,
      item.correo.remitente,
      item.correo.asunto,
    ]
      .map(escapeCsvCell)
      .join(','),
  );

  const csvContent = `\uFEFF${[header, ...lines].join('\r\n')}`;
  return Promise.resolve(new Blob([csvContent], { type: 'text/csv; charset=utf-8' }));
}

export function mockGetIntegrations(): Promise<IntegracionesEstado> {
  return Promise.resolve({
    mongo: { estado: 'ok' },
    virustotal: { estado: 'ok', modo: 'public' },
    modelo: { estado: 'ok' },
    gmail: { estado: 'degradado' },
  });
}

export function mockGetGmailJobStatus(): Promise<GmailJobEstado> {
  return Promise.resolve({ ...mockGmailStatus });
}

export function mockTriggerGmailJob(): Promise<GmailJobEstado> {
  mockGmailStatus = {
    estado: 'iniciado',
    ultimo_ciclo: new Date().toISOString(),
    pendientes: 0,
    fallidos: 0,
  };
  return Promise.resolve({ ...mockGmailStatus });
}
