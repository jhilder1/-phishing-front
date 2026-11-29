import { describe, expect, it } from 'vitest';
import { parseOcrEmailText } from './emailOcr';

describe('Síntesis OCR de correos (emailOcr.ts)', () => {
  it('extrae remitente, destinatario, asunto y cuerpo con cabeceras en español', () => {
    const parsed = parseOcrEmailText(
      [
        'De: soporte@banco-falso.com',
        'Para: cliente@empresa.com',
        'Asunto: Te ganaste un iPhone',
        '',
        'Reclama tu premio ingresando tu tarjeta de crédito.',
      ].join('\n'),
    );

    expect(parsed.remitente).toBe('soporte@banco-falso.com');
    expect(parsed.destinatario).toBe('cliente@empresa.com');
    expect(parsed.asunto).toBe('Te ganaste un iPhone');
    expect(parsed.cuerpo).toBe('Reclama tu premio ingresando tu tarjeta de crédito.');
    expect(parsed.advertencias).toHaveLength(0);
  });

  it('extrae cabeceras en inglés con formato Nombre <correo>', () => {
    const parsed = parseOcrEmailText(
      [
        'From: Security Team <security@alert-pay.net>',
        'To: victim@gmail.com',
        'Subject: Verify your account now',
        '',
        'Click here: http://phish.example/login',
      ].join('\n'),
    );

    expect(parsed.remitente).toBe('security@alert-pay.net');
    expect(parsed.destinatario).toBe('victim@gmail.com');
    expect(parsed.asunto).toBe('Verify your account now');
    expect(parsed.cuerpo).toBe('Click here: http://phish.example/login');
    expect(parsed.advertencias).toHaveLength(0);
  });

  it('infiere asunto y remitente en capturas estilo Gmail sin prefijos explícitos', () => {
    const parsed = parseOcrEmailText(
      [
        'Recibidos',
        'Urgente: actualización de clave requerida',
        'notificaciones@portal-ejemplo.com',
        'Estimado usuario, valide su acceso en las próximas 24 horas.',
      ].join('\n'),
    );

    expect(parsed.remitente).toBe('notificaciones@portal-ejemplo.com');
    expect(parsed.asunto).toBe('Urgente: actualización de clave requerida');
    expect(parsed.cuerpo).toContain('Estimado usuario');
    expect(parsed.advertencias).toHaveLength(0);
  });

  it('genera advertencia cuando no logra detectar el remitente en la imagen', () => {
    const parsed = parseOcrEmailText('Solo un texto suelto sin dirección de correo.');

    expect(parsed.remitente).toBe('');
    expect(parsed.advertencias.some((w) => w.includes('remitente'))).toBe(true);
  });
});
