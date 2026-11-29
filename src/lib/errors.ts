import type { ApiErrorBody, ApiErrorDetail } from './types';

function normalizeErrorDetails(
  rawDetails: NonNullable<ApiErrorBody['error']>['detalles'],
): ApiErrorDetail[] {
  if (!Array.isArray(rawDetails)) return [];

  const result: ApiErrorDetail[] = [];
  for (const item of rawDetails) {
    if (!item || typeof item !== 'object') continue;
    if ('campo' in item && 'mensaje' in item) {
      result.push({
        campo: String(item.campo || 'solicitud'),
        mensaje: String(item.mensaje || 'Valor inválido'),
      });
    } else if ('msg' in item) {
      const locParts = Array.isArray(item.loc)
        ? item.loc.filter((part) => part !== 'body' && part !== 'query' && part !== 'path')
        : [];
      const campo = locParts.length > 0 ? locParts.map(String).join('.') : 'solicitud';
      result.push({
        campo,
        mensaje: String(item.msg || 'Valor inválido'),
      });
    }
  }
  return result;
}

/**
 * Representa un error retornado por la API REST conforme a §5.1 y OpenAPI.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly codigo: string;
  readonly detalles: ApiErrorDetail[];

  constructor(status: number, codigo: string, mensaje: string, detalles: ApiErrorDetail[] = []) {
    super(mensaje);
    this.name = 'ApiError';
    this.status = status;
    this.codigo = codigo;
    this.detalles = detalles;
  }

  static fromResponseBody(status: number, body: unknown): ApiError {
    const errorBody = body as ApiErrorBody | undefined;
    const codigo =
      errorBody?.error?.codigo ?? (status === 404 ? 'NO_ENCONTRADO' : 'ERROR_DESCONOCIDO');
    const mensaje =
      errorBody?.error?.mensaje ??
      (typeof errorBody?.detail === 'string'
        ? errorBody.detail
        : `Error de solicitud (HTTP ${status})`);
    const detalles = normalizeErrorDetails(errorBody?.error?.detalles);
    return new ApiError(status, codigo, mensaje, detalles);
  }
}

/**
 * Traduce un error de análisis en mensajes claros para el usuario (§4.2 + contrato backend).
 */
export function getAnalizarErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401 || error.codigo === 'NO_AUTENTICADO') {
      return 'No autenticado. Verifique la clave de API configurada.';
    }
    if (error.status === 404 || error.codigo === 'NO_ENCONTRADO') {
      return error.message || 'El recurso o caso de muestra solicitado no existe.';
    }
    if (error.status === 413 || error.codigo === 'ENTRADA_GRANDE') {
      return error.message || 'El correo o archivo supera el tamaño máximo permitido.';
    }
    if (error.status === 422) {
      if (error.detalles.length > 0) {
        const detalleTexto = error.detalles.map((d) => `${d.campo}: ${d.mensaje}`).join(', ');
        return `Revise los datos: ${detalleTexto}.`;
      }
      return `Revise los datos: ${error.message}.`;
    }
    if (error.status === 429) {
      return 'Demasiadas solicitudes. Espere 1 minuto.';
    }
    if (error.status === 502 || error.status === 504) {
      return 'El motor de análisis no respondió. Intente de nuevo.';
    }
    if (error.status === 503 && error.codigo === 'SERVICIO_NO_DISPONIBLE' && error.message) {
      return error.message;
    }
    if (error.status === 503 || error.codigo === 'BACKEND_NO_DISPONIBLE') {
      return 'El backend no responde. Verifique que el servicio esté activo.';
    }
    if (error.status === 500) {
      return 'Ocurrió un error inesperado. Intente de nuevo.';
    }
  }

  if (error instanceof DOMException && error.name === 'AbortError') {
    return 'Análisis cancelado por el usuario.';
  }

  return 'Ocurrió un error inesperado. Intente de nuevo.';
}
