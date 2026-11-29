import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  CheckIcon,
  ExternalLinkIcon,
  EyeIcon,
  LinkIcon,
  PaperclipIcon,
  ShieldIcon,
  ThumbsDownIcon,
  ThumbsUpIcon,
  TrashIcon,
  WarningIcon,
} from '@/components/Icons';
import { ScoreMeter } from '@/components/ScoreMeter';
import { ErrorState, LoadingState } from '@/components/StateView';
import { deleteAnalysis, getAnalysis, submitFeedback } from '@/lib/api';
import { ApiError, getAnalizarErrorMessage } from '@/lib/errors';
import {
  formatAuthLabel,
  formatBytes,
  formatDateTime,
  formatDurationSeconds,
  formatPesoIndicador,
  getReputacionLabel,
  getRutaLabel,
  getVeredictoLabel,
} from '@/lib/format';
import { routes } from '@/lib/routes';
import type { Analisis, FeedbackValor } from '@/lib/types';
import { NotFoundPage } from './NotFoundPage';

// Acepta ObjectId (24 hex), IDs de Gmail (16 hex) e IDs de API (api_<hex/número>)
const VALID_ANALYSIS_ID_REGEX = /^(?:[a-f0-9]{16}|[a-f0-9]{24}|api_[a-zA-Z0-9_-]{4,64})$/i;
const PREVIEW_CHAR_LIMIT = 2000;

function isSafeHttpUrl(rawUrl: string): boolean {
  return /^https?:\/\//i.test(rawUrl.trim());
}

function getAuthToneClass(status: string): string {
  const norm = status.toLowerCase();
  if (norm === 'pass') return 'auth-badge--pass';
  if (norm === 'fail' || norm === 'softfail' || norm === 'permerror') return 'auth-badge--fail';
  return 'auth-badge--neutral';
}

interface CitizenGuidance {
  title: string;
  tone: 'malicious' | 'suspicious' | 'review' | 'clean';
  steps: string[];
}

function getCitizenGuidance(veredicto: string): CitizenGuidance {
  if (veredicto === 'malicioso') {
    return {
      title: 'Alto riesgo: no interactúe con este correo',
      tone: 'malicious',
      steps: [
        'No haga clic en ningún enlace ni descargue archivos adjuntos.',
        'No comparta contraseñas, códigos bancarios ni fotos de su tarjeta.',
        'Marque el mensaje como phishing o spam y elimínelo de su bandeja.',
      ],
    };
  }
  if (veredicto === 'sospechoso') {
    return {
      title: 'Precaución: verifique el origen antes de responder',
      tone: 'suspicious',
      steps: [
        'Confirme por un canal oficial (teléfono o web oficial) si el remitente es real.',
        'Evite abrir enlaces hasta comprobar que el dominio pertenece a la entidad.',
        'Si le piden dinero, claves o datos personales, trátelo como posible engaño.',
      ],
    };
  }
  if (veredicto === 'revision_manual') {
    return {
      title: 'Requiere revisión adicional antes de confiar',
      tone: 'review',
      steps: [
        'Algunas comprobaciones automáticas no pudieron completarse.',
        'No abra enlaces ni adjuntos hasta validar manualmente al remitente.',
        'Si es un correo laboral o institucional, consulte con soporte antes de actuar.',
      ],
    };
  }
  return {
    title: 'No se detectaron señales conocidas de phishing',
    tone: 'clean',
    steps: [
      'El análisis no encontró indicadores habituales de fraude en este correo.',
      'Mantenga precaución si el mensaje solicita dinero, contraseñas o datos bancarios.',
      'Verifique siempre que la dirección del remitente coincida con el contacto esperado.',
    ],
  };
}

/**
 * P04 · Detalle de análisis (§4.3 + acciones del analista y forense completo).
 */
