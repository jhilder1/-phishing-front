import { useCallback, useEffect, useRef, useState } from 'react';
import { ClockIcon, MailIcon, RefreshIcon } from '@/components/Icons';
import { getGmailJobStatus, triggerGmailJob } from '@/lib/api';
import { ApiError, getAnalizarErrorMessage } from '@/lib/errors';
import { formatDateTime } from '@/lib/format';
import type { EstadoIntegracion, GmailJobEstado } from '@/lib/types';

type IntervalMinutes = 1 | 5 | 15;

interface GmailPollerCardProps {
  gmailIntegration?: EstadoIntegracion;
  gmailJob: GmailJobEstado | null;
  onJobUpdated: (job: GmailJobEstado) => void;
  onSyncComplete?: () => void;
}

/**
 * Panel para consultar, disparar y programar el poller de Gmail del backend.
 * Mantiene la preferencia en memoria de sesión (sin almacenamiento persistente en navegador).
 */
export function GmailPollerCard({
  gmailIntegration,
  gmailJob,
  onJobUpdated,
  onSyncComplete,
}: GmailPollerCardProps) {
  const [autoEnabled, setAutoEnabled] = useState<boolean>(false);
  const [intervalMinutes, setIntervalMinutes] = useState<IntervalMinutes>(5);
  const [isTriggering, setIsTriggering] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const refreshTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (refreshTimerRef.current !== null) {
        window.clearTimeout(refreshTimerRef.current);
      }
    };
  }, []);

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
            ? 'Lectura automática de Gmail ejecutada en segundo plano.'
            : 'Ciclo de lectura Gmail iniciado en segundo plano.',
        });

        if (refreshTimerRef.current !== null) {
          window.clearTimeout(refreshTimerRef.current);
        }
        refreshTimerRef.current = window.setTimeout(() => {
          void getGmailJobStatus()
            .then((latest) => {
              onJobUpdated(latest);
              onSyncComplete?.();
            })
            .catch(() => {
              onSyncComplete?.();
            });
        }, 3000);
      } catch (err: unknown) {
        if (err instanceof ApiError && err.status === 503) {
          setAutoEnabled(false);
          setFeedback({
            type: 'error',
            message:
              'Gmail no tiene credenciales configuradas en el servidor Render (503). La lectura automática se pausó hasta que se enlace la cuenta.',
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
    [onJobUpdated, onSyncComplete],
  );

  useEffect(() => {
    if (!autoEnabled) return;
    const intervalId = window.setInterval(() => {
      void runCycle(true);
    }, intervalMinutes * 60_000);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [autoEnabled, intervalMinutes, runCycle]);

  const isGmailOk = gmailIntegration?.estado === 'ok';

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
                {isGmailOk ? 'Conectado' : 'Sin credenciales en el servidor'}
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

      {gmailJob && (
        <div className="gmail-poller-stats">
          <span>
            Último ciclo:{' '}
            <strong>
              {gmailJob.ultimo_ciclo ? formatDateTime(gmailJob.ultimo_ciclo) : 'Sin ciclos'}
            </strong>
          </span>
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
              value={intervalMinutes}
              onChange={(e) => setIntervalMinutes(Number(e.target.value) as IntervalMinutes)}
              className="gmail-interval-select"
              aria-label="Frecuencia de lectura automática"
              data-testid="gmail-autopoller-interval"
            >
              <option value={1}>Cada 1 min</option>
              <option value={5}>Cada 5 min</option>
              <option value={15}>Cada 15 min</option>
            </select>
          </label>
        </div>

        <span className="gmail-poller-note">
          {autoEnabled
            ? `Leyendo bandeja automáticamente cada ${intervalMinutes} min mientras esta pestaña esté abierta.`
            : 'Para lectura continua 24/7 sin pestaña abierta, configure un Cron Job hacia POST /api/jobs/gmail/run.'}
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

      <details className="gmail-setup-guide">
        <summary>¿Cómo enlazar la cuenta de Gmail y activar el poller?</summary>
        <ol>
          <li>
            En el backend desplegado en Render, cargue las credenciales OAuth de Gmail (
            <code>token.json</code> con scopes <code>gmail.readonly</code> y{' '}
            <code>gmail.modify</code>) o las variables de entorno correspondientes.
          </li>
          <li>
            Verifique <code>ACCIONES_DRY_RUN=true</code> si desea solo analizar y registrar en el
            tablero sin mover ni etiquetar correos reales.
          </li>
          <li>
            Cuando <code>GET /api/integraciones</code> marque <strong>Gmail: Activo</strong>, use{' '}
            <em>Leer bandeja ahora</em> o active la lectura automática aquí (o programe un Cron Job
            en Render llamando a <code>POST /api/jobs/gmail/run</code>).
          </li>
        </ol>
      </details>
    </div>
  );
}
