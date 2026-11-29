import { humanizeIndicatorCode } from './format';
import type {
  AccionAnalisis,
  AdjuntoAnalizado,
  Analisis,
  AnalisisListItem,
  AnalisisListParams,
  AnalisisListResponse,
  AnalizarModoMuestraPayload,
  AnalizarModoPegarPayload,
  AutenticacionCorreo,
  BanderaAnalisis,
  FeedbackValor,
  IndicadorAnalisis,
  MetricasPorDia,
  MetricasResumen,
  ModoAnalisis,
  MuestraCaso,
  OrigenAnalisis,
  RangoMetricas,
  Reputacion,
  RutaAnalisis,
  TicketJira,
  TopIndicador,
  UrlAnalizada,
  Veredicto,
} from './types';
import { MAX_PAGINA, MAX_SEARCH_QUERY_LEN } from './validation';
import { normalizarSeveridad } from './verdict';

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && !Number.isNaN(value) ? value : fallback;
}

function normalizeVeredicto(value: unknown): Veredicto {
  if (
    value === 'malicioso' ||
    value === 'sospechoso' ||
    value === 'revision_manual' ||
    value === 'sin_indicadores'
  ) {
    return value;
  }
  return 'sin_indicadores';
}

function normalizeRuta(value: unknown): RutaAnalisis {
  if (value === 'reglas' || value === 'heuristica' || value === 'ia') {
    return value;
  }
  return 'heuristica';
}

function normalizeOrigen(value: unknown): OrigenAnalisis {
  if (value === 'gmail' || value === 'api' || value === 'seed' || value === 'usuario') {
    return value;
  }
  return 'api';
}

function normalizeModo(value: unknown): ModoAnalisis {
  if (value === 'pegar' || value === 'eml' || value === 'muestra' || value === 'gmail') {
    return value;
  }
  return 'pegar';
}

function normalizeReputacion(value: unknown): Reputacion {
  if (
    value === 'maliciosa' ||
    value === 'sospechosa' ||
    value === 'limpia' ||
    value === 'desconocida'
  ) {
    return value;
  }
  return 'desconocida';
}

function normalizeFeedback(value: unknown): FeedbackValor | null {
  if (value === 'confirmado' || value === 'falso_positivo') {
    return value;
  }
  return null;
}

/**
 * Convierte un bloque de cabeceras RFC en texto (`Clave: Valor`) a un diccionario JSON en minúsculas.
 */
export function parseHeadersStringToRecord(
  rawHeaders?: string,
  fallbackFrom?: string,
): Record<string, string> {
  const result: Record<string, string> = {};

  if (rawHeaders && rawHeaders.trim()) {
    const lines = rawHeaders.split(/\r?\n/);
    let lastKey: string | null = null;

    for (const line of lines) {
      if (/^\s+/.test(line) && lastKey) {
        result[lastKey] = `${result[lastKey]} ${line.trim()}`.trim();
        continue;
      }

      const sepIndex = line.indexOf(':');
      if (sepIndex > 0) {
        const key = line.slice(0, sepIndex).trim().toLowerCase();
        const val = line.slice(sepIndex + 1).trim();
        if (key && val) {
          result[key] = result[key] ? `${result[key]}, ${val}` : val;
          lastKey = key;
        }
      }
    }
  }

  const trimmedFrom = fallbackFrom?.trim();
  if (trimmedFrom && !result.from) {
    result.from = trimmedFrom;
  }

  return result;
}

function adaptIndicadores(rawList: unknown): IndicadorAnalisis[] {
  if (!Array.isArray(rawList)) return [];
  return rawList
    .filter((item) => item && typeof item === 'object')
    .map((item) => {
      const obj = asRecord(item);
      const codigo = asString(obj.codigo, 'indicador');
      const rawDesc = asString(obj.descripcion).trim();
      const descripcion = rawDesc || humanizeIndicatorCode(codigo) || codigo;
      const peso = typeof obj.peso === 'number' && !Number.isNaN(obj.peso) ? obj.peso : null;
      return { codigo, descripcion, peso };
    });
}

