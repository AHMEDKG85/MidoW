import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { BrowserMultiFormatOneDReader } from '@zxing/browser';
import jsQR from 'jsqr';
import {
  AlertTriangle,
  Camera,
  Crosshair,
  Flashlight,
  FlipHorizontal2,
  Keyboard,
  RefreshCw,
  RotateCw,
  Sparkles,
  X,
  ZoomIn,
} from 'lucide-react';
import { InvLanguage } from '../types';
import {
  buildCameraConstraintAttempts,
  buildCameraVideoTransform,
  buildMacroFocusConstraints,
  CameraLensInfo,
  CameraRotationDeg,
  clampNumber,
  computeRecommendedMacroZoom,
  enhanceQrImageDataContrast,
  extractMacroCapabilities,
  formatCameraErrorMessage,
  getNextCameraRotation,
  isFrameLikelyBlack,
  isIosUserAgent,
  MACRO_CAMERA_STORAGE_KEYS,
  MacroTrackCapabilities,
  normalizeCameraRotation,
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

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function enforceIosVideoAttributes(video: HTMLVideoElement): void {
  video.muted = true;
  video.defaultMuted = true;
  video.playsInline = true;
  video.autoplay = true;
  video.setAttribute('playsinline', 'true');
  video.setAttribute('webkit-playsinline', 'true');
  video.setAttribute('muted', 'true');
  video.setAttribute('autoplay', 'true');
  video.setAttribute('disablepictureinpicture', 'true');
}

function stopMediaStream(stream: MediaStream | null, video: HTMLVideoElement | null): void {
  if (stream) {
    for (const track of stream.getTracks()) {
      try {
        track.stop();
      } catch {
        // ignore stop errors
      }
    }
  }
  if (video && video.srcObject) {
    const current = video.srcObject as MediaStream | null;
    if (current && current !== stream && typeof current.getTracks === 'function') {
      for (const track of current.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore stop errors
        }
      }
    }
    try {
      video.pause();
    } catch {
      // ignore pause errors
    }
    video.srcObject = null;
  }
}

async function waitForVideoReady(video: HTMLVideoElement, timeoutMs = 4000): Promise<boolean> {
  if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
    return true;
  }
  return new Promise<boolean>((resolve) => {
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      video.removeEventListener('loadedmetadata', onEvent);
      video.removeEventListener('loadeddata', onEvent);
      video.removeEventListener('canplay', onEvent);
      video.removeEventListener('playing', onEvent);
      resolve(ok);
    };
    const onEvent = () => {
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        finish(true);
      }
    };
    const timer = window.setTimeout(() => {
      finish(video.videoWidth > 0 && video.videoHeight > 0);
    }, timeoutMs);
    video.addEventListener('loadedmetadata', onEvent);
    video.addEventListener('loadeddata', onEvent);
    video.addEventListener('canplay', onEvent);
    video.addEventListener('playing', onEvent);
  });
}

async function createZXingFallbackReader(
  scanAllFormats: boolean
): Promise<BrowserMultiFormatOneDReader> {
  const [{ BrowserMultiFormatOneDReader: ReaderCtor }, { BarcodeFormat, DecodeHintType }] =
    await Promise.all([import('@zxing/browser'), import('@zxing/library')]);
  const formats = scanAllFormats
    ? [
        BarcodeFormat.CODE_128,
        BarcodeFormat.CODE_39,
        BarcodeFormat.EAN_13,
        BarcodeFormat.EAN_8,
        BarcodeFormat.UPC_A,
        BarcodeFormat.UPC_E,
        BarcodeFormat.ITF,
      ]
    : [BarcodeFormat.CODE_128];
  const hints = new Map<typeof DecodeHintType[keyof typeof DecodeHintType], unknown>([
    [DecodeHintType.POSSIBLE_FORMATS, formats],
  ]);
  return new ReaderCtor(hints);
}

