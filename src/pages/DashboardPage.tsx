import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { DataTable } from '@/components/DataTable';
import { GmailPollerCard } from '@/components/GmailPollerCard';
import { ActivityIcon, ShieldIcon } from '@/components/Icons';
import { KpiCard } from '@/components/KpiCard';
import { EmptyState, ErrorState, LoadingState } from '@/components/StateView';
import { VerdictBadge } from '@/components/VerdictBadge';
import { getGmailJobStatus, getIntegrations, getMetricsSummary, listAnalyses } from '@/lib/api';
import { ApiError } from '@/lib/errors';
import {
  formatDateTime,
  formatDayMonth,
  formatDurationSeconds,
  formatFalsePositiveRate,
  formatNumber,
  formatPercent,
  truncateText,
} from '@/lib/format';
import { routes } from '@/lib/routes';
import type {
  AnalisisListItem,
  GmailJobEstado,
  IntegracionesEstado,
  MetricasResumen,
  RangoMetricas,
} from '@/lib/types';

const RANGO_OPTIONS: { value: RangoMetricas; label: string; subtitle: string }[] = [
  { value: '7d', label: '7 días', subtitle: 'Últimos 7 días' },
  { value: '30d', label: '30 días', subtitle: 'Últimos 30 días' },
  { value: '90d', label: '90 días', subtitle: 'Últimos 90 días' },
];

/**
 * P02 · Tablero (§4.1 + rango 7d/30d/90d, integraciones y estado Gmail).
 */