function adaptBanderas(rawList: unknown): BanderaAnalisis[] {
  if (!Array.isArray(rawList)) return [];
  return rawList
    .filter((item) => item && typeof item === 'object')
    .map((item) => {
      const obj = asRecord(item);
      return {
        codigo: asString(obj.codigo),
        severidad: asString(obj.severidad, 'medio'),
        puntos: asNumber(obj.puntos, 0),
        detalle: asString(obj.detalle),
      };
    });
}

function adaptAutenticacion(rawAuth: unknown): AutenticacionCorreo | undefined {
  if (!rawAuth || typeof rawAuth !== 'object') return undefined;
  const obj = asRecord(rawAuth);
  return {
    spf: asString(obj.spf, 'desconocido'),
    dkim: asString(obj.dkim, 'desconocido'),
    dmarc: asString(obj.dmarc, 'desconocido'),
  };
}

function adaptUrls(rawList: unknown): UrlAnalizada[] {
  if (!Array.isArray(rawList)) return [];
  return rawList
    .filter((item) => item && typeof item === 'object')
    .map((item) => {
      const obj = asRecord(item);
      const rawVt =
        obj.detalle_vt && typeof obj.detalle_vt === 'object' && !Array.isArray(obj.detalle_vt)
          ? (obj.detalle_vt as Record<string, number>)
          : null;
      return {
        url: asString(obj.url),
        reputacion: normalizeReputacion(obj.reputacion),
        detalle_vt: rawVt,
      };
    });
}

function adaptAdjuntos(rawList: unknown): AdjuntoAnalizado[] {
  if (!Array.isArray(rawList)) return [];
  return rawList
    .filter((item) => item && typeof item === 'object')
    .map((item) => {
      const obj = asRecord(item);
      return {
        nombre: asString(obj.nombre, 'adjunto'),
        tipo_real: typeof obj.tipo_real === 'string' ? obj.tipo_real : null,
        sha256: asString(obj.sha256),
        tamano: asNumber(obj.tamano, 0),
        reputacion: normalizeReputacion(obj.reputacion),
      };
    });
}

function adaptTicket(rawTicket: unknown): TicketJira | null {
  if (!rawTicket || typeof rawTicket !== 'object') return null;
  const obj = asRecord(rawTicket);
  const clave = asString(obj.clave);
  const url = asString(obj.url);
  if (!clave || !url) return null;
  return { clave, url };
}

function adaptAccion(rawAccion: unknown): AccionAnalisis | undefined {
  if (!rawAccion || typeof rawAccion !== 'object') return undefined;
  const obj = asRecord(rawAccion);
  return {
    ejecutada: typeof obj.ejecutada === 'string' ? obj.ejecutada : null,
    simulada: Boolean(obj.simulada),
  };
}

/**
 * Adapta `AnalisisResponse` del backend al modelo de dominio `Analisis`.
 */
export function adaptBackendAnalysis(raw: unknown): Analisis {
  const obj = asRecord(raw);
  const correo = asRecord(obj.correo);
  const res = asRecord(obj.resultado);

  const scoreGenetico =
    typeof res.score_genetico === 'number' && !Number.isNaN(res.score_genetico)
      ? res.score_genetico
      : null;

  return {
    id: asString(obj.id),
    origen: normalizeOrigen(obj.origen),
    modo: normalizeModo(obj.modo),
    muestra_id: typeof obj.muestra_id === 'string' ? obj.muestra_id : undefined,
    creado_en: asString(obj.creado_en),
    duracion_ms: asNumber(obj.duracion_ms, 0),
    correo: {
      remitente: asString(correo.remitente),
      asunto: asString(correo.asunto),
      cuerpo_enmascarado: asString(correo.cuerpo_enmascarado),
    },
    resultado: {
      score: Math.round(asNumber(res.score, 0)),
      score_genetico: scoreGenetico,
      ruta: normalizeRuta(res.ruta),
      es_phishing: Boolean(res.es_phishing),
      veredicto: normalizeVeredicto(res.veredicto),
      nivel_severidad: normalizarSeveridad(asString(res.nivel_severidad)),
      resumen: asString(res.resumen),
      analisis_tecnico: asString(res.analisis_tecnico),
      justificacion_veredicto: asString(res.justificacion_veredicto),
      indicadores: adaptIndicadores(res.indicadores),
      banderas: adaptBanderas(res.banderas),
      reglas_aplicadas: Array.isArray(res.reglas_aplicadas) ? res.reglas_aplicadas.map(String) : [],
      verificaciones_incompletas: Array.isArray(res.verificaciones_incompletas)
        ? res.verificaciones_incompletas.map(String)
        : [],
      autenticacion: adaptAutenticacion(res.autenticacion),
      urls: adaptUrls(res.urls),
      adjuntos: adaptAdjuntos(res.adjuntos),
      version_pesos: typeof res.version_pesos === 'string' ? res.version_pesos : undefined,
      version_modelo: typeof res.version_modelo === 'string' ? res.version_modelo : undefined,
      ticket: adaptTicket(res.ticket),
    },
    accion: adaptAccion(obj.accion),
    retroalimentacion: normalizeFeedback(obj.retroalimentacion),
  };
}