export function AnalysisDetailPage() {
  const { id = '' } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const isIdFormatValid = VALID_ANALYSIS_ID_REGEX.test(id);

  const [analysis, setAnalysis] = useState<Analisis | null>(null);
  const [loading, setLoading] = useState(true);
  const [isNotFound, setIsNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showFullEmail, setShowFullEmail] = useState(false);

  // Retroalimentación y borrado
  const [feedbackBusy, setFeedbackBusy] = useState(false);
  const [actionNotice, setActionNotice] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);

  const fetchAnalysis = async (analysisId: string) => {
    setLoading(true);
    setError(null);
    setIsNotFound(false);

    try {
      const data = await getAnalysis(analysisId);
      if (!data || typeof data !== 'object') {
        throw new ApiError(
          503,
          'BACKEND_NO_DISPONIBLE',
          'El backend no responde o devolvió datos inválidos.',
        );
      }
      setAnalysis(data);
    } catch (err: unknown) {
      if (err instanceof ApiError && err.status === 404) {
        setIsNotFound(true);
      } else if (
        err instanceof ApiError &&
        (err.status === 503 ||
          err.status === 502 ||
          err.status === 504 ||
          err.codigo === 'BACKEND_NO_DISPONIBLE')
      ) {
        setError('El backend no responde. Verifique que el servicio esté activo.');
      } else {
        setError('No se pudo cargar el análisis.');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isIdFormatValid) {
      fetchAnalysis(id);
    } else {
      setLoading(false);
      setIsNotFound(true);
    }
  }, [id, isIdFormatValid]);

  const handleFeedback = async (value: FeedbackValor) => {
    if (!analysis || feedbackBusy) return;
    setFeedbackBusy(true);
    setActionNotice(null);
    try {
      const updated = await submitFeedback(analysis.id, value);
      setAnalysis(updated);
      setActionNotice({
        type: 'success',
        message:
          value === 'confirmado'
            ? 'Retroalimentación guardada: veredicto confirmado.'
            : 'Retroalimentación guardada: marcado como falso positivo.',
      });
    } catch (err: unknown) {
      setActionNotice({
        type: 'error',
        message: getAnalizarErrorMessage(err),
      });
    } finally {
      setFeedbackBusy(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!analysis || deleteBusy) return;
    setDeleteBusy(true);
    setActionNotice(null);
    try {
      await deleteAnalysis(analysis.id);
      navigate(routes.history);
    } catch (err: unknown) {
      setActionNotice({
        type: 'error',
        message: getAnalizarErrorMessage(err),
      });
      setDeleteBusy(false);
      setConfirmingDelete(false);
    }
  };

  const handleCopySummary = async () => {
    if (!analysis) return;
    const guidance = getCitizenGuidance(analysis.resultado?.veredicto ?? 'sin_indicadores');
    const summaryText = [
      `Resultado Detector de Phishing: ${getVeredictoLabel(analysis.resultado.veredicto)} (Score ${analysis.resultado.score}/100)`,
      `Remitente: ${analysis.correo.remitente || 'No especificado'}`,
      `Asunto: ${analysis.correo.asunto || '(Sin asunto)'}`,
      `Recomendación: ${guidance.title}`,
    ].join('\n');

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(summaryText);
        setCopiedSummary(true);
        window.setTimeout(() => setCopiedSummary(false), 2000);
        return;
      }
    } catch {
      // Fallback clásico de portapapeles
    }

    try {
      const textarea = document.createElement('textarea');
      textarea.value = summaryText;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.left = '-9999px';
      document.body.appendChild(textarea);
      textarea.select();
      const ok = typeof document.execCommand === 'function' && document.execCommand('copy');
      document.body.removeChild(textarea);
      if (ok) {
        setCopiedSummary(true);
        window.setTimeout(() => setCopiedSummary(false), 2000);
      }
    } catch {
      // Ignorar si el navegador restringe portapapeles
    }
  };

  // AC-DET-05: id inválido o recurso inexistente en la API muestra G01
  if (!isIdFormatValid || isNotFound) {
    return <NotFoundPage />;
  }

  if (loading) {
    return (
      <section className="analysis-detail-page" aria-busy="true">
        <LoadingState message="Cargando análisis…" />
      </section>
    );
  }

  if (error || !analysis) {
    return (
      <section className="analysis-detail-page">
        <ErrorState
          message={error ?? 'No se pudo cargar el análisis.'}
          onRetry={() => fetchAnalysis(id)}
        />
      </section>
    );
  }

  const veredicto = analysis.resultado?.veredicto ?? 'sin_indicadores';
  const veredictoLabel = getVeredictoLabel(veredicto);
  const citizenGuidance = getCitizenGuidance(veredicto);

  let VerdictIcon = CheckIcon;
  let verdictClass = 'verdict-heading--clean';
  if (veredicto === 'malicioso') {
    VerdictIcon = ShieldIcon;
    verdictClass = 'verdict-heading--malicious';
  } else if (veredicto === 'sospechoso') {
    VerdictIcon = WarningIcon;
    verdictClass = 'verdict-heading--suspicious';
  } else if (veredicto === 'revision_manual') {
    VerdictIcon = EyeIcon;
    verdictClass = 'verdict-heading--review';
  }

  const emailBody = analysis.correo?.cuerpo_enmascarado || '';
  const isEmailLong = emailBody.length > PREVIEW_CHAR_LIMIT;
  const displayedEmail =
    !showFullEmail && isEmailLong ? `${emailBody.slice(0, PREVIEW_CHAR_LIMIT)}…` : emailBody;

  const banderas = analysis.resultado?.banderas ?? [];
  const reglasAplicadas = analysis.resultado?.reglas_aplicadas ?? [];
  const verificacionesIncompletas = analysis.resultado?.verificaciones_incompletas ?? [];
  const urls = analysis.resultado?.urls ?? [];
  const adjuntos = analysis.resultado?.adjuntos ?? [];
  const auth = analysis.resultado?.autenticacion;
  const ticket = analysis.resultado?.ticket;

  return (
    <article className="analysis-detail-page" data-testid="analysis-detail">
      {/* P04-E1: Migas */}
      <nav className="breadcrumbs" aria-label="Miga de pan">
        <Link to={routes.history}>Historial</Link>
        <span aria-hidden="true" className="breadcrumbs__separator">
          {' '}
          /{' '}
        </span>
        <span className="breadcrumbs__current">Análisis {id.slice(0, 8)}</span>
      </nav>

      <header className="analysis-detail-header">
        {/* P04-E2: Veredicto (h1 con color e icono) */}
        <h1 className={`verdict-heading ${verdictClass}`} data-testid="verdict-heading">
          <VerdictIcon size={32} className="verdict-heading__icon" />
          <span>{veredictoLabel}</span>
        </h1>

        {/* Metadatos de severidad, ruta y contexto */}
        <div className="analysis-meta-tags">
          {/* P04-E4: Severidad */}
          <span
            className={`meta-pill meta-pill--sev-${analysis.resultado.nivel_severidad.toLowerCase()}`}
            data-testid="p04-e4"
          >
            Severidad: {analysis.resultado.nivel_severidad}
          </span>
          {/* P04-E5: Ruta */}
          <span className="meta-pill meta-pill--route" data-testid="p04-e5">
            {getRutaLabel(analysis.resultado.ruta)}
          </span>
          {typeof analysis.resultado.score_genetico === 'number' && (
            <span className="meta-pill" data-testid="meta-genetic-score">
              Score genético: {analysis.resultado.score_genetico}
            </span>
          )}
          <span className="meta-pill">
            Modo: {analysis.modo} · Origen: {analysis.origen}
          </span>
          {analysis.accion && (
            <span className="meta-pill">
              {analysis.accion.simulada
                ? 'Solo evaluación'
                : `Acción: ${analysis.accion.ejecutada ?? 'aplicada'}`}
            </span>
          )}
        </div>
      </header>

      {/* Etapa 3: Guía clara de qué hacer para cualquier persona */}
      <section
        className={`citizen-action-card citizen-action-card--${citizenGuidance.tone}`}
        aria-label="Recomendación inmediata"
        data-testid="citizen-action-card"
      >
        <div className="citizen-action-card__header">
          <h2 className="citizen-action-card__title">¿Qué debo hacer? · {citizenGuidance.title}</h2>
          <div className="citizen-action-card__actions">
            <button
              type="button"
              className="btn btn--secondary btn--sm"
              onClick={() => void handleCopySummary()}
              data-testid="copy-summary-btn"
            >
              {copiedSummary ? <CheckIcon size={14} /> : null}
              <span>{copiedSummary ? '¡Resumen copiado!' : 'Copiar resumen'}</span>
            </button>
            <button
              type="button"
              className="btn btn--secondary btn--sm"
              onClick={() => window.print()}
              data-testid="print-report-btn"
            >
              <span>Descargar PDF / Imprimir</span>
            </button>
          </div>
        </div>
        <ul className="citizen-action-card__list">
          {citizenGuidance.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ul>
      </section>

      {/* Barra de acciones del analista: Feedback y Eliminación */}
      <section className="analyst-actions-bar" aria-label="Acciones del analista">
        <div className="analyst-actions-bar__group">
          <span className="analyst-actions-bar__label">Retroalimentación:</span>
          <button
            type="button"
            className={`btn btn--secondary btn--sm ${analysis.retroalimentacion === 'confirmado' ? 'feedback-btn--active' : ''}`}
            disabled={feedbackBusy}
            onClick={() => handleFeedback('confirmado')}
            aria-pressed={analysis.retroalimentacion === 'confirmado'}
            data-testid="feedback-confirmado"
          >
            <ThumbsUpIcon size={14} />
            <span>Confirmar veredicto</span>
          </button>
          <button
            type="button"
            className={`btn btn--secondary btn--sm ${analysis.retroalimentacion === 'falso_positivo' ? 'feedback-btn--active-fp' : ''}`}
            disabled={feedbackBusy}
            onClick={() => handleFeedback('falso_positivo')}
            aria-pressed={analysis.retroalimentacion === 'falso_positivo'}
            data-testid="feedback-falso-positivo"
          >
            <ThumbsDownIcon size={14} />
            <span>Marcar falso positivo</span>
          </button>
        </div>

        <div className="analyst-actions-bar__group">
          {confirmingDelete ? (
            <div className="delete-confirm-inline" data-testid="delete-confirm-box">
              <span>¿Eliminar este análisis?</span>
              <button
                type="button"
                className="btn btn--danger btn--sm"
                disabled={deleteBusy}
                onClick={handleDeleteConfirm}
                data-testid="confirm-delete-btn"
              >
                {deleteBusy ? 'Eliminando…' : 'Sí, eliminar'}
              </button>
              <button
                type="button"
                className="btn btn--secondary btn--sm"
                disabled={deleteBusy}
                onClick={() => setConfirmingDelete(false)}
              >
                Cancelar
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="btn btn--outline btn--sm"
              onClick={() => setConfirmingDelete(true)}
              data-testid="delete-analysis-btn"
            >
              <TrashIcon size={14} />
              <span>Eliminar análisis</span>
            </button>
          )}
        </div>
      </section>

      {actionNotice && (
        <div
          className={`action-notice action-notice--${actionNotice.type}`}
          role="status"
          data-testid="action-notice"
        >
          {actionNotice.message}
        </div>
      )}

      {/* P04-E3: Medidor de score con marcas en 30 y 75 */}
      <section className="analysis-section" aria-label="Puntaje de riesgo">
        <ScoreMeter score={analysis.resultado.score} />
      </section>

      {/* P04-E6: Datos del correo */}
      <section className="analysis-section" aria-label="Datos del correo">
        <div className="analysis-data-card" data-testid="p04-e6">
          <div className="analysis-data-item">
            <span className="analysis-data-label">Remitente</span>
            <span className="analysis-data-value analysis-data-value--mono">
              {analysis.correo.remitente || 'No disponible'}
            </span>
          </div>
          <div className="analysis-data-item">
            <span className="analysis-data-label">Asunto</span>
            <span className="analysis-data-value">{analysis.correo.asunto || '(Sin asunto)'}</span>
          </div>
          <div className="analysis-data-item">
            <span className="analysis-data-label">Fecha</span>
            <span className="analysis-data-value">{formatDateTime(analysis.creado_en)}</span>
          </div>
          <div className="analysis-data-item">
            <span className="analysis-data-label">Duración</span>
            <span className="analysis-data-value">
              {formatDurationSeconds(analysis.duracion_ms)}
            </span>
          </div>
        </div>
      </section>

      {/* Autenticación SPF / DKIM / DMARC */}
      {auth && (
        <section className="analysis-section analysis-card" data-testid="auth-section">
          <h2 className="analysis-card__title">Autenticación del correo (SPF / DKIM / DMARC)</h2>
          <div className="auth-badges-grid">
            <div className={`auth-badge ${getAuthToneClass(auth.spf)}`}>
              <span className="auth-badge__label">SPF</span>
              <strong>{formatAuthLabel(auth.spf)}</strong>
            </div>
            <div className={`auth-badge ${getAuthToneClass(auth.dkim)}`}>
              <span className="auth-badge__label">DKIM</span>
              <strong>{formatAuthLabel(auth.dkim)}</strong>
            </div>
            <div className={`auth-badge ${getAuthToneClass(auth.dmarc)}`}>
              <span className="auth-badge__label">DMARC</span>
              <strong>{formatAuthLabel(auth.dmarc)}</strong>
            </div>
          </div>
        </section>
      )}

      {/* P04-E7: Resumen */}
      <section className="analysis-section analysis-card">
        <h2 className="analysis-card__title">Resumen</h2>
        <p className="analysis-card__text" data-testid="p04-e7">
          {analysis.resultado.resumen || 'Sin resumen disponible.'}
        </p>
      </section>

      {/* P04-E8: Indicadores detectados */}
      <section className="analysis-section analysis-card">
        <h2 className="analysis-card__title">Indicadores detectados</h2>
        {(analysis.resultado?.indicadores ?? []).length === 0 ? (
          <p className="analysis-empty-text" data-testid="p04-e8-empty">
            No se activaron indicadores.
          </p>
        ) : (
          <ul className="indicators-list" data-testid="p04-e8-list">
            {(analysis.resultado?.indicadores ?? []).map((ind) => {
              const pesoFormateado = formatPesoIndicador(ind.peso);
              return (
                <li key={ind.codigo} className="indicator-row">
                  <span className="indicator-desc">{ind.descripcion}</span>
                  {pesoFormateado !== null && (
                    <span className="indicator-weight" aria-label={`Peso: ${pesoFormateado}`}>
                      {pesoFormateado}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* URLs analizadas (texto plano sin enlaces clickeables por seguridad) */}
      {urls.length > 0 && (
        <section className="analysis-section analysis-card" data-testid="urls-section">
          <h2 className="analysis-card__title">
            <LinkIcon size={18} className="inline-title-icon" /> URLs analizadas ({urls.length})
          </h2>
          <ul className="forensic-list">
            {urls.map((item, index) => (
              <li key={`${item.url}-${index}`} className="forensic-row">
                <code className="forensic-url-text">{item.url}</code>
                <div className="forensic-row__meta">
                  <span className={`reputation-badge reputation-badge--${item.reputacion}`}>
                    {getReputacionLabel(item.reputacion)}
                  </span>
                  {item.detalle_vt && (
                    <span className="vt-counts">
                      VT: {item.detalle_vt.malicious ?? 0} maliciosas ·{' '}
                      {item.detalle_vt.suspicious ?? 0} sospechosas
                    </span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Adjuntos analizados */}
      {adjuntos.length > 0 && (
        <section className="analysis-section analysis-card" data-testid="attachments-section">
          <h2 className="analysis-card__title">
            <PaperclipIcon size={18} className="inline-title-icon" /> Adjuntos analizados (
            {adjuntos.length})
          </h2>
          <ul className="forensic-list">
            {adjuntos.map((att, index) => (
              <li key={`${att.sha256 || att.nombre}-${index}`} className="forensic-row">
                <div>
                  <strong>{att.nombre}</strong>
                  <span className="forensic-submeta">
                    {att.tipo_real ?? 'Tipo desconocido'} · {formatBytes(att.tamano)}
                  </span>
                  {att.sha256 && (
                    <code className="forensic-hash" title={att.sha256}>
                      SHA-256: {att.sha256.slice(0, 16)}…
                    </code>
                  )}
                </div>
                <span className={`reputation-badge reputation-badge--${att.reputacion}`}>
                  {getReputacionLabel(att.reputacion)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Banderas, reglas aplicadas y verificaciones incompletas */}
      {(banderas.length > 0 ||
        reglasAplicadas.length > 0 ||
        verificacionesIncompletas.length > 0) && (
        <section className="analysis-section analysis-card" data-testid="flags-section">
          <h2 className="analysis-card__title">Banderas y reglas del motor</h2>

          {banderas.length > 0 && (
            <ul className="indicators-list">
              {banderas.map((flag, idx) => (
                <li key={`${flag.codigo}-${idx}`} className="indicator-row">
                  <div>
                    <strong>{flag.codigo}</strong>
                    {flag.detalle && <span className="flag-detail"> · {flag.detalle}</span>}
                  </div>
                  <span className="indicator-weight">+{flag.puntos} pts</span>
                </li>
              ))}
            </ul>
          )}

          {reglasAplicadas.length > 0 && (
            <div className="forensic-tag-group">
              <span className="analysis-data-label">Reglas aplicadas:</span>
              <div className="forensic-tags">
                {reglasAplicadas.map((regla) => (
                  <span key={regla} className="meta-pill">
                    {regla}
                  </span>
                ))}
              </div>
            </div>
          )}

          {verificacionesIncompletas.length > 0 && (
            <div className="forensic-tag-group">
              <span className="analysis-data-label">Verificaciones incompletas:</span>
              <div className="forensic-tags">
                {verificacionesIncompletas.map((item) => (
                  <span key={item} className="meta-pill">
                    {item}
                  </span>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* P04-E9: Análisis técnico */}
      <section className="analysis-section analysis-card">
        <h2 className="analysis-card__title">Análisis técnico</h2>
        <p className="analysis-card__text" data-testid="p04-e9">
          {analysis.resultado.analisis_tecnico || 'Sin análisis técnico detallado.'}
        </p>
      </section>

      {/* P04-E10: Justificación del veredicto */}
      <section className="analysis-section analysis-card">
        <h2 className="analysis-card__title">Justificación del veredicto</h2>
        <p className="analysis-card__text analysis-card__text--prewrap" data-testid="p04-e10">
          {analysis.resultado.justificacion_veredicto || 'Sin justificación adicional.'}
        </p>
      </section>

      {/* P04-E11: Vista previa del correo */}
      <section className="analysis-section analysis-card">
        <div className="section-title-row">
          <h2 className="analysis-card__title">Vista previa del correo</h2>
          {isEmailLong && (
            <button
              type="button"
              className="btn btn--secondary btn--sm"
              onClick={() => setShowFullEmail((prev) => !prev)}
              data-testid="toggle-full-email"
            >
              {showFullEmail ? 'Ver menos' : 'Ver todo'}
            </button>
          )}
        </div>
        <pre className="email-preview-pre" data-testid="p04-e11">
          {displayedEmail || 'Sin contenido de cuerpo disponible.'}
        </pre>
      </section>

      {/* Trazabilidad del motor y ticket Jira */}
      {(analysis.resultado.version_pesos || analysis.resultado.version_modelo || ticket) && (
        <section className="tech-meta-footer" data-testid="tech-meta-footer">
          {analysis.resultado.version_pesos && (
            <span>Pesos: {analysis.resultado.version_pesos}</span>
          )}
          {analysis.resultado.version_modelo && (
            <span>Modelo: {analysis.resultado.version_modelo}</span>
          )}
          {ticket && isSafeHttpUrl(ticket.url) && (
            <a
              href={ticket.url}
              target="_blank"
              rel="noopener noreferrer"
              className="jira-ticket-link"
            >
              <span>Ticket {ticket.clave}</span>
              <ExternalLinkIcon size={14} />
            </a>
          )}
        </section>
      )}

      {/* P04-E12: Aviso siempre visible */}
      <aside className="notice-box notice-box--warning" role="note" data-testid="p04-e12">
        Este resultado es una ayuda para el análisis. Ante la duda, no abra enlaces ni adjuntos y
        consulte al equipo de seguridad.
      </aside>
    </article>
  );
}