export function DashboardPage() {
  const [rango, setRango] = useState<RangoMetricas>('30d');
  const [metrics, setMetrics] = useState<MetricasResumen | null>(null);
  const [recentAnalyses, setRecentAnalyses] = useState<AnalisisListItem[]>([]);
  const [integrations, setIntegrations] = useState<IntegracionesEstado | null>(null);
  const [gmailJob, setGmailJob] = useState<GmailJobEstado | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async (selectedRango: RangoMetricas, silent = false) => {
    if (!silent) {
      setLoading(true);
    }
    setError(null);
    try {
      const [metricsData, analysesData, integrationsResult, gmailResult] = await Promise.all([
        getMetricsSummary(selectedRango),
        listAnalyses({ limite: 10 }),
        getIntegrations().catch(() => null),
        getGmailJobStatus().catch(() => null),
      ]);
      setMetrics(metricsData);
      setRecentAnalyses(Array.isArray(analysesData?.items) ? analysesData.items : []);
      setIntegrations(integrationsResult);
      setGmailJob(gmailResult);
    } catch (err: unknown) {
      if (!silent) {
        if (
          err instanceof ApiError &&
          (err.status === 503 ||
            err.status === 502 ||
            err.status === 504 ||
            err.codigo === 'BACKEND_NO_DISPONIBLE')
        ) {
          setError('El servidor no responde en este momento. Intente nuevamente en unos segundos.');
        } else {
          setError('No se pudo cargar el tablero.');
        }
      }
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    loadData(rango);
  }, [loadData, rango]);

  const activeRangeSubtitle =
    RANGO_OPTIONS.find((opt) => opt.value === rango)?.subtitle ?? 'Últimos 30 días';

  if (loading) {
    return (
      <section className="dashboard-page" aria-busy="true">
        <header className="page-header">
          <h1>Tablero de detección</h1>
          <p className="page-subtitle">{activeRangeSubtitle}</p>
        </header>
        <LoadingState message="Cargando tablero…" />
      </section>
    );
  }

  if (error || !metrics) {
    return (
      <section className="dashboard-page">
        <header className="page-header">
          <h1>Tablero de detección</h1>
          <p className="page-subtitle">{activeRangeSubtitle}</p>
        </header>
        <ErrorState
          message={error ?? 'No se pudo cargar el tablero.'}
          onRetry={() => loadData(rango)}
        />
      </section>
    );
  }

  // Estado vacío: total = 0 (§4.1)
  if (metrics.total === 0) {
    return (
      <section className="dashboard-page">
        <header className="page-header dashboard-header">
          <div>
            <h1>Tablero de detección</h1>
            <p className="page-subtitle">{activeRangeSubtitle}</p>
          </div>
          <div className="range-selector" role="group" aria-label="Rango de métricas">
            {RANGO_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                className={`range-selector__btn ${rango === opt.value ? 'range-selector__btn--active' : ''}`}
                onClick={() => setRango(opt.value)}
                data-testid={`range-${opt.value}`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </header>
        <EmptyState
          message="Aún no hay análisis."
          action={
            <Link to={routes.analyze} className="btn btn--primary" data-testid="p02-b1">
              Analizar un correo
            </Link>
          }
        />
      </section>
    );
  }

  // Cálculos de KPI conforme a §4.1 y §6.2
  const pctMaliciosos =
    metrics.total === 0
      ? '0 %'
      : formatPercent((metrics.por_veredicto.malicioso / metrics.total) * 100);

  // Formatear datos para el gráfico de barras apiladas (dd/MM)
  const stackedDailyData = metrics.por_dia.map((d) => ({
    ...d,
    revision_manual: d.revision_manual ?? 0,
    fechaFormatted: formatDayMonth(d.fecha),
  }));

  const revisionManualTotal =
    metrics.revision_manual_total ?? metrics.por_veredicto.revision_manual ?? 0;

  // Columnas para la tabla P02-T1 (§4.1)
  const columns = [
    {
      key: 'fecha',
      header: 'Fecha',
      render: (item: AnalisisListItem) => formatDateTime(item.creado_en),
    },
    {
      key: 'asunto',
      header: 'Asunto',
      render: (item: AnalisisListItem) => (
        <div className="analysis-subject-cell">
          <Link to={routes.detail(item.id)} className="analysis-link">
            {truncateText(item.correo.asunto || '(Sin asunto)', 60)}
          </Link>
          {item.origen === 'gmail' && (
            <span className="origin-badge origin-badge--gmail" title="Recibido desde Gmail">
              Gmail
            </span>
          )}
        </div>
      ),
    },
    {
      key: 'veredicto',
      header: 'Veredicto',
      render: (item: AnalisisListItem) => (
        <VerdictBadge veredicto={item.resultado.veredicto} size="sm" />
      ),
    },
    {
      key: 'score',
      header: 'Score',
      render: (item: AnalisisListItem) => (
        <span className="score-value">{item.resultado.score}</span>
      ),
    },
  ];

  const integrationEntries = integrations
    ? [
        { key: 'mongo', label: 'Base de datos', info: integrations.mongo },
        { key: 'virustotal', label: 'Verificación de enlaces', info: integrations.virustotal },
        { key: 'modelo', label: 'Motor de IA', info: integrations.modelo },
        { key: 'gmail', label: 'Bandeja Gmail', info: integrations.gmail },
      ]
    : [];

  return (
    <section className="dashboard-page">
      {/* Cabecera del Tablero (§4.1) */}
      <header className="page-header dashboard-header">
        <div>
          <h1>Tablero de detección</h1>
          <p className="page-subtitle">{activeRangeSubtitle}</p>
        </div>

        <div className="dashboard-header__actions">
          <div className="range-selector" role="group" aria-label="Rango de métricas">
            {RANGO_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                className={`range-selector__btn ${rango === opt.value ? 'range-selector__btn--active' : ''}`}
                onClick={() => setRango(opt.value)}
                aria-pressed={rango === opt.value}
                data-testid={`range-${opt.value}`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <Link to={routes.analyze} className="btn btn--primary" data-testid="p02-b1">
            <ShieldIcon size={18} />
            <span>Analizar un correo</span>
          </Link>
        </div>
      </header>

      {/* 4 Tarjetas KPI (§4.1 P02-K1 a K4) */}
      <div className="kpi-grid" data-testid="kpi-grid">
        <KpiCard label="Correos analizados" value={formatNumber(metrics.total)} />
        <KpiCard
          label="Maliciosos detectados"
          value={formatNumber(metrics.por_veredicto.malicioso)}
          subtext={`${pctMaliciosos} del total`}
        />
        <KpiCard
          label="Resueltos sin IA"
          value={formatPercent(metrics.pct_sin_llm)}
          subtext="Ahorro de llamadas al modelo"
        />
        <KpiCard
          label="Tiempo medio de respuesta"
          value={formatDurationSeconds(metrics.duracion_media_ms)}
        />
      </div>

      {/* Métricas operativas SOC extendidas */}
      <div className="soc-mini-metrics" data-testid="soc-mini-metrics">
        <div className="soc-mini-metric">
          <span className="soc-mini-metric__label">Revisión manual</span>
          <strong className="soc-mini-metric__value">{formatNumber(revisionManualTotal)}</strong>
        </div>
        <div className="soc-mini-metric">
          <span className="soc-mini-metric__label">Tasa falsos positivos</span>
          <strong className="soc-mini-metric__value">
            {formatFalsePositiveRate(metrics.tasa_falsos_positivos)}
          </strong>
        </div>
        <div className="soc-mini-metric">
          <span className="soc-mini-metric__label">Enlaces verificados</span>
          <strong className="soc-mini-metric__value">
            {formatNumber(metrics.consultas_vt ?? 0)}
            {typeof metrics.aciertos_cache_pct === 'number'
              ? ` (${formatPercent(metrics.aciertos_cache_pct)} en caché)`
              : ''}
          </strong>
        </div>
        {metrics.por_ruta && (
          <div className="soc-mini-metric">
            <span className="soc-mini-metric__label">Análisis (Reglas / Rápido / IA)</span>
            <strong className="soc-mini-metric__value">
              {formatNumber(metrics.por_ruta.reglas ?? 0)} /{' '}
              {formatNumber(metrics.por_ruta.heuristica ?? 0)} /{' '}
              {formatNumber(metrics.por_ruta.ia ?? 0)}
            </strong>
          </div>
        )}
      </div>

      {/* Gráficos P02-G1 y P02-G2 */}
      <div className="dashboard-charts-grid">
        {/* P02-G1: Barras apiladas por día */}
        <article className="chart-card" data-testid="chart-daily">
          <h2 className="chart-card__title">Análisis por día</h2>
          <div className="chart-card__container" style={{ width: '100%', height: 300 }}>
            <ResponsiveContainer width="100%" height={300}>
              <BarChart
                data={stackedDailyData}
                margin={{ top: 12, right: 12, left: -16, bottom: 20 }}
              >
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#edf0f5" />
                <XAxis
                  dataKey="fechaFormatted"
                  tick={{ fontSize: 11, fill: '#525a66' }}
                  interval="preserveStartEnd"
                  angle={-45}
                  textAnchor="end"
                  height={45}
                />
                <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#525a66' }} />
                <Tooltip
                  cursor={{ fill: 'rgba(31, 56, 100, 0.04)' }}
                  formatter={(val: number, name: string) => [val, name]}
                  labelFormatter={(_label, payload) => {
                    const row = payload?.[0]?.payload as { fecha?: string } | undefined;
                    return row?.fecha ? formatDateTime(`${row.fecha}T00:00:00Z`).slice(0, 10) : '';
                  }}
                />
                <Legend
                  verticalAlign="top"
                  align="right"
                  wrapperStyle={{ paddingBottom: 10, fontSize: 12 }}
                />
                <Bar dataKey="malicioso" name="Malicioso" stackId="dia" fill="#c82333" />
                <Bar dataKey="sospechoso" name="Sospechoso" stackId="dia" fill="#f59e0b" />
                <Bar
                  dataKey="revision_manual"
                  name="Revisión manual"
                  stackId="dia"
                  fill="#6366f1"
                />
                <Bar
                  dataKey="sin_indicadores"
                  name="Sin indicadores"
                  stackId="dia"
                  fill="#2e7d32"
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </article>

        {/* P02-G2: Barras horizontales top indicadores */}
        <article className="chart-card" data-testid="chart-indicators">
          <h2 className="chart-card__title">Indicadores más frecuentes</h2>
          {metrics.top_indicadores.length === 0 ? (
            <div className="chart-card__empty">
              <p>Sin indicadores en el periodo.</p>
            </div>
          ) : (
            <div className="chart-card__container" style={{ width: '100%', height: 300 }}>
              <ResponsiveContainer width="100%" height={300}>
                <BarChart
                  data={metrics.top_indicadores}
                  layout="vertical"
                  margin={{ top: 12, right: 24, left: 24, bottom: 12 }}
                >
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#edf0f5" />
                  <XAxis
                    type="number"
                    allowDecimals={false}
                    tick={{ fontSize: 12, fill: '#525a66' }}
                  />
                  <YAxis
                    type="category"
                    dataKey="descripcion"
                    tick={{ fontSize: 11, fill: '#1a1a1a' }}
                    tickFormatter={(val: string) => truncateText(String(val), 24)}
                    width={132}
                  />
                  <Tooltip
                    formatter={(val: number) => [val, 'Conteo']}
                    cursor={{ fill: 'rgba(31, 56, 100, 0.04)' }}
                  />
                  <Bar dataKey="conteo" name="Ocurrencias" fill="#1f3864" radius={[0, 4, 4, 0]}>
                    {metrics.top_indicadores.map((entry) => (
                      <Cell key={entry.codigo} fill="#1f3864" />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </article>
      </div>

      {/* Estado de integraciones y Poller Gmail */}
      {(integrationEntries.length > 0 || gmailJob) && (
        <section className="integrations-panel" data-testid="integrations-panel">
          <div className="integrations-panel__header">
            <div className="integrations-panel__title-wrap">
              <ActivityIcon size={18} />
              <h2>Estado del sistema</h2>
            </div>
          </div>

          <div className="integrations-panel__grid">
            {integrationEntries.map((item) => {
              const isOk = item.info?.estado === 'ok';
              return (
                <div
                  key={item.key}
                  className={`integration-pill ${isOk ? 'integration-pill--ok' : 'integration-pill--degraded'}`}
                >
                  <span className="integration-pill__dot" aria-hidden="true" />
                  <span className="integration-pill__name">{item.label}:</span>
                  <strong>{isOk ? 'Activo' : 'Inactivo'}</strong>
                </div>
              );
            })}
          </div>

          <GmailPollerCard
            gmailIntegration={integrations?.gmail}
            gmailJob={gmailJob}
            onJobUpdated={setGmailJob}
            onSyncComplete={() => void loadData(rango, true)}
          />
        </section>
      )}

      {/* Tabla P02-T1: 10 análisis recientes */}
      <section className="recent-analyses-section">
        <div className="section-header">
          <h2>Análisis recientes</h2>
        </div>

        <DataTable
          columns={columns}
          data={recentAnalyses}
          keyExtractor={(item) => item.id}
          caption="10 análisis más recientes"
        />

        <div className="recent-analyses-footer">
          <Link to={routes.history} className="history-link" data-testid="p02-b2">
            Ver historial completo
          </Link>
        </div>
      </section>
    </section>
  );
}