/**
 * Adapta `AnalisisPaginadoResponse` del backend al modelo `AnalisisListResponse`.
 */
export function adaptBackendListResponse(raw: unknown): AnalisisListResponse {
  const obj = asRecord(raw);
  const rawItems = Array.isArray(obj.items) ? obj.items : [];
  const pagina = Math.max(1, Math.round(asNumber(obj.pagina, 1)));
  const limite = Math.max(1, Math.round(asNumber(obj.limite, 20)));
  const total = Math.max(0, Math.round(asNumber(obj.total, rawItems.length)));
  const paginas =
    typeof obj.paginas === 'number' && obj.paginas >= 1
      ? Math.round(obj.paginas)
      : Math.max(1, Math.ceil(total / limite));

  const items: AnalisisListItem[] = rawItems.map((entry) => {
    const adapted = adaptBackendAnalysis(entry);
    return {
      id: adapted.id,
      origen: adapted.origen,
      modo: adapted.modo,
      creado_en: adapted.creado_en,
      correo: {
        asunto: adapted.correo.asunto,
        remitente: adapted.correo.remitente,
      },
      resultado: {
        veredicto: adapted.resultado.veredicto,
        score: adapted.resultado.score,
        nivel_severidad: adapted.resultado.nivel_severidad,
        ruta: adapted.resultado.ruta,
      },
      retroalimentacion: adapted.retroalimentacion,
    };
  });

  return {
    items,
    total,
    pagina,
    limite,
    paginas,
  };
}

/**
 * Adapta `MetricasResponse` del backend (`pct_sin_modelo`, `indicadores_frecuentes`) a `MetricasResumen`.
 */
