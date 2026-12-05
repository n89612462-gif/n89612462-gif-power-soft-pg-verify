import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BrowserMultiFormatReader } from '@zxing/browser';
import type { Language, Product } from '../shared/types.ts';
import { normalizeBarcodeInput } from '../shared/accounting.ts';
import { pickName } from './Formatters.tsx';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Flashlight,
  FlashlightOff,
  Keyboard,
  RefreshCw,
  SwitchCamera,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
} from 'lucide-react';

interface ExtendedTrackCapabilities extends MediaTrackCapabilities {
  torch?: boolean;
  focusMode?: string[];
  zoom?: { min: number; max: number; step: number };
}

interface BarcodeDetectorLike {
  detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue: string }>>;
}

interface BarcodeDetectorStatic {
  new (opts?: { formats?: string[] }): BarcodeDetectorLike;
  getSupportedFormats?: () => Promise<string[]>;
}

export interface BarcodeScannerModalProps {
  open: boolean;
  lang: Language;
  products?: Product[];
  mode?: 'SALE' | 'RETURN' | 'CAPTURE';
  requirePermissionPrompt?: boolean;
  onDetectedProduct?: (product: Product, rawCode: string) => { ok: boolean; message?: string } | void;
  onCapturedCode?: (normalizedCode: string) => void;
  onClose: () => void;
}

type CameraStatus = 'idle' | 'prompt' | 'requesting' | 'active' | 'manual_only' | 'error';

function classifyCameraError(err: unknown, lang: Language): { title: string; detail: string } {
  const name = err instanceof DOMException || err instanceof Error ? err.name : '';
  const msg = err instanceof Error ? err.message : String(err ?? '');

  if (typeof window !== 'undefined' && !window.isSecureContext && !['localhost', '127.0.0.1'].includes(window.location.hostname)) {
    return {
      title: lang === 'ar' ? 'الاتصال غير آمن (HTTPS مطلوب)' : 'Secure Context (HTTPS) Required',
      detail:
        lang === 'ar'
          ? 'تتطلب المتصفحات وحاويات WebView تشغيل التطبيق عبر HTTPS لتفعيل الكاميرا. استخدم الإدخال اليدوي أدناه أو افتح عبر HTTPS.'
          : 'Browsers and Android WebView require HTTPS to access the camera. Use manual barcode entry below or open via HTTPS.',
    };
  }

  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || /permission/i.test(msg)) {
    return {
      title: lang === 'ar' ? 'تم رفض أو حظر إذن الكاميرا' : 'Camera Permission Denied or Blocked',
      detail:
        lang === 'ar'
          ? 'اسمح بالوصول إلى الكاميرا من أيقونة القفل في شريط المتصفح أو من إعدادات أذونات تطبيق الأندرويد ثم اضغط "إعادة المحاولة"، أو استخدم الإدخال اليدوي فوراً.'
          : 'Allow camera access from the browser lock icon or Android App Permissions, then tap Retry—or type the barcode manually below.',
    };
  }

  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || /no.*device|not found/i.test(msg)) {
    return {
      title: lang === 'ar' ? 'لم يتم العثور على كاميرا متصلة' : 'No Camera Device Found',
      detail:
        lang === 'ar'
          ? 'لا توجد كاميرا متاحة على هذا الجهاز حالياً. يمكنك استخدام الإدخال اليدوي أو قارئ الباركود USB/Bluetooth أدناه.'
          : 'No camera hardware was detected on this device. You can use manual barcode entry or a USB/Bluetooth scanner below.',
    };
  }

  if (name === 'NotReadableError' || name === 'TrackStartError' || /in use|lock|readable/i.test(msg)) {
    return {
      title: lang === 'ar' ? 'الكاميرا قيد الاستخدام من تطبيق آخر' : 'Camera Busy or Locked',
      detail:
        lang === 'ar'
          ? 'أغلق أي تطبيق أو نافذة أخرى تستخدم الكاميرا ثم اضغط "إعادة المحاولة".'
          : 'Close any other app or tab using the camera and tap Retry.',
    };
  }

  return {
    title: lang === 'ar' ? 'تعذر تشغيل الكاميرا' : 'Unable to Start Camera',
    detail:
      msg ||
      (lang === 'ar'
        ? 'تحقق من أذونات الكاميرا أو استخدم الإدخال اليدوي السريع أدناه.'
        : 'Check camera permissions or use the fast manual barcode input below.'),
  };
}

