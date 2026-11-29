import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckIcon, ClockIcon, MailIcon, RefreshIcon } from '@/components/Icons';
import { getGmailJobStatus, triggerGmailJob } from '@/lib/api';
import { config } from '@/lib/config';
import { ApiError, getAnalizarErrorMessage } from '@/lib/errors';
import { formatDateTime } from '@/lib/format';
import type { EstadoIntegracion, GmailJobEstado } from '@/lib/types';
import { isEmailValid } from '@/lib/validation';

type IntervalSeconds = 30 | 60 | 300 | 900;

const INTERVAL_OPTIONS: { value: IntervalSeconds; label: string; shortLabel: string }[] = [
  { value: 30, label: 'Cada 30 seg', shortLabel: '30 seg' },
  { value: 60, label: 'Cada 1 min', shortLabel: '1 min' },
  { value: 300, label: 'Cada 5 min', shortLabel: '5 min' },
  { value: 900, label: 'Cada 15 min', shortLabel: '15 min' },
];

interface GmailPollerCardProps {
  gmailIntegration?: EstadoIntegracion;
  gmailJob: GmailJobEstado | null;
  onJobUpdated: (job: GmailJobEstado) => void;
  onSyncComplete?: () => void;
}

/**
 * Panel para consultar, disparar y programar el poller de Gmail del backend,
 * con acceso rápido para copiar la dirección del buzón monitoreado.
 */