export function adaptBackendMetrics(raw: unknown): MetricasResumen {
  const obj = asRecord(raw);
  const porVeredictoRaw = asRecord(obj.por_veredicto);
  const porRutaRaw = asRecord(obj.por_ruta);

  const por_dia: MetricasPorDia[] = Array.isArray(obj.por_dia)
    ? obj.por_dia
        .filter((d) => d && typeof d === 'object')
        .map((d) => {
          const row = asRecord(d);
          return {
            fecha: asString(row.fecha),
            total: typeof row.total === 'number' ? row.total : undefined,
            malicioso: asNumber(row.malicioso, 0),
            sospechoso: asNumber(row.sospechoso, 0),
            revision_manual: asNumber(row.revision_manual, 0),
            sin_indicadores: asNumber(row.sin_indicadores, 0),
          };
        })
    : [];

  const rawTopSource = Array.isArray(obj.indicadores_frecuentes)
    ? obj.indicadores_frecuentes
    : Array.isArray(obj.top_indicadores)
      ? obj.top_indicadores
      : [];

  const top_indicadores: TopIndicador[] = rawTopSource
    .filter((i) => i && typeof i === 'object')
    .slice(0, 10)
    .map((i) => {
      const row = asRecord(i);
      const codigo = asString(row.codigo, 'indicador');
      const rawDesc = asString(row.descripcion).trim();
      const conteo = typeof row.frecuencia === 'number' ? row.frecuencia : asNumber(row.conteo, 0);
      return {
        codigo,
        descripcion: rawDesc || humanizeIndicatorCode(codigo) || codigo,
        conteo,
      };
    });

  const por_ruta: Record<string, number> = {};
  for (const [key, val] of Object.entries(porRutaRaw)) {
    if (typeof val === 'number' && !Number.isNaN(val)) {
      por_ruta[key] = val;
    }
  }

  const pctSinModelo =
    typeof obj.pct_sin_modelo === 'number' ? obj.pct_sin_modelo : asNumber(obj.pct_sin_llm, 0);

  const desde = asString(obj.desde) || por_dia[0]?.fecha || '';
  const hasta = asString(obj.hasta) || por_dia[por_dia.length - 1]?.fecha || '';

  const rangoRaw = obj.rango;
  const rango: RangoMetricas | undefined =
    rangoRaw === '7d' || rangoRaw === '30d' || rangoRaw === '90d' ? rangoRaw : undefined;

  return {
    rango,
    desde,
    hasta,
    total: asNumber(obj.total, 0),
    por_veredicto: {
      malicioso: asNumber(porVeredictoRaw.malicioso, 0),
      sospechoso: asNumber(porVeredictoRaw.sospechoso, 0),
      revision_manual: asNumber(porVeredictoRaw.revision_manual, 0),
      sin_indicadores: asNumber(porVeredictoRaw.sin_indicadores, 0),
    },
    por_ruta: Object.keys(por_ruta).length > 0 ? por_ruta : undefined,
    pct_sin_llm: pctSinModelo,
    duracion_media_ms: asNumber(obj.duracion_media_ms, 0),
    por_dia,
    top_indicadores,
    tasa_falsos_positivos:
      typeof obj.tasa_falsos_positivos === 'number' ? obj.tasa_falsos_positivos : null,
    consultas_vt: typeof obj.consultas_vt === 'number' ? obj.consultas_vt : undefined,
    aciertos_cache_pct:
      typeof obj.aciertos_cache_pct === 'number' ? obj.aciertos_cache_pct : undefined,
    revision_manual_total:
      typeof obj.revision_manual_total === 'number' ? obj.revision_manual_total : undefined,
  };
}

function extractFromAddressFromHeaders(headersValue: unknown): string {
  if (!headersValue) return '';
  if (typeof headersValue === 'string') {
    try {
      const parsed = JSON.parse(headersValue) as unknown;
      if (parsed && typeof parsed === 'object') {
        const record = asRecord(parsed);
        return asString(record.from) || asString(record.From);
      }
    } catch {
      const match = headersValue.match(/^from:\s*(.+)$/im);
      return match?.[1]?.trim() ?? '';
    }
  }
  if (typeof headersValue === 'object') {
    const record = asRecord(headersValue);
    return asString(record.from) || asString(record.From);
  }
  return '';
}

/**
 * Adapta `MuestraResponse` del backend (`{ id, nombre, descripcion, contenido }`)
 * o devuelve sin cambios si ya está en formato `MuestraCaso`.
 */
