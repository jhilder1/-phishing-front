import { Component, type ErrorInfo, type ReactNode } from 'react';
import { RefreshIcon, WarningIcon } from './Icons';

interface ErrorBoundaryProps {
  children: ReactNode;
  fallback?: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

/**
 * Error Boundary global para capturar excepciones en tiempo de renderizado
 * y evitar pantallas en blanco, mostrando una vista accesible y descriptiva.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      error,
    };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error('ErrorBoundary capturó una excepción:', error, errorInfo);
  }

  handleReset = (): void => {
    this.setState({ hasError: false, error: null });
  };

  handleGoHome = (): void => {
    window.location.href = '/';
  };

  render(): ReactNode {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }

      return (
        <div className="error-boundary-screen" role="alert" aria-live="assertive">
          <div className="error-boundary-card">
            <div className="error-boundary-card__icon-wrap">
              <WarningIcon size={44} className="error-boundary-card__icon" />
            </div>

            <h1 className="error-boundary-card__title">
              El backend no responde o la vista no pudo cargarse
            </h1>

            <p className="error-boundary-card__text">
              No se pudo comunicar con el servidor o procesar la información del correo en este
              momento. Intente nuevamente en unos segundos o regrese al inicio.
            </p>

            <div className="error-boundary-actions">
              <button
                type="button"
                onClick={this.handleReset}
                className="btn btn--primary"
                data-testid="error-boundary-retry"
              >
                <RefreshIcon size={16} />
                <span>Reintentar</span>
              </button>

              <button type="button" onClick={this.handleGoHome} className="btn btn--secondary">
                <span>Ir al inicio</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
