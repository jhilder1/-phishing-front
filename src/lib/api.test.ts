import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createAnalysis,
  deleteAnalysis,
  exportAnalysesCsv,
  extractEmailFromImageApi,
  getAnalysis,
  getGmailJobStatus,
  getIntegrations,
  getMetricsSummary,
  getSamples,
  listAnalyses,
  submitFeedback,
  triggerGmailJob,
} from './api';
import { setMockApiOverride } from './config';
import { ApiError } from './errors';

describe('API client (contratos reales y fallos de red)', () => {
  beforeEach(() => {
    // Forzar modo producción/no-mock para ejercitar safeFetch, adaptadores y handleResponse
    setMockApiOverride(false);
  });

  afterEach(() => {
    setMockApiOverride(null);
    vi.restoreAllMocks();
  });

  it('lanza ApiError(503) cuando el endpoint devuelve HTML en vez de JSON (ej. SPA fallback)', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('<!DOCTYPE html><html><body>Spa Fallback</body></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      }),
    );

    await expect(getSamples()).rejects.toThrow(ApiError);
  });

  it('lanza ApiError(503) cuando fetch sufre error de conexión/red', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new TypeError('Failed to fetch'));

    await expect(getMetricsSummary()).rejects.toThrow(ApiError);
  });

  it('lanza ApiError(503) cuando getAnalysis recibe respuesta 200 no JSON', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('<html>Error</html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      }),
    );

    await expect(getAnalysis('api_7617204745')).rejects.toThrow(ApiError);
  });

  it('envía ?rango=30d en getMetricsSummary y adapta la respuesta real', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          rango: '30d',
          total: 5,
          por_veredicto: { malicioso: 2, sin_indicadores: 3 },
          pct_sin_modelo: 80.0,
          duracion_media_ms: 1500,
          por_dia: [],
          indicadores_frecuentes: [{ codigo: 'urgencia', descripcion: '', frecuencia: 2 }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const metrics = await getMetricsSummary('30d');
    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringContaining('/api/metrics/summary?rango=30d'),
      expect.objectContaining({ method: 'GET' }),
    );
    expect(metrics.pct_sin_llm).toBe(80.0);
    expect(metrics.top_indicadores[0]?.conteo).toBe(2);
  });

  it('envía parámetros repetibles en listAnalyses y calcula paginas', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          items: [],
          pagina: 1,
          limite: 20,
          total: 42,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const res = await listAnalyses({
      veredicto: ['malicioso', 'sospechoso'],
      severidad: ['Critico'],
      q: 'cuenta',
      limite: 20,
    });

    const calledUrl = String(fetchSpy.mock.calls[0]?.[0]);
    expect(calledUrl).toContain('veredicto=malicioso&veredicto=sospechoso');
    expect(calledUrl).toContain('severidad=Critico');
    expect(calledUrl).toContain('q=cuenta');
    expect(res.paginas).toBe(3);
  });

  it('envía payload correcto para pegar, muestra y multipart eml en createAnalysis', async () => {
    const sampleResponse = () =>
      new Response(
        JSON.stringify({
          id: 'api_12345678',
          origen: 'api',
          modo: 'pegar',
          creado_en: '2026-11-29T18:00:00Z',
          duracion_ms: 1000,
          correo: { remitente: 'a@b.com', asunto: 'Hola', cuerpo_enmascarado: 'Texto' },
          resultado: {
            score: 15,
            ruta: 'heuristica',
            es_phishing: false,
            veredicto: 'sin_indicadores',
            nivel_severidad: 'Bajo',
            resumen: 'Ok',
            indicadores: [],
          },
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } },
      );

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(sampleResponse())
      .mockResolvedValueOnce(sampleResponse());

    await createAnalysis({
      modo: 'pegar',
      remitente: 'a@b.com',
      asunto: 'Hola',
      cuerpo: 'Texto',
      dry_run: true,
    });

    const firstBody = JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body));
    expect(firstBody).toMatchObject({
      modo: 'pegar',
      from: 'a@b.com',
      subject: 'Hola',
      text: 'Texto',
      dry_run: true,
    });

    const file = new File(['From: a@b.com\nSubject: Hi\n\nBody'], 'test.eml', {
      type: 'message/rfc822',
    });
    await createAnalysis({ modo: 'eml', archivo: file, dry_run: true });
    expect(fetchSpy.mock.calls[1]?.[1]?.body).toBeInstanceOf(FormData);
  });

  it('soporta submitFeedback (PATCH), deleteAnalysis (204), exportAnalysesCsv e integraciones/jobs', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 'api_12345678',
            origen: 'api',
            modo: 'pegar',
            creado_en: '2026-11-29T18:00:00Z',
            duracion_ms: 1000,
            correo: { remitente: 'a@b.com', asunto: 'Hola', cuerpo_enmascarado: 'Texto' },
            resultado: {
              score: 80,
              ruta: 'ia',
              es_phishing: true,
              veredicto: 'malicioso',
              nivel_severidad: 'Alto',
              resumen: 'Phishing',
              indicadores: [],
            },
            retroalimentacion: 'falso_positivo',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(
        new Response('id,veredicto\napi_1,malicioso', {
          status: 200,
          headers: { 'Content-Type': 'text/csv; charset=utf-8' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            mongo: { estado: 'ok' },
            virustotal: { estado: 'ok', modo: 'public' },
            modelo: { estado: 'ok' },
            gmail: { estado: 'degradado' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ultimo_ciclo: null, pendientes: 0, fallidos: 0 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: {
              codigo: 'SERVICIO_NO_DISPONIBLE',
              mensaje: 'gmail no disponible temporalmente.',
            },
          }),
          { status: 503, headers: { 'Content-Type': 'application/json' } },
        ),
      );

    const fb = await submitFeedback('api_12345678', 'falso_positivo');
    expect(fb.retroalimentacion).toBe('falso_positivo');

    await expect(deleteAnalysis('api_12345678')).resolves.toBeUndefined();

    const csvBlob = await exportAnalysesCsv({ q: 'hola' });
    expect(csvBlob.size).toBeGreaterThan(0);
    expect(csvBlob.type).toContain('text/csv');
    expect(String(fetchSpy.mock.calls[2]?.[0])).toContain('/api/analyses/export.csv?q=hola');

    const integrations = await getIntegrations();
    expect(integrations.mongo.estado).toBe('ok');

    const gmail = await getGmailJobStatus();
    expect(gmail.pendientes).toBe(0);

    await expect(triggerGmailJob()).rejects.toMatchObject({
      status: 503,
      codigo: 'SERVICIO_NO_DISPONIBLE',
    });
  });

  it('envía multipart/form-data a POST /api/analyses/extract-image en extractEmailFromImageApi', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          remitente: 'direccion.ingesistemas@ucaldas.edu.co',
          destinatario: 'gestudiantes.ingenieriasistemas.d@ucaldas.edu.co',
          asunto: 'Cupo en la opcional',
          cuerpo: 'PARA: TODOS LOS ESTUDIANTES',
          urls_detectadas: [],
          advertencias: [],
          confianza: 96,
          proveedor: 'gemini',
          modelo: 'gemini-2.5-flash-lite',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const file = new File(['png-bytes'], 'captura.png', { type: 'image/png' });
    const extracted = await extractEmailFromImageApi(file);

    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringContaining('/api/analyses/extract-image'),
      expect.objectContaining({
        method: 'POST',
        body: expect.any(FormData),
      }),
    );
    expect(extracted.remitente).toBe('direccion.ingesistemas@ucaldas.edu.co');
    expect(extracted.destinatario).toBe('gestudiantes.ingenieriasistemas.d@ucaldas.edu.co');
    expect(extracted.proveedor).toBe('gemini');
  });
});