export function adaptBackendSample(raw: unknown): MuestraCaso {
  const obj = asRecord(raw);

  // Si ya viene en formato UI/mock
  if (typeof obj.titulo === 'string' && typeof obj.cuerpo === 'string') {
    return {
      id: asString(obj.id),
      titulo: obj.titulo,
      descripcion: asString(obj.descripcion),
      remitente: asString(obj.remitente),
      asunto: asString(obj.asunto),
      cuerpo: obj.cuerpo,
      cabeceras: typeof obj.cabeceras === 'string' ? obj.cabeceras : undefined,
    };
  }

  const id = asString(obj.id);
  const nombre = asString(obj.nombre, id);
  const rawDesc = asString(obj.descripcion);
  const contenido = asString(obj.contenido);

  let remitente = '';
  let asunto = nombre;
  let cuerpo = contenido;
  let descripcion = rawDesc;
  let cabeceras: string | undefined;

  if (contenido.trim().startsWith('{')) {
    try {
      const parsed = asRecord(JSON.parse(contenido));
      const testMeta = asRecord(parsed._test);
      const testDesc = asString(testMeta.description).trim();

      if (testDesc && (!rawDesc || rawDesc.startsWith('Fixture:'))) {
        descripcion = testDesc;
      }

      asunto = asString(parsed.subject, nombre);
      remitente =
        asString(parsed.from) ||
        extractFromAddressFromHeaders(parsed.headers) ||
        asString(parsed.recipient);
      cuerpo = asString(parsed.textBody) || asString(parsed.text) || contenido;

      if (typeof parsed.headers === 'string') {
        cabeceras = parsed.headers;
      } else if (parsed.headers && typeof parsed.headers === 'object') {
        cabeceras = JSON.stringify(parsed.headers, null, 2);
      }
    } catch {
      // Si el JSON viene truncado a 2000 caracteres, intentar rescatar campos por regex
      const subjectMatch = contenido.match(/"subject"\s*:\s*"([^"]+)"/);
      const textMatch = contenido.match(/"(?:textBody|text)"\s*:\s*"([^"]+)"/);
      const fromMatch = contenido.match(/"from\\?"\s*:\s*\\?"([^"\\]+)\\?"/);
      if (subjectMatch?.[1]) asunto = subjectMatch[1];
      if (textMatch?.[1]) cuerpo = textMatch[1];
      if (fromMatch?.[1]) remitente = fromMatch[1];
    }
  }

  return {
    id,
    titulo: nombre,
    descripcion: descripcion || `Muestra: ${nombre}`,
    remitente,
    asunto,
    cuerpo,
    cabeceras,
  };
}

/**
 * Construye el payload JSON exacto que exige `POST /api/analyses` en modo `pegar`.
 */
export function buildPegarRequestBody(payload: AnalizarModoPegarPayload): Record<string, unknown> {
  const headers = parseHeadersStringToRecord(payload.cabeceras, payload.remitente);
  const body: Record<string, unknown> = {
    modo: 'pegar',
    from: payload.remitente.trim(),
    subject: payload.asunto.trim(),
    text: payload.cuerpo.trim(),
    headers,
    dry_run: payload.dry_run ?? true,
  };

  if (payload.destinatario?.trim()) {
    body.to = payload.destinatario.trim();
  }
  if (payload.html?.trim()) {
    body.html = payload.html.trim();
  }

  return body;
}

/**
 * Construye el payload JSON exacto que exige `POST /api/analyses` en modo `muestra`.
 */
export function buildMuestraRequestBody(
  payload: AnalizarModoMuestraPayload,
): Record<string, unknown> {
  return {
    modo: 'muestra',
    muestra: payload.muestra_id,
    dry_run: payload.dry_run ?? true,
  };
}

/**
 * Construye los query params compatibles con FastAPI (`veredicto` y `severidad` repetibles, sin `orden`).
 */
export function buildAnalysesQueryParams(
  params: AnalisisListParams = {},
  includePagination = true,
): URLSearchParams {
  const searchParams = new URLSearchParams();

  if (params.veredicto && params.veredicto.length > 0) {
    for (const v of params.veredicto) {
      searchParams.append('veredicto', v);
    }
  }

  if (params.severidad && params.severidad.length > 0) {
    for (const s of params.severidad) {
      searchParams.append('severidad', s);
    }
  }

  if (params.q && params.q.trim()) {
    searchParams.set('q', params.q.trim().slice(0, MAX_SEARCH_QUERY_LEN));
  }

  if (params.desde && params.desde.trim()) {
    searchParams.set('desde', params.desde.trim());
  }

  if (params.hasta && params.hasta.trim()) {
    searchParams.set('hasta', params.hasta.trim());
  }

  if (includePagination) {
    if (params.pagina && params.pagina > 1) {
      const clampedPagina = Math.min(MAX_PAGINA, Math.max(1, Math.round(params.pagina)));
      searchParams.set('pagina', String(clampedPagina));
    }
    if (params.limite) {
      const clampedLimite = Math.min(50, Math.max(1, Math.round(params.limite)));
      searchParams.set('limite', String(clampedLimite));
    }
  }

  return searchParams;
}
