import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Eraser,
  PenTool,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  DEFAULT_OWNER_SIGNATURE_URL,
  loadSignatureConfig,
  resolveSignerProfile,
  saveSignatureConfig,
  type DocumentSignatureConfig,
  type SignerSlotId,
} from '../utils/signature';

interface SignatureSettingsSectionProps {
  uiLanguage?: 'ar' | 'en';
  onToast?: (msg: string) => void;
}

function cropCanvasToTransparentPng(canvas: HTMLCanvasElement): string | null {
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const { width, height } = canvas;
  const data = ctx.getImageData(0, 0, width, height).data;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const alpha = data[(y * width + x) * 4 + 3];
      if (alpha > 10) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) return null;

  const pad = 16;
  const sx = Math.max(0, minX - pad);
  const sy = Math.max(0, minY - pad);
  const sw = Math.min(width - sx, maxX - minX + 1 + pad * 2);
  const sh = Math.min(height - sy, maxY - minY + 1 + pad * 2);

  const out = document.createElement('canvas');
  out.width = sw;
  out.height = sh;
  const outCtx = out.getContext('2d');
  if (!outCtx) return null;
  outCtx.drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
  return out.toDataURL('image/png');
}

interface DrawPadModalProps {
  title: string;
  isEn: boolean;
  onCancel: () => void;
  onSave: (dataUrl: string) => void;
}

