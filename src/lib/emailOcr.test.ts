import { describe, expect, it } from 'vitest';
import { parseOcrEmailResult, parseOcrEmailText } from './emailOcr';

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

  it('limpia ruido de móvil, reconstruye asunto multilínea y une Cco partido en captura real de Gmail', () => {
    const parsed = parseOcrEmailResult({
      confidence: 87,
      imageWidth: 450,
      imageHeight: 1000,
      text: 'raw',
      lines: [
        { text: '3555000 EZ E E', confidence: 51, bbox: { x0: 10, y0: 16, x1: 200, y1: 32 } },
        { text: '& O OT &', confidence: 59, bbox: { x0: 10, y0: 67, x1: 420, y1: 89 } },
        {
          text: 'Cupo en la opcional: Territorio,',
          confidence: 94,
          bbox: { x0: 15, y0: 129, x1: 360, y1: 154 },
        },
        {
          text: 'Interculturalidad y Acción sin *',
          confidence: 90,
          bbox: { x0: 15, y0: 165, x1: 430, y1: 190 },
          words: [
            {
              text: 'Interculturalidad',
              confidence: 91,
              bbox: { x0: 15, y0: 165, x1: 150, y1: 190 },
            },
            { text: 'y', confidence: 97, bbox: { x0: 155, y0: 165, x1: 165, y1: 190 } },
            { text: 'Acción', confidence: 96, bbox: { x0: 170, y0: 165, x1: 220, y1: 190 } },
            { text: 'sin', confidence: 97, bbox: { x0: 225, y0: 165, x1: 255, y1: 190 } },
            { text: '*', confidence: 68, bbox: { x0: 410, y0: 165, x1: 430, y1: 190 } },
          ],
        },
        {
          text: 'Daño (10G61) recibidos',
          confidence: 84,
          bbox: { x0: 15, y0: 201, x1: 260, y1: 224 },
        },
        {
          text: 'DIRECCION... Gto m. ® á :',
          confidence: 70,
          bbox: { x0: 110, y0: 262, x1: 420, y1: 296 },
        },
        {
          text: 'para Cco: gestudia... ~',
          confidence: 88,
          bbox: { x0: 110, y0: 293, x1: 300, y1: 310 },
        },
        {
          text: 'De DIRECCION PROGRAMA INGENIERIA',
          confidence: 96,
          bbox: { x0: 35, y0: 358, x1: 380, y1: 371 },
        },
        {
          text: 'EN SISTEMAS Y COMPUTACION -Fia +',
          confidence: 91,
          bbox: { x0: 95, y0: 382, x1: 400, y1: 395 },
        },
        {
          text: 'direccion.ingesistemas@ucaldas.edu.co',
          confidence: 88,
          bbox: { x0: 95, y0: 406, x1: 390, y1: 423 },
        },
        {
          text: 'Cco  gestudiantes.ingenieriasistemas',
          confidence: 45,
          bbox: { x0: 35, y0: 440, x1: 380, y1: 457 },
        },
        { text: '.d@ucaldas.edu.co', confidence: 71, bbox: { x0: 95, y0: 465, x1: 260, y1: 479 } },
        {
          text: 'Fecha 29 nov 2026, 8:00 a.m.',
          confidence: 92,
          bbox: { x0: 35, y0: 499, x1: 300, y1: 514 },
        },
        {
          text: 'a Cifrado estandar (TLS).',
          confidence: 91,
          bbox: { x0: 35, y0: 532, x1: 280, y1: 550 },
        },
        {
          text: 'Ver detalles de seguridad',
          confidence: 96,
          bbox: { x0: 95, y0: 561, x1: 280, y1: 577 },
        },
        {
          text: 'PARA: TODOS LOS ESTUDIANTES SEMESTRE 2027-1',
          confidence: 94,
          bbox: { x0: 25, y0: 676, x1: 410, y1: 688 },
        },
        {
          text: 'Reciban un afectuoso saludo:',
          confidence: 92,
          bbox: { x0: 25, y0: 712, x1: 260, y1: 725 },
        },
        {
          text: 'El Departamento de Planeación, Desarrollo',
          confidence: 96,
          bbox: { x0: 25, y0: 749, x1: 400, y1: 764 },
        },
        {
          text: 'Territorial y Estudios Políticos, las y los invita a',
          confidence: 95,
          bbox: { x0: 25, y0: 768, x1: 420, y1: 783 },
        },
        {
          text: 'inscribirse en la actividad opcional denominada:',
          confidence: 96,
          bbox: { x0: 25, y0: 786, x1: 420, y1: 801 },
        },
        {
          text: 'Territorio, Interculturalidad y Acción sin Daño',
          confidence: 95,
          bbox: { x0: 25, y0: 805, x1: 420, y1: 820 },
        },
        {
          text: '(10G61), grupo 01 y 02 CLASE 4569 Y 4573, para el',
          confidence: 95,
          bbox: { x0: 25, y0: 823, x1: 425, y1: 838 },
        },
        { text: '2027-1:', confidence: 91, bbox: { x0: 25, y0: 842, x1: 90, y1: 854 } },
        { text: 'o', confidence: 81, bbox: { x0: 20, y0: 876, x1: 40, y1: 931 } },
        { text: 'Cad Er a', confidence: 63, bbox: { x0: 50, y0: 952, x1: 400, y1: 999 } },
      ],
    });

    expect(parsed.remitente).toBe('direccion.ingesistemas@ucaldas.edu.co');
    expect(parsed.destinatario).toBe('gestudiantes.ingenieriasistemas.d@ucaldas.edu.co');
    expect(parsed.asunto).toBe(
      'Cupo en la opcional: Territorio, Interculturalidad y Acción sin Daño (10G61)',
    );
    expect(parsed.cuerpo.startsWith('PARA: TODOS LOS ESTUDIANTES SEMESTRE 2027-1')).toBe(true);
    expect(parsed.cuerpo.endsWith('2027-1:')).toBe(true);
    expect(parsed.cuerpo).not.toContain('3555000');
    expect(parsed.cuerpo).not.toContain('Cad Er a');
    expect(parsed.cuerpo).not.toContain('Ver detalles de seguridad');
    expect(parsed.confianza).toBe(87);
    expect(parsed.advertencias).toHaveLength(0);
  });

  it('genera advertencia cuando no logra detectar el remitente en la imagen', () => {
    const parsed = parseOcrEmailText('Solo un texto suelto sin dirección de correo.');

    expect(parsed.remitente).toBe('');
    expect(parsed.advertencias.some((w) => w.includes('remitente'))).toBe(true);
  });

  it('fusiona columnas separadas en la misma fila horizontal y repara @ leído como © o con espacios', () => {
    const parsed = parseOcrEmailResult({
      confidence: 84,
      imageWidth: 900,
      imageHeight: 1600,
      text: 'raw',
      lines: [
        { text: 'De', confidence: 90, bbox: { x0: 40, y0: 420, x1: 90, y1: 446 } },
        {
          text: 'DIRECCION PROGRAMA INGENIERIA',
          confidence: 92,
          bbox: { x0: 180, y0: 422, x1: 680, y1: 448 },
        },
        {
          text: 'direccion.ingesistemas © ucaldas.edu.co',
          confidence: 74,
          bbox: { x0: 180, y0: 486, x1: 700, y1: 512 },
        },
        { text: 'Cco', confidence: 88, bbox: { x0: 40, y0: 540, x1: 100, y1: 564 } },
        {
          text: 'gestudiantes.ingenieriasistemas',
          confidence: 82,
          bbox: { x0: 180, y0: 542, x1: 720, y1: 566 },
        },
        {
          text: '.d @ucaldas.edu.co',
          confidence: 79,
          bbox: { x0: 180, y0: 572, x1: 450, y1: 596 },
        },
        {
          text: 'Asunto: Recordatorio de inscripción',
          confidence: 94,
          bbox: { x0: 40, y0: 200, x1: 600, y1: 230 },
        },
        {
          text: 'PARA: TODOS LOS ESTUDIANTES SEMESTRE 2027-1',
          confidence: 95,
          bbox: { x0: 40, y0: 760, x1: 720, y1: 790 },
        },
      ],
    });

    expect(parsed.remitente).toBe('direccion.ingesistemas@ucaldas.edu.co');
    expect(parsed.destinatario).toBe('gestudiantes.ingenieriasistemas.d@ucaldas.edu.co');
    expect(parsed.asunto).toBe('Recordatorio de inscripción');
    expect(parsed.cuerpo).toBe('PARA: TODOS LOS ESTUDIANTES SEMESTRE 2027-1');
  });

  it('usa respaldo del segundo correo en zona de cabeceras cuando la etiqueta Cco se degrada', () => {
    const parsed = parseOcrEmailText(
      [
        'De',
        'direccion.ingesistemas@ucaldas.edu.co',
        'Xco',
        'gestudiantes.ingenieriasistemas.d@ucaldas.edu.co',
        'Fecha 29 nov 2026, 8:00 a.m.',
        'Asunto: Aviso académico',
        'Contenido del mensaje de prueba completo.',
      ].join('\n'),
    );

    expect(parsed.remitente).toBe('direccion.ingesistemas@ucaldas.edu.co');
    expect(parsed.destinatario).toBe('gestudiantes.ingenieriasistemas.d@ucaldas.edu.co');
  });
});
