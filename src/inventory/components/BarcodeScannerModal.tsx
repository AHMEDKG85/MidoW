import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import jsQR from 'jsqr';
import {
  Camera,
  Crosshair,
  Flashlight,
  Keyboard,
  RefreshCw,
  Sparkles,
  X,
  ZoomIn,
} from 'lucide-react';
import { InvLanguage } from '../types';
import {
  buildMacroFocusConstraints,
  buildMacroVideoConstraints,
  CameraLensInfo,
  clampNumber,
  computeRecommendedMacroZoom,
  enhanceQrImageDataContrast,
  extractMacroCapabilities,
  MACRO_CAMERA_STORAGE_KEYS,
  MacroTrackCapabilities,
  pickPreferredMacroCamera,
  rankCamerasForMacro,
} from '../lib/macroCamera';

interface BarcodeScannerModalProps {
  isOpen: boolean;
  lang: InvLanguage;
  onDetected: (barcode: string) => void;
  onClose: () => void;
  preserveCase?: boolean;
  headerTitle?: string;
  banner?: React.ReactNode;
  manualPlaceholder?: string;
}

interface NativeBarcodeResult {
  rawValue?: string;
}

interface NativeBarcodeDetector {
  detect(source: CanvasImageSource): Promise<NativeBarcodeResult[]>;
}

type NativeBarcodeDetectorCtor = new (options?: {
  formats?: string[];
}) => NativeBarcodeDetector;

function readSavedBool(key: string, fallback: boolean): boolean {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === 'true') return true;
    if (raw === 'false') return false;
  } catch {
    // ignore storage errors
  }
  return fallback;
}

function readSavedString(key: string): string | null {
  try {
    const raw = window.localStorage.getItem(key);
    return raw && raw.trim() ? raw.trim() : null;
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string | null): void {
  try {
    if (value === null) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, value);
    }
  } catch {
    // ignore storage errors
  }
}