async function openCameraWithFallback(options: {
  cameraId: string | null;
  isIos: boolean;
}): Promise<MediaStream> {
  const attempts = buildCameraConstraintAttempts(options);
  let lastError: unknown;
  for (const constraints of attempts) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      if (stream.getVideoTracks().length > 0) {
        return stream;
      }
      stream.getTracks().forEach((t) => t.stop());
      lastError = new Error('No video tracks');
    } catch (err) {
      lastError = err;
      const errName =
        err && typeof err === 'object' && 'name' in err
          ? String((err as { name?: unknown }).name)
          : '';
      // Do not retry other constraints when permission was explicitly denied.
      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
        throw err;
      }
      // On iOS Safari, wait briefly before retrying next constraint so hardware unlocks.
      if (options.isIos) {
        await sleep(90);
      }
    }
  }
  throw lastError ?? new Error('Unable to open camera');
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
  const isIos = useMemo(() => isIosUserAgent(), []);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const trackRef = useRef<MediaStreamTrack | null>(null);
  const onDetectedRef = useRef(onDetected);
  const langRef = useRef(lang);
  const preserveCaseRef = useRef(preserveCase);
  const sessionTokenRef = useRef(0);
  const lastStopAtRef = useRef(0);

  const [manualCode, setManualCode] = useState('');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [hasLiveFrame, setHasLiveFrame] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);

  const [macroMode, setMacroMode] = useState<boolean>(() =>
    readSavedBool(MACRO_CAMERA_STORAGE_KEYS.macroMode, true)
  );
  const macroModeRef = useRef(macroMode);
  const [scanAllFormats, setScanAllFormats] = useState<boolean>(false);
  const [focusPulse, setFocusPulse] = useState<boolean>(false);

  const [cameraLenses, setCameraLenses] = useState<CameraLensInfo[]>([]);
  // On iPhone/iPad always open in Auto mode (facingMode: 'environment') so iOS Safari
  // picks the reliable main wide rear lens + native auto-macro instead of locking onto
  // a virtual or rotated deviceId saved from a previous session.
  const [selectedCameraId, setSelectedCameraId] = useState<string | null>(() =>
    isIos ? null : readSavedString(MACRO_CAMERA_STORAGE_KEYS.preferredCameraId)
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

  const [rotationDeg, setRotationDeg] = useState<CameraRotationDeg>(() =>
    normalizeCameraRotation(readSavedString(MACRO_CAMERA_STORAGE_KEYS.rotationDeg))
  );
  const rotationDegRef = useRef<CameraRotationDeg>(rotationDeg);
  const [flipHorizontal, setFlipHorizontal] = useState<boolean>(() =>
    readSavedBool(MACRO_CAMERA_STORAGE_KEYS.flipHorizontal, false)
  );
  const flipHorizontalRef = useRef<boolean>(flipHorizontal);

  const lastEmitRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const userPickedCameraRef = useRef(false);

  useEffect(() => {
    onDetectedRef.current = onDetected;
    langRef.current = lang;
    preserveCaseRef.current = preserveCase;
  }, [onDetected, lang, preserveCase]);

  useEffect(() => {
    if (!isOpen) {
      lastEmitRef.current = { code: '', at: 0 };
      userPickedCameraRef.current = false;
      setFallbackNotice(null);
      if (isIos) {
        setSelectedCameraId(null);
      }
    }
  }, [isOpen, isIos]);

  useEffect(() => {
    macroModeRef.current = macroMode;
    writeStorage(MACRO_CAMERA_STORAGE_KEYS.macroMode, String(macroMode));
  }, [macroMode]);

  useEffect(() => {
    digitalZoomRef.current = macroMode ? digitalZoom : 1;
  }, [digitalZoom, macroMode]);

  useEffect(() => {
    rotationDegRef.current = rotationDeg;
    writeStorage(MACRO_CAMERA_STORAGE_KEYS.rotationDeg, String(rotationDeg));
  }, [rotationDeg]);

  useEffect(() => {
    flipHorizontalRef.current = flipHorizontal;
    writeStorage(MACRO_CAMERA_STORAGE_KEYS.flipHorizontal, String(flipHorizontal));
  }, [flipHorizontal]);

  const emitDecodedCode = useCallback((rawText: string) => {
    const trimmed = rawText.trim();
    const clean = preserveCaseRef.current ? trimmed : trimmed.toUpperCase();
    if (!clean) return;
    const now = Date.now();
    const prev = lastEmitRef.current;
    if (prev.code === clean && now - prev.at < 1400) return;
    if (now - prev.at < 550) return;
    lastEmitRef.current = { code: clean, at: now };
    onDetectedRef.current(clean);
  }, []);

  const applyTrackConstraintsSafe = useCallback(async (constraints: MediaTrackConstraints) => {
    const track = trackRef.current;
    if (!track || track.readyState !== 'live' || typeof track.applyConstraints !== 'function') {
      return false;
    }
    try {
      await track.applyConstraints(constraints);
      return true;
    } catch {
      return false;
    }
  }, []);

  const applyHardwareZoom = useCallback(
    async (targetZoom: number) => {
      const clamped = clampNumber(targetZoom, trackCaps.minZoom, trackCaps.maxZoom);
      setZoomValue(clamped);
      writeStorage(MACRO_CAMERA_STORAGE_KEYS.preferredZoom, String(clamped));
      await applyTrackConstraintsSafe({
        advanced: [{ zoom: clamped } as unknown as MediaTrackConstraintSet],
      });
    },
    [applyTrackConstraintsSafe, trackCaps.maxZoom, trackCaps.minZoom]
  );

  const applyTorchToggle = useCallback(
    async (nextTorch: boolean) => {
      setTorchOn(nextTorch);
      const ok = await applyTrackConstraintsSafe({
        advanced: [{ torch: nextTorch } as unknown as MediaTrackConstraintSet],
      });
      if (!ok) {
        setTorchOn(false);
      }
    },
    [applyTrackConstraintsSafe]
  );

  const applyFocusUpdate = useCallback(
    async (mode: 'auto' | 'manual' | 'refocus', distance?: number) => {
      const track = trackRef.current;
      if (!track || track.readyState !== 'live') return;
      if (mode === 'refocus') {
        setFocusPulse(true);
        window.setTimeout(() => setFocusPulse(false), 550);
      }
      const constraints = buildMacroFocusConstraints(trackCaps, {
        mode,
        focusDistance: distance,
      });
      if (!constraints) return;
      const ok = await applyTrackConstraintsSafe(constraints);
      if (ok && mode === 'refocus' && trackCaps.supportsContinuousFocus) {
        window.setTimeout(() => {
          const backToAuto = buildMacroFocusConstraints(trackCaps, { mode: 'auto' });
          if (backToAuto && trackRef.current === track && track.readyState === 'live') {
            void applyTrackConstraintsSafe(backToAuto);
          }
        }, 420);
      }
    },
    [applyTrackConstraintsSafe, trackCaps]
  );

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

  const handleSelectLens = (lensId: string | null) => {
    setFallbackNotice(null);
    userPickedCameraRef.current = lensId !== null;
    if (!isIos) {
      writeStorage(MACRO_CAMERA_STORAGE_KEYS.preferredCameraId, lensId);
    }
    writeStorage(MACRO_CAMERA_STORAGE_KEYS.preferredZoom, null);
    setSelectedCameraId(lensId);
    if (lensId === selectedCameraId) {
      setRetryNonce((n) => n + 1);
    }
  };

  const handleRetryCamera = () => {
    setCameraError(null);
    setFallbackNotice(null);
    setRetryNonce((n) => n + 1);
  };

  // Main camera + multi-engine decode lifecycle
  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const token = (sessionTokenRef.current += 1);
    let cancelled = false;
    let pollTimerId: number | null = null;
    let watchdogTimerId: number | null = null;
    let initialRefocusTimerId: number | null = null;

    const isStale = () => cancelled || sessionTokenRef.current !== token;

    setCameraError(null);
    setCameraActive(false);
    setHasLiveFrame(false);
    setActiveCameraId(null);
    setTorchOn(false);
    setManualFocusEnabled(false);

    const videoEl = videoRef.current;
    if (videoEl) {
      enforceIosVideoAttributes(videoEl);
    }

    const handleVisibilityOrPageShow = () => {
      if (isStale() || document.hidden) return;
      const vid = videoRef.current;
      const track = trackRef.current;
      if (track && track.readyState === 'ended') {
        setRetryNonce((n) => n + 1);
        return;
      }
      if (vid && vid.srcObject && vid.paused) {
        void vid.play().catch(() => undefined);
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityOrPageShow);
    window.addEventListener('pageshow', handleVisibilityOrPageShow);

    const run = async () => {
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        throw new Error('mediaDevices unavailable');
      }

      // Always ensure any prior stream is fully released before requesting a new camera.
      if (streamRef.current || videoRef.current?.srcObject) {
        stopMediaStream(streamRef.current, videoRef.current);
        streamRef.current = null;
        trackRef.current = null;
        lastStopAtRef.current = Date.now();
      }

      // iOS Safari holds the camera hardware briefly after stopping tracks.
      const elapsedSinceStop = Date.now() - lastStopAtRef.current;
      const requiredGap = isIos ? 220 : 60;
      if (lastStopAtRef.current > 0 && elapsedSinceStop < requiredGap) {
        await sleep(requiredGap - elapsedSinceStop);
      }
      if (isStale()) return;

      let requestedCameraId = selectedCameraId;
      // On non-iOS only, try choosing the main rear camera if nothing was chosen yet.
      if (!requestedCameraId && !isIos && typeof navigator.mediaDevices.enumerateDevices === 'function') {
        try {
          const preInputs = await navigator.mediaDevices.enumerateDevices();
          const rawDevices = preInputs
            .filter((d) => d.kind === 'videoinput' && d.deviceId)
            .map((d, i) => ({ id: d.deviceId, label: d.label || `Camera ${i + 1}` }));
          if (!isStale() && rawDevices.length > 0) {
            setCameraLenses(rankCamerasForMacro(rawDevices));
            const preferred = pickPreferredMacroCamera(rawDevices, { preferMacro: false });
            if (preferred && preferred.isRear) {
              requestedCameraId = preferred.id;
            }
          }
        } catch {
          // Pre-permission enumeration can fail; facingMode fallback handles it.
        }
      }

      if (isStale()) return;

      const stream = await openCameraWithFallback({
        cameraId: requestedCameraId,
        isIos,
      });

      if (isStale()) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      const activeVideoEl = videoRef.current;
      if (!activeVideoEl) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      streamRef.current = stream;
      const videoTrack = stream.getVideoTracks()[0] ?? null;
      trackRef.current = videoTrack;

      // Monitor unexpected track end (e.g. iOS incoming call or camera preemption)
      if (videoTrack) {
        videoTrack.onended = () => {
          if (!isStale() && document.visibilityState === 'visible') {
            setCameraActive(false);
            setHasLiveFrame(false);
            setCameraError(
              formatCameraErrorMessage(new Error('track ended'), {
                lang: langRef.current,
                isIos,
              })
            );
          }
        };
      }

      enforceIosVideoAttributes(activeVideoEl);
      activeVideoEl.srcObject = stream;

      const playSafe = async () => {
        try {
          await activeVideoEl.play();
        } catch {
          // Retry once after brief tick (common on iOS Safari before loadedmetadata completes)
          await sleep(120);
          if (!isStale() && activeVideoEl.srcObject === stream) {
            await activeVideoEl.play().catch(() => undefined);
          }
        }
      };

      const readyPromise = waitForVideoReady(activeVideoEl, 4000);
      await playSafe();
      const gotMetadata = await readyPromise;
      if (isStale()) return;

      if (!gotMetadata && activeVideoEl.paused) {
        await playSafe();
      }

      let runningDeviceId: string | null = null;
      try {
        const settings = videoTrack?.getSettings?.();
        if (settings && typeof settings.deviceId === 'string' && settings.deviceId) {
          runningDeviceId = settings.deviceId;
          setActiveCameraId(settings.deviceId);
        } else {
          setActiveCameraId(null);
        }
      } catch {
        setActiveCameraId(null);
      }

      setCameraActive(true);

      // Re-enumerate cameras AFTER permission is granted so Apple/Android labels are populated.
      let rankedLenses: CameraLensInfo[] = [];
      if (typeof navigator.mediaDevices.enumerateDevices === 'function') {
        try {
          const allInputs = await navigator.mediaDevices.enumerateDevices();
          const videoInputs = allInputs
            .filter((d) => d.kind === 'videoinput' && d.deviceId)
            .map((d, i) => ({ id: d.deviceId, label: d.label || `Camera ${i + 1}` }));
          if (!isStale() && videoInputs.length > 0) {
            rankedLenses = rankCamerasForMacro(videoInputs);
            setCameraLenses(rankedLenses);
          }
        } catch {
          // ignore enumeration errors
        }
      }

      // Extract hardware capabilities without stalling video rendering on iOS.
      try {
        const rawCaps = videoTrack?.getCapabilities?.();
        const parsedCaps = extractMacroCapabilities(rawCaps);
        if (!isStale()) {
          setTrackCaps(parsedCaps);
          setFocusDistance(parsedCaps.minFocusDistance);

          // On iOS Safari, avoid firing aggressive auto-constraints before first live frame
          // so WebKit never freezes the camera pipeline during startup.
          if (!isIos) {
            const focusConstraints = buildMacroFocusConstraints(parsedCaps, { mode: 'auto' });
            if (focusConstraints) {
              await applyTrackConstraintsSafe(focusConstraints);
            }

            if (parsedCaps.supportsSingleShotFocus && parsedCaps.supportsContinuousFocus) {
              initialRefocusTimerId = window.setTimeout(() => {
                if (isStale() || !trackRef.current || trackRef.current.readyState !== 'live') return;
                const pulse = buildMacroFocusConstraints(parsedCaps, { mode: 'refocus' });
                if (pulse) {
                  void applyTrackConstraintsSafe(pulse).then(() => {
                    const backAuto = buildMacroFocusConstraints(parsedCaps, { mode: 'auto' });
                    if (backAuto && !isStale()) {
                      window.setTimeout(() => {
                        if (!isStale()) void applyTrackConstraintsSafe(backAuto);
                      }, 380);
                    }
                  });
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
              await applyTrackConstraintsSafe({
                advanced: [{ zoom: recZoom } as unknown as MediaTrackConstraintSet],
              });
            }
          }
        }
      } catch {
        // ignore capability errors
      }

      // Prepare multi-engine frame decoder: jsQR + native BarcodeDetector (or lazy ZXing 1D fallback for iOS)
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

      let zxingReader: BrowserMultiFormatOneDReader | null = null;
      if (!nativeDetector) {
        void createZXingFallbackReader(scanAllFormats)
          .then((reader) => {
            if (!isStale()) zxingReader = reader;
          })
          .catch(() => undefined);
      }

      const probeCanvas = document.createElement('canvas');
      probeCanvas.width = 24;
      probeCanvas.height = 24;
      const probeCtx = probeCanvas.getContext('2d', { willReadFrequently: true });

      const cropCanvas = document.createElement('canvas');
      const cropCtx = cropCanvas.getContext('2d', { willReadFrequently: true });

      let busy = false;
      let tick = 0;
      let confirmedNonBlack = false;
      const startedAt = Date.now();

      // Watchdog catches iOS virtual-camera black screens & frozen paused videos automatically.
      watchdogTimerId = window.setInterval(() => {
        if (isStale() || confirmedNonBlack) return;
        const vid = videoRef.current;
        if (!vid) return;

        if (vid.paused && vid.srcObject) {
          void vid.play().catch(() => undefined);
        }

        if (vid.readyState >= 2 && vid.videoWidth > 0 && vid.videoHeight > 0 && probeCtx) {
          try {
            probeCtx.drawImage(vid, 0, 0, 24, 24);
            const data = probeCtx.getImageData(0, 0, 24, 24).data;
            if (!isFrameLikelyBlack(data)) {
              confirmedNonBlack = true;
              setHasLiveFrame(true);
              return;
            }
          } catch {
            // ignore tainted/unready probe
          }
        }

        const waitedMs = Date.now() - startedAt;
        if (waitedMs >= 1800 && !confirmedNonBlack) {
          if (requestedCameraId) {
            // Selected lens returned a black/empty feed — auto-recover to facingMode: 'environment'.
            if (watchdogTimerId !== null) {
              window.clearInterval(watchdogTimerId);
              watchdogTimerId = null;
            }
            writeStorage(MACRO_CAMERA_STORAGE_KEYS.preferredCameraId, null);
            setFallbackNotice(
              langRef.current === 'en'
                ? 'Selected lens returned no image — switched automatically to default rear camera.'
                : 'العدسة المختارة لم تُظهر صورة — تم التحويل تلقائياً للكاميرا الخلفية الأساسية.'
            );
            userPickedCameraRef.current = false;
            setSelectedCameraId(null);
            if (selectedCameraId === null) {
              setRetryNonce((n) => n + 1);
            }
          } else if (waitedMs >= 4200) {
            if (watchdogTimerId !== null) {
              window.clearInterval(watchdogTimerId);
              watchdogTimerId = null;
            }
            setCameraError(
              formatCameraErrorMessage(new Error('black screen timeout'), {
                lang: langRef.current,
                isIos,
              })
            );
          }
        }
      }, 300);

      const scanFrame = async () => {
        if (isStale()) return;

        const vid = videoRef.current;
        if (
          !busy &&
          cropCtx &&
          vid &&
          vid.readyState >= 2 &&
          vid.videoWidth > 0 &&
          vid.videoHeight > 0
        ) {
          busy = true;
          try {
            const vw = vid.videoWidth;
            const vh = vid.videoHeight;
            const minDim = Math.min(vw, vh);
            const zoomDivisor = macroModeRef.current
              ? Math.max(1, Math.min(1.6, digitalZoomRef.current))
              : 1;

            const pass = tick % 3;
            tick += 1;

            const baseRatio = pass === 0 ? 0.88 : pass === 1 ? 0.62 : 0.74;
            const cropRatio = Math.max(
              0.45,
              Math.min(0.95, baseRatio / (pass === 0 ? 1 : zoomDivisor))
            );
            const cropSize = Math.max(200, Math.round(minDim * cropRatio));
            const sx = Math.max(0, Math.round((vw - cropSize) / 2));
            const sy = Math.max(0, Math.round((vh - cropSize) / 2));
            const targetSize = Math.min(pass === 2 ? 560 : nativeDetector ? 840 : 560, cropSize);

            if (cropCanvas.width !== targetSize || cropCanvas.height !== targetSize) {
              cropCanvas.width = targetSize;
              cropCanvas.height = targetSize;
            }
            cropCtx.save();
            cropCtx.imageSmoothingEnabled = pass === 0;
            const rotDeg = rotationDegRef.current;
            // When horizontal mirror is on, alternate un-mirrored and mirrored decode passes
            // so both naturally-mirrored selfie previews and driver-mirrored webcams scan reliably.
            const applyDecodeFlip = flipHorizontalRef.current && tick % 2 === 0;
            if (rotDeg !== 0 || applyDecodeFlip) {
              cropCtx.translate(targetSize / 2, targetSize / 2);
              if (applyDecodeFlip) {
                cropCtx.scale(-1, 1);
              }
              if (rotDeg !== 0) {
                cropCtx.rotate((rotDeg * Math.PI) / 180);
              }
              cropCtx.drawImage(
                vid,
                sx,
                sy,
                cropSize,
                cropSize,
                -targetSize / 2,
                -targetSize / 2,
                targetSize,
                targetSize
              );
            } else {
              cropCtx.drawImage(vid, sx, sy, cropSize, cropSize, 0, 0, targetSize, targetSize);
            }
            cropCtx.restore();

            const imageData = cropCtx.getImageData(0, 0, targetSize, targetSize);

            if (!confirmedNonBlack && !isFrameLikelyBlack(imageData.data)) {
              confirmedNonBlack = true;
              setHasLiveFrame(true);
            }

            if (pass === 2) {
              enhanceQrImageDataContrast(imageData.data);
              cropCtx.putImageData(imageData, 0, 0);
            }

            // Engine 1: jsQR (fast, reliable on every browser including iOS Safari)
            const jsQrHit = jsQR(imageData.data, targetSize, targetSize, {
              inversionAttempts: 'attemptBoth',
            });
            if (jsQrHit?.data && jsQrHit.data.trim()) {
              emitDecodedCode(jsQrHit.data);
              return;
            }

            // Engine 2: Native BarcodeDetector (Android Chrome / Desktop)
            if (nativeDetector) {
              try {
                const codes = await nativeDetector.detect(cropCanvas);
                if (!isStale() && Array.isArray(codes) && codes.length > 0) {
                  const first = codes.find((item) => item?.rawValue && item.rawValue.trim());
                  if (first?.rawValue) {
                    emitDecodedCode(first.rawValue);
                    return;
                  }
                }
              } catch {
                // ignore single-frame errors
              }
            } else if (zxingReader && (pass === 1 || pass === 2)) {
              // Engine 3: ZXing fallback for 1D linear barcodes on iOS Safari
              try {
                const result = zxingReader.decodeFromCanvas(cropCanvas);
                const text = result?.getText();
                if (text && !isStale()) {
                  emitDecodedCode(text);
                  return;
                }
              } catch {
                // No barcode found in this frame
              }
            }
          } catch {
            // ignore transient frame read errors
          } finally {
            busy = false;
          }
        }

        if (!isStale()) {
          pollTimerId = window.setTimeout(() => void scanFrame(), 110);
        }
      };

      void scanFrame();
    };

    void run().catch((err: unknown) => {
      if (isStale()) return;
      setCameraActive(false);
      setHasLiveFrame(false);
      setCameraError(
        formatCameraErrorMessage(err, {
          lang: langRef.current,
          isIos,
        })
      );
    });

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibilityOrPageShow);
      window.removeEventListener('pageshow', handleVisibilityOrPageShow);
      if (pollTimerId !== null) window.clearTimeout(pollTimerId);
      if (watchdogTimerId !== null) window.clearInterval(watchdogTimerId);
      if (initialRefocusTimerId !== null) window.clearTimeout(initialRefocusTimerId);
      stopMediaStream(streamRef.current, videoRef.current);
      streamRef.current = null;
      trackRef.current = null;
      lastStopAtRef.current = Date.now();
    };
  }, [
    isOpen,
    isIos,
    selectedCameraId,
    scanAllFormats,
    retryNonce,
    applyTrackConstraintsSafe,
    emitDecodedCode,
  ]);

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

  // Only apply digital CSS scale after live frames are confirmed to avoid iOS WebKit black-layer compositing bugs.
  const visualScale = !trackCaps.supportsZoom && macroMode && hasLiveFrame ? digitalZoom : 1;
  const videoTransform = buildCameraVideoTransform({
    scale: visualScale,
    rotationDeg,
    flipHorizontal,
    containerAspect: 4 / 3,
  });
  const isAutoSelected = selectedCameraId === null;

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
            aria-label={lang === 'en' ? 'Close' : 'إغلاق'}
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

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setRotationDeg((prev) => getNextCameraRotation(prev))}
                title={
                  lang === 'en'
                    ? 'Rotate camera (fixes upside-down laptop webcams)'
                    : 'تدوير الكاميرا (لإصلاح الكاميرا المقلوبة رأساً على عقب)'
                }
                aria-label={
                  lang === 'en'
                    ? `Rotate camera (${rotationDeg}°)`
                    : `تدوير الكاميرا (${rotationDeg}°)`
                }
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                  rotationDeg !== 0
                    ? 'bg-amber-500/20 border-amber-400/80 text-amber-800 dark:text-amber-200'
                    : 'bg-slate-100 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                <RotateCw className="w-3.5 h-3.5" />
                <span>
                  {rotationDeg !== 0
                    ? `${rotationDeg}°`
                    : lang === 'en'
                      ? 'Rotate'
                      : 'تدوير'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setFlipHorizontal((prev) => !prev)}
                title={
                  lang === 'en'
                    ? 'Mirror camera horizontally'
                    : 'قلب الكاميرا أفقياً (مرآة)'
                }
                aria-pressed={flipHorizontal}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                  flipHorizontal
                    ? 'bg-amber-500/20 border-amber-400/80 text-amber-800 dark:text-amber-200'
                    : 'bg-slate-100 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                <FlipHorizontal2 className="w-3.5 h-3.5" />
                <span>
                  {lang === 'en'
                    ? flipHorizontal
                      ? 'Mirrored'
                      : 'Mirror'
                    : flipHorizontal
                      ? 'مقلوب'
                      : 'قلب'}
                </span>
              </button>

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

          {/* Camera Lens Selector (scrollable strip with Auto option first) */}
          {cameraLenses.length > 1 && (
            <div
              className="flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-1 -mx-1 px-1"
              style={{ WebkitOverflowScrolling: 'touch' }}
            >
              <button
                type="button"
                onClick={() => handleSelectLens(null)}
                className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-bold border transition cursor-pointer ${
                  isAutoSelected
                    ? 'bg-[#c9a24b] text-white border-[#c9a24b]'
                    : 'bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-[#c9a24b]/60'
                }`}
              >
                <Camera className="w-3 h-3" />
                <span>{lang === 'en' ? 'Auto' : 'تلقائية'}</span>
              </button>

              {cameraLenses.map((lens) => {
                const isSelected = !isAutoSelected && lens.id === (selectedCameraId || activeCameraId);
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

          {fallbackNotice && (
            <div className="text-[11px] rounded-xl border border-amber-300/80 dark:border-amber-700 bg-amber-50/90 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 px-3 py-1.5">
              {fallbackNotice}
            </div>
          )}

          {/* Direct native <video> viewfinder (tap anywhere to refocus / resume on iOS) */}
          <div
            onClick={() => {
              const vid = videoRef.current;
              if (vid && vid.srcObject && vid.paused) {
                void vid.play().catch(() => undefined);
              }
              if (cameraActive) void applyFocusUpdate('refocus');
            }}
            className={
              cameraError
                ? 'h-0 overflow-hidden'
                : 'relative w-full aspect-[4/3] min-h-[240px] max-h-[340px] rounded-2xl overflow-hidden bg-slate-900 border border-slate-200 dark:border-slate-700 cursor-pointer'
            }
          >
            <video
              ref={videoRef}
              autoPlay
              muted
              playsInline
              className="w-full h-full object-cover"
              style={
                videoTransform
                  ? {
                      transform: videoTransform,
                      transformOrigin: 'center center',
                      transition: 'transform 160ms ease-out',
                      willChange: 'transform',
                    }
                  : undefined
              }
            />

            {/* Subtle scanning guide box */}
            {cameraActive && !cameraError && (
              <div className="absolute inset-0 grid place-items-center pointer-events-none">
                <div className="w-[68%] h-[68%] max-w-[230px] max-h-[230px] rounded-2xl border-2 border-[#d9b65c]/85 shadow-[0_0_0_9999px_rgba(15,23,42,0.22)]" />
              </div>
            )}

            {!cameraActive && !cameraError && (
              <div className="absolute inset-0 grid place-items-center text-xs text-slate-200 bg-slate-900/80 pointer-events-none">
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

            {cameraActive && !cameraError && activeLensInfo && (
              <div className="absolute top-2.5 start-2.5 px-2.5 py-1 rounded-lg bg-slate-950/70 text-[11px] font-bold text-amber-200 backdrop-blur-sm pointer-events-none flex items-center gap-1">
                <Crosshair className="w-3 h-3 text-amber-400" />
                <span>
                  {isAutoSelected
                    ? lang === 'en'
                      ? 'Auto'
                      : 'تلقائية'
                    : lang === 'en'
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

          {/* Zoom Controls */}
          {cameraActive && !cameraError && (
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
                    const current = trackCaps.supportsZoom ? zoomValue : macroMode ? digitalZoom : 1;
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

          {cameraActive && !cameraError && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400 text-center">
              {lang === 'en'
                ? 'Hold QR 8–15 cm inside the frame. Tap camera to refocus, or use Rotate if the picture is upside down.'
                : 'ضع كود الـ QR داخل الإطار على بُعد 8–15 سم. إذا كانت الصورة مقلوبة اضغط على زر "تدوير" (يُحفظ تلقائياً).'}
            </p>
          )}

          {cameraError && (
            <div
              role="alert"
              className="rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 px-3 py-2.5 flex flex-col gap-2"
            >
              <div className="flex items-start gap-2 text-xs leading-relaxed">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                <span>{cameraError}</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleRetryCamera}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 text-xs font-bold text-amber-900 dark:text-amber-200 hover:bg-amber-100/70 dark:hover:bg-amber-900/40 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{lang === 'en' ? 'Retry Camera' : 'إعادة المحاولة'}</span>
                </button>
                {selectedCameraId && (
                  <button
                    type="button"
                    onClick={() => handleSelectLens(null)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-bold hover:bg-amber-700 cursor-pointer"
                  >
                    <span>{lang === 'en' ? 'Use Auto Rear' : 'استخدام الكاميرا التلقائية'}</span>
                  </button>
                )}
              </div>
            </div>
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
