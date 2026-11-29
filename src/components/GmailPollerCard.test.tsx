import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as api from '@/lib/api';
import { ApiError } from '@/lib/errors';
import { GmailPollerCard } from './GmailPollerCard';

describe('GmailPollerCard (automatización de bandeja Gmail)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('muestra estado "No conectado" y oculta el buzón falso y guías técnicas cuando gmail está degradado', () => {
    render(
      <GmailPollerCard
        gmailIntegration={{ estado: 'degradado' }}
        gmailJob={{ ultimo_ciclo: null, pendientes: 0, fallidos: 0 }}
        onJobUpdated={vi.fn()}
      />,
    );

    expect(screen.getByText('No conectado')).toBeInTheDocument();
    expect(screen.getByText('Sin revisiones')).toBeInTheDocument();
    expect(screen.getByTestId('gmail-forward-unlinked')).toBeInTheDocument();
    expect(screen.queryByPlaceholderText('buzon.phishguard@gmail.com')).not.toBeInTheDocument();
    expect(screen.queryByTestId('copy-gmail-inbox-btn')).not.toBeInTheDocument();
    expect(screen.queryByText(/token\.json/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/POST \/api\/jobs/i)).not.toBeInTheDocument();
  });

  it('muestra estado "Conectado", conteo de procesados y dispara lectura manual con "Leer bandeja ahora"', async () => {
    const onJobUpdated = vi.fn();
    const triggerSpy = vi.spyOn(api, 'triggerGmailJob').mockResolvedValueOnce({
      estado: 'iniciado',
      ultimo_ciclo: '2026-11-29T18:30:00+00:00',
      pendientes: 1,
      fallidos: 0,
      procesados: 2,
    });

    render(
      <GmailPollerCard
        gmailIntegration={{ estado: 'ok' }}
        gmailJob={{ ultimo_ciclo: null, pendientes: 0, fallidos: 0, procesados: 2 }}
        onJobUpdated={onJobUpdated}
      />,
    );

    expect(screen.getByText('Conectado')).toBeInTheDocument();
    expect(screen.getByText(/Analizados último ciclo:/i)).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('trigger-gmail-btn'));

    await waitFor(() => {
      expect(triggerSpy).toHaveBeenCalledTimes(1);
      expect(onJobUpdated).toHaveBeenCalledWith(
        expect.objectContaining({ estado: 'iniciado', pendientes: 1, procesados: 2 }),
      );
      expect(screen.getByTestId('gmail-poller-feedback')).toHaveTextContent(
        /Revisando bandeja de correo/i,
      );
    });
  });

  it('pausa la lectura automática y muestra aviso claro si el backend responde 503', async () => {
    vi.spyOn(api, 'triggerGmailJob').mockRejectedValueOnce(
      new ApiError(503, 'SERVICIO_NO_DISPONIBLE', 'gmail no disponible temporalmente.'),
    );

    render(
      <GmailPollerCard
        gmailIntegration={{ estado: 'degradado' }}
        gmailJob={{ ultimo_ciclo: null, pendientes: 0, fallidos: 0 }}
        onJobUpdated={vi.fn()}
      />,
    );

    const autoToggle = screen.getByTestId('gmail-autopoller-toggle') as HTMLInputElement;
    fireEvent.click(autoToggle);
    expect(autoToggle.checked).toBe(true);

    fireEvent.click(screen.getByTestId('trigger-gmail-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('gmail-poller-feedback')).toHaveTextContent(
        /La cuenta de Gmail no está conectada/i,
      );
      expect(autoToggle.checked).toBe(false);
    });
  });

  it('permite activar lectura automática, cambiar intervalo a 30 seg y habilitar copiar buzón', () => {
    render(
      <GmailPollerCard
        gmailIntegration={{ estado: 'ok' }}
        gmailJob={{ ultimo_ciclo: null, pendientes: 0, fallidos: 0 }}
        onJobUpdated={vi.fn()}
      />,
    );

    const toggle = screen.getByTestId('gmail-autopoller-toggle') as HTMLInputElement;
    const select = screen.getByTestId('gmail-autopoller-interval') as HTMLSelectElement;

    fireEvent.click(toggle);
    fireEvent.change(select, { target: { value: '30' } });

    expect(toggle.checked).toBe(true);
    expect(select.value).toBe('30');
    expect(
      screen.getByText(/Revisando la bandeja automáticamente cada 30 seg/i),
    ).toBeInTheDocument();

    const inboxInput = screen.getByTestId('gmail-inbox-input') as HTMLInputElement;
    expect(inboxInput).toHaveValue('liceth.usma36173@ucaldas.edu.co');
    expect(inboxInput).toHaveAttribute('readonly');

    const copyBtn = screen.getByTestId('copy-gmail-inbox-btn');
    expect(copyBtn).not.toBeDisabled();
  });

  it('permite copiar el correo del servidor con fallback si navigator.clipboard no está disponible', async () => {
    const execMock = vi.fn().mockReturnValue(true);
    Object.defineProperty(document, 'execCommand', {
      value: execMock,
      configurable: true,
    });
    Object.defineProperty(navigator, 'clipboard', {
      value: undefined,
      configurable: true,
    });

    render(
      <GmailPollerCard
        gmailIntegration={{ estado: 'ok', correo: 'monitoreo@ucaldas.edu.co' }}
        gmailJob={{ ultimo_ciclo: null, pendientes: 0, fallidos: 0 }}
        onJobUpdated={vi.fn()}
      />,
    );

    expect(screen.getByTestId('gmail-inbox-input')).toHaveValue('monitoreo@ucaldas.edu.co');
    fireEvent.click(screen.getByTestId('copy-gmail-inbox-btn'));

    await waitFor(() => {
      expect(execMock).toHaveBeenCalledWith('copy');
      expect(screen.getByTestId('copy-gmail-inbox-btn')).toHaveTextContent('¡Copiado!');
    });
  });
});
