import { useCallback, useEffect, useRef, useState } from 'react';
import type { BrowserMultiFormatReader, IScannerControls } from '@zxing/browser';
import jsQR from 'jsqr';

interface NativeBarcodeResult {
  rawValue?: string;
}

interface NativeBarcodeDetector {
  detect(source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement): Promise<NativeBarcodeResult[]>;
}

interface NativeBarcodeDetectorConstructor {
  new (options?: { formats?: string[] }): NativeBarcodeDetector;
  getSupportedFormats?: () => Promise<string[]>;
}

async function createNativeBarcodeDetector(): Promise<NativeBarcodeDetector | null> {
  const Detector = (globalThis as typeof globalThis & {
    BarcodeDetector?: NativeBarcodeDetectorConstructor;
  }).BarcodeDetector;
  if (!Detector) return null;

  try {
    const desiredFormats = [
      'qr_code',
      'code_128',
      'code_39',
      'code_93',
      'codabar',
      'ean_8',
      'ean_13',
      'itf',
      'upc_a',
      'upc_e',
      'data_matrix',
      'pdf417',
      'aztec',
    ];
    const supported = await Detector.getSupportedFormats?.();
    const formats = supported?.length
      ? desiredFormats.filter((format) => supported.includes(format))
      : undefined;
    if (formats && formats.length === 0) return null;
    return new Detector(formats ? { formats } : undefined);
  } catch {
    return null;
  }
}

async function createZXingReader() {
  const [{ BrowserMultiFormatReader: ReaderCtor }, { BarcodeFormat, DecodeHintType }] = await Promise.all([
    import('@zxing/browser'),
    import('@zxing/library'),
  ]);
  const reader = new ReaderCtor();
  reader.setHints(
    new Map<typeof DecodeHintType[keyof typeof DecodeHintType], unknown>([
      [DecodeHintType.TRY_HARDER, true],
      [
        DecodeHintType.POSSIBLE_FORMATS,
        [
          BarcodeFormat.QR_CODE,
          BarcodeFormat.CODE_128,
          BarcodeFormat.CODE_39,
          BarcodeFormat.CODE_93,
          BarcodeFormat.CODABAR,
          BarcodeFormat.ITF,
          BarcodeFormat.EAN_13,
          BarcodeFormat.EAN_8,
          BarcodeFormat.UPC_A,
          BarcodeFormat.UPC_E,
          BarcodeFormat.DATA_MATRIX,
          BarcodeFormat.PDF_417,
          BarcodeFormat.AZTEC,
          BarcodeFormat.MICRO_QR_CODE,
        ],
      ],
    ]),
  );
  return { reader, BrowserMultiFormatReader: ReaderCtor };
}

function enhanceQrContrast(data: Uint8ClampedArray): void {
  const pixelCount = data.length / 4;
  if (pixelCount <= 0) return;

  const luminance = new Uint8Array(pixelCount);
  let minLum = 255;
  let maxLum = 0;

  for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
    const l = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
    luminance[p] = l;
    if (l < minLum) minLum = l;
    if (l > maxLum) maxLum = l;
  }

  const span = maxLum - minLum;
  if (span < 16) return;

  const scale = 255 / span;
  for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
    const stretched = Math.min(255, Math.max(0, Math.round((luminance[p] - minLum) * scale)));
    data[i] = stretched;
    data[i + 1] = stretched;
    data[i + 2] = stretched;
  }
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      if (typeof image.decode === 'function') {
        image.decode().then(() => resolve(image)).catch(() => resolve(image));
      } else {
        resolve(image);
      }
    };
    image.onerror = () => reject(new Error('Image load failed'));
    image.src = src;
  });
}

function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && (navigator.maxTouchPoints || 0) > 1);
}

function enforceVideoAttrs(videoEl: HTMLVideoElement): void {
  videoEl.muted = true;
  videoEl.defaultMuted = true;
  videoEl.playsInline = true;
  videoEl.autoplay = true;
  videoEl.setAttribute('playsinline', 'true');
  videoEl.setAttribute('webkit-playsinline', 'true');
  videoEl.setAttribute('muted', 'true');
  videoEl.setAttribute('autoplay', 'true');
}