function formatCameraLabel(device: MediaDeviceInfo, index: number, lang: Language): string {
  const raw = device.label?.trim();
  if (!raw) {
    return lang === 'ar' ? `كاميرا ${index + 1}` : `Camera ${index + 1}`;
  }
  const lower = raw.toLowerCase();
  if (lower.includes('wide') || lower.includes('0.5') || lower.includes('ultra')) {
    return lang === 'ar' ? `كاميرا واسعة (${raw})` : `Wide (${raw})`;
  }
  if (lower.includes('macro')) {
    return lang === 'ar' ? `كاميرا ماكرو (${raw})` : `Macro (${raw})`;
  }
  if (lower.includes('front') || lower.includes('user') || lower.includes('facetime')) {
    return lang === 'ar' ? `الكاميرا الأمامية (${raw})` : `Front (${raw})`;
  }
  if (lower.includes('back') || lower.includes('rear') || lower.includes('environment')) {
    return lang === 'ar' ? `الكاميرا الخلفية (${raw})` : `Rear (${raw})`;
  }
  return raw;
}

export const BarcodeScannerModal: React.FC<BarcodeScannerModalProps> = ({
  open,
  lang,
  products = [],
  mode = 'SALE',
  requirePermissionPrompt,
  onDetectedProduct,
  onCapturedCode,
  onClose,
}) => {
  const shouldGateWithPrompt = requirePermissionPrompt ?? mode === 'CAPTURE';
  const isCaptureMode = mode === 'CAPTURE';
  const isReturn = mode === 'RETURN';

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const trackRef = useRef<MediaStreamTrack | null>(null);
  const timerRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const lastScanRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const manualInputRef = useRef<HTMLInputElement | null>(null);

  const [status, setStatus] = useState<CameraStatus>('idle');
  const [cameraArmed, setCameraArmed] = useState(false);
  const [errorInfo, setErrorInfo] = useState<{ title: string; detail: string } | null>(null);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [zoomRange, setZoomRange] = useState<{ min: number; max: number; step: number } | null>(null);
  const [zoomValue, setZoomValue] = useState<number>(1);
  const [continuousMode, setContinuousMode] = useState(!isCaptureMode);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [manualCode, setManualCode] = useState('');
  const [scanFlash, setScanFlash] = useState<'ok' | 'err' | null>(null);
  const [focusTapPos, setFocusTapPos] = useState<{ x: number; y: number } | null>(null);
  const [lastFeedback, setLastFeedback] = useState<{ type: 'ok' | 'err'; text: string; code: string } | null>(null);
  const [engineLabel, setEngineLabel] = useState<'BarcodeDetector' | 'ZXing'>('ZXing');
  const [retryToken, setRetryToken] = useState(0);

  const onDetectedRef = useRef(onDetectedProduct);
  onDetectedRef.current = onDetectedProduct;
  const onCapturedRef = useRef(onCapturedCode);
  onCapturedRef.current = onCapturedCode;
  const productsRef = useRef(products);
  productsRef.current = products;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const continuousRef = useRef(continuousMode);
  continuousRef.current = continuousMode;
  const soundRef = useRef(soundEnabled);
  soundRef.current = soundEnabled;

  const triggerHaptic = useCallback(() => {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(45);
      }
    } catch {
      // ignore unsupported vibration errors
    }
  }, []);

  const playBeep = useCallback((ok: boolean) => {
    if (!soundRef.current) return;
    try {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
        audioCtxRef.current = new Ctx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') {
        void ctx.resume();
      }
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = ok ? 'sine' : 'triangle';
      const now = ctx.currentTime;
      osc.frequency.setValueAtTime(ok ? 920 : 280, now);
      if (ok) {
        osc.frequency.exponentialRampToValueAtTime(1380, now + 0.06);
      }
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.12);
    } catch {
      // Ignore audio failures on restricted devices
    }
  }, []);

  const stopCameraStream = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const tr = trackRef.current;
    if (tr) {
      try {
        const caps = tr.getCapabilities?.() as ExtendedTrackCapabilities | undefined;
        if (caps?.torch) {
          void tr.applyConstraints({ advanced: [{ torch: false } as MediaTrackConstraintSet] }).catch(() => {});
        }
      } catch {
        // ignore
      }
      trackRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      try {
        videoRef.current.pause();
        videoRef.current.srcObject = null;
      } catch {
        // ignore
      }
    }
    setTorchOn(false);
    setTorchSupported(false);
    setZoomRange(null);
  }, []);

  const handleClose = useCallback(() => {
    stopCameraStream();
    onCloseRef.current();
  }, [stopCameraStream]);

  const handleDecodedRaw = useCallback(
    (rawValue: string, bypassDebounce = false) => {
      const normalized = normalizeBarcodeInput(rawValue);
      if (!normalized) return;

      const now = Date.now();
      if (!bypassDebounce && lastScanRef.current.code === normalized && now - lastScanRef.current.at < 1200) {
        return;
      }
      lastScanRef.current = { code: normalized, at: now };

      if (isCaptureMode) {
        playBeep(true);
        triggerHaptic();
        stopCameraStream();
        onCapturedRef.current?.(normalized);
        onCloseRef.current();
        return;
      }

      const match = productsRef.current.find(
        (p) =>
          normalizeBarcodeInput(p.barcode) === normalized ||
          p.sku.toLowerCase() === normalized.toLowerCase()
      );

      if (!match) {
        playBeep(false);
        setScanFlash('err');
        window.setTimeout(() => setScanFlash(null), 450);
        setLastFeedback({
          type: 'err',
          code: normalized,
          text:
            lang === 'ar'
              ? `الباركود (${normalized}) غير مسجل في الأصناف.`
              : `Barcode (${normalized}) was not found in product catalog.`,
        });
        return;
      }

      const result = onDetectedRef.current?.(match, normalized);
      if (result && result.ok === false) {
        playBeep(false);
        setScanFlash('err');
        window.setTimeout(() => setScanFlash(null), 450);
        setLastFeedback({
          type: 'err',
          code: normalized,
          text:
            result.message ||
            (lang === 'ar' ? 'تعذر إضافة الصنف للسلة.' : 'Unable to add item to cart.'),
        });
        return;
      }

      playBeep(true);
      triggerHaptic();
      setScanFlash('ok');
      window.setTimeout(() => setScanFlash(null), 350);
      setLastFeedback({
        type: 'ok',
        code: normalized,
        text:
          result?.message ||
          (lang === 'ar'
            ? `تم مسح وإضافة: ${pickName(lang, match.name_ar, match.name_en)}`
            : `Scanned & added: ${pickName(lang, match.name_ar, match.name_en)}`),
      });

      if (!continuousRef.current) {
        window.setTimeout(() => {
          handleClose();
        }, 220);
      }
    },
    [handleClose, isCaptureMode, lang, playBeep, stopCameraStream, triggerHaptic]
  );

  // Sync permission arming on open/close
  useEffect(() => {
    if (!open) {
      stopCameraStream();
      setCameraArmed(false);
      setErrorInfo(null);
      setLastFeedback(null);
      setManualCode('');
      setStatus('idle');
      return;
    }

    setLastFeedback(null);
    setErrorInfo(null);
    lastScanRef.current = { code: '', at: 0 };

    if (shouldGateWithPrompt) {
      setCameraArmed(false);
      setStatus('prompt');
    } else {
      setCameraArmed(true);
    }
  }, [open, shouldGateWithPrompt, stopCameraStream]);

  // Camera & Decoder Lifecycle (executes ONLY when open && cameraArmed)
  useEffect(() => {
    if (!open || !cameraArmed) {
      return;
    }

    let cancelled = false;

    const ensureCapacitorCameraPermission = async () => {
      const capCam = (
        window as unknown as {
          Capacitor?: {
            Plugins?: {
              Camera?: {
                checkPermissions?: () => Promise<{ camera?: string }>;
                requestPermissions?: (opts: { permissions: string[] }) => Promise<{ camera?: string }>;
              };
            };
          };
        }
      ).Capacitor?.Plugins?.Camera;

      if (!capCam) return;
      try {
        const current = capCam.checkPermissions ? await capCam.checkPermissions() : null;
        if (current?.camera === 'denied') {
          throw new DOMException('Camera permission denied in native settings', 'NotAllowedError');
        }
        if (current?.camera !== 'granted' && capCam.requestPermissions) {
          const requested = await capCam.requestPermissions({ permissions: ['camera'] });
          if (requested?.camera === 'denied') {
            throw new DOMException('Camera permission denied by user', 'NotAllowedError');
          }
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'NotAllowedError') {
          throw err;
        }
      }
    };

    const acquireStream = async (): Promise<MediaStream> => {
      await ensureCapacitorCameraPermission();

      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error(
          lang === 'ar'
            ? 'واجهة الكاميرا غير مدعومة في هذا المتصفح أو تحتاج اتصال HTTPS آمن.'
            : 'Camera API is unavailable or requires an HTTPS secure context.'
        );
      }

      const baseTarget: MediaTrackConstraints = selectedDeviceId
        ? { deviceId: { exact: selectedDeviceId } }
        : { facingMode: { ideal: facingMode } };

      const attempts: MediaStreamConstraints[] = [
        { video: { ...baseTarget, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false },
        { video: { ...baseTarget, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false },
        { video: baseTarget, audio: false },
        { video: true, audio: false },
      ];

      let lastErr: unknown;
      for (const constraints of attempts) {
        try {
          return await navigator.mediaDevices.getUserMedia(constraints);
        } catch (err) {
          lastErr = err;
          const errName = err instanceof DOMException || err instanceof Error ? err.name : '';
          if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError' || errName === 'NotFoundError' || errName === 'NotReadableError') {
            throw err;
          }
        }
      }
      throw lastErr;
    };

    const start = async () => {
      stopCameraStream();
      setStatus('requesting');
      setErrorInfo(null);

      try {
        const stream = await acquireStream();
        if (cancelled) {
          stream.getTracks().forEach((tr) => tr.stop());
          return;
        }

        streamRef.current = stream;
        const videoTrack = stream.getVideoTracks()[0] ?? null;
        trackRef.current = videoTrack;

        // Enumerate devices now that permission is granted
        try {
          const allDevices = await navigator.mediaDevices.enumerateDevices();
          const videoInputs = allDevices.filter((d) => d.kind === 'videoinput');
          if (!cancelled) {
            setDevices(videoInputs);
            const activeDeviceId = videoTrack?.getSettings?.().deviceId;
            if (activeDeviceId && !selectedDeviceId) {
              setSelectedDeviceId(activeDeviceId);
            }
          }
        } catch {
          // ignore device enumeration errors
        }

        // Apply continuous focus & capture capabilities
        if (videoTrack) {
          try {
            const caps = (videoTrack.getCapabilities?.() ?? {}) as ExtendedTrackCapabilities;
            setTorchSupported(Boolean(caps.torch));
            if (caps.zoom && caps.zoom.max > caps.zoom.min) {
              setZoomRange(caps.zoom);
              setZoomValue(Math.max(1, caps.zoom.min));
            }
            if (Array.isArray(caps.focusMode) && caps.focusMode.includes('continuous')) {
              await videoTrack
                .applyConstraints({ advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet] })
                .catch(() => {});
            }
          } catch {
            // ignore unsupported capability queries
          }
        }

        const videoEl = videoRef.current;
        if (videoEl) {
          videoEl.srcObject = stream;
          await videoEl.play().catch(() => {});
        }
        if (cancelled) return;
        setStatus('active');

        // Choose native BarcodeDetector if available, otherwise ZXing fallback
        const DetectorCtor = (window as unknown as { BarcodeDetector?: BarcodeDetectorStatic }).BarcodeDetector;
        let nativeDetector: BarcodeDetectorLike | null = null;
        if (DetectorCtor) {
          try {
            const desired = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf', 'qr_code', 'data_matrix'];
            const supported = DetectorCtor.getSupportedFormats
              ? await DetectorCtor.getSupportedFormats()
              : desired;
            const formats = desired.filter((f) => supported.includes(f));
            nativeDetector = new DetectorCtor({ formats: formats.length > 0 ? formats : ['ean_13', 'code_128', 'qr_code'] });
            setEngineLabel('BarcodeDetector');
          } catch {
            nativeDetector = null;
          }
        }

        const zxingReader = nativeDetector ? null : new BrowserMultiFormatReader();
        if (!nativeDetector) {
          setEngineLabel('ZXing');
        }

        if (!canvasRef.current) {
          canvasRef.current = document.createElement('canvas');
        }

        const tick = async () => {
          if (cancelled) return;
          const v = videoRef.current;
          if (v && v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0) {
            try {
              if (nativeDetector) {
                const found = await nativeDetector.detect(v);
                if (found.length > 0 && found[0].rawValue) {
                  handleDecodedRaw(found[0].rawValue);
                }
              } else if (zxingReader && canvasRef.current) {
                const targetW = Math.min(960, v.videoWidth);
                const scale = targetW / v.videoWidth;
                const targetH = Math.round(v.videoHeight * scale);
                const canvas = canvasRef.current;
                if (canvas.width !== targetW || canvas.height !== targetH) {
                  canvas.width = targetW;
                  canvas.height = targetH;
                }
                const ctx = canvas.getContext('2d', { willReadFrequently: true });
                if (ctx) {
                  ctx.drawImage(v, 0, 0, targetW, targetH);
                  try {
                    const result = zxingReader.decodeFromCanvas(canvas);
                    const rawText = result?.getText?.();
                    if (rawText) {
                      handleDecodedRaw(rawText);
                    }
                  } catch {
                    // NotFoundException on frames without a barcode is expected
                  }
                }
              }
            } catch {
              // ignore transient decode frame error
            }
          }
          if (!cancelled) {
            timerRef.current = window.setTimeout(tick, nativeDetector ? 110 : 140);
          }
        };

        timerRef.current = window.setTimeout(tick, 180);
      } catch (err) {
        if (!cancelled) {
          setStatus('error');
          setErrorInfo(classifyCameraError(err, lang));
        }
      }
    };

    void start();

    const onVisibilityOrHide = () => {
      if (document.hidden) {
        stopCameraStream();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityOrHide);
    window.addEventListener('pagehide', stopCameraStream);
    window.addEventListener('popstate', stopCameraStream);
    window.addEventListener('hashchange', stopCameraStream);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibilityOrHide);
      window.removeEventListener('pagehide', stopCameraStream);
      window.removeEventListener('popstate', stopCameraStream);
      window.removeEventListener('hashchange', stopCameraStream);
      stopCameraStream();
    };
  }, [open, cameraArmed, selectedDeviceId, facingMode, retryToken, lang, stopCameraStream, handleDecodedRaw]);

  // Clean up AudioContext on unmount
  useEffect(() => {
    return () => {
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        void audioCtxRef.current.close().catch(() => {});
      }
    };
  }, []);

  const handleToggleTorch = async () => {
    const tr = trackRef.current;
    if (!tr || !torchSupported) return;
    const next = !torchOn;
    try {
      await tr.applyConstraints({ advanced: [{ torch: next } as MediaTrackConstraintSet] });
      setTorchOn(next);
    } catch {
      // ignore unsupported toggle error
    }
  };

  const handleCycleZoom = async () => {
    const tr = trackRef.current;
    if (!tr || !zoomRange) return;
    const candidates = [1, 1.5, 2].filter((z) => z >= zoomRange.min && z <= zoomRange.max);
    const list = candidates.length > 0 ? candidates : [zoomRange.min, zoomRange.max];
    const currentIdx = list.findIndex((z) => Math.abs(z - zoomValue) < 0.15);
    const nextZoom = list[(currentIdx + 1) % list.length];
    try {
      await tr.applyConstraints({ advanced: [{ zoom: nextZoom } as MediaTrackConstraintSet] });
      setZoomValue(nextZoom);
    } catch {
      // ignore
    }
  };

  const handleCycleCamera = () => {
    if (devices.length > 1) {
      const idx = devices.findIndex((d) => d.deviceId === selectedDeviceId);
      const nextDevice = devices[(idx + 1) % devices.length];
      setSelectedDeviceId(nextDevice.deviceId);
    } else {
      setSelectedDeviceId('');
      setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'));
    }
  };

  const handleTapFocus = async (e: React.MouseEvent<HTMLVideoElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    setFocusTapPos({ x, y });
    window.setTimeout(() => setFocusTapPos(null), 650);

    const tr = trackRef.current;
    if (!tr) return;
    try {
      const caps = (tr.getCapabilities?.() ?? {}) as ExtendedTrackCapabilities;
      if (Array.isArray(caps.focusMode)) {
        if (caps.focusMode.includes('single-shot')) {
          await tr.applyConstraints({ advanced: [{ focusMode: 'single-shot' } as MediaTrackConstraintSet] }).catch(() => {});
        }
        if (caps.focusMode.includes('continuous')) {
          await tr.applyConstraints({ advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet] }).catch(() => {});
        }
      }
    } catch {
      // ignore
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCode.trim()) return;
    handleDecodedRaw(manualCode, true);
    setManualCode('');
    manualInputRef.current?.focus();
  };

  const handleArmCamera = () => {
    setErrorInfo(null);
    setCameraArmed(true);
    setRetryToken((n) => n + 1);
  };

  const handleUseManualOnly = () => {
    stopCameraStream();
    setCameraArmed(false);
    setStatus('manual_only');
    window.setTimeout(() => {
      manualInputRef.current?.focus();
    }, 30);
  };

  const quickHints = useMemo(() => (isCaptureMode ? [] : products.slice(0, 4)), [isCaptureMode, products]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={lang === 'ar' ? 'ماسح الباركود بالكاميرا' : 'Camera Barcode Scanner'}
      data-testid="barcode-scanner-modal"
    >
      <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-lg overflow-hidden shadow-2xl flex flex-col max-h-[92vh]">
        {/* Header */}
        <div
          className={`flex items-center justify-between px-4 py-3 border-b ${
            isReturn ? 'bg-rose-50 border-rose-200' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <Camera className={`w-4 h-4 shrink-0 ${isReturn ? 'text-rose-700' : 'text-teal-700'}`} />
            <span className="text-sm font-bold text-slate-900 truncate">
              {isCaptureMode
                ? lang === 'ar'
                  ? 'مسح باركود الصنف الجديد'
                  : 'Scan New Product Barcode'
                : lang === 'ar'
                  ? 'مسح الباركود الذكي'
                  : 'Smart Barcode Scanner'}
            </span>
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                isReturn ? 'bg-rose-700 text-white' : isCaptureMode ? 'bg-slate-800 text-white' : 'bg-teal-700 text-white'
              }`}
            >
              {isReturn
                ? lang === 'ar'
                  ? 'مرتجع / RETURN'
                  : 'RETURN'
                : isCaptureMode
                  ? lang === 'ar'
                    ? 'التقاط تلقائي'
                    : 'AUTO-FILL'
                  : lang === 'ar'
                    ? 'بيع / SALE'
                    : 'SALE'}
            </span>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label={lang === 'ar' ? 'إغلاق الماسح' : 'Close scanner'}
            data-testid="scanner-close-btn"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200 hover:text-slate-900 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3 overflow-y-auto">
          {/* Camera Controls Toolbar (hidden until camera is armed) */}
          {status !== 'prompt' && status !== 'manual_only' && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 flex-wrap">
                {status !== 'error' && (
                  <button
                    type="button"
                    onClick={handleCycleCamera}
                    data-testid="scanner-switch-camera-btn"
                    className="inline-flex items-center gap-1.5 px-2.5 h-8 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                  >
                    <SwitchCamera className="w-3.5 h-3.5 text-teal-700" />
                    <span>{lang === 'ar' ? 'تبديل الكاميرا' : 'Switch Camera'}</span>
                  </button>
                )}

                {torchSupported && (
                  <button
                    type="button"
                    onClick={handleToggleTorch}
                    className={`inline-flex items-center gap-1 px-2.5 h-8 rounded-lg border text-xs font-semibold cursor-pointer ${
                      torchOn
                        ? 'bg-amber-500 border-amber-600 text-white'
                        : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {torchOn ? <FlashlightOff className="w-3.5 h-3.5" /> : <Flashlight className="w-3.5 h-3.5" />}
                    <span>{lang === 'ar' ? 'الفلاش' : 'Flash'}</span>
                  </button>
                )}

                {zoomRange && (
                  <button
                    type="button"
                    onClick={handleCycleZoom}
                    className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg border border-slate-300 bg-white text-xs font-mono font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                  >
                    <ZoomIn className="w-3.5 h-3.5 text-slate-600" />
                    <span>{zoomValue.toFixed(1)}x</span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                {!isCaptureMode && (
                  <button
                    type="button"
                    onClick={() => setContinuousMode((prev) => !prev)}
                    className={`px-2.5 h-8 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                      continuousMode
                        ? 'bg-teal-50 border-teal-300 text-teal-800'
                        : 'bg-white border-slate-300 text-slate-700'
                    }`}
                  >
                    {continuousMode
                      ? lang === 'ar'
                        ? 'مسح متتابع'
                        : 'Continuous'
                      : lang === 'ar'
                        ? 'إغلاق بعد المسح'
                        : 'Single Scan'}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setSoundEnabled((prev) => !prev)}
                  aria-label={lang === 'ar' ? 'تبديل صوت التنبيه' : 'Toggle scan beep'}
                  className="w-8 h-8 rounded-lg border border-slate-300 bg-white flex items-center justify-center text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  {soundEnabled ? <Volume2 className="w-3.5 h-3.5 text-teal-700" /> : <VolumeX className="w-3.5 h-3.5 text-slate-400" />}
                </button>
              </div>
            </div>
          )}

          {/* Camera Lens Selector when multiple cameras exist */}
          {devices.length > 1 && status !== 'prompt' && status !== 'manual_only' && (
            <div>
              <label htmlFor="camera-device-select" className="sr-only">
                {lang === 'ar' ? 'اختيار الكاميرا' : 'Select Camera'}
              </label>
              <select
                id="camera-device-select"
                value={selectedDeviceId}
                onChange={(e) => setSelectedDeviceId(e.target.value)}
                className="w-full h-8 px-2.5 text-xs bg-slate-50 border border-slate-300 rounded-lg text-slate-800"
              >
                {devices.map((d, idx) => (
                  <option key={d.deviceId || idx} value={d.deviceId}>
                    {formatCameraLabel(d, idx, lang)}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Just-In-Time Contextual Permission Prompt (before any camera access) */}
          {status === 'prompt' ? (
            <div
              data-testid="scanner-permission-prompt"
              className="p-5 bg-slate-50 border border-slate-200 rounded-xl space-y-4"
            >
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-teal-50 border border-teal-200 text-teal-700 flex items-center justify-center shrink-0">
                  <Camera className="w-5 h-5" />
                </div>
                <div className="space-y-1.5">
                  <h4 className="text-sm font-bold text-slate-900">
                    {lang === 'ar' ? 'طلب إذن الكاميرا لمسح الباركود' : 'Camera Access for Barcode Scanning'}
                  </h4>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {lang === 'ar'
                      ? 'سيتم تشغيل الكاميرا فقط لقراءة الباركود (EAN-13 / EAN-8 / UPC / Code-128 / Code-39 / QR) وتعبئة حقل الباركود في نموذج الصنف تلقائياً، وتُغلق الكاميرا فوراً بعد الالتقاط دون حفظ أي صور.'
                      : 'Your camera will open strictly to scan the product barcode (EAN-13, EAN-8, UPC, Code-128, Code-39, QR) directly into the form. All camera tracks stop immediately upon capture.'}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleArmCamera}
                  data-testid="scanner-allow-camera-btn"
                  className="inline-flex items-center justify-center gap-2 px-4 h-10 rounded-lg bg-teal-700 text-white text-xs font-bold hover:bg-teal-800 cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                  <span>{lang === 'ar' ? 'السماح وتشغيل الكاميرا' : 'Allow & Start Camera'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleUseManualOnly}
                  data-testid="scanner-manual-only-btn"
                  className="inline-flex items-center justify-center gap-2 px-3.5 h-10 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-100 cursor-pointer"
                >
                  <Keyboard className="w-4 h-4" />
                  <span>{lang === 'ar' ? 'إدخال يدوي بدون كاميرا' : 'Enter Manually Instead'}</span>
                </button>
              </div>
            </div>
          ) : status === 'manual_only' ? (
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between gap-3 text-xs">
              <span className="text-slate-600">
                {lang === 'ar'
                  ? 'أنت في وضع الإدخال اليدوي السريع. يمكنك تفعيل الكاميرا في أي لحظة.'
                  : 'Manual barcode entry active. You can enable the camera anytime.'}
              </span>
              <button
                type="button"
                onClick={handleArmCamera}
                className="shrink-0 inline-flex items-center gap-1.5 px-3 h-8 rounded-lg bg-teal-700 text-white font-semibold hover:bg-teal-800 cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>{lang === 'ar' ? 'تشغيل الكاميرا' : 'Enable Camera'}</span>
              </button>
            </div>
          ) : status === 'error' && errorInfo ? (
            <div
              data-testid="scanner-error-box"
              className="p-4 bg-amber-50 border border-amber-300 rounded-xl space-y-2.5 text-xs"
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="font-bold text-amber-900 text-sm">{errorInfo.title}</div>
                  <p className="text-amber-800 leading-relaxed">{errorInfo.detail}</p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleArmCamera}
                  data-testid="scanner-retry-btn"
                  className="inline-flex items-center gap-1.5 px-3 h-9 rounded-lg bg-amber-700 text-white font-semibold hover:bg-amber-800 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'إعادة محاولة تشغيل الكاميرا' : 'Retry Camera'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => manualInputRef.current?.focus()}
                  className="inline-flex items-center gap-1.5 px-3 h-9 rounded-lg border border-amber-400 bg-white text-amber-900 font-semibold hover:bg-amber-100 cursor-pointer"
                >
                  <Keyboard className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'التركيز على الإدخال اليدوي' : 'Use Manual Input'}</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="relative rounded-xl overflow-hidden bg-slate-950 aspect-video border border-slate-800">
              <video
                ref={videoRef}
                onClick={handleTapFocus}
                className="w-full h-full object-cover cursor-crosshair"
                muted
                playsInline
                autoPlay
              />

              {/* Target Reticle Overlay */}
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div
                  className={`w-[72%] h-[48%] rounded-xl border-2 transition-colors duration-200 relative ${
                    scanFlash === 'ok'
                      ? 'border-emerald-400 bg-emerald-400/15'
                      : scanFlash === 'err'
                        ? 'border-rose-400 bg-rose-400/15'
                        : isReturn
                          ? 'border-rose-300/80'
                          : 'border-teal-300/80'
                  }`}
                >
                  <div
                    className={`absolute inset-x-3 top-1/2 h-0.5 -translate-y-1/2 ${
                      scanFlash === 'ok'
                        ? 'bg-emerald-400'
                        : isReturn
                          ? 'bg-rose-400/80'
                          : 'bg-teal-400/80'
                    }`}
                  />
                </div>
              </div>

              {focusTapPos && (
                <div
                  style={{ left: `${focusTapPos.x}%`, top: `${focusTapPos.y}%` }}
                  className="pointer-events-none absolute w-12 h-12 -translate-x-1/2 -translate-y-1/2 rounded-lg border-2 border-amber-300 animate-ping"
                />
              )}

              {status === 'requesting' && (
                <div className="absolute inset-0 bg-slate-950/70 flex flex-col items-center justify-center gap-2 text-white text-xs">
                  <RefreshCw className="w-5 h-5 animate-spin text-teal-400" />
                  <span>{lang === 'ar' ? 'جارٍ طلب إذن الكاميرا وتهيئة التركيز...' : 'Requesting camera permission & autofocus...'}</span>
                </div>
              )}

              <div className="pointer-events-none absolute bottom-2 inset-x-3 flex items-center justify-between text-[10px] font-mono text-white/80">
                <span>{engineLabel}</span>
                <span>{lang === 'ar' ? 'اضغط على الصورة لإعادة التركيز' : 'Tap frame to refocus'}</span>
              </div>
            </div>
          )}

          {/* Scan Result Feedback Banner */}
          {lastFeedback && (
            <div
              data-testid="scanner-feedback-banner"
              className={`p-2.5 rounded-lg border text-xs font-semibold flex items-center gap-2 ${
                lastFeedback.type === 'ok'
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                  : 'bg-rose-50 border-rose-300 text-rose-900'
              }`}
            >
              {lastFeedback.type === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0" />
              )}
              <span className="flex-1 truncate">{lastFeedback.text}</span>
              <span className="font-mono text-[11px] opacity-80">{lastFeedback.code}</span>
            </div>
          )}

          {/* Immediate Manual Barcode Fallback */}
          <form onSubmit={handleManualSubmit} className="pt-1 space-y-2 border-t border-slate-200">
            <label htmlFor="scanner-manual-barcode" className="block text-xs font-semibold text-slate-700">
              {lang === 'ar'
                ? 'إدخال الباركود يدوياً أو عبر قارئ USB/Bluetooth (بديل فوري)'
                : 'Manual / USB Barcode Entry (Instant Fallback)'}
            </label>
            <div className="flex gap-2">
              <input
                ref={manualInputRef}
                id="scanner-manual-barcode"
                type="text"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                data-testid="scanner-manual-input"
                placeholder={lang === 'ar' ? 'أدخل رقم الباركود أو SKU مثل 6291001001011' : 'Enter barcode or SKU e.g. 6291001001011'}
                className={`flex-1 h-10 px-3 text-sm bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white ${
                  manualCode ? 'font-mono' : 'font-sans'
                }`}
              />
              <button
                type="submit"
                data-testid="scanner-manual-submit"
                className={`px-4 h-10 rounded-lg text-xs font-bold text-white cursor-pointer whitespace-nowrap ${
                  isReturn ? 'bg-rose-700 hover:bg-rose-800' : 'bg-teal-700 hover:bg-teal-800'
                }`}
              >
                {lang === 'ar' ? 'تطبيق' : 'Apply'}
              </button>
            </div>
            {quickHints.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                <span>{lang === 'ar' ? 'باركودات متوفرة:' : 'Sample barcodes:'}</span>
                {quickHints.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleDecodedRaw(p.barcode, true)}
                    className="px-1.5 py-0.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 font-mono text-[10px] text-slate-700 cursor-pointer"
                  >
                    {p.barcode}
                  </button>
                ))}
              </div>
            )}
          </form>
        </div>
      </div>
    </div>
  );
};
