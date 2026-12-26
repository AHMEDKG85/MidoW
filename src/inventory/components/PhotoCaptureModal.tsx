import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Check, RefreshCw, RotateCcw, Upload, X } from 'lucide-react';
import { InvLanguage } from '../types';

interface PhotoCaptureModalProps {
  isOpen: boolean;
  lang: InvLanguage;
  onClose: () => void;
  onCapture: (file: File) => void | Promise<void>;
  onFallbackUpload: () => void;
}

export const PhotoCaptureModal: React.FC<PhotoCaptureModalProps> = ({
  isOpen,
  lang,
  onClose,
  onCapture,
  onFallbackUpload,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const mountedRef = useRef(true);

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [starting, setStarting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [capturedBlob, setCapturedBlob] = useState<Blob | null>(null);
  const [hasMultipleCameras, setHasMultipleCameras] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const stopStream = useCallback(() => {
    const stream = streamRef.current;
    if (stream) {
      stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore track cleanup errors
        }
      });
      streamRef.current = null;
    }
    const video = videoRef.current;
    if (video) {
      try {
        video.srcObject = null;
      } catch {
        // ignore video reset errors
      }
    }
  }, []);

  const clearPreview = useCallback(() => {
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return '';
    });
    setCapturedBlob(null);
  }, []);

  const startCamera = useCallback(
    async (mode: 'environment' | 'user') => {
      stopStream();
      setErrorMsg('');
      setStarting(true);

      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        setStarting(false);
        setErrorMsg(
          lang === 'en'
            ? 'Camera is not available in this browser. You can upload a photo from your device instead.'
            : 'الكاميرا غير متاحة في هذا المتصفح. يمكنك رفع صورة من الجهاز بدلاً من ذلك.'
        );
        return;
      }

      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: mode },
              width: { ideal: 1280 },
              height: { ideal: 960 },
            },
            audio: false,
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        }

        if (!mountedRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        const video = videoRef.current;
        if (video) {
          video.setAttribute('playsinline', 'true');
          video.setAttribute('webkit-playsinline', 'true');
          video.muted = true;
          video.srcObject = stream;
          await video.play().catch(() => {
            // Safari may settle play asynchronously
          });
        }

        if (typeof navigator.mediaDevices.enumerateDevices === 'function') {
          try {
            const devices = await navigator.mediaDevices.enumerateDevices();
            const cams = devices.filter((d) => d.kind === 'videoinput');
            if (mountedRef.current) {
              setHasMultipleCameras(cams.length > 1);
            }
          } catch {
            // ignore enumerate errors
          }
        }
      } catch (err) {
        if (!mountedRef.current) return;
        const name = err instanceof Error ? err.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setErrorMsg(
            lang === 'en'
              ? 'Camera permission was denied. Allow camera access or upload a photo from your device.'
              : 'تم رفض صلاحية الكاميرا. اسمح باستخدام الكاميرا أو ارفع صورة من الجهاز.'
          );
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setErrorMsg(
            lang === 'en'
              ? 'No camera was found on this device. You can upload a photo instead.'
              : 'لم يتم العثور على كاميرا في هذا الجهاز. يمكنك رفع صورة بدلاً من ذلك.'
          );
        } else {
          setErrorMsg(
            lang === 'en'
              ? 'Could not start the camera. You can retry or upload a photo.'
              : 'تعذر تشغيل الكاميرا. يمكنك المحاولة مرة أخرى أو رفع صورة.'
          );
        }
      } finally {
        if (mountedRef.current) {
          setStarting(false);
        }
      }
    },
    [lang, stopStream]
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopStream();
    };
  }, [stopStream]);

  useEffect(() => {
    if (!isOpen) {
      stopStream();
      clearPreview();
      setErrorMsg('');
      setStarting(false);
      return;
    }
    if (!previewUrl) {
      void startCamera(facingMode);
    }
    // Only restart when open state or facing mode changes (retake triggers startCamera explicitly).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, facingMode]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSnap = () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) return;

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (facingMode === 'user') {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        setCapturedBlob(blob);
        setPreviewUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return url;
        });
        stopStream();
      },
      'image/jpeg',
      0.88
    );
  };

  const handleRetake = () => {
    clearPreview();
    void startCamera(facingMode);
  };

  const handleSwitchCamera = () => {
    clearPreview();
    setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'));
  };

  const handleConfirm = async () => {
    if (!capturedBlob || submitting) return;
    setSubmitting(true);
    try {
      const file = new File([capturedBlob], `product-${Date.now()}.jpg`, {
        type: 'image/jpeg',
      });
      await onCapture(file);
      onClose();
    } finally {
      if (mountedRef.current) {
        setSubmitting(false);
      }
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={lang === 'en' ? 'Take Product Photo' : 'التقاط صورة المنتج'}
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-3 sm:p-4"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <div
        className="w-full max-w-md overflow-hidden rounded-3xl bg-white dark:bg-[#142130] border border-[#c9a24b]/35 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-gradient-to-br from-[#e8cf8b] via-[#c9a24b] to-[#a8832f] text-white px-4 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Camera className="w-5 h-5 shrink-0" />
            <h3 className="text-sm sm:text-base font-extrabold">
              {lang === 'en' ? 'Take Product Photo' : 'التقاط صورة المنتج'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={lang === 'en' ? 'Close' : 'إغلاق'}
            className="w-8 h-8 rounded-xl bg-white/20 hover:bg-white/30 grid place-items-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          {errorMsg ? (
            <div className="rounded-2xl border border-amber-300/70 dark:border-amber-700/50 bg-amber-50 dark:bg-amber-950/30 p-4 text-center space-y-3">
              <p className="text-xs sm:text-sm font-semibold text-amber-900 dark:text-amber-200 leading-relaxed">
                {errorMsg}
              </p>
              <div className="flex items-center justify-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => void startCamera(facingMode)}
                  className="min-h-[38px] px-3.5 rounded-xl border border-amber-300 dark:border-amber-700 bg-white dark:bg-[#1d2e40] text-xs font-bold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{lang === 'en' ? 'Retry' : 'إعادة المحاولة'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onFallbackUpload();
                  }}
                  className="min-h-[38px] px-3.5 rounded-xl bg-[#c9a24b] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{lang === 'en' ? 'Upload photo' : 'رفع صورة'}</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl bg-slate-900 border border-slate-200 dark:border-slate-700">
              {previewUrl ? (
                <img
                  src={previewUrl}
                  alt={lang === 'en' ? 'Captured preview' : 'معاينة الصورة'}
                  className="w-full h-full object-cover"
                />
              ) : (
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  autoPlay
                  className={`w-full h-full object-cover ${
                    facingMode === 'user' ? 'scale-x-[-1]' : ''
                  }`}
                />
              )}

              {starting && !previewUrl && (
                <div className="absolute inset-0 bg-slate-950/60 flex items-center justify-center">
                  <span className="text-xs font-semibold text-white">
                    {lang === 'en' ? 'Opening camera...' : 'جاري فتح الكاميرا...'}
                  </span>
                </div>
              )}

              {!previewUrl && hasMultipleCameras && !starting && (
                <button
                  type="button"
                  onClick={handleSwitchCamera}
                  aria-label={lang === 'en' ? 'Switch camera' : 'تبديل الكاميرا'}
                  className="absolute top-2.5 end-2.5 w-9 h-9 rounded-full bg-slate-950/55 hover:bg-slate-950/75 text-white grid place-items-center cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                </button>
              )}
            </div>
          )}

          {!errorMsg && (
            <div className="flex items-center justify-center gap-2.5 pt-1">
              {previewUrl ? (
                <>
                  <button
                    type="button"
                    onClick={handleRetake}
                    className="min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>{lang === 'en' ? 'Retake' : 'إعادة التصوير'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleConfirm()}
                    className="min-h-[42px] px-5 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 shadow-md cursor-pointer disabled:opacity-60"
                  >
                    <Check className="w-4 h-4" />
                    <span>{lang === 'en' ? 'Use Photo' : 'استخدام الصورة'}</span>
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={onClose}
                    className="min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    {lang === 'en' ? 'Cancel' : 'إلغاء'}
                  </button>
                  <button
                    type="button"
                    disabled={starting}
                    onClick={handleSnap}
                    className="min-h-[42px] px-5 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 shadow-md cursor-pointer disabled:opacity-60"
                  >
                    <Camera className="w-4 h-4" />
                    <span>{lang === 'en' ? 'Capture' : 'التقاط الآن'}</span>
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