function getCameraErrorMessage(err: unknown): string {
  const name =
    err && typeof err === 'object' && 'name' in err
      ? String((err as { name?: unknown }).name)
      : '';
  const msg = err instanceof Error ? err.message : String(err || '');

  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || /permission/i.test(msg)) {
    return isIosDevice()
      ? 'تم رفض إذن الكاميرا. على آيفون: افتح الإعدادات ← Safari ← الكاميرا واسمح بالوصول ثم أعد المحاولة، أو استخدم مسح صورة أو الإدخال اليدوي.'
      : 'تم رفض إذن الكاميرا. اسمح للمتصفح بالوصول إلى الكاميرا ثم أعد المحاولة، أو استخدم خيار مسح صورة أو الإدخال اليدوي.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'لم يتم العثور على كاميرا متصلة بهذا الجهاز. يمكنك مسح باركود من صورة أو إدخال الكود يدويًا.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'الكاميرا مستخدمة حاليًا بواسطة تطبيق آخر. أغلقه ثم أعد المحاولة.';
  }
  return 'تعذر تشغيل الكاميرا حاليًا. يمكنك مسح باركود من صورة أو إدخال الكود يدويًا.';
}

async function openCameraStream(selectedDeviceId: string): Promise<MediaStream> {
  const ios = isIosDevice();
  const idealWidth = ios ? 1280 : 1920;
  const idealHeight = ios ? 720 : 1080;
  const attempts: MediaStreamConstraints[] = selectedDeviceId
    ? [
        {
          audio: false,
          video: {
            deviceId: { exact: selectedDeviceId },
            width: { ideal: idealWidth },
            height: { ideal: idealHeight },
          },
        },
        {
          audio: false,
          video: { deviceId: { exact: selectedDeviceId } },
        },
        {
          audio: false,
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: idealWidth },
            height: { ideal: idealHeight },
          },
        },
        {
          audio: false,
          video: { facingMode: { ideal: 'environment' } },
        },
        {
          audio: false,
          video: true,
        },
      ]
    : [
        {
          audio: false,
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: idealWidth },
            height: { ideal: idealHeight },
          },
        },
        {
          audio: false,
          video: { facingMode: { ideal: 'environment' } },
        },
        {
          audio: false,
          video: true,
        },
      ];

  let lastError: unknown;
  for (const constraint of attempts) {
    try {
      return await navigator.mediaDevices.getUserMedia(constraint);
    } catch (err) {
      lastError = err;
      const errName =
        err && typeof err === 'object' && 'name' in err
          ? String((err as { name?: unknown }).name)
          : '';
      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
        throw err;
      }
      if (ios) {
        await new Promise((r) => window.setTimeout(r, 90));
      }
    }
  }
  throw lastError;
}

