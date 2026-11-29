import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ImageIcon,
  MailIcon,
  RefreshIcon,
  ShieldIcon,
  SpinnerIcon,
  UploadIcon,
  WarningIcon,
} from '@/components/Icons';
import { TabPanel, Tabs } from '@/components/Tabs';
import { createAnalysis, extractEmailFromImageApi, getSamples } from '@/lib/api';
import { config } from '@/lib/config';
import { extractOcrFromImage, parseOcrEmailResult, type OcrProgress } from '@/lib/emailOcr';
import { ApiError, getAnalizarErrorMessage } from '@/lib/errors';
import { formatBytes } from '@/lib/format';
import { routes } from '@/lib/routes';
import type { MuestraCaso } from '@/lib/types';
import {
  MAX_ASUNTO_LEN,
  MAX_CABECERAS_LEN,
  MAX_CUERPO_LEN,
  validateModoEml,
  validateModoEnlace,
  validateModoImagen,
  validateModoMuestra,
  validateModoPegar,
  type FormErrorsModoEml,
  type FormErrorsModoEnlace,
  type FormErrorsModoPegar,
} from '@/lib/validation';

type TabMode = 'pegar' | 'eml' | 'imagen' | 'enlace' | 'muestra';

const TABS = [
  { id: 'pegar', label: 'Pegar contenido' },
  { id: 'eml', label: 'Subir archivo .eml' },
  { id: 'imagen', label: 'Imagen / Captura' },
  { id: 'enlace', label: 'Verificar enlace' },
  { id: 'muestra', label: 'Caso de ejemplo' },
];

/**
 * P03 · Analizar correo (§4.2 + modo archivo .eml, Imagen OCR y dry_run).
 */