export const BarcodeScannerModal: React.FC<BarcodeScannerModalProps> = ({
  isOpen,
  lang,
  onDetected,
  onClose,
  preserveCase = false,
  headerTitle,
  banner,
  manualPlaceholder,
}) => {
  const regionId = useId().replace(/:/g, '_');
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const onDetectedRef = useRef(onDetected);
  const langRef = useRef(lang);
  const preserveCaseRef = useRef(preserveCase);

  const [manualCode, setManualCode] = useState('');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraActive, setCameraActive] = useState(false);

  const [macroMode, setMacroMode] = useState<boolean>(() =>
    readSavedBool(MACRO_CAMERA_STORAGE_KEYS.macroMode, true)
  );
  const macroModeRef = useRef(macroMode);
  const [scanAllFormats, setScanAllFormats] = useState<boolean>(false);
  const [focusPulse, setFocusPulse] = useState<boolean>(false);

  const [cameraLenses, setCameraLenses] = useState<CameraLensInfo[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string | null>(() =>
    readSavedString(MACRO_CAMERA_STORAGE_KEYS.preferredCameraId)
  );
  const [activeCameraId, setActiveCameraId] = useState<string | null>(null);

  const [trackCaps, setTrackCaps] = useState<MacroTrackCapabilities>(() =>
    extractMacroCapabilities(null)
  );
  const [zoomValue, setZoomValue] = useState<number>(1);
  const [digitalZoom, setDigitalZoom] = useState<number>(1.35);
  const digitalZoomRef = useRef(digitalZoom);

  const [torchOn, setTorchOn] = useState<boolean>(false);
  const [manualFocusEnabled, setManualFocusEnabled] = useState<boolean>(false);
  const [focusDistance, setFocusDistance] = useState<number>(0);

  const lastEmitRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });

  useEffect(() => {
    onDetectedRef.current = onDetected;
    langRef.current = lang;
    preserveCaseRef.current = preserveCase;
  }, [onDetected, lang, preserveCase]);

  useEffect(() => {
    if (!isOpen) {
      lastEmitRef.current = { code: '', at: 0 };
    }
  }, [isOpen]);

  useEffect(() => {
    macroModeRef.current = macroMode;
    writeStorage(MACRO_CAMERA_STORAGE_KEYS.macroMode, String(macroMode));
  }, [macroMode]);

  useEffect(() => {
    digitalZoomRef.current = macroMode ? digitalZoom : 1;
  }, [digitalZoom, macroMode]);

  const emitDecodedCode = (rawText: string) => {
    const trimmed = rawText.trim();
    const clean = preserveCaseRef.current ? trimmed : trimmed.toUpperCase();
    if (!clean) return;
    const now = Date.now();
    const prev = lastEmitRef.current;
    // Prevent simultaneous double-triggers from Html5Qrcode + jsQR + BarcodeDetector
    // while still supporting continuous scanning in CountingView.
    if (prev.code === clean && now - prev.at < 1400) return;
    if (now - prev.at < 550) return;
    lastEmitRef.current = { code: clean, at: now };
    onDetectedRef.current(clean);
  };

  const applyHardwareZoom = async (targetZoom: number) => {
    const scanner = scannerRef.current;
    if (!scanner || !scanner.isScanning) return;
    const clamped = clampNumber(targetZoom, trackCaps.minZoom, trackCaps.maxZoom);
    setZoomValue(clamped);
    writeStorage(MACRO_CAMERA_STORAGE_KEYS.preferredZoom, String(clamped));
    try {
      const feature = scanner.getRunningTrackCameraCapabilities().zoomFeature();
      if (feature.isSupported()) {
        await feature.apply(clamped);
        return;
      }
    } catch {
      // Fallback to raw MediaTrackConstraints below.
    }
    try {
      await scanner.applyVideoConstraints({
        advanced: [{ zoom: clamped } as unknown as MediaTrackConstraintSet],
      });
    } catch {
      // Ignore if device ignores zoom constraint.
    }
  };

  const applyTorchToggle = async (nextTorch: boolean) => {
    const scanner = scannerRef.current;
    if (!scanner || !scanner.isScanning) return;
    setTorchOn(nextTorch);
    try {
      const feature = scanner.getRunningTrackCameraCapabilities().torchFeature();
      if (feature.isSupported()) {
        await feature.apply(nextTorch);
        return;
      }
    } catch {
      // Fallback to raw MediaTrackConstraints below.
    }
    try {
      await scanner.applyVideoConstraints({
        advanced: [{ torch: nextTorch } as unknown as MediaTrackConstraintSet],
      });
    } catch {
      setTorchOn(false);
    }
  };

  const applyFocusUpdate = async (
    mode: 'auto' | 'manual' | 'refocus',
    distance?: number
  ) => {
    const scanner = scannerRef.current;
    if (!scanner || !scanner.isScanning) return;
    if (mode === 'refocus') {
      setFocusPulse(true);
      window.setTimeout(() => setFocusPulse(false), 550);
    }
    const constraints = buildMacroFocusConstraints(trackCaps, {
      mode,
      focusDistance: distance,
    });
    if (!constraints) return;
    try {
      await scanner.applyVideoConstraints(constraints);
      if (mode === 'refocus' && trackCaps.supportsContinuousFocus) {
        window.setTimeout(() => {
          const backToAuto = buildMacroFocusConstraints(trackCaps, { mode: 'auto' });
          if (backToAuto && scannerRef.current === scanner && scanner.isScanning) {
            void scanner.applyVideoConstraints(backToAuto).catch(() => undefined);
          }
        }, 420);
      }
    } catch {
      // Ignore unsupported focus constraints on certain drivers.
    }
  };

  const handleToggleMacroMode = () => {
    const next = !macroMode;
    setMacroMode(next);
    if (trackCaps.supportsZoom) {
      const currentLens = cameraLenses.find((c) => c.id === (activeCameraId || selectedCameraId));
      const rec = computeRecommendedMacroZoom(trackCaps, {
        macroMode: next,
        isDedicatedMacroLens: Boolean(currentLens?.isDedicatedMacro),
      });
      if (rec !== null) {
        void applyHardwareZoom(rec);
      }
    } else {
      setDigitalZoom(next ? 1.35 : 1);
    }
    if (next && trackCaps.supportsContinuousFocus && !manualFocusEnabled) {
      void applyFocusUpdate('auto');
    }
  };

  const handleSelectLens = (lensId: string) => {
    writeStorage(MACRO_CAMERA_STORAGE_KEYS.preferredCameraId, lensId);
    writeStorage(MACRO_CAMERA_STORAGE_KEYS.preferredZoom, null);
    setSelectedCameraId(lensId);
  };

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    let cancelled = false;
    let detectorIntervalId: number | null = null;
    let initialRefocusTimerId: number | null = null;
    const formats = scanAllFormats
      ? [
          Html5QrcodeSupportedFormats.QR_CODE,
          Html5QrcodeSupportedFormats.CODE_128,
          Html5QrcodeSupportedFormats.CODE_39,
          Html5QrcodeSupportedFormats.EAN_13,
          Html5QrcodeSupportedFormats.EAN_8,
          Html5QrcodeSupportedFormats.UPC_A,
          Html5QrcodeSupportedFormats.UPC_E,
          Html5QrcodeSupportedFormats.ITF,
        ]
      : [
          Html5QrcodeSupportedFormats.QR_CODE,
          Html5QrcodeSupportedFormats.CODE_128,
        ];

    const html5Qr = new Html5Qrcode(`qr-reader-${regionId}`, {
      verbose: false,
      useBarCodeDetectorIfSupported: true,
      experimentalFeatures: {
        useBarCodeDetectorIfSupported: true,
      },
      formatsToSupport: formats,
    });
    scannerRef.current = html5Qr;
    setCameraError(null);
    setCameraActive(false);
    setTorchOn(false);
    setManualFocusEnabled(false);

    const scanConfig = {
      fps: scanAllFormats ? 15 : 22,
      disableFlip: true,
      qrbox: (viewfinderWidth: number, viewfinderHeight: number) => {
        const minSide = Math.max(200, Math.min(viewfinderWidth, viewfinderHeight));
        const edge = Math.max(180, Math.min(360, Math.round(minSide * 0.84)));
        return { width: edge, height: edge };
      },
    };

    const startWithFallback = async () => {
      let initialCameraId = selectedCameraId;

      try {
        const discoveredDevices = await Html5Qrcode.getCameras();
        if (!cancelled && discoveredDevices.length > 0) {
          const ranked = rankCamerasForMacro(discoveredDevices);
          setCameraLenses(ranked);
          // Default to the sharp Main Autofocus Rear camera (preferMacro: false) so users are NOT
          // forced onto low-res fixed-focus 2MP Android macro sensors; they can still pick Macro manually.
          if (!initialCameraId) {
            const preferred = pickPreferredMacroCamera(discoveredDevices, {
              preferMacro: false,
            });
            if (preferred && preferred.isRear) {
              initialCameraId = preferred.id;
            }
          }
        }
      } catch {
        // Pre-permission camera enumeration can fail on some browsers; start() will request permission.
      }

      const startScanner = async (highRes: boolean) => {
        const videoConstraints = buildMacroVideoConstraints({
          cameraId: initialCameraId,
          highRes,
        });
        await html5Qr.start(
          initialCameraId || { facingMode: 'environment' },
          {
            ...scanConfig,
            videoConstraints,
          },
          (decodedText) => {
            if (!cancelled) emitDecodedCode(decodedText);
          },
          () => {
            // Ignore per-frame scan misses.
          }
        );
      };

      try {
        await startScanner(true);
      } catch (firstErr) {
        if (cancelled) return;
        const msg = firstErr instanceof Error ? firstErr.message : String(firstErr);
        if (initialCameraId && /Overconstrained|NotFound|Requested device/i.test(msg)) {
          initialCameraId = null;
          writeStorage(MACRO_CAMERA_STORAGE_KEYS.preferredCameraId, null);
        }
        await startScanner(false);
      }
    };

    const startPromise = startWithFallback();

    void startPromise
      .then(async () => {
        if (cancelled) return;
        setCameraActive(true);

        let runningDeviceId: string | null = null;
        try {
          const settings = html5Qr.getRunningTrackSettings();
          if (typeof settings.deviceId === 'string' && settings.deviceId) {
            runningDeviceId = settings.deviceId;
            setActiveCameraId(settings.deviceId);
          }
        } catch {
          // ignore
        }

        // Re-enumerate cameras AFTER permission is granted so full lens labels appear.
        let rankedLenses: CameraLensInfo[] = [];
        try {
          const devices = await Html5Qrcode.getCameras();
          if (!cancelled && devices.length > 0) {
            rankedLenses = rankCamerasForMacro(devices);
            setCameraLenses(rankedLenses);
          }
        } catch {
          // ignore enumeration errors
        }

        // Extract hardware zoom / torch / autofocus capabilities and apply clean defaults.
        try {
          const rawCaps = html5Qr.getRunningTrackCapabilities();
          const parsedCaps = extractMacroCapabilities(rawCaps);
          if (!cancelled) {
            setTrackCaps(parsedCaps);
            setFocusDistance(parsedCaps.minFocusDistance);

            const focusConstraints = buildMacroFocusConstraints(parsedCaps, { mode: 'auto' });
            if (focusConstraints) {
              await html5Qr.applyVideoConstraints(focusConstraints).catch(() => undefined);
            }

            // Gentle refocus pulse after stream settles so close-up autofocus snaps rapidly.
            if (parsedCaps.supportsSingleShotFocus && parsedCaps.supportsContinuousFocus) {
              initialRefocusTimerId = window.setTimeout(() => {
                if (cancelled || !html5Qr.isScanning) return;
                const pulse = buildMacroFocusConstraints(parsedCaps, { mode: 'refocus' });
                if (pulse) {
                  void html5Qr
                    .applyVideoConstraints(pulse)
                    .then(() => {
                      const backAuto = buildMacroFocusConstraints(parsedCaps, { mode: 'auto' });
                      if (backAuto && !cancelled && html5Qr.isScanning) {
                        window.setTimeout(() => {
                          void html5Qr.applyVideoConstraints(backAuto).catch(() => undefined);
                        }, 380);
                      }
                    })
                    .catch(() => undefined);
                }
              }, 600);
            }

            const currentLens = rankedLenses.find(
              (c) => c.id === (runningDeviceId || selectedCameraId)
            );
            const savedZoomRaw = readSavedString(MACRO_CAMERA_STORAGE_KEYS.preferredZoom);
            const savedZoom = savedZoomRaw ? Number(savedZoomRaw) : null;
            const recZoom = computeRecommendedMacroZoom(parsedCaps, {
              macroMode: macroModeRef.current,
              isDedicatedMacroLens: Boolean(currentLens?.isDedicatedMacro),
              savedZoom,
            });
            if (recZoom !== null) {
              setZoomValue(recZoom);
              try {
                const zoomFeat = html5Qr.getRunningTrackCameraCapabilities().zoomFeature();
                if (zoomFeat.isSupported()) {
                  await zoomFeat.apply(recZoom);
                } else {
                  await html5Qr.applyVideoConstraints({
                    advanced: [{ zoom: recZoom } as unknown as MediaTrackConstraintSet],
                  });
                }
              } catch {
                // ignore zoom apply failure
              }
            }
          }
        } catch {
          // ignore capability extraction errors
        }

        // Engine 2 + Engine 3: Direct High-Res Multi-Pass Frame Pipeline (jsQR + Native BarcodeDetector)
        // Alternates wide frame (catches off-center left QRs), center macro crop, and adaptive
        // contrast-stretched pass (fixes thermal ink contrast, glare, and indoor lighting).
        const NativeDetector = (
          window as unknown as { BarcodeDetector?: NativeBarcodeDetectorCtor }
        ).BarcodeDetector;
        let nativeDetector: NativeBarcodeDetector | null = null;
        if (NativeDetector) {
          try {
            nativeDetector = new NativeDetector({
              formats: scanAllFormats
                ? ['qr_code', 'code_128', 'code_39', 'ean_13', 'ean_8', 'upc_a', 'upc_e']
                : ['qr_code', 'code_128'],
            });
          } catch {
            nativeDetector = null;
          }
        }

        const cropCanvas = document.createElement('canvas');
        const cropCtx = cropCanvas.getContext('2d', { willReadFrequently: true });
        let busy = false;
        let tick = 0;

        detectorIntervalId = window.setInterval(() => {
          if (cancelled || busy || !cropCtx) return;
          const host = document.getElementById(`qr-reader-${regionId}`);
          const video = host?.querySelector('video');
          if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
            return;
          }

          busy = true;
          try {
            const vw = video.videoWidth;
            const vh = video.videoHeight;
            const minDim = Math.min(vw, vh);
            const zoomDivisor = macroModeRef.current
              ? Math.max(1, Math.min(1.6, digitalZoomRef.current))
              : 1;

            const pass = tick % 3;
            tick += 1;

            // Pass 0: Wide 88% crop (catches left-aligned QR without dead-center aim)
            // Pass 1: Tighter 62% center crop (higher detail per QR module)
            // Pass 2: 74% crop + adaptive contrast stretch (handles glare & faint thermal ink)
            const baseRatio = pass === 0 ? 0.88 : pass === 1 ? 0.62 : 0.74;
            const cropRatio = Math.max(0.45, Math.min(0.95, baseRatio / (pass === 0 ? 1 : zoomDivisor)));
            const cropSize = Math.max(200, Math.round(minDim * cropRatio));
            const sx = Math.max(0, Math.round((vw - cropSize) / 2));
            const sy = Math.max(0, Math.round((vh - cropSize) / 2));
            const targetSize = Math.min(pass === 2 ? 560 : nativeDetector ? 840 : 560, cropSize);

            if (cropCanvas.width !== targetSize || cropCanvas.height !== targetSize) {
              cropCanvas.width = targetSize;
              cropCanvas.height = targetSize;
            }
            cropCtx.imageSmoothingEnabled = pass === 0;
            cropCtx.drawImage(video, sx, sy, cropSize, cropSize, 0, 0, targetSize, targetSize);

            const imageData = cropCtx.getImageData(0, 0, targetSize, targetSize);
            if (pass === 2) {
              enhanceQrImageDataContrast(imageData.data);
              cropCtx.putImageData(imageData, 0, 0);
            }

            // jsQR works on every device/browser (including iOS Safari & weak ZXing frames)
            const jsQrHit = jsQR(imageData.data, targetSize, targetSize, {
              inversionAttempts: 'attemptBoth',
            });
            if (jsQrHit?.data && jsQrHit.data.trim()) {
              emitDecodedCode(jsQrHit.data);
              busy = false;
              return;
            }

            if (nativeDetector) {
              void nativeDetector
                .detect(cropCanvas)
                .then((codes) => {
                  if (cancelled || !Array.isArray(codes) || codes.length === 0) return;
                  const first = codes.find((item) => item?.rawValue && item.rawValue.trim());
                  if (first?.rawValue) {
                    emitDecodedCode(first.rawValue);
                  }
                })
                .catch(() => undefined)
                .finally(() => {
                  busy = false;
                });
            } else {
              busy = false;
            }
          } catch {
            busy = false;
          }
        }, 110);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : String(err);
        setCameraError(
          langRef.current === 'en'
            ? `Camera unavailable (${msg}). Enter barcode manually or use USB scanner.`
            : `تعذر تشغيل الكاميرا (${msg}). يمكنك إدخال الباركود يدوياً أو استخدام ماسح USB.`
        );
      });

    return () => {
      cancelled = true;
      if (detectorIntervalId !== null) {
        window.clearInterval(detectorIntervalId);
      }
      if (initialRefocusTimerId !== null) {
        window.clearTimeout(initialRefocusTimerId);
      }
      setCameraActive(false);
      if (scannerRef.current === html5Qr) scannerRef.current = null;

      void (async () => {
        try {
          await startPromise.catch(() => undefined);
          if (html5Qr.isScanning) await html5Qr.stop();
          await html5Qr.clear();
        } catch (error) {
          console.warn('Barcode scanner cleanup:', error);
        }
      })();
    };
  }, [isOpen, regionId, selectedCameraId, scanAllFormats]);

  const zoomPresets = useMemo(() => {
    if (trackCaps.supportsZoom) {
      const base = [1, 1.5, 2, 3].filter(
        (z) => z >= trackCaps.minZoom - 0.05 && z <= trackCaps.maxZoom + 0.05
      );
      return base.length >= 2 ? base : [trackCaps.minZoom, Math.min(trackCaps.maxZoom, 2)];
    }
    return [1, 1.35, 1.8];
  }, [trackCaps]);

  const activeLensInfo = useMemo(
    () => cameraLenses.find((c) => c.id === (activeCameraId || selectedCameraId)) ?? null,
    [cameraLenses, activeCameraId, selectedCameraId]
  );

  if (!isOpen) return null;

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = manualCode.trim();
    const clean = preserveCase ? trimmed : trimmed.toUpperCase();
    if (!clean) return;
    onDetected(clean);
    setManualCode('');
  };

  const visualScale = !trackCaps.supportsZoom && macroMode ? digitalZoom : 1;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={headerTitle || (lang === 'en' ? 'Macro QR & Barcode Scanner' : 'ماسح QR بالماكرو والباركود')}
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md max-h-[94vh] overflow-y-auto rounded-3xl bg-white dark:bg-[#15232f] border border-slate-200 dark:border-slate-800 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white px-5 py-3.5 flex items-center justify-between sticky top-0 z-10">
          <div className="flex items-center gap-2 font-bold text-sm min-w-0">
            <Camera className="w-5 h-5 shrink-0" />
            <span className="truncate">
              {headerTitle || (lang === 'en' ? 'Macro QR & Barcode Scanner' : 'مسح QR بالماكرو والباركود')}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 rounded-lg bg-white/20 hover:bg-white/30 grid place-items-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          {banner}
          {/* Quick Macro / Speed / Flash / Refocus Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleToggleMacroMode}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                  macroMode
                    ? 'bg-amber-500/15 border-amber-400/70 text-amber-800 dark:text-amber-200'
                    : 'bg-slate-100 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>
                  {lang === 'en'
                    ? macroMode
                      ? 'Macro Zoom: ON'
                      : 'Macro Zoom: OFF'
                    : macroMode
                      ? 'تقريب ذكي: مفعّل'
                      : 'تقريب ذكي: متوقف'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setScanAllFormats((prev) => !prev)}
                title={
                  lang === 'en'
                    ? 'Fast QR + Code128 vs All 1D Barcodes'
                    : 'تبديل بين مسح QR السريع أو كل أنواع الباركود'
                }
                className={`inline-flex items-center px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition cursor-pointer ${
                  scanAllFormats
                    ? 'bg-slate-900 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-900'
                    : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                }`}
              >
                {scanAllFormats
                  ? lang === 'en'
                    ? 'All 1D+QR'
                    : 'كل الأكواد'
                  : lang === 'en'
                    ? 'Fast QR'
                    : 'QR سريع'}
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              {cameraActive &&
                (trackCaps.supportsSingleShotFocus || trackCaps.supportsContinuousFocus) && (
                  <button
                    type="button"
                    onClick={() => void applyFocusUpdate('refocus')}
                    title={lang === 'en' ? 'Refocus lens' : 'إعادة تركيز العدسة'}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>{lang === 'en' ? 'Refocus' : 'تركيز'}</span>
                  </button>
                )}

              {cameraActive && trackCaps.supportsTorch && (
                <button
                  type="button"
                  onClick={() => void applyTorchToggle(!torchOn)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                    torchOn
                      ? 'bg-amber-500 text-white border-amber-500 shadow-sm'
                      : 'bg-slate-100 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <Flashlight className="w-3.5 h-3.5" />
                  <span>{lang === 'en' ? 'Flash' : 'فلاش'}</span>
                </button>
              )}
            </div>
          </div>

          {/* Camera Lens Selector (shown when phone exposes multiple cameras/lenses) */}
          {cameraLenses.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {cameraLenses.map((lens) => {
                const isSelected = lens.id === (activeCameraId || selectedCameraId);
                return (
                  <button
                    key={lens.id}
                    type="button"
                    onClick={() => handleSelectLens(lens.id)}
                    className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-bold border transition cursor-pointer ${
                      isSelected
                        ? 'bg-[#c9a24b] text-white border-[#c9a24b]'
                        : 'bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-[#c9a24b]/60'
                    }`}
                    title={lens.label}
                  >
                    <Camera className="w-3 h-3" />
                    <span>{lang === 'en' ? lens.friendlyLabelEn : lens.friendlyLabelAr}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Viewfinder (tap anywhere to refocus) */}
          <div
            onClick={() => {
              if (cameraActive) void applyFocusUpdate('refocus');
            }}
            className="relative w-full min-h-[240px] rounded-2xl overflow-hidden bg-slate-900 border border-slate-200 dark:border-slate-700 cursor-pointer"
          >
            <div
              id={`qr-reader-${regionId}`}
              style={
                visualScale > 1
                  ? {
                      transform: `scale(${visualScale})`,
                      transformOrigin: 'center center',
                      transition: 'transform 160ms ease-out',
                    }
                  : undefined
              }
              className="w-full min-h-[240px]"
            />

            {!cameraActive && !cameraError && (
              <div className="absolute inset-0 grid place-items-center text-xs text-slate-300 pointer-events-none">
                <span>
                  {lang === 'en' ? 'Starting camera...' : 'جاري تشغيل الكاميرا...'}
                </span>
              </div>
            )}

            {focusPulse && (
              <div className="absolute inset-0 grid place-items-center pointer-events-none">
                <div className="w-20 h-20 rounded-2xl border-2 border-amber-400 animate-ping opacity-80" />
              </div>
            )}

            {cameraActive && activeLensInfo && (
              <div className="absolute top-2.5 start-2.5 px-2.5 py-1 rounded-lg bg-slate-950/70 text-[11px] font-bold text-amber-200 backdrop-blur-sm pointer-events-none flex items-center gap-1">
                <Crosshair className="w-3 h-3 text-amber-400" />
                <span>
                  {lang === 'en'
                    ? activeLensInfo.friendlyLabelEn
                    : activeLensInfo.friendlyLabelAr}
                  {trackCaps.supportsZoom
                    ? ` · ${zoomValue.toFixed(1)}x`
                    : macroMode && digitalZoom > 1
                      ? ` · ${digitalZoom.toFixed(1)}x`
                      : ''}
                </span>
              </div>
            )}
          </div>

          {/* Zoom Controls (Hardware optical/digital zoom OR digital macro crop fallback) */}
          {cameraActive && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0d1722]/70 p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1">
                  <ZoomIn className="w-3.5 h-3.5 text-[#c9a24b]" />
                  <span>
                    {trackCaps.supportsZoom
                      ? lang === 'en'
                        ? 'Macro Zoom'
                        : 'تقريب الماكرو'
                      : lang === 'en'
                        ? 'Macro Crop Zoom'
                        : 'زوم الماكرو'}
                  </span>
                </span>
                <div className="flex items-center gap-1">
                  {zoomPresets.map((preset) => {
                    const current = trackCaps.supportsZoom ? zoomValue : digitalZoom;
                    const active = Math.abs(current - preset) < 0.12;
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          if (trackCaps.supportsZoom) {
                            void applyHardwareZoom(preset);
                          } else {
                            setMacroMode(preset > 1);
                            setDigitalZoom(preset);
                          }
                        }}
                        className={`px-2 py-0.5 rounded-lg text-[11px] font-bold font-mono-num border cursor-pointer transition ${
                          active
                            ? 'bg-[#c9a24b] text-white border-[#c9a24b]'
                            : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {preset}x
                      </button>
                    );
                  })}
                </div>
              </div>

              {trackCaps.supportsZoom && (
                <input
                  type="range"
                  aria-label={lang === 'en' ? 'Macro Zoom Slider' : 'شريط تقريب الماكرو'}
                  min={trackCaps.minZoom}
                  max={Math.min(trackCaps.maxZoom, 5)}
                  step={Math.max(0.1, trackCaps.stepZoom)}
                  value={Math.min(zoomValue, Math.min(trackCaps.maxZoom, 5))}
                  onChange={(e) => void applyHardwareZoom(Number(e.target.value))}
                  className="w-full accent-[#c9a24b] cursor-pointer"
                />
              )}

              {trackCaps.supportsFocusDistance && (
                <div className="pt-1 border-t border-slate-200/70 dark:border-slate-800 space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-slate-600 dark:text-slate-300">
                      {lang === 'en' ? 'Macro Focus Distance' : 'ضبط مسافة الماكرو'}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const nextManual = !manualFocusEnabled;
                        setManualFocusEnabled(nextManual);
                        void applyFocusUpdate(
                          nextManual ? 'manual' : 'auto',
                          focusDistance
                        );
                      }}
                      className="text-[11px] font-bold text-[#a8832f] dark:text-[#e6c773] underline cursor-pointer"
                    >
                      {manualFocusEnabled
                        ? lang === 'en'
                          ? 'Back to Auto'
                          : 'العودة للتلقائي'
                        : lang === 'en'
                          ? 'Manual Macro Lock'
                          : 'تثبيت ماكرو يدوي'}
                    </button>
                  </div>
                  {manualFocusEnabled && (
                    <input
                      type="range"
                      aria-label={lang === 'en' ? 'Focus distance' : 'مسافة التركيز'}
                      min={trackCaps.minFocusDistance}
                      max={trackCaps.maxFocusDistance}
                      step={trackCaps.stepFocusDistance}
                      value={focusDistance}
                      onChange={(e) => {
                        const nextDist = Number(e.target.value);
                        setFocusDistance(nextDist);
                        void applyFocusUpdate('manual', nextDist);
                      }}
                      className="w-full accent-[#c9a24b] cursor-pointer"
                    />
                  )}
                </div>
              )}
            </div>
          )}

          {cameraActive && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400 text-center">
              {lang === 'en'
                ? 'Hold QR 8–15 cm inside the frame. Tap camera to refocus, or switch Lens / Flash.'
                : 'ضع كود الـ QR داخل الإطار على بُعد 8–15 سم. اضغط على الكاميرا للتركيز أو شغّل الفلاش.'}
            </p>
          )}

          {cameraError && (
            <p className="text-xs rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 px-3 py-2">
              {cameraError}
            </p>
          )}

          <form onSubmit={handleManualSubmit} className="space-y-2 pt-1">
            <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
              <Keyboard className="w-3.5 h-3.5 text-[#c9a24b]" />
              <span>
                {lang === 'en' ? 'Or enter / USB scan product code' : 'أو أدخل / امسح كود المنتج يدوياً'}
              </span>
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                dir="ltr"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                placeholder={manualPlaceholder || 'MO00000001'}
                className="flex-1 min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-sm font-mono-num focus:outline-none focus:border-[#c9a24b]"
              />
              <button
                type="submit"
                className="min-h-[42px] px-4 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-xs font-bold cursor-pointer"
              >
                {lang === 'en' ? 'Apply' : 'تطبيق'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
