import { describe, expect, it } from 'vitest';
import {
  adaptBackendAnalysis,
  adaptBackendListResponse,
  adaptBackendMetrics,
  adaptBackendSample,
  buildAnalysesQueryParams,
  buildMuestraRequestBody,
  buildPegarRequestBody,
  parseHeadersStringToRecord,
} from './apiAdapters';

describe('Adaptadores del contrato backend (apiAdapters.ts)', () => {
  it('parsea cabeceras en texto a diccionario en minúsculas e incluye from', () => {
    const parsed = parseHeadersStringToRecord(
      'Received: from mail.evil.com\nSubject: Verify access\nX-Custom: uno',
      'attacker@evil.com',
    );

    expect(parsed).toEqual({
      received: 'from mail.evil.com',
      subject: 'Verify access',
      'x-custom': 'uno',
      from: 'attacker@evil.com',
    });
  });

  it('construye payloads reales para modo pegar y modo muestra', () => {
    const pegarBody = buildPegarRequestBody({
      modo: 'pegar',
      remitente: 'soporte@banco.com',
      destinatario: 'victima@empresa.com',
      asunto: 'Urgente',
      cuerpo: 'Ingrese aquí',
      cabeceras: 'Reply-To: otro@evil.com',
      dry_run: true,
    });

    expect(pegarBody).toEqual({
      modo: 'pegar',
      from: 'soporte@banco.com',
      to: 'victima@empresa.com',
      subject: 'Urgente',
      text: 'Ingrese aquí',
      headers: {
        'reply-to': 'otro@evil.com',
        from: 'soporte@banco.com',
      },
      dry_run: true,
    });

    const muestraBody = buildMuestraRequestBody({
      modo: 'muestra',
      muestra_id: 'malicious',
      dry_run: false,
    });

    expect(muestraBody).toEqual({
      modo: 'muestra',
      muestra: 'malicious',
      dry_run: false,
    });
  });

  it('construye query params repetibles para veredicto y severidad sin enviar orden', () => {
    const params = buildAnalysesQueryParams({
      veredicto: ['malicioso', 'revision_manual'],
      severidad: ['Critico', 'Alto'],
      q: 'factura',
      pagina: 2,
      limite: 20,
    });

    expect(params.getAll('veredicto')).toEqual(['malicioso', 'revision_manual']);
    expect(params.getAll('severidad')).toEqual(['Critico', 'Alto']);
    expect(params.get('q')).toBe('factura');
    expect(params.get('pagina')).toBe('2');
    expect(params.get('limite')).toBe('20');
    expect(params.has('orden')).toBe(false);
  });

  it('adapta AnalisisResponse real (incluyendo api_* IDs, Critico sin tilde y campos forenses)', () => {
    const raw = {
      id: 'api_7617204745',
      origen: 'api',
      modo: 'muestra',
      creado_en: '2026-11-29T18:59:01.647072Z',
      duracion_ms: 3013,
      correo: {
        remitente: 'attacker@evil.com',
        asunto: 'Verify access',
        cuerpo_enmascarado: 'Click here: http://phish.com/login',
      },
      resultado: {
        score: 100,
        score_genetico: 90,
        ruta: 'reglas',
        es_phishing: true,
        veredicto: 'malicioso',
        nivel_severidad: 'Critico',
        resumen: 'Alerta perimetral automática.',
        analisis_tecnico: 'Análisis algorítmico completado.',
        justificacion_veredicto: 'Bloqueo preventivo.',
        indicadores: [{ codigo: 'dominio_externo', descripcion: '', peso: 1.0 }],
        banderas: [
          {
            codigo: 'URL_HTTP_SIN_CIFRADO',
            severidad: 'urls',
            puntos: 5,
            detalle: 'urls:URL_HTTP_SIN_CIFRADO',
          },
        ],
        reglas_aplicadas: ['R1'],
        verificaciones_incompletas: [],
        autenticacion: { spf: 'fail', dkim: 'desconocido', dmarc: 'none' },
        urls: [
          {
            url: 'http://phish.com/login',
            reputacion: 'desconocida',
            detalle_vt: null,
          },
        ],
        adjuntos: [],
        version_pesos: 'v1',
        version_modelo: 'clasificador_v1',
        ticket: null,
      },
      accion: { ejecutada: null, simulada: true },
      retroalimentacion: null,
    };

    const adapted = adaptBackendAnalysis(raw);
    expect(adapted.id).toBe('api_7617204745');
    expect(adapted.resultado.nivel_severidad).toBe('Crítico');
    expect(adapted.resultado.ruta).toBe('reglas');
    expect(adapted.resultado.score_genetico).toBe(90);
    expect(adapted.resultado.indicadores[0]?.descripcion).toBe('Dominio externo');
    expect(adapted.resultado.autenticacion?.spf).toBe('fail');
    expect(adapted.resultado.urls).toHaveLength(1);
    expect(adapted.accion?.simulada).toBe(true);
  });

  it('adapta AnalisisPaginadoResponse calculando paginas desde total y limite', () => {
    const list = adaptBackendListResponse({
      items: [
        {
          id: '1a1e584acb0521ef',
          origen: 'gmail',
          modo: 'pegar',
          creado_en: '2026-11-17T05:19:10.859306Z',
          duracion_ms: 17485,
          correo: { remitente: '', asunto: '', cuerpo_enmascarado: '' },
          resultado: {
            score: 5,
            ruta: 'heuristica',
            es_phishing: false,
            veredicto: 'sin_indicadores',
            nivel_severidad: 'Bajo',
            resumen: '',
          },
        },
      ],
      pagina: 1,
      limite: 20,
      total: 45,
    });

    expect(list.paginas).toBe(3);
    expect(list.items[0]?.id).toBe('1a1e584acb0521ef');
    expect(list.items[0]?.resultado.nivel_severidad).toBe('Bajo');
  });

  it('adapta MetricasResponse del backend (pct_sin_modelo e indicadores_frecuentes)', () => {
    const adapted = adaptBackendMetrics({
      rango: '30d',
      total: 22,
      por_veredicto: { sospechoso: 2, sin_indicadores: 15, malicioso: 5 },
      por_ruta: { heuristica: 19, reglas: 2, ia: 1 },
      pct_sin_modelo: 95.45,
      duracion_media_ms: 39438.32,
      por_dia: [
        {
          fecha: '2026-11-28',
          total: 15,
          malicioso: 4,
          sospechoso: 1,
          revision_manual: 0,
          sin_indicadores: 10,
        },
      ],
      indicadores_frecuentes: [{ codigo: 'dominio_externo', descripcion: '', frecuencia: 4 }],
      tasa_falsos_positivos: null,
      consultas_vt: 0,
      aciertos_cache_pct: 0.0,
      revision_manual_total: 0,
    });

    expect(adapted.pct_sin_llm).toBe(95.45);
    expect(adapted.por_veredicto.revision_manual).toBe(0);
    expect(adapted.top_indicadores[0]).toEqual({
      codigo: 'dominio_externo',
      descripcion: 'Dominio externo',
      conteo: 4,
    });
    expect(adapted.desde).toBe('2026-11-28');
    expect(adapted.hasta).toBe('2026-11-28');
  });

  it('adapta MuestraResponse del backend extrayendo subject, from y textBody del JSON contenido', () => {
    const sample = adaptBackendSample({
      id: 'malicious',
      nombre: 'Verify access',
      descripcion: 'Fixture: malicious',
      contenido: JSON.stringify({
        _test: {
          name: 'malicious',
          description: 'Phishing email from external domain with login keyword.',
        },
        subject: 'Verify access',
        headers: JSON.stringify({ from: 'attacker@evil.com' }),
        textBody: 'Click here: http://phish.com/login',
      }),
    });

    expect(sample.id).toBe('malicious');
    expect(sample.titulo).toBe('Verify access');
    expect(sample.remitente).toBe('attacker@evil.com');
    expect(sample.asunto).toBe('Verify access');
    expect(sample.cuerpo).toBe('Click here: http://phish.com/login');
    expect(sample.descripcion).toBe('Phishing email from external domain with login keyword.');
  });
});
