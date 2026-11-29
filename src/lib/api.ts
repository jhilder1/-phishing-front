import {
  adaptBackendAnalysis,
  adaptBackendListResponse,
  adaptBackendMetrics,
  adaptBackendSample,
  buildAnalysesQueryParams,
  buildMuestraRequestBody,
  buildPegarRequestBody,
} from './apiAdapters';
import { apiUrl, config } from './config';
import { ApiError } from './errors';
import {
  mockCreateAnalysis,
  mockDeleteAnalysis,
  mockExportAnalysesCsv,
  mockGetAnalysis,
  mockGetGmailJobStatus,
  mockGetIntegrations,
  mockGetMetricsSummary,
  mockGetSamples,
  mockListAnalyses,
  mockSubmitFeedback,
  mockTriggerGmailJob,
} from './mock/service';
import type {
  Analisis,
  AnalisisListParams,
  AnalisisListResponse,
  AnalizarPayload,
  ExtraccionImagenResultado,
  FeedbackValor,
  GmailJobEstado,
  IntegracionesEstado,
  MetricasResumen,
  MuestraCaso,
  RangoMetricas,
} from './types';

const REQUEST_TIMEOUT_MS = 60_000;

function buildAuthHeaders(
  extra: Record<string, string> = {},
  includeAuth = true,
): Record<string, string> {
  const headers: Record<string, string> = { ...extra };
  if (includeAuth && config.apiKey) {
    headers['X-API-Key'] = config.apiKey;
  }
  return headers;
}

