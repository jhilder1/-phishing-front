import { describe, expect, it } from 'vitest';
import {
  isEmailValid,
  validateModoEml,
  validateModoImagen,
  validateModoMuestra,
  validateModoPegar,
} from './validation';

describe('Validaciones del formulario (§4.2 P03 + contrato backend)', () => {
  it('valida correos electrónicos y longitud máxima de 254', () => {
    expect(isEmailValid('usuario@dominio.com')).toBe(true);
    expect(isEmailValid('correo.invalido')).toBe(false);
    expect(isEmailValid('')).toBe(false);
    expect(isEmailValid('a'.repeat(250) + '@dominio.com')).toBe(false);
  });

  it('valida modo pegar con campos vacíos y límites actualizados', () => {
    const res = validateModoPegar({
      remitente: '',
      asunto: '',
      cuerpo: '',
    });

    expect(res.isValid).toBe(false);
    expect(res.errors.remitente).toBe('Ingrese un correo válido, por ejemplo nombre@dominio.com.');
    expect(res.errors.asunto).toBe('El asunto es obligatorio (máx. 998 caracteres).');
    expect(res.errors.cuerpo).toBe('El cuerpo es obligatorio (máx. 20 000 caracteres).');
    expect(res.firstErrorField).toBe('remitente');
  });

  it('valida destinatario opcional solo cuando tiene contenido', () => {
    const badDest = validateModoPegar({
      remitente: 'test@banco.com',
      destinatario: 'no-es-correo',
      asunto: 'Asunto válido',
      cuerpo: 'Cuerpo suficiente',
    });

    expect(badDest.isValid).toBe(false);
    expect(badDest.errors.destinatario).toBe('Ingrese un correo de destinatario válido.');
  });

  it('rechaza cabeceras con más de 10.000 caracteres', () => {
    const res = validateModoPegar({
      remitente: 'test@banco.com',
      asunto: 'Asunto de prueba',
      cuerpo: 'Cuerpo suficiente',
      cabeceras: 'A'.repeat(10001),
    });

    expect(res.isValid).toBe(false);
    expect(res.errors.cabeceras).toBe('Las cabeceras superan 10 000 caracteres.');
  });

  it('acepta contenido válido en modo pegar hasta 998 caracteres en asunto', () => {
    const res = validateModoPegar({
      remitente: 'cliente@empresa.com',
      destinatario: 'soporte@empresa.com',
      asunto: 'A'.repeat(998),
      cuerpo: 'Estimados señores, solicito información.',
      cabeceras: 'Received: from server.com',
    });

    expect(res.isValid).toBe(true);
    expect(Object.keys(res.errors)).toHaveLength(0);
  });

  it('valida casos de muestra demo, backend y lista dinámica', () => {
    expect(validateModoMuestra('phishing-credenciales').isValid).toBe(true);
    expect(validateModoMuestra('bec-transferencia').isValid).toBe(true);
    expect(validateModoMuestra('factura-adjunta').isValid).toBe(true);
    expect(validateModoMuestra('boletin-interno').isValid).toBe(true);
    expect(validateModoMuestra('ai_agent').isValid).toBe(true);
    expect(validateModoMuestra('benign').isValid).toBe(true);
    expect(validateModoMuestra('malicious').isValid).toBe(true);
    expect(validateModoMuestra('custom-1', ['custom-1', 'custom-2']).isValid).toBe(true);

    const invalido = validateModoMuestra('muestra-inexistente');
    expect(invalido.isValid).toBe(false);
    expect(invalido.errors.muestra_id).toBeDefined();
  });

  it('valida archivos .eml (extensión, no vacío y tamaño ≤ 25 MB)', () => {
    expect(validateModoEml(null).isValid).toBe(false);

    const wrongExt = new File(['contenido'], 'correo.txt', { type: 'text/plain' });
    expect(validateModoEml(wrongExt).errors.archivo).toBe('El archivo debe tener extensión .eml.');

    const emptyEml = new File([], 'vacio.eml', { type: 'message/rfc822' });
    expect(validateModoEml(emptyEml).errors.archivo).toBe('El archivo .eml está vacío.');

    const validEml = new File(['From: a@b.com\nSubject: Hi\n\nBody'], 'prueba.eml', {
      type: 'message/rfc822',
    });
    expect(validateModoEml(validEml).isValid).toBe(true);
  });

  it('valida imágenes de captura (PNG/JPG/WEBP, no vacía y ≤ 10 MB)', () => {
    expect(validateModoImagen(null).isValid).toBe(false);

    const badType = new File(['abc'], 'documento.pdf', { type: 'application/pdf' });
    expect(validateModoImagen(badType).errors.archivo).toBe(
      'Formato no soportado. Use PNG, JPG o WEBP.',
    );

    const emptyImg = new File([], 'vacia.png', { type: 'image/png' });
    expect(validateModoImagen(emptyImg).errors.archivo).toBe('La imagen seleccionada está vacía.');

    const bigBytes = new Uint8Array(10 * 1024 * 1024 + 1);
    const tooLargeImg = new File([bigBytes], 'grande.jpg', { type: 'image/jpeg' });
    expect(validateModoImagen(tooLargeImg).errors.archivo).toBe(
      'La imagen supera el límite máximo de 10 MB.',
    );

    const validImg = new File(['png-bytes'], 'captura.png', { type: 'image/png' });
    expect(validateModoImagen(validImg).isValid).toBe(true);
  });
});
