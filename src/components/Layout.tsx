import { useEffect } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { ShieldIcon } from '@/components/Icons';
import { routes } from '@/lib/routes';

/**
 * Cabecera global (§4.0): marca enlazada a "/", enlaces en orden fijo
 * y diseño responsivo limpio en modo producción.
 */
export function Layout() {
  const { pathname } = useLocation();

  // Al cambiar de pantalla, volver al inicio de la página.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  return (
    <div className="app-shell">
      <a className="skip-link" href="#contenido">
        Saltar al contenido
      </a>
      <header className="app-header">
        <div className="container app-header__inner">
          <div className="app-header__top">
            <NavLink to={routes.home} className="app-brand" end>
              <span className="app-brand__icon-wrap" aria-hidden="true">
                <ShieldIcon size={20} />
              </span>
              <span>Detector de Phishing</span>
            </NavLink>

            <span className="app-status-pill" aria-label="Servicio en línea">
              <span className="app-status-pill__dot" aria-hidden="true" />
              <span>En línea</span>
            </span>
          </div>

          <nav className="app-nav" aria-label="Principal">
            <NavLink to={routes.home} end>
              Inicio
            </NavLink>
            <NavLink to={routes.dashboard}>Tablero</NavLink>
            <NavLink to={routes.analyze}>Analizar correo</NavLink>
            <NavLink to={routes.history}>Historial</NavLink>
          </nav>
        </div>
      </header>
      <main id="contenido" className="container app-main" tabIndex={-1}>
        <Outlet />
      </main>
      <footer className="app-footer">
        <div className="container app-footer__inner">
          <div className="app-footer__brand">
            <span className="app-footer__icon" aria-hidden="true">
              <ShieldIcon size={16} />
            </span>
            <span>Detector de Phishing · Protección contra correos fraudulentos</span>
          </div>
          <div className="app-footer__privacy">
            <span>Privacidad protegida · Los datos personales se enmascaran automáticamente</span>
          </div>
          <div className="app-footer__status">
            <span className="app-footer__status-dot" aria-hidden="true" />
            <span>Sistema activo</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
