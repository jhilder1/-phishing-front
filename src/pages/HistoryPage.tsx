import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { DataTable } from '@/components/DataTable';
import { ChevronLeftIcon, ChevronRightIcon, DownloadIcon, SearchIcon } from '@/components/Icons';
import { EmptyState, ErrorState, LoadingState } from '@/components/StateView';
import { VerdictBadge } from '@/components/VerdictBadge';
import { exportAnalysesCsv, listAnalyses } from '@/lib/api';
import { ApiError, getAnalizarErrorMessage } from '@/lib/errors';
import { formatDateTime, formatResultCount, truncateText } from '@/lib/format';
import { routes } from '@/lib/routes';
import type { AnalisisListItem, SeveridadApi, Veredicto } from '@/lib/types';
import { MAX_PAGINA, MAX_SEARCH_QUERY_LEN } from '@/lib/validation';

const ALL_VEREDICTOS: Veredicto[] = [
  'malicioso',
  'sospechoso',
  'revision_manual',
  'sin_indicadores',
];

const ALL_SEVERIDADES: { api: SeveridadApi; label: string }[] = [
  { api: 'Critico', label: 'Crítico' },
  { api: 'Alto', label: 'Alto' },
  { api: 'Medio', label: 'Medio' },
  { api: 'Bajo', label: 'Bajo' },
];

const PAGE_SIZE = 20;

function parseVeredictosParam(param: string | null): Veredicto[] {
  if (param === null) return ALL_VEREDICTOS;
  if (param === 'ninguno') return [];
  return param.split(',').filter((v) => ALL_VEREDICTOS.includes(v as Veredicto)) as Veredicto[];
}

function parseSeveridadesParam(param: string | null): SeveridadApi[] {
  if (param === null) return ALL_SEVERIDADES.map((s) => s.api);
  if (param === 'ninguna') return [];
  const validApi = ALL_SEVERIDADES.map((s) => s.api);
  return param.split(',').filter((s) => validApi.includes(s as SeveridadApi)) as SeveridadApi[];
}

/**
 * P05 · Historial (§4.4 + filtros de severidad, búsqueda por asunto, fechas y exportación CSV).
 */