export function useBarcodeScanner(onCodeDetected: (code: string) => void) {
  const [scannerOpen, setScannerOpen] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [cameraReady, setCameraReady] = useState(false);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState('');

  const videoRef = useRef<HTMLVideoElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const lastScanRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const onCodeDetectedRef = useRef(onCodeDetected);
  onCodeDetectedRef.current = onCodeDetected;

  const stopCamera = useCallback(() => {
    if (controlsRef.current) {
      try {
        controlsRef.current.stop();
      } catch {
        // Ignore stop cleanup errors
      }
      controlsRef.current = null;
    }
    if (videoRef.current && videoRef.current.srcObject) {
      const stream = videoRef.current.srcObject as MediaStream;
      for (const track of stream.getTracks()) {
        track.stop();
      }
      videoRef.current.srcObject = null;
    }
    setCameraReady(false);
  }, []);

  const emitCode = useCallback((rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed) return;
    const now = Date.now();
    if (trimmed === lastScanRef.current.code && now - lastScanRef.current.at < 1500) {
      return;
    }
    lastScanRef.current = { code: trimmed, at: now };
    onCodeDetectedRef.current(trimmed);
  }, []);

  useEffect(() => {
    if (!scannerOpen) {
      stopCamera();
      return;
    }

    let cancelled = false;
    let pollTimer: number | null = null;
    setCameraError('');
    setCameraReady(false);

    const startScanner = async () => {
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        setCameraError('المتصفح الحالي لا يدعم تشغيل الكاميرا مباشرة. استخدم مسح صورة أو الإدخال اليدوي.');
        return;
      }

      const videoEl = videoRef.current;
      if (!videoEl) return;

      enforceVideoAttrs(videoEl);
      const ios = isIosDevice();
      if (videoEl.srcObject) {
        stopCamera();
        if (ios) {
          await new Promise((r) => window.setTimeout(r, 200));
        }
      }
      if (cancelled) return;

      try {
        const stream = await openCameraStream(selectedDeviceId);
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        // Request continuous autofocus on non-iOS browsers (iOS manages AF + auto-macro natively).
        const videoTrack = stream.getVideoTracks()[0];
        if (!ios && videoTrack && typeof videoTrack.applyConstraints === 'function') {
          try {
            const caps = videoTrack.getCapabilities?.() as Record<string, unknown> | undefined;
            const focusModes = Array.isArray(caps?.focusMode) ? caps.focusMode : [];
            if (focusModes.includes('continuous')) {
              await videoTrack.applyConstraints({
                advanced: [{ focusMode: 'continuous' } as unknown as MediaTrackConstraintSet],
              });
            }
          } catch {
            // Autofocus hint is optional
          }
        }

        enforceVideoAttrs(videoEl);
        videoEl.srcObject = stream;
        await videoEl.play().catch(async () => {
          await new Promise((r) => window.setTimeout(r, 120));
          if (!cancelled && videoEl.srcObject === stream) {
            await videoEl.play().catch(() => undefined);
          }
        });
        if (cancelled) return;
        setCameraReady(true);

        try {
          const allInputs = await navigator.mediaDevices.enumerateDevices();
          if (!cancelled) {
            setDevices(allInputs.filter((d) => d.kind === 'videoinput'));
          }
        } catch {
          // Ignore enumeration failure
        }

        const nativeDetector = await createNativeBarcodeDetector();
        let zxingReader: BrowserMultiFormatReader | null = null;
        if (!nativeDetector) {
          void createZXingReader()
            .then(({ reader }) => {
              if (!cancelled) zxingReader = reader;
            })
            .catch(() => undefined);
        }

        const frameCanvas = document.createElement('canvas');
        const frameCtx = frameCanvas.getContext('2d', { willReadFrequently: true });
        let tick = 0;
        let busy = false;

        const scanFrame = async () => {
          if (cancelled) return;

          if (
            !busy &&
            frameCtx &&
            videoEl.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
            videoEl.videoWidth > 0 &&
            videoEl.videoHeight > 0
          ) {
            busy = true;
            try {
              const vw = videoEl.videoWidth;
              const vh = videoEl.videoHeight;
              const minDim = Math.min(vw, vh);
              const pass = tick % 4;
              tick += 1;

              let sx = 0;
              let sy = 0;
              let sw = vw;
              let sh = vh;
              let cw = 720;
              let ch = 720;

              if (pass === 0) {
                // Wide square crop: covers most of viewfinder with high detail
                const crop = Math.round(minDim * 0.9);
                sx = Math.max(0, Math.round((vw - crop) / 2));
                sy = Math.max(0, Math.round((vh - crop) / 2));
                sw = crop;
                sh = crop;
                const target = Math.min(760, Math.max(360, crop));
                cw = target;
                ch = target;
              } else if (pass === 1) {
                // Tighter center crop: high pixel-per-module for small 4x6 cm QR labels
                const crop = Math.round(minDim * 0.62);
                sx = Math.max(0, Math.round((vw - crop) / 2));
                sy = Math.max(0, Math.round((vh - crop) / 2));
                sw = crop;
                sh = crop;
                const target = Math.min(640, Math.max(320, crop));
                cw = target;
                ch = target;
              } else if (pass === 2) {
                // Full rectangular frame: catches wide 1D barcodes & edge QRs
                const maxSide = 880;
                const scale = Math.min(1, maxSide / Math.max(vw, vh));
                cw = Math.max(240, Math.round(vw * scale));
                ch = Math.max(180, Math.round(vh * scale));
              } else {
                // Contrast-stretched center crop for thermal glare / low lighting
                const crop = Math.round(minDim * 0.76);
                sx = Math.max(0, Math.round((vw - crop) / 2));
                sy = Math.max(0, Math.round((vh - crop) / 2));
                sw = crop;
                sh = crop;
                const target = Math.min(600, Math.max(320, crop));
                cw = target;
                ch = target;
              }

              if (frameCanvas.width !== cw || frameCanvas.height !== ch) {
                frameCanvas.width = cw;
                frameCanvas.height = ch;
              }
              frameCtx.imageSmoothingEnabled = pass === 2;
              frameCtx.drawImage(videoEl, sx, sy, sw, sh, 0, 0, cw, ch);

              const imageData = frameCtx.getImageData(0, 0, cw, ch);
              if (pass === 3) {
                enhanceQrContrast(imageData.data);
                frameCtx.putImageData(imageData, 0, 0);
              }

              // 1. Primary cross-platform QR decoder (fast & reliable across all browsers/iOS/iframes)
              const qrMatch = jsQR(imageData.data, cw, ch, {
                inversionAttempts: 'attemptBoth',
              });
              if (qrMatch?.data && qrMatch.data.trim()) {
                emitCode(qrMatch.data);
                return;
              }

              // 2. Hardware BarcodeDetector for 1D barcodes & supplemental QR
              if (nativeDetector) {
                try {
                  const found = await nativeDetector.detect(frameCanvas);
                  const value = found.find((item) => item.rawValue?.trim())?.rawValue;
                  if (value && !cancelled) {
                    emitCode(value);
                    return;
                  }
                } catch {
                  // Ignore single-frame native errors
                }
              } else if (zxingReader && (pass === 2 || pass === 3)) {
                // 3. ZXing canvas fallback for 1D linear barcodes when BarcodeDetector is absent
                try {
                  const result = zxingReader.decodeFromCanvas(frameCanvas);
                  const text = result?.getText();
                  if (text && !cancelled) {
                    emitCode(text);
                    return;
                  }
                } catch {
                  // No code found in this frame
                }
              }
            } finally {
              busy = false;
            }
          }

          if (!cancelled) {
            pollTimer = window.setTimeout(() => void scanFrame(), 110);
          }
        };

        void scanFrame();
      } catch (err) {
        if (!cancelled) {
          setCameraError(getCameraErrorMessage(err));
        }
      }
    };

    const handleVisibilityResume = () => {
      if (cancelled || document.hidden) return;
      const vid = videoRef.current;
      if (vid && vid.srcObject && vid.paused) {
        void vid.play().catch(() => undefined);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityResume);
    window.addEventListener('pageshow', handleVisibilityResume);

    void startScanner();

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibilityResume);
      window.removeEventListener('pageshow', handleVisibilityResume);
      if (pollTimer !== null) window.clearTimeout(pollTimer);
      stopCamera();
    };
  }, [scannerOpen, selectedDeviceId, stopCamera, emitCode]);

  const cycleCamera = useCallback(() => {
    if (devices.length < 2) return;
    const idx = devices.findIndex((d) => d.deviceId === selectedDeviceId);
    const next = devices[(idx + 1) % devices.length];
    if (next) {
      setSelectedDeviceId(next.deviceId);
    }
  }, [devices, selectedDeviceId]);

  const scanImageFile = useCallback(async (file: File | undefined) => {
    if (!file) return;
    setCameraError('');
    const objectUrl = URL.createObjectURL(file);
    try {
      const image = await loadImageElement(objectUrl);

      let decodedText = '';
      const nativeDetector = await createNativeBarcodeDetector();
      if (nativeDetector) {
        try {
          decodedText = (await nativeDetector.detect(image)).find((item) => item.rawValue)?.rawValue || '';
        } catch {
          // Fallback to jsQR & ZXing crops below
        }
      }

      if (!decodedText) {
        const width = image.naturalWidth || image.width || 600;
        const height = image.naturalHeight || image.height || 600;
        const crops = [
          { x: 0, y: 0, w: width, h: height },
          // Lower-center square region matching 4x6 cm QR sticker cards
          { x: width * 0.04, y: height * 0.25, w: width * 0.92, h: height * 0.72 },
          // Upper-middle region
          { x: width * 0.04, y: height * 0.12, w: width * 0.92, h: height * 0.74 },
          // Tight center crop
          { x: width * 0.12, y: height * 0.2, w: width * 0.76, h: height * 0.65 },
        ];

        let zxingReader: BrowserMultiFormatReader | null = null;
        const ensureZXing = async () => {
          if (!zxingReader) {
            zxingReader = (await createZXingReader()).reader;
          }
          return zxingReader;
        };

        for (const crop of crops) {
          const scale = Math.min(3, Math.max(1, 1400 / Math.max(crop.w, crop.h)));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(64, Math.round(crop.w * scale));
          canvas.height = Math.max(64, Math.round(crop.h * scale));
          const context = canvas.getContext('2d', { willReadFrequently: true });
          if (!context) continue;

          // Fill white behind transparent PNG/SVG stickers so QR finder quiet zone stays legible
          context.fillStyle = '#ffffff';
          context.fillRect(0, 0, canvas.width, canvas.height);
          context.imageSmoothingEnabled = false;
          context.drawImage(image, crop.x, crop.y, crop.w, crop.h, 0, 0, canvas.width, canvas.height);

          const rawImageData = context.getImageData(0, 0, canvas.width, canvas.height);
          const rawQr = jsQR(rawImageData.data, canvas.width, canvas.height, {
            inversionAttempts: 'attemptBoth',
          });
          if (rawQr?.data?.trim()) {
            decodedText = rawQr.data;
            break;
          }

          if (nativeDetector) {
            try {
              decodedText = (await nativeDetector.detect(canvas)).find((item) => item.rawValue)?.rawValue || '';
              if (decodedText) break;
            } catch {
              // Continue
            }
          }

          const reader = await ensureZXing();
          try {
            decodedText = reader.decodeFromCanvas(canvas).getText();
            if (decodedText) break;
          } catch {
            // Try contrast enhancement
          }

          const enhanced = context.getImageData(0, 0, canvas.width, canvas.height);
          enhanceQrContrast(enhanced.data);
          const contrastQr = jsQR(enhanced.data, canvas.width, canvas.height, {
            inversionAttempts: 'attemptBoth',
          });
          if (contrastQr?.data?.trim()) {
            decodedText = contrastQr.data;
            break;
          }
          context.putImageData(enhanced, 0, 0);
          try {
            decodedText = reader.decodeFromCanvas(canvas).getText();
            if (decodedText) break;
          } catch {
            // Try Otsu binarization
          }

          const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
          const histogram = new Uint32Array(256);
          const luminance = new Uint8Array(pixels.width * pixels.height);
          for (let i = 0, p = 0; i < pixels.data.length; i += 4, p += 1) {
            const value = Math.round(
              0.299 * pixels.data[i] + 0.587 * pixels.data[i + 1] + 0.114 * pixels.data[i + 2],
            );
            luminance[p] = value;
            histogram[value] += 1;
          }

          const total = luminance.length;
          let sum = 0;
          for (let i = 0; i < histogram.length; i += 1) sum += i * histogram[i];
          let backgroundWeight = 0;
          let backgroundSum = 0;
          let bestVariance = -1;
          let threshold = 128;
          for (let i = 0; i < histogram.length; i += 1) {
            backgroundWeight += histogram[i];
            if (backgroundWeight === 0) continue;
            const foregroundWeight = total - backgroundWeight;
            if (foregroundWeight === 0) break;
            backgroundSum += i * histogram[i];
            const meanBackground = backgroundSum / backgroundWeight;
            const meanForeground = (sum - backgroundSum) / foregroundWeight;
            const variance =
              backgroundWeight * foregroundWeight * (meanBackground - meanForeground) ** 2;
            if (variance > bestVariance) {
              bestVariance = variance;
              threshold = i;
            }
          }

          for (const cutoff of [Math.max(0, threshold - 18), threshold, Math.min(255, threshold + 18)]) {
            for (let p = 0, i = 0; p < luminance.length; p += 1, i += 4) {
              const value = luminance[p] < cutoff ? 0 : 255;
              pixels.data[i] = value;
              pixels.data[i + 1] = value;
              pixels.data[i + 2] = value;
              pixels.data[i + 3] = 255;
            }
            const binQr = jsQR(pixels.data, canvas.width, canvas.height, {
              inversionAttempts: 'attemptBoth',
            });
            if (binQr?.data?.trim()) {
              decodedText = binQr.data;
              break;
            }
            context.putImageData(pixels, 0, 0);
            try {
              decodedText = reader.decodeFromCanvas(canvas).getText();
              if (decodedText) break;
            } catch {
              // Try adjacent threshold
            }
          }
          if (decodedText) break;
        }
      }

      if (!decodedText) throw new Error('No barcode found in image');
      onCodeDetectedRef.current(decodedText);
    } catch {
      setCameraError('تعذر قراءة كود QR أو باركود واضح من هذه الصورة. جرّب صورة أوضح أو أدخل الكود يدويًا.');
    } finally {
      URL.revokeObjectURL(objectUrl);
      if (imageInputRef.current) imageInputRef.current.value = '';
    }
  }, []);

  return {
    scannerOpen,
    setScannerOpen,
    cameraError,
    setCameraError,
    cameraReady,
    devices,
    videoRef,
    imageInputRef,
    stopCamera,
    cycleCamera,
    scanImageFile,
  };
}