async function safeFetch(url: string, init?: RequestInit): Promise<Response> {
  const externalSignal = init?.signal ?? undefined;
  if (externalSignal?.aborted) {
    throw new DOMException('Solicitud cancelada', 'AbortError');
  }

  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => {
    controller.abort();
  };
  externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

  const timeoutId = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, REQUEST_TIMEOUT_MS);

  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } catch (err: unknown) {
    if (timedOut) {
      throw new ApiError(
        504,
        'MOTOR_TIMEOUT',
        'El motor de análisis tardó más de 60 segundos en responder.',
      );
    }
    if (externalSignal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
      throw new DOMException('Solicitud cancelada', 'AbortError');
    }
    throw new ApiError(
      503,
      'BACKEND_NO_DISPONIBLE',
      'El backend no responde. Verifique la conexión con el servidor.',
    );
  } finally {
    globalThis.clearTimeout(timeoutId);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

async function handleResponse<T>(response: Response): Promise<T> {
  const isJson = response.headers.get('content-type')?.includes('application/json');
  let data: unknown = null;
  if (isJson) {
    try {
      data = await response.json();
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    throw ApiError.fromResponseBody(response.status, data);
  }

  // Si la respuesta fue 200/2xx pero devolvió HTML (fallback SPA) o cuerpo vacío no-JSON,
  // significa que el backend no está respondiendo en este endpoint.
  if (!isJson || data === null) {
    throw new ApiError(
      503,
      'BACKEND_NO_DISPONIBLE',
      'El backend no responde o devolvió una respuesta no válida.',
    );
  }

  return data as T;
}

/**
 * Obtiene las métricas consolidadas del tablero (§5.6 + rango 7d/30d/90d).
 * GET /api/metrics/summary?rango=30d
 */
export async function getMetricsSummary(
  rango: RangoMetricas = '30d',
  signal?: AbortSignal,
): Promise<MetricasResumen> {
  if (config.useMockApi) {
    return mockGetMetricsSummary(rango);
  }

  const searchParams = new URLSearchParams({ rango });
  const response = await safeFetch(apiUrl(`/metrics/summary?${searchParams.toString()}`), {
    method: 'GET',
    headers: buildAuthHeaders({ Accept: 'application/json' }),
    signal,
  });

  const raw = await handleResponse<unknown>(response);
  return adaptBackendMetrics(raw);
}

/**
 * Lista los análisis con paginación y filtros opcionales (§5.5 + búsqueda/severidad/fechas).
 * GET /api/analyses
 */
export async function listAnalyses(
  params: AnalisisListParams = {},
  signal?: AbortSignal,
): Promise<AnalisisListResponse> {
  if (config.useMockApi) {
    return mockListAnalyses(params);
  }

  const searchParams = buildAnalysesQueryParams(params, true);
  const query = searchParams.toString();
  const url = apiUrl(query ? `/analyses?${query}` : '/analyses');

  const response = await safeFetch(url, {
    method: 'GET',
    headers: buildAuthHeaders({ Accept: 'application/json' }),
    signal,
  });

  const raw = await handleResponse<unknown>(response);
  return adaptBackendListResponse(raw);
}

/**
 * Obtiene el detalle completo de un análisis por su id (§5.4).
 * GET /api/analyses/:id
 */
export async function getAnalysis(id: string, signal?: AbortSignal): Promise<Analisis> {
  if (config.useMockApi) {
    return mockGetAnalysis(id);
  }

  const response = await safeFetch(apiUrl(`/analyses/${encodeURIComponent(id)}`), {
    method: 'GET',
    headers: buildAuthHeaders({ Accept: 'application/json' }),
    signal,
  });

  const raw = await handleResponse<unknown>(response);
  return adaptBackendAnalysis(raw);
}

/**
 * Obtiene los casos de muestra precargados (§5.2).
 * GET /api/samples
 */
export async function getSamples(signal?: AbortSignal): Promise<MuestraCaso[]> {
  if (config.useMockApi) {
    return mockGetSamples();
  }

  const response = await safeFetch(apiUrl('/samples'), {
    method: 'GET',
    headers: buildAuthHeaders({ Accept: 'application/json' }),
    signal,
  });

  const raw = await handleResponse<unknown[]>(response);
  return Array.isArray(raw) ? raw.map(adaptBackendSample) : [];
}

/**
 * Envía un correo a analizar (modos pegar, muestra y eml).
 * POST /api/analyses
 */
export async function createAnalysis(
  payload: AnalizarPayload,
  signal?: AbortSignal,
): Promise<Analisis> {
  if (config.useMockApi) {
    return mockCreateAnalysis(payload, signal);
  }

  let response: Response;

  if (payload.modo === 'eml') {
    const formData = new FormData();
    formData.append('modo', 'eml');
    formData.append('archivo', payload.archivo);
    formData.append('dry_run', String(payload.dry_run ?? true));

    response = await safeFetch(apiUrl('/analyses'), {
      method: 'POST',
      headers: buildAuthHeaders({ Accept: 'application/json' }),
      body: formData,
      signal,
    });
  } else {
    const bodyObj =
      payload.modo === 'pegar' ? buildPegarRequestBody(payload) : buildMuestraRequestBody(payload);

    response = await safeFetch(apiUrl('/analyses'), {
      method: 'POST',
      headers: buildAuthHeaders({
        'Content-Type': 'application/json',
        Accept: 'application/json',
      }),
      body: JSON.stringify(bodyObj),
      signal,
    });
  }

  const raw = await handleResponse<unknown>(response);
  return adaptBackendAnalysis(raw);
}

/**
 * Extrae remitente, destinatario, asunto y cuerpo desde una captura usando Visión IA.
 * POST /api/analyses/extract-image
 */
export async function extractEmailFromImageApi(
  file: File,
  signal?: AbortSignal,
): Promise<ExtraccionImagenResultado> {
  if (config.useMockApi) {
    throw new ApiError(503, 'MODO_DEMO', 'Extracción con IA no disponible en modo demo.');
  }

  const formData = new FormData();
  formData.append('archivo', file);

  const response = await safeFetch(apiUrl('/analyses/extract-image'), {
    method: 'POST',
    headers: buildAuthHeaders({ Accept: 'application/json' }),
    body: formData,
    signal,
  });

  return handleResponse<ExtraccionImagenResultado>(response);
}

/**
 * Envía retroalimentación del analista sobre un análisis.
 * PATCH /api/analyses/:id/feedback
 */
export async function submitFeedback(
  id: string,
  feedback: FeedbackValor,
  signal?: AbortSignal,
): Promise<Analisis> {
  if (config.useMockApi) {
    return mockSubmitFeedback(id, feedback);
  }

  const response = await safeFetch(apiUrl(`/analyses/${encodeURIComponent(id)}/feedback`), {
    method: 'PATCH',
    headers: buildAuthHeaders({
      'Content-Type': 'application/json',
      Accept: 'application/json',
    }),
    body: JSON.stringify({ feedback }),
    signal,
  });

  const raw = await handleResponse<unknown>(response);
  return adaptBackendAnalysis(raw);
}

/**
 * Elimina un análisis por ID (204 sin cuerpo).
 * DELETE /api/analyses/:id
 */
export async function deleteAnalysis(id: string, signal?: AbortSignal): Promise<void> {
  if (config.useMockApi) {
    return mockDeleteAnalysis(id);
  }

  const response = await safeFetch(apiUrl(`/analyses/${encodeURIComponent(id)}`), {
    method: 'DELETE',
    headers: buildAuthHeaders({ Accept: 'application/json' }),
    signal,
  });

  if (!response.ok) {
    const isJson = response.headers.get('content-type')?.includes('application/json');
    let body: unknown = null;
    if (isJson) {
      try {
        body = await response.json();
      } catch {
        body = null;
      }
    }
    throw ApiError.fromResponseBody(response.status, body);
  }
}

/**
 * Exporta análisis filtrados en CSV UTF-8 con BOM.
 * GET /api/analyses/export.csv
 */
export async function exportAnalysesCsv(
  params: Omit<AnalisisListParams, 'pagina' | 'limite'> = {},
  signal?: AbortSignal,
): Promise<Blob> {
  if (config.useMockApi) {
    return mockExportAnalysesCsv(params);
  }

  const searchParams = buildAnalysesQueryParams(params, false);
  const query = searchParams.toString();
  const url = apiUrl(query ? `/analyses/export.csv?${query}` : '/analyses/export.csv');

  const response = await safeFetch(url, {
    method: 'GET',
    headers: buildAuthHeaders({ Accept: 'text/csv, application/json' }),
    signal,
  });

  if (!response.ok) {
    const isJson = response.headers.get('content-type')?.includes('application/json');
    let body: unknown = null;
    if (isJson) {
      try {
        body = await response.json();
      } catch {
        body = null;
      }
    }
    throw ApiError.fromResponseBody(response.status, body);
  }

  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.includes('text/html')) {
    throw new ApiError(
      503,
      'BACKEND_NO_DISPONIBLE',
      'El backend no responde o devolvió una respuesta no válida.',
    );
  }

  return response.blob();
}

/**
 * Consulta de estado y salud del backend (§5.2).
 * GET /api/health (sin X-API-Key).
 */
export async function getHealth(signal?: AbortSignal): Promise<{ estado: string; mongo?: string }> {
  const response = await safeFetch(apiUrl('/health'), {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });

  return handleResponse<{ estado: string; mongo?: string }>(response);
}

/**
 * Consulta el estado de integraciones externas (Mongo, VT, modelo, Gmail).
 * GET /api/integraciones
 */
export async function getIntegrations(signal?: AbortSignal): Promise<IntegracionesEstado> {
  if (config.useMockApi) {
    return mockGetIntegrations();
  }

  const response = await safeFetch(apiUrl('/integraciones'), {
    method: 'GET',
    headers: buildAuthHeaders({ Accept: 'application/json' }),
    signal,
  });

  return handleResponse<IntegracionesEstado>(response);
}

/**
 * Consulta el estado del job de Gmail.
 * GET /api/jobs/gmail
 */
export async function getGmailJobStatus(signal?: AbortSignal): Promise<GmailJobEstado> {
  if (config.useMockApi) {
    return mockGetGmailJobStatus();
  }

  const response = await safeFetch(apiUrl('/jobs/gmail'), {
    method: 'GET',
    headers: buildAuthHeaders({ Accept: 'application/json' }),
    signal,
  });

  return handleResponse<GmailJobEstado>(response);
}

/**
 * Dispara un ciclo manual del poller de Gmail en background.
 * POST /api/jobs/gmail/run
 */
export async function triggerGmailJob(signal?: AbortSignal): Promise<GmailJobEstado> {
  if (config.useMockApi) {
    return mockTriggerGmailJob();
  }

  const response = await safeFetch(apiUrl('/jobs/gmail/run'), {
    method: 'POST',
    headers: buildAuthHeaders({ Accept: 'application/json' }),
    signal,
  });

  return handleResponse<GmailJobEstado>(response);
}
