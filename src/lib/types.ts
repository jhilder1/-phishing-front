/**
 * Definiciones de tipos del contrato de la API y modelo de dominio.
 * Alineado con el contrato PhishGuard-AI (OpenAPI spec 012) y el Modo Demo.
 */

export type Veredicto = 'malicioso' | 'sospechoso' | 'revision_manual' | 'sin_indicadores';

export type NivelSeveridad = 'Bajo' | 'Medio' | 'Alto' | 'Crítico';

export type SeveridadApi = 'Bajo' | 'Medio' | 'Alto' | 'Critico';

export type RutaAnalisis = 'reglas' | 'heuristica' | 'ia';

export type OrigenAnalisis = 'gmail' | 'api' | 'seed' | 'usuario';

export type ModoAnalisis = 'pegar' | 'eml' | 'muestra' | 'gmail';

export type Reputacion = 'maliciosa' | 'sospechosa' | 'limpia' | 'desconocida';

export type FeedbackValor = 'confirmado' | 'falso_positivo';

export type RangoMetricas = '7d' | '30d' | '90d';

export type AuthResult =
  | 'pass'
  | 'fail'
  | 'none'
  | 'neutral'
  | 'softfail'
  | 'permerror'
  | 'temperror'
  | 'desconocido'
  | (string & {});

export interface IndicadorAnalisis {
  codigo: string;
  descripcion: string;
  peso: number | null;
}

export interface BanderaAnalisis {
  codigo: string;
  severidad: string;
  puntos: number;
  detalle: string;
}

export interface AutenticacionCorreo {
  spf: AuthResult;
  dkim: AuthResult;
  dmarc: AuthResult;
}

export interface UrlAnalizada {
  url: string;
  reputacion: Reputacion;
  detalle_vt: Record<string, number> | null;
}

export interface AdjuntoAnalizado {
  nombre: string;
  tipo_real: string | null;
  sha256: string;
  tamano: number;
  reputacion: Reputacion;
}

export interface TicketJira {
  clave: string;
  url: string;
}

export interface AccionAnalisis {
  ejecutada: string | null;
  simulada: boolean;
}

export interface CorreoAnalisis {
  remitente: string;
  asunto: string;
  cuerpo_enmascarado: string;
}

export interface ResultadoAnalisis {
  score: number;
  score_genetico?: number | null;
  ruta: RutaAnalisis;
  es_phishing: boolean;
  veredicto: Veredicto;
  nivel_severidad: NivelSeveridad;
  resumen: string;
  analisis_tecnico: string;
  justificacion_veredicto: string;
  indicadores: IndicadorAnalisis[];
  banderas?: BanderaAnalisis[];
  reglas_aplicadas?: string[];
  verificaciones_incompletas?: string[];
  autenticacion?: AutenticacionCorreo;
  urls?: UrlAnalizada[];
  adjuntos?: AdjuntoAnalizado[];
  version_pesos?: string;
  version_modelo?: string;
  ticket?: TicketJira | null;
}

export interface Analisis {
  id: string;
  origen: OrigenAnalisis;
  modo: ModoAnalisis;
  muestra_id?: string;
  creado_en: string;
  duracion_ms: number;
  correo: CorreoAnalisis;
  resultado: ResultadoAnalisis;
  accion?: AccionAnalisis;
  retroalimentacion?: FeedbackValor | null;
}

export interface AnalisisListItem {
  id: string;
  origen?: OrigenAnalisis;
  modo?: ModoAnalisis;
  creado_en: string;
  correo: {
    asunto: string;
    remitente: string;
  };
  resultado: {
    veredicto: Veredicto;
    score: number;
    nivel_severidad?: NivelSeveridad;
    ruta?: RutaAnalisis;
  };
  retroalimentacion?: FeedbackValor | null;
}

export interface AnalisisListResponse {
  items: AnalisisListItem[];
  total: number;
  pagina: number;
  limite: number;
  paginas: number;
}

export interface AnalisisListParams {
  veredicto?: Veredicto[];
  severidad?: SeveridadApi[];
  q?: string;
  desde?: string;
  hasta?: string;
  pagina?: number;
  limite?: number;
}

export interface MetricasPorDia {
  fecha: string; // YYYY-MM-DD
  total?: number;
  malicioso: number;
  sospechoso: number;
  revision_manual?: number;
  sin_indicadores: number;
}

export interface TopIndicador {
  codigo: string;
  descripcion: string;
  conteo: number;
}

export interface MetricasResumen {
  rango?: RangoMetricas;
  desde: string;
  hasta: string;
  total: number;
  por_veredicto: {
    malicioso: number;
    sospechoso: number;
    revision_manual?: number;
    sin_indicadores: number;
  };
  por_ruta?: Record<string, number>;
  pct_sin_llm: number;
  duracion_media_ms: number;
  por_dia: MetricasPorDia[];
  top_indicadores: TopIndicador[];
  tasa_falsos_positivos?: number | null;
  consultas_vt?: number;
  aciertos_cache_pct?: number;
  revision_manual_total?: number;
}

export interface MuestraCaso {
  id: string;
  titulo: string;
  descripcion: string;
  remitente: string;
  asunto: string;
  cuerpo: string;
  cabeceras?: string;
}

export interface AnalizarModoPegarPayload {
  modo: 'pegar';
  remitente: string;
  destinatario?: string;
  asunto: string;
  cuerpo: string;
  html?: string;
  cabeceras?: string;
  dry_run?: boolean;
}

export interface AnalizarModoMuestraPayload {
  modo: 'muestra';
  muestra_id: string;
  dry_run?: boolean;
}

export interface AnalizarModoEmlPayload {
  modo: 'eml';
  archivo: File;
  dry_run?: boolean;
}

export type AnalizarPayload =
  AnalizarModoPegarPayload | AnalizarModoMuestraPayload | AnalizarModoEmlPayload;

export interface EstadoIntegracion {
  estado: 'ok' | 'degradado' | (string & {});
  modo?: string;
  correo?: string;
}

export interface ExtraccionImagenResultado {
  remitente: string;
  destinatario: string;
  asunto: string;
  cuerpo: string;
  urls_detectadas: string[];
  advertencias: string[];
  confianza: number;
  proveedor: string;
  modelo: string;
}

export interface IntegracionesEstado {
  mongo: EstadoIntegracion;
  virustotal: EstadoIntegracion;
  modelo: EstadoIntegracion;
  gmail: EstadoIntegracion;
  [key: string]: EstadoIntegracion;
}

export interface GmailJobEstado {
  ultimo_ciclo: string | null;
  pendientes: number;
  fallidos: number;
  procesados?: number;
  en_curso?: boolean;
  estado?: string;
}

export interface ApiErrorDetail {
  campo: string;
  mensaje: string;
}

export interface ApiErrorBody {
  error?: {
    codigo?: string;
    mensaje?: string;
    detalles?: Array<ApiErrorDetail | { loc?: unknown[]; msg?: string; type?: string }> | null;
  };
  detail?: string;
}