const SignatureDrawPadModal: React.FC<DrawPadModalProps> = ({
  title,
  isEn,
  onCancel,
  onSave,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawingRef = useRef(false);
  const [hasStroke, setHasStroke] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  const getPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handleDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const { x, y } = getPoint(e);
    drawingRef.current = true;
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 4.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 0.1, y + 0.1);
    ctx.stroke();
    setHasStroke(true);
  };

  const handleMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { x, y } = getPoint(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const handleUp = () => {
    drawingRef.current = false;
  };

  const handleClear = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasStroke(false);
  };

  const handleSave = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const png = cropCanvasToTransparentPng(canvas);
    if (!png) return;
    onSave(png);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4"
      onClick={onCancel}
    >
      <div
        className="w-full max-w-lg rounded-3xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] p-5 space-y-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <PenTool className="w-4 h-4 text-[#c9a24b]" aria-hidden="true" />
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-slate-100">
              {title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label={isEn ? 'Close' : 'إغلاق'}
            className="w-9 h-9 rounded-full border border-slate-200 dark:border-slate-700 grid place-items-center text-slate-600 dark:text-slate-300 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <p className="text-xs text-slate-500 dark:text-slate-400">
          {isEn
            ? 'Draw your signature inside the white area using your finger or mouse.'
            : 'ارسم التوقيع بإصبعك أو الماوس داخل المساحة البيضاء، وسيُحفظ بخلفية شفافة نظيفة.'}
        </p>

        <div className="lg-paper-exempt relative rounded-2xl border-2 border-dashed border-slate-300 bg-white overflow-hidden">
          <canvas
            ref={canvasRef}
            width={680}
            height={280}
            onPointerDown={handleDown}
            onPointerMove={handleMove}
            onPointerUp={handleUp}
            onPointerCancel={handleUp}
            onPointerLeave={handleUp}
            className="block w-full aspect-[68/28] touch-none cursor-crosshair"
          />
          {!hasStroke && (
            <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs font-semibold text-slate-400">
              {isEn ? 'Sign here' : 'وقّع هنا'}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleClear}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#192b3b] text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            <Eraser className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{isEn ? 'Clear' : 'مسح'}</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onCancel}
              className="px-3.5 py-2 text-xs font-semibold rounded-xl text-slate-600 dark:text-slate-300 cursor-pointer"
            >
              {isEn ? 'Cancel' : 'إلغاء'}
            </button>
            <button
              type="button"
              disabled={!hasStroke}
              onClick={handleSave}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white disabled:opacity-45 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{isEn ? 'Save Signature' : 'حفظ التوقيع'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export const SignatureSettingsSection: React.FC<SignatureSettingsSectionProps> = ({
  uiLanguage = 'ar',
  onToast,
}) => {
  const isEn = uiLanguage === 'en';
  const fileInputRefs = useRef<Partial<Record<SignerSlotId, HTMLInputElement | null>>>({});
  const [config, setConfig] = useState<DocumentSignatureConfig>(() => loadSignatureConfig());
  const [drawingSlotId, setDrawingSlotId] = useState<SignerSlotId | null>(null);

  const persist = (next: DocumentSignatureConfig, toastMsg?: string) => {
    setConfig(next);
    saveSignatureConfig(next);
    if (toastMsg && onToast) onToast(toastMsg);
  };

  const updateSigner = (
    slotId: SignerSlotId,
    patch: Partial<DocumentSignatureConfig['signers'][number]>,
    toastMsg?: string,
  ) => {
    const nextSigners = config.signers.map((s) =>
      s.id === slotId ? { ...s, ...patch } : s,
    ) as DocumentSignatureConfig['signers'];
    persist({ ...config, signers: nextSigners }, toastMsg);
  };

  const handleUpload = (slotId: SignerSlotId, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onToast?.(isEn ? 'Please select an image file.' : 'اختر صورة صالحة للتوقيع.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : null;
      if (!dataUrl) return;
      updateSigner(
        slotId,
        { imageDataUrl: dataUrl },
        isEn ? 'Signature image saved.' : 'تم حفظ صورة التوقيع بنجاح.',
      );
    };
    reader.readAsDataURL(file);
  };

  const drawingSigner = drawingSlotId
    ? config.signers.find((s) => s.id === drawingSlotId) ?? null
    : null;

  return (
    <article
      aria-label={isEn ? 'Three Staff Signatures' : 'توقيعات الثلاثة المسجلين للفواتير'}
      className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 sm:p-6 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-900 grid place-items-center shrink-0">
            <PenTool className="w-4 h-4 text-[#c9a24b]" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-slate-100">
              {isEn
                ? 'Invoice Signatures (3 Staff Members)'
                : 'توقيع الفواتير والكشوفات (3 موظفين)'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isEn
                ? 'Configure up to 3 signatures with names. Switch between them in one tap directly on every invoice, order slip, or report.'
                : 'سجّل اسم وتوقيع كل واحد من الثلاثة (رفع صورة أو رسم مباشر). تقدر تختار مين اللي كتب الفاتورة أو خرجها بضغطة واحدة من داخل الفاتورة.'}
            </p>
          </div>
        </div>

        <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={config.enabled}
            onChange={(e) =>
              persist(
                { ...config, enabled: e.target.checked },
                e.target.checked
                  ? isEn
                    ? 'Signatures enabled on documents.'
                    : 'تم تفعيل التوقيعات على المستندات.'
                  : isEn
                    ? 'Signatures hidden on documents.'
                    : 'تم إخفاء التوقيعات من المستندات.',
              )
            }
            className="w-4 h-4 rounded accent-[#c9a24b]"
          />
          <span>{isEn ? 'Show on documents' : 'إظهار التوقيعات'}</span>
        </label>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
        {config.signers.map((signer, index) => {
          const resolved = resolveSignerProfile(signer);
          const isActive = config.activeSignerId === signer.id;
          return (
            <div
              key={signer.id}
              className={`rounded-2xl border p-3.5 space-y-3 transition-colors ${
                isActive
                  ? 'border-[#c9a24b] bg-amber-50/40 dark:bg-amber-950/20'
                  : 'border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-[#0d1722]/60'
              }`}
            >
              {/* Card Header: Slot number + Active switch */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`w-6 h-6 rounded-full text-[11px] font-extrabold grid place-items-center shrink-0 tabular-nums ${
                      isActive
                        ? 'bg-[#c9a24b] text-white'
                        : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {index + 1}
                  </span>
                  <span className="text-xs font-extrabold text-slate-800 dark:text-slate-100 truncate">
                    {signer.name.trim() || signer.label}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    persist(
                      { ...config, activeSignerId: signer.id },
                      isEn
                        ? `${resolved.displayName} set as default signer.`
                        : `تم تعيين "${resolved.displayName}" كموقّع افتراضي على هذا الجهاز.`,
                    )
                  }
                  className={`px-2.5 py-1 rounded-full border text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'border-[#c9a24b] bg-[#c9a24b] text-white'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#192b3b] text-slate-600 dark:text-slate-300 hover:border-[#c9a24b]'
                  }`}
                >
                  {isActive
                    ? isEn
                      ? 'Active'
                      : 'نشط الآن'
                    : isEn
                      ? 'Set active'
                      : 'اختيار'}
                </button>
              </div>

              {/* Name Input */}
              <div className="space-y-1">
                <label
                  htmlFor={`signer-name-${signer.id}`}
                  className="block text-[11px] font-bold text-slate-600 dark:text-slate-300"
                >
                  {isEn ? 'Employee name' : 'اسم الموظف'}
                </label>
                <input
                  id={`signer-name-${signer.id}`}
                  type="text"
                  value={signer.name}
                  onChange={(e) => updateSigner(signer.id, { name: e.target.value })}
                  placeholder={
                    index === 0
                      ? isEn
                        ? 'e.g. Mido'
                        : 'مثال: ميدو'
                      : index === 1
                        ? isEn
                          ? 'e.g. Ahmed'
                          : 'مثال: أحمد'
                        : isEn
                          ? 'e.g. Mohamed'
                          : 'مثال: محمد'
                  }
                  className="w-full px-3 py-1.5 text-xs sm:text-sm bg-white dark:bg-[#0d1722] border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:border-[#c9a24b]"
                />
              </div>

              {/* White Paper Preview */}
              <div className="lg-paper-exempt bg-white border border-slate-200 rounded-xl p-2.5 flex flex-col items-center justify-center gap-1 min-h-[88px]">
                {resolved.hasImage ? (
                  <img
                    src={resolved.imageUrl || DEFAULT_OWNER_SIGNATURE_URL}
                    alt={resolved.displayName}
                    className={`max-h-12 w-auto max-w-full object-contain ${
                      config.enabled && signer.enabled ? 'opacity-100' : 'opacity-30'
                    }`}
                  />
                ) : (
                  <span className="text-[11px] font-medium text-slate-400 text-center">
                    {isEn ? 'No signature added yet' : 'لم يُضف توقيع بعد'}
                  </span>
                )}
                {signer.name.trim() && (
                  <span className="text-[10px] font-bold text-slate-700">{signer.name.trim()}</span>
                )}
              </div>

              {/* Actions */}
              <div className="flex flex-wrap items-center gap-1.5">
                <input
                  ref={(el) => {
                    fileInputRefs.current[signer.id] = el;
                  }}
                  type="file"
                  accept="image/*"
                  onChange={(e) => handleUpload(signer.id, e)}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => setDrawingSlotId(signer.id)}
                  className="flex-1 min-w-[96px] inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-[11px] font-bold rounded-xl border border-[#c9a24b]/60 bg-white dark:bg-[#192b3b] text-[#8f6c1e] dark:text-[#e8cf8b] cursor-pointer whitespace-nowrap"
                >
                  <PenTool className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>{isEn ? 'Draw' : 'رسم'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRefs.current[signer.id]?.click()}
                  className="flex-1 min-w-[96px] inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-[11px] font-bold rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#192b3b] text-slate-800 dark:text-slate-100 cursor-pointer whitespace-nowrap"
                >
                  <Upload className="w-3 h-3 text-[#c9a24b] shrink-0" aria-hidden="true" />
                  <span>{isEn ? 'Upload' : 'رفع صورة'}</span>
                </button>
              </div>

              <div className="flex items-center justify-between gap-2 pt-0.5 text-[11px]">
                <label className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={signer.enabled}
                    onChange={(e) => updateSigner(signer.id, { enabled: e.target.checked })}
                    className="w-3.5 h-3.5 rounded accent-[#c9a24b]"
                  />
                  <span>{isEn ? 'Enabled' : 'مفعّل'}</span>
                </label>

                {signer.usesDefaultOwnerSignature && resolved.isCustom && (
                  <button
                    type="button"
                    onClick={() =>
                      updateSigner(
                        signer.id,
                        { imageDataUrl: null },
                        isEn ? 'Restored default signature.' : 'تمت استعادة التوقيع الأساسي.',
                      )
                    }
                    className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400 hover:text-[#8f6c1e] dark:hover:text-[#e8cf8b] cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                    <span>{isEn ? 'Default' : 'الأساسي'}</span>
                  </button>
                )}

                {!signer.usesDefaultOwnerSignature && resolved.isCustom && (
                  <button
                    type="button"
                    onClick={() =>
                      updateSigner(
                        signer.id,
                        { imageDataUrl: null },
                        isEn ? 'Signature removed.' : 'تم حذف صورة التوقيع.',
                      )
                    }
                    className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" aria-hidden="true" />
                    <span>{isEn ? 'Clear' : 'حذف'}</span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {drawingSigner && (
        <SignatureDrawPadModal
          title={
            isEn
              ? `Draw signature — ${drawingSigner.name.trim() || drawingSigner.label}`
              : `رسم التوقيع — ${drawingSigner.name.trim() || drawingSigner.label}`
          }
          isEn={isEn}
          onCancel={() => setDrawingSlotId(null)}
          onSave={(dataUrl) => {
            updateSigner(
              drawingSigner.id,
              { imageDataUrl: dataUrl },
              isEn ? 'Signature saved.' : 'تم حفظ التوقيع المرسوم بنجاح.',
            );
            setDrawingSlotId(null);
          }}
        />
      )}
    </article>
  );
};
