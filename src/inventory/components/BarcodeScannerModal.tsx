import React, { useEffect, useId, useRef, useState } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { Camera, Keyboard, X } from 'lucide-react';
import { InvLanguage } from '../types';

interface BarcodeScannerModalProps {
  isOpen: boolean;
  lang: InvLanguage;
  onDetected: (barcode: string) => void;
  onClose: () => void;
}

export const BarcodeScannerModal: React.FC<BarcodeScannerModalProps> = ({
  isOpen,
  lang,
  onDetected,
  onClose,
}) => {
  const regionId = useId().replace(/:/g, '_');
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const onDetectedRef = useRef(onDetected);
  const langRef = useRef(lang);

  // Keep the latest callbacks without restarting the camera effect on every parent render.
  useEffect(() => {
    onDetectedRef.current = onDetected;
    langRef.current = lang;
  }, [onDetected, lang]);
  const [manualCode, setManualCode] = useState('');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraActive, setCameraActive] = useState(false);

  useEffect(() => {
    if (!isOpen) return;

    let cancelled = false;
    const html5Qr = new Html5Qrcode(`qr-reader-${regionId}`, {
      verbose: false,
      formatsToSupport: [
        Html5QrcodeSupportedFormats.QR_CODE,
        Html5QrcodeSupportedFormats.CODE_128,
        Html5QrcodeSupportedFormats.CODE_39,
        Html5QrcodeSupportedFormats.EAN_13,
        Html5QrcodeSupportedFormats.EAN_8,
        Html5QrcodeSupportedFormats.UPC_A,
        Html5QrcodeSupportedFormats.UPC_E,
        Html5QrcodeSupportedFormats.ITF,
      ],
    });
    scannerRef.current = html5Qr;
    setCameraError(null);
    setCameraActive(false);

    // html5-qrcode creates and removes DOM nodes itself. Wait for startup to
    // settle before stopping/clearing it, otherwise React can unmount the host
    // while the scanner is still mutating its children (NotFoundError/removeChild).
    const startPromise = html5Qr.start(
      { facingMode: 'environment' },
      {
        fps: 12,
        qrbox: { width: 240, height: 240 },
      },
      (decodedText) => {
        if (cancelled) return;
        const clean = decodedText.trim().toUpperCase();
        if (clean) onDetectedRef.current(clean);
      },
      () => {
        // Ignore per-frame scan misses.
      }
    );

    void startPromise
      .then(() => {
        if (!cancelled) setCameraActive(true);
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
      setCameraActive(false);
      if (scannerRef.current === html5Qr) scannerRef.current = null;

      void (async () => {
        try {
          // If the modal closes while start() is pending, wait for it first.
          await startPromise.catch(() => undefined);
          if (html5Qr.isScanning) await html5Qr.stop();
          await html5Qr.clear();
        } catch (error) {
          // Cleanup must be best-effort and must never break React unmounting.
          console.warn('Barcode scanner cleanup:', error);
        }
      })();
    };
  }, [isOpen, regionId]);

  if (!isOpen) return null;

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = manualCode.trim().toUpperCase();
    if (!clean) return;
    onDetected(clean);
    setManualCode('');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={lang === 'en' ? 'Barcode Scanner' : 'ماسح QR والباركود'}
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-3xl bg-white dark:bg-[#15232f] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white px-5 py-3.5 flex items-center justify-between">
          <div className="flex items-center gap-2 font-bold text-sm">
            <Camera className="w-5 h-5" />
            <span>{lang === 'en' ? 'Scan QR or Barcode' : 'مسح QR أو باركود بالكاميرا'}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 rounded-lg bg-white/20 hover:bg-white/30 grid place-items-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4">
          <div
            id={`qr-reader-${regionId}`}
            className="w-full min-h-[200px] rounded-2xl overflow-hidden bg-slate-900 border border-slate-200 dark:border-slate-700 grid place-items-center text-xs text-slate-300"
          >
            {!cameraActive && !cameraError && (
              <span>{lang === 'en' ? 'Starting camera...' : 'جاري تشغيل الكاميرا...'}</span>
            )}
          </div>

          {cameraError && (
            <p className="text-xs rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 px-3 py-2">
              {cameraError}
            </p>
          )}

          <form onSubmit={handleManualSubmit} className="space-y-2">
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
                placeholder="MO00000001"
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