export function AnalyzePage() {
  const navigate = useNavigate();

  // Modo activo (AC-ANAL-01: conserva lo digitado al alternar)
  const [activeTab, setActiveTab] = useState<TabMode>('pegar');

  // Formulario Modo Pegar
  const [remitente, setRemitente] = useState('');
  const [pegarSinRemitente, setPegarSinRemitente] = useState(false);
  const [destinatario, setDestinatario] = useState('');
  const [asunto, setAsunto] = useState('');
  const [cuerpo, setCuerpo] = useState('');
  const [cabeceras, setCabeceras] = useState('');
  const [pegarErrors, setPegarErrors] = useState<FormErrorsModoPegar>({});
  const [pegarTouched, setPegarTouched] = useState(false);

  // Formulario Modo Enlace rápido
  const [quickUrl, setQuickUrl] = useState('');
  const [quickUrlNote, setQuickUrlNote] = useState('');
  const [enlaceTouched, setEnlaceTouched] = useState(false);
  const [enlaceErrors, setEnlaceErrors] = useState<FormErrorsModoEnlace>({});

  // Formulario Modo EML
  const [emlFile, setEmlFile] = useState<File | null>(null);
  const [emlErrors, setEmlErrors] = useState<FormErrorsModoEml>({});
  const [emlTouched, setEmlTouched] = useState(false);
  const [isDraggingEml, setIsDraggingEml] = useState(false);

  // Formulario Modo Imagen / Captura (OCR local)
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [isDraggingImage, setIsDraggingImage] = useState(false);
  const [isRunningOcr, setIsRunningOcr] = useState(false);
  const [ocrProgress, setOcrProgress] = useState<OcrProgress | null>(null);
  const [ocrWarnings, setOcrWarnings] = useState<string[]>([]);
  const [ocrConfidence, setOcrConfidence] = useState<number | null>(null);
  const [ocrRawText, setOcrRawText] = useState<string>('');
  const [ocrCompleted, setOcrCompleted] = useState(false);
  const [extractionSource, setExtractionSource] = useState<'ia' | 'ocr' | 'ocr-fallback' | null>(
    null,
  );
  const [extractionProvider, setExtractionProvider] = useState<string>('');
  const [imgRemitente, setImgRemitente] = useState('');
  const [imgSinRemitente, setImgSinRemitente] = useState(false);
  const [imgDestinatario, setImgDestinatario] = useState('');
  const [imgAsunto, setImgAsunto] = useState('');
  const [imgCuerpo, setImgCuerpo] = useState('');
  const [imgTouched, setImgTouched] = useState(false);
  const [imgFieldErrors, setImgFieldErrors] = useState<FormErrorsModoPegar>({});

  // Formulario Modo Muestra
  const [samples, setSamples] = useState<MuestraCaso[]>([]);
  const [selectedSampleId, setSelectedSampleId] = useState<string>('');
  const [samplesError, setSamplesError] = useState<string | null>(null);

  // Control dry_run (por defecto true según contrato)
  const [dryRun, setDryRun] = useState(true);

  // Estado de envío / progreso (§4.2 P03-E6)
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [apiError, setApiError] = useState<string | null>(null);
  const [canRetry, setCanRetry] = useState(false);

  // Referencias para accesibilidad y cancelación
  const abortControllerRef = useRef<AbortController | null>(null);
  const ocrAbortRef = useRef<AbortController | null>(null);
  const previewUrlRef = useRef<string | null>(null);
  const timerRef = useRef<number | null>(null);
  const remitenteInputRef = useRef<HTMLInputElement>(null);
  const destinatarioInputRef = useRef<HTMLInputElement>(null);
  const asuntoInputRef = useRef<HTMLInputElement>(null);
  const cuerpoTextareaRef = useRef<HTMLTextAreaElement>(null);
  const cabecerasTextareaRef = useRef<HTMLTextAreaElement>(null);
  const imgRemitenteInputRef = useRef<HTMLInputElement>(null);
  const imgDestinatarioInputRef = useRef<HTMLInputElement>(null);
  const imgAsuntoInputRef = useRef<HTMLInputElement>(null);
  const imgCuerpoTextareaRef = useRef<HTMLTextAreaElement>(null);
  const emlInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  // Cargar casos de ejemplo
  useEffect(() => {
    let isMounted = true;
    getSamples()
      .then((data) => {
        if (!isMounted) return;
        if (Array.isArray(data) && data.length > 0) {
          setSamples(data);
          setSelectedSampleId((prev) => (data.some((s) => s.id === prev) ? prev : data[0]!.id));
          setSamplesError(null);
        } else {
          setSamples([]);
          setSamplesError('El backend no respondió con casos de ejemplo.');
        }
      })
      .catch(() => {
        if (!isMounted) return;
        setSamples([]);
        setSamplesError('El backend no responde. No se pudieron cargar los casos de ejemplo.');
      });

    return () => {
      isMounted = false;
    };
  }, []);

  // Limpiar objectURL y OCR al desmontar
  useEffect(() => {
    return () => {
      ocrAbortRef.current?.abort();
      if (previewUrlRef.current && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(previewUrlRef.current);
      }
    };
  }, []);

  const safeSamples = Array.isArray(samples) ? samples : [];
  const availableSampleIds = safeSamples.length > 0 ? safeSamples.map((s) => s.id) : undefined;

  // Validación en vivo de Modo Pegar, EML, Imagen y Enlace
  const validationResult = validateModoPegar({
    remitente,
    sinRemitente: pegarSinRemitente,
    destinatario,
    asunto,
    cuerpo,
    cabeceras,
  });

  const imgValidationResult = validateModoPegar({
    remitente: imgRemitente,
    sinRemitente: imgSinRemitente,
    destinatario: imgDestinatario,
    asunto: imgAsunto,
    cuerpo: imgCuerpo,
  });

  const emlValidationResult = validateModoEml(emlFile);
  const enlaceValidationResult = validateModoEnlace(quickUrl);

  const isFormValid =
    activeTab === 'pegar'
      ? validationResult.isValid
      : activeTab === 'eml'
        ? emlValidationResult.isValid
        : activeTab === 'imagen'
          ? !isRunningOcr && ocrCompleted && imgValidationResult.isValid
          : activeTab === 'enlace'
            ? enlaceValidationResult.isValid
            : validateModoMuestra(selectedSampleId, availableSampleIds).isValid;

  const handleBlurField = () => {
    setPegarTouched(true);
    setPegarErrors(validationResult.errors);
  };

  const handleImgBlurField = () => {
    setImgTouched(true);
    setImgFieldErrors(imgValidationResult.errors);
  };

  const handleTabChange = (tabId: string) => {
    setActiveTab(tabId as TabMode);
    setApiError(null);
  };

  const handleSelectEmlFile = (file: File | null) => {
    setEmlFile(file);
    setEmlTouched(true);
    setEmlErrors(validateModoEml(file).errors);
    setApiError(null);
  };

  const handleEmlInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    handleSelectEmlFile(file);
  };

  const handleEmlDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingEml(false);
    if (isSubmitting) return;
    const file = e.dataTransfer.files?.[0] ?? null;
    handleSelectEmlFile(file);
  };

  const clearImageSelection = useCallback(() => {
    ocrAbortRef.current?.abort();
    ocrAbortRef.current = null;
    if (previewUrlRef.current && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setImageFile(null);
    setImagePreviewUrl(null);
    setImageError(null);
    setIsRunningOcr(false);
    setOcrProgress(null);
    setOcrWarnings([]);
    setOcrConfidence(null);
    setOcrRawText('');
    setOcrCompleted(false);
    setExtractionSource(null);
    setExtractionProvider('');
    setImgRemitente('');
    setImgSinRemitente(false);
    setImgDestinatario('');
    setImgAsunto('');
    setImgCuerpo('');
    setImgTouched(false);
    setImgFieldErrors({});
    if (imageInputRef.current) {
      imageInputRef.current.value = '';
    }
  }, []);

  const runOcrOnFile = useCallback(async (file: File) => {
    ocrAbortRef.current?.abort();
    const controller = new AbortController();
    ocrAbortRef.current = controller;

    setIsRunningOcr(true);
    setImageError(null);
    setOcrWarnings([]);
    setOcrConfidence(null);
    setOcrRawText('');
    setOcrCompleted(false);
    setExtractionSource(null);
    setExtractionProvider('');
    setOcrProgress({
      status: config.useMockApi ? 'Iniciando lectura OCR…' : 'Extrayendo correo con IA (Visión)…',
      progress: config.useMockApi ? 5 : 35,
    });

    let nextSource: 'ocr' | 'ocr-fallback' = 'ocr';

    if (!config.useMockApi) {
      try {
        const visionRes = await extractEmailFromImageApi(file, controller.signal);
        if (controller.signal.aborted) return;

        const providerLabel =
          visionRes.proveedor?.toLowerCase() === 'groq'
            ? 'Groq'
            : visionRes.proveedor?.toLowerCase() === 'gemini'
              ? 'Gemini'
              : visionRes.proveedor || 'IA';

        setImgRemitente(visionRes.remitente);
        setImgDestinatario(visionRes.destinatario);
        setImgAsunto(visionRes.asunto);
        setImgCuerpo(visionRes.cuerpo);
        setOcrWarnings(visionRes.advertencias ?? []);
        setOcrConfidence(visionRes.confianza > 0 ? visionRes.confianza : null);
        setOcrRawText(
          visionRes.urls_detectadas?.length
            ? `URLs detectadas por Visión IA:\n${visionRes.urls_detectadas.join('\n')}`
            : '',
        );
        setExtractionSource('ia');
        setExtractionProvider(providerLabel);
        setOcrCompleted(true);
        setImgTouched(false);
        setImgFieldErrors({});
        if (ocrAbortRef.current === controller) {
          ocrAbortRef.current = null;
        }
        setIsRunningOcr(false);
        return;
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          if (ocrAbortRef.current === controller) {
            ocrAbortRef.current = null;
          }
          setIsRunningOcr(false);
          return;
        }
        if (err instanceof ApiError && (err.status === 413 || err.status === 422)) {
          setImageError(err.message);
          setOcrCompleted(false);
          if (ocrAbortRef.current === controller) {
            ocrAbortRef.current = null;
          }
          setIsRunningOcr(false);
          return;
        }
        nextSource = 'ocr-fallback';
        setOcrProgress({
          status: 'Visión IA no disponible; ejecutando OCR local de respaldo…',
          progress: 15,
        });
      }
    }

    try {
      const extraction = await extractOcrFromImage(file, setOcrProgress, controller.signal);
      if (controller.signal.aborted) return;

      const parsed = parseOcrEmailResult(extraction);
      setImgRemitente(parsed.remitente);
      setImgDestinatario(parsed.destinatario);
      setImgAsunto(parsed.asunto);
      setImgCuerpo(parsed.cuerpo);
      setOcrWarnings(parsed.advertencias);
      setOcrConfidence(parsed.confianza ?? null);
      setOcrRawText(parsed.textoCrudo);
      setExtractionSource(nextSource);
      setExtractionProvider('');
      setOcrCompleted(true);
      setImgTouched(false);
      setImgFieldErrors({});
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      setImageError(
        'No se pudo leer el texto de la imagen. Verifique que sea clara o copie el correo en la pestaña Pegar contenido.',
      );
      setOcrCompleted(false);
    } finally {
      if (ocrAbortRef.current === controller) {
        ocrAbortRef.current = null;
      }
      setIsRunningOcr(false);
    }
  }, []);

  const handleSelectImageFile = useCallback(
    (file: File | null) => {
      setApiError(null);
      if (!file) {
        clearImageSelection();
        return;
      }

      const check = validateModoImagen(file);
      if (!check.isValid) {
        ocrAbortRef.current?.abort();
        if (previewUrlRef.current && typeof URL.revokeObjectURL === 'function') {
          URL.revokeObjectURL(previewUrlRef.current);
          previewUrlRef.current = null;
        }
        setImageFile(null);
        setImagePreviewUrl(null);
        setOcrCompleted(false);
        setImageError(check.errors.archivo ?? 'Imagen no válida.');
        return;
      }

      if (previewUrlRef.current && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = null;
      }

      let nextPreview: string | null = null;
      if (typeof URL.createObjectURL === 'function') {
        nextPreview = URL.createObjectURL(file);
        previewUrlRef.current = nextPreview;
      }

      setImageFile(file);
      setImagePreviewUrl(nextPreview);
      setImageError(null);
      void runOcrOnFile(file);
    },
    [clearImageSelection, runOcrOnFile],
  );

  const handleImageInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    handleSelectImageFile(file);
  };

  const handleImageDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingImage(false);
    if (isSubmitting) return;
    const file = e.dataTransfer.files?.[0] ?? null;
    handleSelectImageFile(file);
  };

  // Soporte de pegar captura con Ctrl+V cuando la pestaña Imagen / Captura está activa
  useEffect(() => {
    if (activeTab !== 'imagen' || isSubmitting) return;

    const handlePaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;

      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const pastedFile = item.getAsFile();
          if (pastedFile) {
            e.preventDefault();
            handleSelectImageFile(pastedFile);
            break;
          }
        }
      }
    };

    window.addEventListener('paste', handlePaste);
    return () => {
      window.removeEventListener('paste', handlePaste);
    };
  }, [activeTab, isSubmitting, handleSelectImageFile]);

  const handleCopyOcrToPegar = () => {
    setRemitente(imgRemitente);
    setDestinatario(imgDestinatario);
    setAsunto(imgAsunto);
    setCuerpo(imgCuerpo);
    setPegarTouched(false);
    setPegarErrors({});
    setActiveTab('pegar');
    setApiError(null);
  };

  const handleCancel = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
  };

  const executeAnalysis = async () => {
    setApiError(null);
    setCanRetry(false);

    if (activeTab === 'pegar') {
      const check = validateModoPegar({
        remitente,
        sinRemitente: pegarSinRemitente,
        destinatario,
        asunto,
        cuerpo,
        cabeceras,
      });
      if (!check.isValid) {
        setPegarErrors(check.errors);
        setPegarTouched(true);
        // Foco al primer campo con error (§4.2)
        if (check.firstErrorField === 'remitente') remitenteInputRef.current?.focus();
        else if (check.firstErrorField === 'destinatario') destinatarioInputRef.current?.focus();
        else if (check.firstErrorField === 'asunto') asuntoInputRef.current?.focus();
        else if (check.firstErrorField === 'cuerpo') cuerpoTextareaRef.current?.focus();
        else if (check.firstErrorField === 'cabeceras') cabecerasTextareaRef.current?.focus();
        return;
      }
    } else if (activeTab === 'eml') {
      const emlCheck = validateModoEml(emlFile);
      if (!emlCheck.isValid) {
        setEmlErrors(emlCheck.errors);
        setEmlTouched(true);
        return;
      }
    } else if (activeTab === 'imagen') {
      const imgCheck = validateModoPegar({
        remitente: imgRemitente,
        sinRemitente: imgSinRemitente,
        destinatario: imgDestinatario,
        asunto: imgAsunto,
        cuerpo: imgCuerpo,
      });
      if (!imgCheck.isValid) {
        setImgFieldErrors(imgCheck.errors);
        setImgTouched(true);
        if (imgCheck.firstErrorField === 'remitente') imgRemitenteInputRef.current?.focus();
        else if (imgCheck.firstErrorField === 'destinatario')
          imgDestinatarioInputRef.current?.focus();
        else if (imgCheck.firstErrorField === 'asunto') imgAsuntoInputRef.current?.focus();
        else if (imgCheck.firstErrorField === 'cuerpo') imgCuerpoTextareaRef.current?.focus();
        return;
      }
    } else if (activeTab === 'enlace') {
      const urlCheck = validateModoEnlace(quickUrl);
      if (!urlCheck.isValid) {
        setEnlaceErrors(urlCheck.errors);
        setEnlaceTouched(true);
        return;
      }
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;

    setIsSubmitting(true);
    setElapsedSeconds(0);

    // Cronómetro P03-E6
    const startTime = Date.now();
    timerRef.current = window.setInterval(() => {
      const secs = Math.floor((Date.now() - startTime) / 1000);
      setElapsedSeconds(secs);
    }, 1000);

    try {
      let result;
      if (activeTab === 'pegar') {
        result = await createAnalysis(
          {
            modo: 'pegar',
            remitente: pegarSinRemitente ? 'sin-remitente@mensaje.local' : remitente.trim(),
            destinatario: destinatario.trim() || undefined,
            asunto: asunto.trim(),
            cuerpo: cuerpo.trim(),
            cabeceras: cabeceras.trim() || undefined,
            dry_run: dryRun,
          },
          controller.signal,
        );
      } else if (activeTab === 'imagen') {
        result = await createAnalysis(
          {
            modo: 'pegar',
            remitente: imgSinRemitente ? 'sin-remitente@captura.local' : imgRemitente.trim(),
            destinatario: imgDestinatario.trim() || undefined,
            asunto: imgAsunto.trim(),
            cuerpo: imgCuerpo.trim(),
            dry_run: dryRun,
          },
          controller.signal,
        );
      } else if (activeTab === 'enlace') {
        const urls = enlaceValidationResult.urls;
        const bodyParts = [
          'Verificación rápida de enlaces sospechosos:',
          ...urls,
          quickUrlNote.trim() ? `\nContexto del usuario:\n${quickUrlNote.trim()}` : '',
        ].filter(Boolean);
        result = await createAnalysis(
          {
            modo: 'pegar',
            remitente: 'verificacion-enlace@usuario.local',
            asunto: `Verificación de enlace: ${urls[0] ?? quickUrl.trim()}`.slice(
              0,
              MAX_ASUNTO_LEN,
            ),
            cuerpo: bodyParts.join('\n'),
            dry_run: dryRun,
          },
          controller.signal,
        );
      } else if (activeTab === 'eml' && emlFile) {
        result = await createAnalysis(
          {
            modo: 'eml',
            archivo: emlFile,
            dry_run: dryRun,
          },
          controller.signal,
        );
      } else {
        result = await createAnalysis(
          {
            modo: 'muestra',
            muestra_id: selectedSampleId,
            dry_run: dryRun,
          },
          controller.signal,
        );
      }

      // Éxito: redirección a /analisis/:id (§4.2)
      navigate(routes.detail(result.id));
    } catch (err: unknown) {
      const msg = getAnalizarErrorMessage(err);
      setApiError(msg);
      // Habilitar reintento para errores de motor 502/504 o backend no disponible
      if (
        msg.includes('El motor de análisis no respondió') ||
        msg.includes('El backend no responde') ||
        msg.includes('servidor')
      ) {
        setCanRetry(true);
      }
    } finally {
      setIsSubmitting(false);
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      abortControllerRef.current = null;
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!isSubmitting) {
      executeAnalysis();
    }
  };

  const selectedSample = safeSamples.find((s) => s.id === selectedSampleId) ?? safeSamples[0];

  return (
    <section className="analyze-page">
      <header className="page-header">
        {/* P03-E1 */}
        <h1>Analizar un correo</h1>
        {/* P03-E2 */}
        <p className="page-subtitle">
          Pegue el contenido del correo, suba un archivo .eml, cargue una captura de imagen o elija
          un caso de ejemplo. El análisis tarda hasta 60 segundos.
        </p>
      </header>

      {/* P03-E4: Aviso de privacidad */}
      <div className="notice-box" role="note" data-testid="p03-e4">
        No ingrese datos reales de clientes. Los correos y números largos se enmascaran antes de
        guardarse.
      </div>

      {/* Guía rápida en 3 pasos */}
      <ol className="analyze-steps-bar" aria-label="Pasos para analizar un correo">
        <li className="analyze-step-chip">
          <span className="analyze-step-chip__num">1</span>
          <span>Elija cómo ingresar el correo (texto, .eml o captura)</span>
        </li>
        <li className="analyze-step-chip">
          <span className="analyze-step-chip__num">2</span>
          <span>Verifique los datos detectados</span>
        </li>
        <li className="analyze-step-chip">
          <span className="analyze-step-chip__num">3</span>
          <span>Reciba el nivel de riesgo y qué hacer</span>
        </li>
      </ol>

      {/* P03-E3: Pestañas */}
      <Tabs items={TABS} activeId={activeTab} onChange={handleTabChange} />

      <form onSubmit={handleSubmit} noValidate>
        {/* Modo A: Pegar contenido */}
        <TabPanel id="pegar" activeId={activeTab}>
          <div className="form-row-2col">
            <div className="form-group">
              <label htmlFor="remitente-input" className="form-label">
                Remitente <span aria-hidden="true">*</span>
              </label>
              <input
                ref={remitenteInputRef}
                id="remitente-input"
                type="email"
                maxLength={254}
                value={remitente}
                disabled={isSubmitting || pegarSinRemitente}
                onChange={(e) => setRemitente(e.target.value)}
                onBlur={handleBlurField}
                placeholder={
                  pegarSinRemitente ? 'Omitido (SMS / WhatsApp / captura)' : 'nombre@dominio.com'
                }
                className={`form-input ${pegarTouched && pegarErrors.remitente ? 'form-input--error' : ''}`}
                aria-describedby={pegarErrors.remitente ? 'remitente-error' : undefined}
                aria-invalid={!!pegarErrors.remitente}
                required={!pegarSinRemitente}
              />
              <label className="checkbox-label no-sender-checkbox">
                <input
                  type="checkbox"
                  checked={pegarSinRemitente}
                  disabled={isSubmitting}
                  onChange={(e) => {
                    setPegarSinRemitente(e.target.checked);
                    if (e.target.checked) {
                      setPegarErrors((prev) => ({ ...prev, remitente: undefined }));
                    }
                  }}
                  data-testid="no-sender-checkbox"
                />
                <span>No tengo el remitente (SMS, WhatsApp o mensaje parcial)</span>
              </label>
              {pegarTouched && pegarErrors.remitente && (
                <p id="remitente-error" className="form-error" role="alert">
                  {pegarErrors.remitente}
                </p>
              )}
            </div>

            <div className="form-group">
              <label htmlFor="destinatario-input" className="form-label">
                Destinatario (opcional)
              </label>
              <input
                ref={destinatarioInputRef}
                id="destinatario-input"
                type="email"
                maxLength={254}
                value={destinatario}
                disabled={isSubmitting}
                onChange={(e) => setDestinatario(e.target.value)}
                onBlur={handleBlurField}
                placeholder="usuario@empresa.com"
                className={`form-input ${pegarTouched && pegarErrors.destinatario ? 'form-input--error' : ''}`}
                aria-describedby={pegarErrors.destinatario ? 'destinatario-error' : undefined}
                aria-invalid={!!pegarErrors.destinatario}
              />
              {pegarTouched && pegarErrors.destinatario && (
                <p id="destinatario-error" className="form-error" role="alert">
                  {pegarErrors.destinatario}
                </p>
              )}
            </div>
          </div>

          <div className="form-group">
            <label htmlFor="asunto-input" className="form-label">
              Asunto <span aria-hidden="true">*</span>
            </label>
            <input
              ref={asuntoInputRef}
              id="asunto-input"
              type="text"
              maxLength={MAX_ASUNTO_LEN}
              value={asunto}
              disabled={isSubmitting}
              onChange={(e) => setAsunto(e.target.value)}
              onBlur={handleBlurField}
              placeholder="Asunto del correo"
              className={`form-input ${pegarTouched && pegarErrors.asunto ? 'form-input--error' : ''}`}
              aria-describedby={pegarErrors.asunto ? 'asunto-error' : undefined}
              aria-invalid={!!pegarErrors.asunto}
              required
            />
            {pegarTouched && pegarErrors.asunto && (
              <p id="asunto-error" className="form-error" role="alert">
                {pegarErrors.asunto}
              </p>
            )}
          </div>

          <div className="form-group">
            <label htmlFor="cuerpo-input" className="form-label">
              Cuerpo <span aria-hidden="true">*</span>
            </label>
            <textarea
              ref={cuerpoTextareaRef}
              id="cuerpo-input"
              rows={8}
              maxLength={MAX_CUERPO_LEN}
              value={cuerpo}
              disabled={isSubmitting}
              onChange={(e) => setCuerpo(e.target.value)}
              onBlur={handleBlurField}
              placeholder="Pegue aquí el texto completo del correo..."
              className={`form-textarea ${pegarTouched && pegarErrors.cuerpo ? 'form-textarea--error' : ''}`}
              aria-describedby="cuerpo-count cuerpo-error"
              aria-invalid={!!pegarErrors.cuerpo}
              required
            />
            <div className="form-helper">
              <span id="cuerpo-count">{cuerpo.length} / 20 000</span>
            </div>
            {pegarTouched && pegarErrors.cuerpo && (
              <p id="cuerpo-error" className="form-error" role="alert">
                {pegarErrors.cuerpo}
              </p>
            )}
          </div>

          <details className="advanced-options">
            <summary>Opciones técnicas: agregar cabeceras del correo (opcional)</summary>
            <div className="form-group advanced-options__body">
              <label htmlFor="cabeceras-input" className="form-label">
                Cabeceras (opcional)
              </label>
              <textarea
                ref={cabecerasTextareaRef}
                id="cabeceras-input"
                rows={4}
                maxLength={MAX_CABECERAS_LEN}
                value={cabeceras}
                disabled={isSubmitting}
                onChange={(e) => setCabeceras(e.target.value)}
                placeholder="Received: from mail.example.com..."
                className={`form-textarea ${pegarTouched && pegarErrors.cabeceras ? 'form-textarea--error' : ''}`}
                aria-describedby={pegarErrors.cabeceras ? 'cabeceras-error' : undefined}
              />
              {pegarTouched && pegarErrors.cabeceras && (
                <p id="cabeceras-error" className="form-error" role="alert">
                  {pegarErrors.cabeceras}
                </p>
              )}
            </div>
          </details>
        </TabPanel>

        {/* Modo B: Subir archivo .eml */}
        <TabPanel id="eml" activeId={activeTab}>
          <div
            className={`eml-dropzone ${isDraggingEml ? 'eml-dropzone--active' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDraggingEml(true);
            }}
            onDragLeave={() => setIsDraggingEml(false)}
            onDrop={handleEmlDrop}
            data-testid="eml-dropzone"
          >
            <UploadIcon size={28} className="eml-dropzone__icon" />
            <p className="eml-dropzone__title">
              Arrastre un archivo <code>.eml</code> aquí o selecciónelo desde su equipo
            </p>
            <p className="eml-dropzone__hint">
              Debe contener cabeceras From/Subject válidas · Tamaño máximo: 25 MB
            </p>
            <label htmlFor="eml-file-input" className="btn btn--secondary btn--sm">
              Seleccionar archivo .eml
            </label>
            <input
              ref={emlInputRef}
              id="eml-file-input"
              type="file"
              accept=".eml,message/rfc822"
              disabled={isSubmitting}
              onChange={handleEmlInputChange}
              className="sr-only-input"
              data-testid="eml-file-input"
            />
          </div>

          {emlFile && (
            <div className="eml-file-card" data-testid="eml-file-card">
              <div className="eml-file-card__info">
                <MailIcon size={18} />
                <div>
                  <strong>{emlFile.name}</strong>
                  <span className="eml-file-card__size">{formatBytes(emlFile.size)}</span>
                </div>
              </div>
              <button
                type="button"
                className="btn btn--secondary btn--sm"
                disabled={isSubmitting}
                onClick={() => {
                  setEmlFile(null);
                  setEmlErrors({});
                  setEmlTouched(false);
                  if (emlInputRef.current) emlInputRef.current.value = '';
                }}
              >
                Quitar
              </button>
            </div>
          )}

          {emlTouched && emlErrors.archivo && (
            <p className="form-error" role="alert" data-testid="eml-error">
              {emlErrors.archivo}
            </p>
          )}
        </TabPanel>

        {/* Modo C: Subir o pegar captura de imagen con OCR local */}
        <TabPanel id="imagen" activeId={activeTab}>
          <div
            className={`eml-dropzone ${isDraggingImage ? 'eml-dropzone--active' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDraggingImage(true);
            }}
            onDragLeave={() => setIsDraggingImage(false)}
            onDrop={handleImageDrop}
            data-testid="image-dropzone"
          >
            <ImageIcon size={28} className="eml-dropzone__icon" />
            <p className="eml-dropzone__title">
              Arrastre una captura del correo, selecciónela o péguela con <code>Ctrl+V</code>
            </p>
            <p className="eml-dropzone__hint">
              Extracción inteligente con IA (Visión) + respaldo OCR local · PNG, JPG o WEBP (máx. 10
              MB)
            </p>
            <label htmlFor="image-file-input" className="btn btn--secondary btn--sm">
              Seleccionar imagen
            </label>
            <input
              ref={imageInputRef}
              id="image-file-input"
              type="file"
              accept="image/png,image/jpeg,image/webp"
              disabled={isSubmitting || isRunningOcr}
              onChange={handleImageInputChange}
              className="sr-only-input"
              data-testid="image-file-input"
            />
          </div>

          <p className="image-capture-tip">
            Consejo: para mejores resultados, tome la captura con los detalles del remitente
            visibles (en Gmail toque la flecha junto al nombre del remitente).
          </p>

          {imageError && (
            <p className="form-error" role="alert" data-testid="image-error">
              {imageError}
            </p>
          )}

          {imageFile && (
            <div className="image-preview-card" data-testid="image-preview-card">
              <div className="image-preview-card__left">
                {imagePreviewUrl && (
                  <img
                    src={imagePreviewUrl}
                    alt={`Vista previa de ${imageFile.name}`}
                    className="image-preview-thumb"
                  />
                )}
                <div className="image-preview-meta">
                  <strong>{imageFile.name}</strong>
                  <span className="eml-file-card__size">{formatBytes(imageFile.size)}</span>
                </div>
              </div>
              <div className="image-preview-card__actions">
                <button
                  type="button"
                  className="btn btn--secondary btn--sm"
                  disabled={isSubmitting || isRunningOcr}
                  onClick={() => void runOcrOnFile(imageFile)}
                >
                  <RefreshIcon size={14} />
                  <span>Reprocesar imagen</span>
                </button>
                <button
                  type="button"
                  className="btn btn--secondary btn--sm"
                  disabled={isSubmitting}
                  onClick={clearImageSelection}
                >
                  Quitar
                </button>
              </div>
            </div>
          )}

          {isRunningOcr && (
            <div className="ocr-progress-box" role="status" data-testid="ocr-progress">
              <div className="ocr-progress-box__top">
                <SpinnerIcon size={16} className="icon-spin" />
                <span>{ocrProgress?.status ?? 'Extrayendo texto de la captura…'}</span>
                <strong>{ocrProgress?.progress ?? 0}%</strong>
              </div>
              <div className="ocr-progress-bar" aria-hidden="true">
                <div
                  className="ocr-progress-bar__fill"
                  style={{ width: `${ocrProgress?.progress ?? 10}%` }}
                />
              </div>
            </div>
          )}

          {ocrCompleted && (
            <div className="ocr-synthesized-card" data-testid="ocr-synthesized-form">
              <div className="ocr-synthesized-header">
                <div>
                  <div className="ocr-synthesized-title-row">
                    <h3>Texto sintetizado desde la captura</h3>
                    {extractionSource && (
                      <span
                        className={`extraction-source-pill ${
                          extractionSource === 'ia'
                            ? 'extraction-source-pill--ia'
                            : 'extraction-source-pill--ocr'
                        }`}
                        data-testid="extraction-source-pill"
                      >
                        {extractionSource === 'ia'
                          ? `Extraído con IA · ${extractionProvider}`
                          : extractionSource === 'ocr-fallback'
                            ? 'OCR local (respaldo)'
                            : 'OCR local'}
                      </span>
                    )}
                    {ocrConfidence !== null && ocrConfidence > 0 && (
                      <span className="ocr-confidence-pill" data-testid="ocr-confidence-pill">
                        {extractionSource === 'ia' ? 'Confianza IA' : 'Confianza OCR'}:{' '}
                        {ocrConfidence} %
                      </span>
                    )}
                  </div>
                  <p className="ocr-synthesized-hint">
                    Verifique o complete los campos extraídos antes de enviar al motor de detección.
                  </p>
                </div>
                <div className="ocr-synthesized-actions">
                  <button
                    type="submit"
                    className="btn btn--primary btn--sm"
                    disabled={!imgValidationResult.isValid || isSubmitting}
                    data-testid="quick-analyze-image-btn"
                  >
                    <ShieldIcon size={14} />
                    <span>Analizar ahora</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn--secondary btn--sm"
                    onClick={handleCopyOcrToPegar}
                    disabled={isSubmitting}
                    data-testid="copy-ocr-to-pegar-btn"
                  >
                    Pasar a Pegar contenido
                  </button>
                </div>
              </div>

              {ocrWarnings.length > 0 && (
                <div className="ocr-warnings-box" role="note" data-testid="ocr-warnings">
                  <WarningIcon size={16} />
                  <ul>
                    {ocrWarnings.map((warn) => (
                      <li key={warn}>{warn}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="form-row-2col">
                <div className="form-group">
                  <label htmlFor="img-remitente-input" className="form-label">
                    Remitente detectado <span aria-hidden="true">*</span>
                  </label>
                  <input
                    ref={imgRemitenteInputRef}
                    id="img-remitente-input"
                    type="email"
                    maxLength={254}
                    value={imgRemitente}
                    disabled={isSubmitting || imgSinRemitente}
                    onChange={(e) => setImgRemitente(e.target.value)}
                    onBlur={handleImgBlurField}
                    placeholder={
                      imgSinRemitente ? 'Omitido (captura sin remitente)' : 'nombre@dominio.com'
                    }
                    className={`form-input ${imgTouched && imgFieldErrors.remitente ? 'form-input--error' : ''}`}
                    aria-invalid={!!imgFieldErrors.remitente}
                    required={!imgSinRemitente}
                  />
                  <label className="checkbox-label no-sender-checkbox">
                    <input
                      type="checkbox"
                      checked={imgSinRemitente}
                      disabled={isSubmitting}
                      onChange={(e) => {
                        setImgSinRemitente(e.target.checked);
                        if (e.target.checked) {
                          setImgFieldErrors((prev) => ({ ...prev, remitente: undefined }));
                        }
                      }}
                      data-testid="img-no-sender-checkbox"
                    />
                    <span>No aparece el remitente en la captura</span>
                  </label>
                  {imgTouched && imgFieldErrors.remitente && (
                    <p className="form-error" role="alert">
                      {imgFieldErrors.remitente}
                    </p>
                  )}
                </div>

                <div className="form-group">
                  <label htmlFor="img-destinatario-input" className="form-label">
                    Destinatario (opcional)
                  </label>
                  <input
                    ref={imgDestinatarioInputRef}
                    id="img-destinatario-input"
                    type="email"
                    maxLength={254}
                    value={imgDestinatario}
                    disabled={isSubmitting}
                    onChange={(e) => setImgDestinatario(e.target.value)}
                    onBlur={handleImgBlurField}
                    placeholder="usuario@empresa.com"
                    className={`form-input ${imgTouched && imgFieldErrors.destinatario ? 'form-input--error' : ''}`}
                    aria-invalid={!!imgFieldErrors.destinatario}
                  />
                  {imgTouched && imgFieldErrors.destinatario && (
                    <p className="form-error" role="alert">
                      {imgFieldErrors.destinatario}
                    </p>
                  )}
                </div>
              </div>

              <div className="form-group">
                <label htmlFor="img-asunto-input" className="form-label">
                  Asunto detectado <span aria-hidden="true">*</span>
                </label>
                <input
                  ref={imgAsuntoInputRef}
                  id="img-asunto-input"
                  type="text"
                  maxLength={MAX_ASUNTO_LEN}
                  value={imgAsunto}
                  disabled={isSubmitting}
                  onChange={(e) => setImgAsunto(e.target.value)}
                  onBlur={handleImgBlurField}
                  placeholder="Asunto del correo"
                  className={`form-input ${imgTouched && imgFieldErrors.asunto ? 'form-input--error' : ''}`}
                  aria-invalid={!!imgFieldErrors.asunto}
                  required
                />
                {imgTouched && imgFieldErrors.asunto && (
                  <p className="form-error" role="alert">
                    {imgFieldErrors.asunto}
                  </p>
                )}
              </div>

              <div className="form-group">
                <label htmlFor="img-cuerpo-input" className="form-label">
                  Cuerpo extraído <span aria-hidden="true">*</span>
                </label>
                <textarea
                  ref={imgCuerpoTextareaRef}
                  id="img-cuerpo-input"
                  rows={7}
                  maxLength={MAX_CUERPO_LEN}
                  value={imgCuerpo}
                  disabled={isSubmitting}
                  onChange={(e) => setImgCuerpo(e.target.value)}
                  onBlur={handleImgBlurField}
                  placeholder="Texto extraído de la imagen..."
                  className={`form-textarea ${imgTouched && imgFieldErrors.cuerpo ? 'form-textarea--error' : ''}`}
                  aria-invalid={!!imgFieldErrors.cuerpo}
                  required
                />
                <div className="form-helper">
                  <span>{imgCuerpo.length} / 20 000</span>
                </div>
                {imgTouched && imgFieldErrors.cuerpo && (
                  <p className="form-error" role="alert">
                    {imgFieldErrors.cuerpo}
                  </p>
                )}
              </div>

              {ocrRawText && (
                <details className="ocr-raw-details">
                  <summary>Ver texto crudo detectado por OCR</summary>
                  <pre className="ocr-raw-pre">{ocrRawText}</pre>
                </details>
              )}
            </div>
          )}
        </TabPanel>

        {/* Modo D: Verificador rápido de enlace sospechoso */}
        <TabPanel id="enlace" activeId={activeTab}>
          <div className="quick-url-card">
            <div className="form-group">
              <label htmlFor="quick-url-input" className="form-label">
                Enlace sospechoso (URL) <span aria-hidden="true">*</span>
              </label>
              <input
                id="quick-url-input"
                type="url"
                value={quickUrl}
                disabled={isSubmitting}
                onChange={(e) => {
                  setQuickUrl(e.target.value);
                  if (enlaceTouched) {
                    setEnlaceErrors(validateModoEnlace(e.target.value).errors);
                  }
                }}
                onBlur={() => {
                  setEnlaceTouched(true);
                  setEnlaceErrors(enlaceValidationResult.errors);
                }}
                placeholder="https://banco-verificacion-ejemplo.com/login"
                className={`form-input ${enlaceTouched && enlaceErrors.enlace ? 'form-input--error' : ''}`}
                data-testid="quick-url-input"
                required
              />
              {enlaceTouched && enlaceErrors.enlace && (
                <p className="form-error" role="alert">
                  {enlaceErrors.enlace}
                </p>
              )}
              <p className="image-capture-tip">
                Pegue el enlace sin abrirlo. El sistema revisa su reputación, estructura y señales
                de suplantación.
              </p>
            </div>

            <div className="form-group">
              <label htmlFor="quick-url-note" className="form-label">
                ¿Dónde recibió este enlace? (opcional)
              </label>
              <textarea
                id="quick-url-note"
                rows={3}
                maxLength={1000}
                value={quickUrlNote}
                disabled={isSubmitting}
                onChange={(e) => setQuickUrlNote(e.target.value)}
                placeholder="Ej.: Me llegó por SMS diciendo que mi paquete está retenido..."
                className="form-textarea"
                data-testid="quick-url-note"
              />
            </div>
          </div>
        </TabPanel>

        {/* Modo E: Caso de ejemplo */}
        <TabPanel id="muestra" activeId={activeTab}>
          {samplesError && (
            <div
              className="backend-offline-banner"
              role="alert"
              data-testid="backend-offline-banner"
            >
              <div className="backend-offline-banner__header">
                <WarningIcon size={18} className="backend-offline-banner__icon" />
                <strong>El backend no responde</strong>
              </div>
              <p className="backend-offline-banner__desc">
                No se pudieron cargar los casos de ejemplo desde el servidor. Puede escribir o pegar
                el correo en la pestaña{' '}
                <button
                  type="button"
                  className="link-inline-btn"
                  onClick={() => handleTabChange('pegar')}
                >
                  Pegar contenido
                </button>{' '}
                o reintentar en unos segundos.
              </p>
            </div>
          )}

          <div
            className="sample-cards-grid"
            role="radiogroup"
            aria-label="Casos de ejemplo disponibles"
          >
            {safeSamples.map((sample) => {
              const isSelected = selectedSampleId === sample.id;
              return (
                <div
                  key={sample.id}
                  role="radio"
                  aria-checked={isSelected}
                  tabIndex={isSelected ? 0 : -1}
                  className={`sample-card ${isSelected ? 'sample-card--selected' : ''}`}
                  onClick={() => !isSubmitting && setSelectedSampleId(sample.id)}
                  onKeyDown={(e) => {
                    if (e.key === ' ' || e.key === 'Enter') {
                      e.preventDefault();
                      if (!isSubmitting) setSelectedSampleId(sample.id);
                    }
                  }}
                >
                  <div className="sample-card__header">
                    <span className="sample-card__radio" aria-hidden="true" />
                    <h3 className="sample-card__title">{sample.titulo}</h3>
                  </div>
                  <p className="sample-card__desc">{sample.descripcion}</p>
                </div>
              );
            })}
          </div>

          {/* Vista previa de solo lectura (§4.2) */}
          {selectedSample && (
            <div className="sample-preview" data-testid="sample-preview">
              <h3 className="sample-preview__title">Vista previa del caso</h3>
              <div className="sample-preview__row">
                <strong>Remitente:</strong>{' '}
                <span>{selectedSample.remitente || 'No especificado'}</span>
              </div>
              <div className="sample-preview__row">
                <strong>Asunto:</strong> <span>{selectedSample.asunto}</span>
              </div>
              <div className="sample-preview__body">
                <strong>Cuerpo:</strong>
                <pre>{selectedSample.cuerpo}</pre>
              </div>
            </div>
          )}
        </TabPanel>

        {/* Opciones avanzadas */}
        <details className="advanced-options">
          <summary>Opciones avanzadas del análisis</summary>
          <div className="dry-run-toggle advanced-options__body">
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={dryRun}
                disabled={isSubmitting}
                onChange={(e) => setDryRun(e.target.checked)}
                data-testid="dry-run-checkbox"
              />
              <span>Solo evaluar (sin ejecutar acciones automáticas)</span>
            </label>
            <span className="dry-run-toggle__hint">
              Analiza el correo sin mover mensajes en Gmail ni generar alertas externas.
            </span>
          </div>
        </details>

        {/* Mensaje de error en línea sin perder lo digitado (§4.2) */}
        {apiError && (
          <div className="analyze-error-box" role="alert" data-testid="analyze-error">
            <p>{apiError}</p>
            {canRetry && (
              <button type="button" onClick={executeAnalysis} className="btn btn--outline btn--sm">
                <RefreshIcon size={14} />
                <span>Reintentar</span>
              </button>
            )}
          </div>
        )}

        {/* Controles principales y P03-E6 (Progreso con simulador de escaneo forense) */}
        <div className="analyze-actions">
          {isSubmitting ? (
            <div className="cyber-scanner-wrapper" data-testid="p03-e6">
              <div className="cyber-scanner-card">
                <div className="cyber-scanner-card__header">
                  <div className="cyber-scanner-card__status">
                    <span className="cyber-scanner-dot" aria-hidden="true" />
                    <span>ESCANEANDO AMENAZAS EN TIEMPO REAL</span>
                  </div>
                  <span className="cyber-scanner-time">Analizando… {elapsedSeconds} s</span>
                </div>

                <div className="cyber-scanner-card__body">
                  <div className="cyber-scanner-laser" aria-hidden="true" />
                  <div className="cyber-scanner-phase">
                    <SpinnerIcon size={18} className="icon-spin text-cyan" />
                    <span className="cyber-scanner-phase-text">
                      {elapsedSeconds < 1 &&
                        'Fase 1/4: Desensibilizando PII y entidades en memoria…'}
                      {elapsedSeconds >= 1 &&
                        elapsedSeconds < 2 &&
                        'Fase 2/4: Evaluando sintaxis SPF, DKIM y dominios homoglíficos…'}
                      {elapsedSeconds >= 2 &&
                        elapsedSeconds < 3 &&
                        'Fase 3/4: Agente IA examinando intencionalidad y coerción BEC…'}
                      {elapsedSeconds >= 3 &&
                        'Fase 4/4: Sintetizando evidencias forenses y calculando score…'}
                    </span>
                  </div>

                  <div className="cyber-scanner-meter" aria-hidden="true">
                    <div
                      className="cyber-scanner-meter__bar"
                      style={{
                        width: `${Math.min(96, Math.max(22, (elapsedSeconds + 1) * 26))}%`,
                      }}
                    />
                  </div>
                </div>

                <div className="cyber-scanner-card__footer">
                  <span className="cyber-scanner-security-note">
                    Protección activa · Cero persistencia de credenciales
                  </span>
                  <button
                    type="button"
                    onClick={handleCancel}
                    className="btn btn--secondary btn--sm"
                    data-testid="cancel-analysis"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <button
              type="submit"
              disabled={!isFormValid || isSubmitting}
              className="btn btn--primary btn--lg btn--analyze-glow"
              data-testid="p03-e5"
            >
              <ShieldIcon size={20} />
              <span>Analizar Correo</span>
            </button>
          )}
        </div>
      </form>
    </section>
  );
}