export function HistoryPage() {
  const [searchParams, setSearchParams] = useSearchParams();

  // Leer estado de la URL (§4.4)
  const veredictoParam = searchParams.get('veredicto');
  const severidadParam = searchParams.get('severidad');
  const qParam = searchParams.get('q') ?? '';
  const desdeParam = searchParams.get('desde') ?? '';
  const hastaParam = searchParams.get('hasta') ?? '';
  const paginaParam = parseInt(searchParams.get('pagina') ?? '1', 10);
  const activePage =
    Number.isNaN(paginaParam) || paginaParam < 1 ? 1 : Math.min(MAX_PAGINA, paginaParam);

  const selectedVeredictos = parseVeredictosParam(veredictoParam);
  const selectedSeveridades = parseSeveridadesParam(severidadParam);

  const [searchInput, setSearchInput] = useState(qParam);
  const [originFilter, setOriginFilter] = useState<'todos' | 'gmail' | 'web'>('todos');
  const [items, setItems] = useState<AnalisisListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  useEffect(() => {
    setSearchInput(qParam);
  }, [qParam]);

  const fetchHistory = useCallback(async () => {
    setLoading(true);
    setError(null);

    const veredictos = parseVeredictosParam(veredictoParam);
    const severidades = parseSeveridadesParam(severidadParam);

    // Si se desmarcan todos los veredictos o severidades, devolver lista vacía sin enviar valores inválidos
    if (veredictos.length === 0 || severidades.length === 0) {
      setItems([]);
      setTotal(0);
      setTotalPages(1);
      setLoading(false);
      return;
    }

    try {
      const response = await listAnalyses({
        veredicto: veredictos.length === ALL_VEREDICTOS.length ? undefined : veredictos,
        severidad: severidades.length === ALL_SEVERIDADES.length ? undefined : severidades,
        q: qParam.trim() || undefined,
        desde: desdeParam ? `${desdeParam}T00:00:00Z` : undefined,
        hasta: hastaParam ? `${hastaParam}T23:59:59Z` : undefined,
        pagina: activePage,
        limite: PAGE_SIZE,
      });
      setItems(Array.isArray(response?.items) ? response.items : []);
      setTotal(response?.total ?? 0);
      setTotalPages(response?.paginas ?? 1);
    } catch (err: unknown) {
      if (
        err instanceof ApiError &&
        (err.status === 503 ||
          err.status === 502 ||
          err.status === 504 ||
          err.codigo === 'BACKEND_NO_DISPONIBLE')
      ) {
        setError('El servidor no responde en este momento. Intente nuevamente en unos segundos.');
      } else {
        setError('No se pudo cargar el historial.');
      }
    } finally {
      setLoading(false);
    }
  }, [veredictoParam, severidadParam, qParam, desdeParam, hastaParam, activePage]);

  useEffect(() => {
    fetchHistory();
  }, [fetchHistory]);

  // Manejo de cambio de filtros (AC-HIST-02, AC-HIST-03: reinicia pagina a 1)
  const handleVeredictoChange = (veredicto: Veredicto) => {
    const isCurrentlySelected = selectedVeredictos.includes(veredicto);
    const updated = isCurrentlySelected
      ? selectedVeredictos.filter((v) => v !== veredicto)
      : [...selectedVeredictos, veredicto];

    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('pagina');

    if (updated.length === 0) {
      nextParams.set('veredicto', 'ninguno');
    } else if (updated.length === ALL_VEREDICTOS.length) {
      nextParams.delete('veredicto');
    } else {
      nextParams.set('veredicto', updated.join(','));
    }

    setSearchParams(nextParams);
  };

  const handleSeveridadChange = (sev: SeveridadApi) => {
    const isCurrentlySelected = selectedSeveridades.includes(sev);
    const updated = isCurrentlySelected
      ? selectedSeveridades.filter((s) => s !== sev)
      : [...selectedSeveridades, sev];

    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('pagina');

    if (updated.length === 0) {
      nextParams.set('severidad', 'ninguna');
    } else if (updated.length === ALL_SEVERIDADES.length) {
      nextParams.delete('severidad');
    } else {
      nextParams.set('severidad', updated.join(','));
    }

    setSearchParams(nextParams);
  };

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('pagina');
    const trimmed = searchInput.trim().slice(0, MAX_SEARCH_QUERY_LEN);
    if (trimmed) {
      nextParams.set('q', trimmed);
    } else {
      nextParams.delete('q');
    }
    setSearchParams(nextParams);
  };

  const handleDateChange = (key: 'desde' | 'hasta', value: string) => {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('pagina');
    if (value) {
      nextParams.set(key, value);
    } else {
      nextParams.delete(key);
    }
    setSearchParams(nextParams);
  };

  const handleResetFilters = () => {
    setSearchInput('');
    setOriginFilter('todos');
    setSearchParams(new URLSearchParams());
  };

  const handlePageChange = (newPage: number) => {
    if (newPage < 1 || newPage > totalPages || newPage === activePage || newPage > MAX_PAGINA) {
      return;
    }
    const nextParams = new URLSearchParams(searchParams);
    if (newPage === 1) {
      nextParams.delete('pagina');
    } else {
      nextParams.set('pagina', String(newPage));
    }
    setSearchParams(nextParams);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleExportCsv = async () => {
    if (exporting) return;
    setExporting(true);
    setExportError(null);
    try {
      const blob = await exportAnalysesCsv({
        veredicto:
          selectedVeredictos.length === ALL_VEREDICTOS.length ? undefined : selectedVeredictos,
        severidad:
          selectedSeveridades.length === ALL_SEVERIDADES.length ? undefined : selectedSeveridades,
        q: qParam.trim() || undefined,
        desde: desdeParam ? `${desdeParam}T00:00:00Z` : undefined,
        hasta: hastaParam ? `${hastaParam}T23:59:59Z` : undefined,
      });

      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'analyses.csv';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      setExportError(getAnalizarErrorMessage(err));
    } finally {
      setExporting(false);
    }
  };

  const visibleItems =
    originFilter === 'todos'
      ? items
      : originFilter === 'gmail'
        ? items.filter((item) => item.origen === 'gmail')
        : items.filter((item) => item.origen !== 'gmail');

  const hasActiveFilters =
    originFilter !== 'todos' ||
    selectedVeredictos.length < ALL_VEREDICTOS.length ||
    selectedSeveridades.length < ALL_SEVERIDADES.length ||
    Boolean(qParam.trim()) ||
    Boolean(desdeParam) ||
    Boolean(hastaParam);

  // Columnas para P05-T1 (§4.4: Fecha, Asunto, Remitente, Veredicto, Score + Severidad)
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
            <span className="origin-badge origin-badge--gmail" title="Importado desde Gmail">
              Gmail
            </span>
          )}
        </div>
      ),
    },
    {
      key: 'remitente',
      header: 'Remitente',
      render: (item: AnalisisListItem) => (
        <span className="analysis-data-value--mono">{item.correo.remitente || '—'}</span>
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
    {
      key: 'severidad',
      header: 'Severidad',
      render: (item: AnalisisListItem) =>
        item.resultado.nivel_severidad ? (
          <span
            className={`meta-pill meta-pill--sev-${item.resultado.nivel_severidad.toLowerCase()}`}
          >
            {item.resultado.nivel_severidad}
          </span>
        ) : (
          '—'
        ),
    },
  ];

  return (
    <section className="history-page">
      <header className="page-header history-header">
        <div>
          {/* P05-E1 */}
          <h1>Historial de análisis</h1>
          {!loading && !error && (
            <p className="page-subtitle">
              {total === 1 ? '1 análisis encontrado' : `${total} análisis encontrados`}
            </p>
          )}
        </div>
        <div className="history-header__actions">
          <Link to={routes.analyze} className="btn btn--primary btn--sm">
            <span>Analizar correo</span>
          </Link>
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            onClick={handleExportCsv}
            disabled={
              exporting || selectedVeredictos.length === 0 || selectedSeveridades.length === 0
            }
            data-testid="export-csv-btn"
          >
            <DownloadIcon size={16} />
            <span>{exporting ? 'Exportando…' : 'Exportar CSV'}</span>
          </button>
        </div>
      </header>

      {exportError && (
        <div className="action-notice action-notice--error" role="alert">
          {exportError}
        </div>
      )}

      {/* Filtro rápido por origen */}
      <div
        className="origin-filter-bar"
        role="group"
        aria-label="Filtrar por origen"
        data-testid="origin-filter-group"
      >
        <span className="origin-filter-bar__label">Origen:</span>
        {(
          [
            { id: 'todos', label: 'Todos' },
            { id: 'gmail', label: 'Gmail automático' },
            { id: 'web', label: 'Análisis web' },
          ] as const
        ).map((opt) => (
          <button
            key={opt.id}
            type="button"
            className={`range-selector__btn ${originFilter === opt.id ? 'range-selector__btn--active' : ''}`}
            onClick={() => setOriginFilter(opt.id)}
            aria-pressed={originFilter === opt.id}
            data-testid={`origin-filter-${opt.id}`}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {/* P05-E2: Filtros completos */}
      <div className="history-filters-grid">
        <fieldset className="history-filters" data-testid="p05-e2">
          <legend className="history-filters__legend">Filtrar por veredicto</legend>
          <div className="history-filters__checkboxes">
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={selectedVeredictos.includes('malicioso')}
                onChange={() => handleVeredictoChange('malicioso')}
                data-testid="filter-malicioso"
              />
              <span>Malicioso</span>
            </label>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={selectedVeredictos.includes('sospechoso')}
                onChange={() => handleVeredictoChange('sospechoso')}
                data-testid="filter-sospechoso"
              />
              <span>Sospechoso</span>
            </label>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={selectedVeredictos.includes('revision_manual')}
                onChange={() => handleVeredictoChange('revision_manual')}
                data-testid="filter-revision_manual"
              />
              <span>Revisión manual</span>
            </label>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={selectedVeredictos.includes('sin_indicadores')}
                onChange={() => handleVeredictoChange('sin_indicadores')}
                data-testid="filter-sin_indicadores"
              />
              <span>Sin indicadores</span>
            </label>
          </div>

          <div className="history-filter-group">
            <span className="history-filters__sublegend">Severidad</span>
            <div className="history-filters__checkboxes">
              {ALL_SEVERIDADES.map((sev) => (
                <label key={sev.api} className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={selectedSeveridades.includes(sev.api)}
                    onChange={() => handleSeveridadChange(sev.api)}
                    data-testid={`filter-sev-${sev.api.toLowerCase()}`}
                  />
                  <span>{sev.label}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="history-search-row">
            <form onSubmit={handleSearchSubmit} className="history-search-form">
              <label htmlFor="history-search-input" className="sr-only-input">
                Buscar por asunto
              </label>
              <input
                id="history-search-input"
                type="search"
                maxLength={MAX_SEARCH_QUERY_LEN}
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Buscar por asunto…"
                className="form-input history-search-input"
                data-testid="history-search-input"
              />
              <button
                type="submit"
                className="btn btn--primary btn--sm"
                data-testid="history-search-btn"
              >
                <SearchIcon size={14} />
                <span>Buscar</span>
              </button>
            </form>

            <div className="history-date-inputs">
              <label className="history-date-label">
                <span>Desde</span>
                <input
                  type="date"
                  value={desdeParam}
                  onChange={(e) => handleDateChange('desde', e.target.value)}
                  className="form-input history-date-input"
                  data-testid="filter-desde"
                />
              </label>
              <label className="history-date-label">
                <span>Hasta</span>
                <input
                  type="date"
                  value={hastaParam}
                  onChange={(e) => handleDateChange('hasta', e.target.value)}
                  className="form-input history-date-input"
                  data-testid="filter-hasta"
                />
              </label>
              {hasActiveFilters && (
                <button
                  type="button"
                  className="btn btn--secondary btn--sm"
                  onClick={handleResetFilters}
                  data-testid="reset-filters-btn"
                >
                  Limpiar
                </button>
              )}
            </div>
          </div>
        </fieldset>
      </div>

      {/* Estados y contenido */}
      {loading ? (
        <LoadingState message="Cargando historial…" />
      ) : error ? (
        <ErrorState message={error} onRetry={fetchHistory} />
      ) : total === 0 || visibleItems.length === 0 ? (
        /* P05-E5: Estado vacío */
        <EmptyState
          message="No hay análisis con estos filtros."
          className="history-empty"
          action={
            hasActiveFilters ? (
              <button
                type="button"
                className="btn btn--secondary btn--sm"
                onClick={handleResetFilters}
              >
                Restablecer filtros
              </button>
            ) : undefined
          }
        />
      ) : (
        <>
          {/* P05-E3: Contador */}
          <div className="history-summary" data-testid="p05-e3">
            <span className="results-count">
              {formatResultCount(originFilter === 'todos' ? total : visibleItems.length)}
            </span>
          </div>

          {/* P05-T1: Tabla */}
          <DataTable
            columns={columns}
            data={visibleItems}
            keyExtractor={(item) => item.id}
            caption="Historial completo de análisis"
          />

          {/* P05-E4: Paginador */}
          <nav
            className="history-pagination"
            aria-label="Paginación del historial"
            data-testid="p05-e4"
          >
            <button
              type="button"
              className="btn btn--secondary btn--sm"
              disabled={activePage <= 1}
              onClick={() => handlePageChange(activePage - 1)}
              data-testid="pagination-prev"
            >
              <ChevronLeftIcon size={16} />
              <span>Anterior</span>
            </button>

            <span className="pagination-info" data-testid="pagination-info">
              Página {activePage} de {totalPages}
            </span>

            <button
              type="button"
              className="btn btn--secondary btn--sm"
              disabled={activePage >= totalPages}
              onClick={() => handlePageChange(activePage + 1)}
              data-testid="pagination-next"
            >
              <span>Siguiente</span>
              <ChevronRightIcon size={16} />
            </button>
          </nav>
        </>
      )}
    </section>
  );
}
