import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as api from '@/lib/api';
import { setMockApiOverride } from '@/lib/config';
import * as emailOcr from '@/lib/emailOcr';
import { ApiError } from '@/lib/errors';
import { routerFuture } from '@/lib/router';
import { AnalyzePage } from './AnalyzePage';

function renderAnalyzePage(initialEntries = ['/analizar']) {
  return render(
    <MemoryRouter initialEntries={initialEntries} future={routerFuture}>
      <Routes>
        <Route path="/analizar" element={<AnalyzePage />} />
        <Route path="/analisis/:id" element={<div data-testid="detail-page">Detalle</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('P03 · Analizar correo (§4.2 + modo .eml y muestras dinámicas)', () => {
  afterEach(() => {
    setMockApiOverride(null);
    vi.restoreAllMocks();
  });

  it('AC-ANAL-01: muestra las 4 pestañas y conserva lo digitado al cambiar entre ellas', async () => {
    renderAnalyzePage();

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Analizar un correo' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Pegue el contenido del correo, suba un archivo .eml, cargue una captura de imagen o elija un caso de ejemplo. El análisis tarda hasta 60 segundos.',
      ),
    ).toBeInTheDocument();

    // Aviso de privacidad P03-E4
    expect(
      screen.getByText(
        'No ingrese datos reales de clientes. Los correos y números largos se enmascaran antes de guardarse.',
      ),
    ).toBeInTheDocument();

    const tabPegar = screen.getByRole('tab', { name: 'Pegar contenido' });
    const tabEml = screen.getByRole('tab', { name: 'Subir archivo .eml' });
    const tabImagen = screen.getByRole('tab', { name: 'Imagen / Captura' });
    const tabMuestra = screen.getByRole('tab', { name: 'Caso de ejemplo' });

    expect(tabPegar).toBeInTheDocument();
    expect(tabEml).toBeInTheDocument();
    expect(tabImagen).toBeInTheDocument();
    expect(tabMuestra).toBeInTheDocument();

    // Escribir en modo pegar
    const remitenteInput = screen.getByLabelText(/Remitente/);
    fireEvent.change(remitenteInput, { target: { value: 'contacto@prueba.com' } });

    // Cambiar a pestaña muestra
    fireEvent.click(tabMuestra);
    await screen.findByRole('radiogroup');
    expect(screen.queryByLabelText(/Remitente/)).not.toBeInTheDocument();

    // Volver a pestaña pegar y comprobar que el valor se preservó
    fireEvent.click(tabPegar);
    expect(screen.getByLabelText(/Remitente/)).toHaveValue('contacto@prueba.com');
  });

  it('AC-ANAL-02: valida campos con mensajes exactos y botón Analizar deshabilitado ante errores', async () => {
    renderAnalyzePage();

    const btnAnalizar = await screen.findByTestId('p03-e5');
    // Inicialmente está deshabilitado porque los campos requeridos están vacíos
    expect(btnAnalizar).toBeDisabled();

    const remitente = screen.getByLabelText(/Remitente/);
    const asunto = screen.getByLabelText(/Asunto/);
    const cuerpo = screen.getByLabelText(/Cuerpo/);

    // Ingresar remitente inválido
    fireEvent.change(remitente, { target: { value: 'correo-invalido' } });
    fireEvent.blur(remitente);

    expect(
      screen.getByText('Ingrese un correo válido, por ejemplo nombre@dominio.com.'),
    ).toBeInTheDocument();

    // Rellenar valores válidos
    fireEvent.change(remitente, { target: { value: 'valido@empresa.com' } });
    fireEvent.change(asunto, { target: { value: 'Asunto de prueba' } });
    fireEvent.change(cuerpo, { target: { value: 'Cuerpo suficiente para validación' } });

    // Ahora debe estar habilitado
    expect(btnAnalizar).not.toBeDisabled();
  });

  it('AC-ANAL-03: en modo muestra permite seleccionar un caso y redirige a /analisis/:id', async () => {
    renderAnalyzePage();

    const tabMuestra = screen.getByRole('tab', { name: 'Caso de ejemplo' });
    fireEvent.click(tabMuestra);

    await waitFor(() => {
      expect(screen.getByRole('radiogroup')).toBeInTheDocument();
    });

    const btnAnalizar = screen.getByTestId('p03-e5');
    expect(btnAnalizar).not.toBeDisabled();

    // Seleccionar y enviar
    fireEvent.click(btnAnalizar);

    // Debe mostrar indicador de progreso P03-E6
    expect(screen.getByTestId('p03-e6')).toBeInTheDocument();
    expect(screen.getByText(/Analizando… \d+ s/)).toBeInTheDocument();

    // Debe redirigir exitosamente
    await waitFor(
      () => {
        expect(screen.getByTestId('detail-page')).toBeInTheDocument();
      },
      { timeout: 3000 },
    );
  });

  it('permite seleccionar muestras dinámicas con IDs del backend (malicious, benign, ai_agent)', async () => {
    vi.spyOn(api, 'getSamples').mockResolvedValueOnce([
      {
        id: 'malicious',
        titulo: 'Verify access',
        descripcion: 'Phishing con enlace HTTP',
        remitente: 'attacker@evil.com',
        asunto: 'Verify access',
        cuerpo: 'Click here: http://phish.com/login',
      },
    ]);

    renderAnalyzePage();

    fireEvent.click(screen.getByRole('tab', { name: 'Caso de ejemplo' }));

    expect(await screen.findByText('Phishing con enlace HTTP')).toBeInTheDocument();
    expect(screen.getByTestId('p03-e5')).not.toBeDisabled();
  });

  it('permite subir y analizar un archivo .eml', async () => {
    renderAnalyzePage();

    fireEvent.click(screen.getByRole('tab', { name: 'Subir archivo .eml' }));

    const fileInput = screen.getByTestId('eml-file-input');
    const emlFile = new File(
      ['From: alerta@banco.com\nSubject: Urgente verifique clave\n\nTexto del correo'],
      'phish.eml',
      { type: 'message/rfc822' },
    );

    fireEvent.change(fileInput, { target: { files: [emlFile] } });

    expect(screen.getByTestId('eml-file-card')).toHaveTextContent('phish.eml');

    const btnAnalizar = screen.getByTestId('p03-e5');
    expect(btnAnalizar).not.toBeDisabled();
    fireEvent.click(btnAnalizar);

    await waitFor(
      () => {
        expect(screen.getByTestId('detail-page')).toBeInTheDocument();
      },
      { timeout: 3000 },
    );
  });

  it('en Imagen / Captura sintetiza el texto OCR de una imagen y envía el análisis', async () => {
    vi.spyOn(emailOcr, 'extractOcrFromImage').mockResolvedValueOnce({
      confidence: 92,
      text: [
        'De: premio@sorteo-falso.com',
        'Para: usuario@gmail.com',
        'Asunto: Te ganaste un iPhone 16',
        '',
        'Envía tu tarjeta para reclamar el premio urgente.',
      ].join('\n'),
      lines: [
        { text: 'De: premio@sorteo-falso.com', confidence: 95 },
        { text: 'Para: usuario@gmail.com', confidence: 94 },
        { text: 'Asunto: Te ganaste un iPhone 16', confidence: 93 },
        { text: 'Envía tu tarjeta para reclamar el premio urgente.', confidence: 91 },
      ],
    });

    renderAnalyzePage();

    fireEvent.click(screen.getByRole('tab', { name: 'Imagen / Captura' }));

    const imageInput = screen.getByTestId('image-file-input');
    const imgFile = new File(['fake-png-bytes'], 'captura.png', { type: 'image/png' });
    fireEvent.change(imageInput, { target: { files: [imgFile] } });

    await waitFor(() => {
      expect(screen.getByTestId('ocr-synthesized-form')).toBeInTheDocument();
    });

    expect(screen.getByTestId('ocr-confidence-pill')).toHaveTextContent('Confianza OCR: 92 %');
    expect(screen.getByLabelText(/Remitente detectado/)).toHaveValue('premio@sorteo-falso.com');
    expect(screen.getByLabelText(/Destinatario \(opcional\)/)).toHaveValue('usuario@gmail.com');
    expect(screen.getByLabelText(/Asunto detectado/)).toHaveValue('Te ganaste un iPhone 16');
    expect(screen.getByLabelText(/Cuerpo extraído/)).toHaveValue(
      'Envía tu tarjeta para reclamar el premio urgente.',
    );

    const btnAnalizar = screen.getByTestId('p03-e5');
    expect(btnAnalizar).not.toBeDisabled();
    fireEvent.click(btnAnalizar);

    await waitFor(
      () => {
        expect(screen.getByTestId('detail-page')).toBeInTheDocument();
      },
      { timeout: 3000 },
    );
  });

  it('AC-ANAL-04: botón Cancelar detiene el análisis y conserva lo digitado', async () => {
    renderAnalyzePage();

    const remitente = screen.getByLabelText(/Remitente/);
    const asunto = screen.getByLabelText(/Asunto/);
    const cuerpo = screen.getByLabelText(/Cuerpo/);

    fireEvent.change(remitente, { target: { value: 'alerta@banco.com' } });
    fireEvent.change(asunto, { target: { value: 'Urgente: verificar clave' } });
    fireEvent.change(cuerpo, { target: { value: 'Texto del correo para cancelar' } });

    const btnAnalizar = screen.getByTestId('p03-e5');
    fireEvent.click(btnAnalizar);

    // Ver progreso y cancelar
    const btnCancelar = await screen.findByTestId('cancel-analysis');
    fireEvent.click(btnCancelar);

    // Debe mostrar aviso de cancelación y mantener lo digitado
    await waitFor(() => {
      expect(screen.getByText('Análisis cancelado por el usuario.')).toBeInTheDocument();
    });

    expect(screen.getByLabelText(/Remitente/)).toHaveValue('alerta@banco.com');
    expect(screen.getByLabelText(/Asunto/)).toHaveValue('Urgente: verificar clave');
    expect(screen.getByLabelText(/Cuerpo/)).toHaveValue('Texto del correo para cancelar');
  });

  it('en producción extrae la captura usando Visión IA del backend sin llamar OCR local', async () => {
    setMockApiOverride(false);
    vi.spyOn(api, 'getSamples').mockResolvedValueOnce([]);
    const visionSpy = vi.spyOn(api, 'extractEmailFromImageApi').mockResolvedValueOnce({
      remitente: 'direccion.ingesistemas@ucaldas.edu.co',
      destinatario: 'gestudiantes.ingenieriasistemas.d@ucaldas.edu.co',
      asunto: 'Cupo en la opcional',
      cuerpo: 'PARA: TODOS LOS ESTUDIANTES SEMESTRE 2027-1',
      urls_detectadas: [],
      advertencias: [],
      confianza: 97,
      proveedor: 'gemini',
      modelo: 'gemini-2.5-flash-lite',
    });
    const ocrSpy = vi.spyOn(emailOcr, 'extractOcrFromImage');

    renderAnalyzePage();
    fireEvent.click(await screen.findByRole('tab', { name: 'Imagen / Captura' }));

    const imageInput = screen.getByTestId('image-file-input');
    const imgFile = new File(['fake-jpg'], 'captura.jpg', { type: 'image/jpeg' });
    fireEvent.change(imageInput, { target: { files: [imgFile] } });

    await waitFor(() => {
      expect(screen.getByTestId('ocr-synthesized-form')).toBeInTheDocument();
    });

    expect(visionSpy).toHaveBeenCalledTimes(1);
    expect(ocrSpy).not.toHaveBeenCalled();
    expect(screen.getByTestId('extraction-source-pill')).toHaveTextContent(
      'Extraído con IA · Gemini',
    );
    expect(screen.getByTestId('ocr-confidence-pill')).toHaveTextContent('Confianza IA: 97 %');
    expect(screen.getByLabelText(/Remitente detectado/)).toHaveValue(
      'direccion.ingesistemas@ucaldas.edu.co',
    );
    expect(screen.getByLabelText(/Destinatario \(opcional\)/)).toHaveValue(
      'gestudiantes.ingenieriasistemas.d@ucaldas.edu.co',
    );
  });

  it('en producción hace respaldo automático a OCR local si Visión IA responde 404 o 503', async () => {
    setMockApiOverride(false);
    vi.spyOn(api, 'getSamples').mockResolvedValueOnce([]);
    vi.spyOn(api, 'extractEmailFromImageApi').mockRejectedValueOnce(
      new ApiError(503, 'SERVICIO_NO_DISPONIBLE', 'vision_ia no disponible.'),
    );
    const ocrSpy = vi.spyOn(emailOcr, 'extractOcrFromImage').mockResolvedValueOnce({
      confidence: 88,
      text: 'De: respaldo@ejemplo.com\nAsunto: Respaldo OK\nCuerpo de respaldo completo.',
      lines: [
        { text: 'De: respaldo@ejemplo.com', confidence: 90 },
        { text: 'Asunto: Respaldo OK', confidence: 90 },
        { text: 'Cuerpo de respaldo completo.', confidence: 88 },
      ],
    });

    renderAnalyzePage();
    fireEvent.click(await screen.findByRole('tab', { name: 'Imagen / Captura' }));

    const imageInput = screen.getByTestId('image-file-input');
    const imgFile = new File(['fake-png'], 'respaldo.png', { type: 'image/png' });
    fireEvent.change(imageInput, { target: { files: [imgFile] } });

    await waitFor(() => {
      expect(screen.getByTestId('ocr-synthesized-form')).toBeInTheDocument();
    });

    expect(ocrSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('extraction-source-pill')).toHaveTextContent('OCR local (respaldo)');
    expect(screen.getByLabelText(/Remitente detectado/)).toHaveValue('respaldo@ejemplo.com');
  });
});