export function GmailPollerCard({
  gmailIntegration,
  gmailJob,
  onJobUpdated,
  onSyncComplete,
}: GmailPollerCardProps) {
  const initialInbox = gmailIntegration?.correo?.trim() || config.gmailInboxEmail;
  const [autoEnabled, setAutoEnabled] = useState<boolean>(false);
  const [intervalSeconds, setIntervalSeconds] = useState<IntervalSeconds>(60);
  const [inboxEmail, setInboxEmail] = useState<string>(initialInbox);
  const [copiedInbox, setCopiedInbox] = useState(false);
  const [isTriggering, setIsTriggering] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const refreshTimerRef = useRef<number | null>(null);
  const secondRefreshTimerRef = useRef<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (refreshTimerRef.current !== null) {
        window.clearTimeout(refreshTimerRef.current);
      }
      if (secondRefreshTimerRef.current !== null) {
        window.clearTimeout(secondRefreshTimerRef.current);
      }
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const syncAfterCycle = useCallback(
    (isFinalCheck: boolean) => {
      void getGmailJobStatus()
        .then((latest) => {
          onJobUpdated(latest);
          onSyncComplete?.();
          if (isFinalCheck || latest.en_curso === false) {
            if (typeof latest.procesados === 'number') {
              setFeedback({
                type: 'success',
                message:
                  latest.procesados > 0
                    ? `Revisión completada: ${latest.procesados} correo(s) nuevo(s) analizado(s). Revisa "Análisis recientes" abajo.`
                    : 'Revisión completada: no se encontraron correos nuevos sin leer.',
              });
            } else {
              setFeedback({
                type: 'success',
                message:
                  'Revisión completada. Si había correos nuevos, ya aparecen en Análisis recientes.',
              });
            }
          }
        })
        .catch(() => {
          onSyncComplete?.();
        });
    },
    [onJobUpdated, onSyncComplete],
  );

  const runCycle = useCallback(
    async (isAuto = false) => {
      setIsTriggering(true);
      setFeedback(null);
      try {
        const updated = await triggerGmailJob();
        onJobUpdated(updated);
        setFeedback({
          type: 'success',
          message: isAuto
            ? 'Revisando bandeja de correo automáticamente…'
            : 'Revisando bandeja de correo… Los nuevos análisis aparecerán abajo en unos segundos.',
        });

        if (refreshTimerRef.current !== null) {
          window.clearTimeout(refreshTimerRef.current);
        }
        if (secondRefreshTimerRef.current !== null) {
          window.clearTimeout(secondRefreshTimerRef.current);
        }
        refreshTimerRef.current = window.setTimeout(() => {
          syncAfterCycle(false);
        }, 4000);
        secondRefreshTimerRef.current = window.setTimeout(() => {
          syncAfterCycle(true);
        }, 12000);
      } catch (err: unknown) {
        if (err instanceof ApiError && err.status === 503) {
          setAutoEnabled(false);
          setFeedback({
            type: 'error',
            message:
              'La cuenta de Gmail no está conectada en este momento. La lectura automática se pausó.',
          });
        } else {
          setFeedback({
            type: 'error',
            message: getAnalizarErrorMessage(err),
          });
        }
      } finally {
        setIsTriggering(false);
      }
    },
    [onJobUpdated, syncAfterCycle],
  );

  useEffect(() => {
    const serverEmail = gmailIntegration?.correo?.trim();
    if (serverEmail) {
      setInboxEmail(serverEmail);
    }
  }, [gmailIntegration?.correo]);

  useEffect(() => {
    if (!autoEnabled) return;
    const intervalId = window.setInterval(() => {
      void runCycle(true);
    }, intervalSeconds * 1000);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [autoEnabled, intervalSeconds, runCycle]);

  const markCopiedFeedback = () => {
    setCopiedInbox(true);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedInbox(false);
    }, 2000);
  };

  const handleCopyInbox = async () => {
    const trimmed = inboxEmail.trim();
    if (!trimmed) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(trimmed);
        markCopiedFeedback();
        return;
      }
    } catch {
      // Continuar al fallback clásico de portapapeles para móviles / WebView
    }

    try {
      const textarea = document.createElement('textarea');
      textarea.value = trimmed;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.left = '-9999px';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      textarea.setSelectionRange(0, trimmed.length);
      const copied = typeof document.execCommand === 'function' && document.execCommand('copy');
      document.body.removeChild(textarea);
      if (copied) {
        markCopiedFeedback();
      } else {
        setFeedback({
          type: 'error',
          message: 'No se pudo copiar automáticamente. Seleccione y copie el correo manualmente.',
        });
      }
    } catch {
      setFeedback({
        type: 'error',
        message: 'No se pudo copiar automáticamente. Seleccione y copie el correo manualmente.',
      });
    }
  };

  const isGmailOk = gmailIntegration?.estado === 'ok';
  const hasInboxConfigured = Boolean(gmailIntegration?.correo?.trim() || config.gmailInboxEmail);
  const showForwardBox = isGmailOk || hasInboxConfigured;
  const trimmedInbox = inboxEmail.trim();
  const isInboxEmailValid = isEmailValid(trimmedInbox);
  const activeIntervalLabel =
    INTERVAL_OPTIONS.find((opt) => opt.value === intervalSeconds)?.shortLabel ?? '1 min';

  return (
    <div className="gmail-poller-card" data-testid="gmail-poller-card">
      <div className="gmail-poller-card__header">
        <div className="gmail-poller-card__title-wrap">
          <MailIcon size={18} />
          <div>
            <h3>Automatización de bandeja Gmail</h3>
            <p className="gmail-poller-card__subtitle">
              Estado de conexión:{' '}
              <strong className={isGmailOk ? 'text-status-ok' : 'text-status-degraded'}>
                {isGmailOk ? 'Conectado' : 'No conectado'}
              </strong>
            </p>
          </div>
        </div>

        <button
          type="button"
          className="btn btn--primary btn--sm"
          onClick={() => void runCycle(false)}
          disabled={isTriggering}
          data-testid="trigger-gmail-btn"
        >
          <RefreshIcon size={14} className={isTriggering ? 'icon-spin' : ''} />
          <span>{isTriggering ? 'Leyendo bandeja…' : 'Leer bandeja ahora'}</span>
        </button>
      </div>

      {/* Buzón de análisis por reenvío */}
      {showForwardBox ? (
        <div className="gmail-forward-box" data-testid="gmail-forward-box">
          <div className="gmail-forward-box__text">
            <strong>Analizar por reenvío automático</strong>
            <span>
              Reenvía cualquier correo sospechoso a la cuenta Gmail monitoreada y el sistema lo
              analizará automáticamente en el próximo ciclo.
            </span>
          </div>

          <div className="gmail-forward-actions">
            <label htmlFor="gmail-inbox-input" className="sr-only-input">
              Correo del buzón monitoreado
            </label>
            <input
              id="gmail-inbox-input"
              type="email"
              value={inboxEmail}
              onChange={(e) => setInboxEmail(e.target.value)}
              placeholder="tu-cuenta-monitoreada@gmail.com"
              className="form-input gmail-inbox-input"
              data-testid="gmail-inbox-input"
            />
            <button
              type="button"
              className="btn btn--secondary btn--sm"
              disabled={!isInboxEmailValid}
              onClick={() => void handleCopyInbox()}
              data-testid="copy-gmail-inbox-btn"
            >
              {copiedInbox ? <CheckIcon size={14} /> : null}
              <span>{copiedInbox ? '¡Copiado!' : 'Copiar correo'}</span>
            </button>
          </div>
        </div>
      ) : (
        <div
          className="gmail-forward-box gmail-forward-box--unlinked"
          data-testid="gmail-forward-unlinked"
        >
          <div className="gmail-forward-box__text">
            <strong>Reenvío automático sin buzón enlazado</strong>
            <span>
              La cuenta de Gmail aún no está conectada. Cuando esté activa, aquí podrá revisar y
              analizar los correos recibidos automáticamente.
            </span>
          </div>
        </div>
      )}

      {gmailJob && (
        <div className="gmail-poller-stats">
          <span>
            Última revisión:{' '}
            <strong>
              {gmailJob.ultimo_ciclo ? formatDateTime(gmailJob.ultimo_ciclo) : 'Sin revisiones'}
            </strong>
          </span>
          {typeof gmailJob.procesados === 'number' && (
            <span>
              Analizados último ciclo: <strong>{gmailJob.procesados}</strong>
            </span>
          )}
          <span>
            Pendientes: <strong>{gmailJob.pendientes}</strong>
          </span>
          <span>
            Fallidos: <strong>{gmailJob.fallidos}</strong>
          </span>
        </div>
      )}

      <div className="gmail-poller-controls">
        <div className="gmail-poller-auto">
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={autoEnabled}
              onChange={(e) => setAutoEnabled(e.target.checked)}
              data-testid="gmail-autopoller-toggle"
            />
            <span>Activar lectura automática</span>
          </label>

          <label className="gmail-interval-label">
            <ClockIcon size={14} />
            <select
              value={intervalSeconds}
              onChange={(e) => setIntervalSeconds(Number(e.target.value) as IntervalSeconds)}
              className="gmail-interval-select"
              aria-label="Frecuencia de lectura automática"
              data-testid="gmail-autopoller-interval"
            >
              {INTERVAL_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <span className="gmail-poller-note">
          {autoEnabled
            ? `Revisando la bandeja automáticamente cada ${activeIntervalLabel} mientras esta pestaña esté abierta.`
            : 'Active esta opción para revisar la bandeja automáticamente mientras usa la aplicación.'}
        </span>
      </div>

      {feedback && (
        <p
          className={`integrations-feedback integrations-feedback--${feedback.type}`}
          role="status"
          data-testid="gmail-poller-feedback"
        >
          {feedback.message}
        </p>
      )}
    </div>
  );
}
