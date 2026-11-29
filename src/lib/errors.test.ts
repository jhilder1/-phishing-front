import { describe, expect, it } from 'vitest';
import { ApiError, getAnalizarErrorMessage } from './errors';

describe('Manejo de errores de API (§4.2, §5.1 y OpenAPI)', () => {
  it('instancia ApiError desde la respuesta JSON estándar y formato Pydantic/FastAPI', () => {
    const error = ApiError.fromResponseBody(422, {
      error: {
        codigo: 'VALIDACION',
        mensaje: 'Error de prueba',
        detalles: [{ campo: 'asunto', mensaje: 'Muy corto' }],
      },
    });

    expect(error.status).toBe(422);
    expect(error.codigo).toBe('VALIDACION');
    expect(error.detalles).toHaveLength(1);
    expect(error.detalles[0]?.campo).toBe('asunto');

    const fastApiErr = ApiError.fromResponseBody(422, {
      error: {
        codigo: 'VALIDACION',
        mensaje: 'La solicitud no pasó la validación.',
        detalles: [{ type: 'missing', loc: ['query', 'rango'], msg: 'Field required' }],
      },
    });
    expect(fastApiErr.detalles[0]).toEqual({
      campo: 'rango',
      mensaje: 'Field required',
    });
  });

  it('traduce códigos 401, 404, 413, 422, 429, 502, 504, 503 y 500', () => {
    expect(getAnalizarErrorMessage(new ApiError(401, 'NO_AUTENTICADO', 'Unauthorized'))).toMatch(
      /No autenticado/i,
    );
    expect(getAnalizarErrorMessage(new ApiError(404, 'NO_ENCONTRADO', 'Muestra no existe'))).toBe(
      'Muestra no existe',
    );
    expect(
      getAnalizarErrorMessage(new ApiError(413, 'ENTRADA_GRANDE', 'Archivo supera 25 MB')),
    ).toBe('Archivo supera 25 MB');

    const err422 = new ApiError(422, 'VALIDACION', 'Error', [
      { campo: 'asunto', mensaje: 'Obligatorio' },
    ]);
    expect(getAnalizarErrorMessage(err422)).toBe('Revise los datos: asunto: Obligatorio.');

    expect(getAnalizarErrorMessage(new ApiError(429, 'DEMASIADAS_SOLICITUDES', 'Rate limit'))).toBe(
      'Demasiadas solicitudes. Espere 1 minuto.',
    );
    expect(getAnalizarErrorMessage(new ApiError(502, 'MOTOR_ERROR', 'Error motor'))).toBe(
      'El motor de análisis no respondió. Intente de nuevo.',
    );
    expect(getAnalizarErrorMessage(new ApiError(504, 'MOTOR_TIMEOUT', 'Timeout motor'))).toBe(
      'El motor de análisis no respondió. Intente de nuevo.',
    );
    expect(
      getAnalizarErrorMessage(
        new ApiError(503, 'SERVICIO_NO_DISPONIBLE', 'gmail no disponible temporalmente.'),
      ),
    ).toBe('gmail no disponible temporalmente.');
    expect(getAnalizarErrorMessage(new ApiError(500, 'ERROR_INTERNO', 'Error interno'))).toBe(
      'Ocurrió un error inesperado. Intente de nuevo.',
    );
  });

  it('maneja cancelación de petición por el usuario', () => {
    const abortErr = new DOMException('Aborted', 'AbortError');
    expect(getAnalizarErrorMessage(abortErr)).toBe('Análisis cancelado por el usuario.');
  });
});
