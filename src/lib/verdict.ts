import type { NivelSeveridad, SeveridadApi, Veredicto } from './types';

/**
 * Calcula el veredicto del análisis según la regla de negocio §6.1:
 * 1. es_phishing = true -> malicioso ("Malicioso")
 * 2. es_phishing = false y score >= 30 -> sospechoso ("Sospechoso")
 * 3. es_phishing = false y score < 30 -> sin_indicadores ("Sin indicadores")
 *
 * CRÍTICO: La palabra "Seguro" está PROHIBIDA en la interfaz (§6.1).
 */
export function calcularVeredicto(esPhishing: boolean, score: number): Veredicto {
  if (esPhishing) {
    return 'malicioso';
  }
  if (score >= 30) {
    return 'sospechoso';
  }
  return 'sin_indicadores';
}

/**
 * Normaliza y valida el nivel de severidad (§6.1 + contrato API sin tilde).
 * Permitidos: Bajo, Medio, Alto, Crítico (y Critico / critico).
 * Cualquier otro valor se normaliza a Medio.
 */
export function normalizarSeveridad(severidad?: string): NivelSeveridad {
  if (!severidad) return 'Medio';
  const trimmed = severidad.trim();
  if (trimmed === 'Critico' || trimmed === 'critico' || trimmed === 'Crítico') {
    return 'Crítico';
  }
  const permitidos: NivelSeveridad[] = ['Bajo', 'Medio', 'Alto', 'Crítico'];
  if (permitidos.includes(trimmed as NivelSeveridad)) {
    return trimmed as NivelSeveridad;
  }
  return 'Medio';
}

/**
 * Convierte la severidad de UI al enum esperado por los query params del backend (`Critico` sin tilde).
 */
export function toApiSeveridad(severidad: NivelSeveridad): SeveridadApi {
  return severidad === 'Crítico' ? 'Critico' : severidad;
}
