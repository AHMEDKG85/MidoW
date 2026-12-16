import React, { useEffect, useState } from 'react';
import {
  Copy,
  Download,
  Loader2,
  MessageCircle,
  Share2,
  Sparkles,
  X,
} from 'lucide-react';
import { UiLanguage } from '../types/optics';
import {
  buildCustomerProductWhatsAppUrl,
  buildDirectWhatsAppCaptionUrl,
  generateProductShareCardAsset,
  ProductShareCardAsset,
  ProductShareCardInput,
} from '../utils/productShareCard';
import { copyReceiptImageToClipboard, triggerImageDownload } from '../utils/receiptImage';

interface ProductShareCardModalProps {
  input: ProductShareCardInput | null;
  lang: UiLanguage;
  onClose: () => void;
  onToast: (msg: string) => void;
}

const PROMO_PRESETS_AR = ['', 'وصل حديثاً', 'عرض خاص', 'الأكثر مبيعاً', 'كمية محدودة'];
const PROMO_PRESETS_EN = ['', 'New Arrival', 'Special Offer', 'Best Seller', 'Limited Stock'];

export const ProductShareCardModal: React.FC<ProductShareCardModalProps> = ({
  input,
  lang,
  onClose,
  onToast,
}) => {
  const isEn = (input?.lang || lang) === 'en';
  const [promoBadge, setPromoBadge] = useState(input?.promoBadge || '');
  const [customerPhone, setCustomerPhone] = useState('');
  const [referralCode, setReferralCode] = useState(input?.referralCode || '');
  const [asset, setAsset] = useState<ProductShareCardAsset | null>(null);
  const [caption, setCaption] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!input) {
      setAsset(null);
      return;
    }
    setPromoBadge(input.promoBadge || (isEn ? 'Special Offer' : 'عرض خاص'));
    setReferralCode(input.referralCode || '');
    setCustomerPhone('');
  }, [input?.title, input?.price, input?.skuOrBarcode]);

  useEffect(() => {
    if (!input) return;
    let cancelled = false;
    setLoading(true);
    void generateProductShareCardAsset({
      ...input,
      promoBadge: promoBadge.trim() || undefined,
      referralCode: referralCode.trim() || undefined,
      lang: input.lang || lang,
    })
      .then((res) => {
        if (cancelled) return;
        setAsset(res);
        setCaption(res.caption);
      })
      .catch(() => {
        if (!cancelled) {
          onToast(isEn ? 'Could not generate product card' : 'تعذر إنشاء كارت المنتج');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [input, promoBadge, referralCode, lang]);

  useEffect(() => {
    if (!input) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [input, onClose]);

  if (!input) return null;

  const waUrl = customerPhone.trim()
    ? buildCustomerProductWhatsAppUrl(customerPhone.trim(), caption) ||
      buildDirectWhatsAppCaptionUrl(caption, { shopName: input.shopName })
    : buildDirectWhatsAppCaptionUrl(caption, { shopName: input.shopName });

  const handleNativeShare = async () => {
    if (!asset) return;
    if (
      typeof navigator !== 'undefined' &&
      typeof navigator.share === 'function' &&
      (!navigator.canShare || navigator.canShare({ files: [asset.file] }))
    ) {
      try {
        await navigator.share({
          files: [asset.file],
          title: input.title,
          text: caption,
        });
        onToast(isEn ? 'Shared product card!' : 'تمت مشاركة كارت المنتج بنجاح');
        return;
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
      }
    }
    triggerImageDownload(asset.file, asset.filename);
    await copyReceiptImageToClipboard(asset.blob);
    onToast(
      isEn
        ? 'Card downloaded & copied — paste directly in WhatsApp'
        : 'تم تنزيل الكارت ونسخه للحافظة — الصقه مباشرة في محادثة واتساب'
    );
  };

  const presets = isEn ? PROMO_PRESETS_EN : PROMO_PRESETS_AR;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="product-share-card-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        dir={isEn ? 'ltr' : 'rtl'}
        className="w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-3xl bg-white dark:bg-[#15232f] border border-slate-200 dark:border-slate-800 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-gradient-to-br from-[#e8cf8b] via-[#c9a24b] to-[#a8832f] text-white px-5 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Sparkles className="w-5 h-5 shrink-0" />
            <div className="min-w-0">
              <h2 id="product-share-card-title" className="text-base font-extrabold truncate">
                {isEn ? 'WhatsApp Product Share Card' : 'كارت منتج احترافي للمشاركة على واتساب'}
              </h2>
              <p className="text-[11px] opacity-90 truncate">{input.title}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isEn ? 'Close' : 'إغلاق'}
            className="min-h-[36px] min-w-[36px] rounded-xl bg-white/20 hover:bg-white/30 text-white grid place-items-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-5 items-start">
          {/* Card Preview */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-[#0d1722] p-3 flex items-center justify-center min-h-[300px]">
            {loading && !asset ? (
              <div className="text-slate-300 text-xs flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-[#c9a24b]" />
                <span>{isEn ? 'Rendering card...' : 'جاري تجهيز الكارت...'}</span>
              </div>
            ) : asset ? (
              <img
                src={asset.dataUrl}
                alt={input.title}
                className="w-full max-h-[420px] object-contain rounded-xl shadow-lg"
              />
            ) : null}
          </div>

          {/* Options & Share Actions */}
          <div className="space-y-3.5">
            <div>
              <span className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1.5">
                {isEn ? 'Promo Badge' : 'شارة العرض على الكارت'}
              </span>
              <div className="flex flex-wrap gap-1.5 mb-2">
                {presets.map((p) => (
                  <button
                    key={p || 'none'}
                    type="button"
                    onClick={() => setPromoBadge(p)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer ${
                      promoBadge === p
                        ? 'border-[#c9a24b] bg-[#fbf6ea] dark:bg-[#1f2c39] text-[#8f6c1e] dark:text-[#e8cf8b]'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {p || (isEn ? 'None' : 'بدون')}
                  </button>
                ))}
              </div>
              <input
                value={promoBadge}
                onChange={(e) => setPromoBadge(e.target.value)}
                placeholder={isEn ? 'Custom badge text...' : 'أو اكتب نص الشارة يدوياً...'}
                className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#0d1722] text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                  {isEn ? 'Client WhatsApp (optional)' : 'رقم عميل (اختياري)'}
                </label>
                <input
                  dir="ltr"
                  type="tel"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="010..."
                  className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#0d1722] text-xs font-mono-num"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                  {isEn ? 'Friend Code (optional)' : 'كود إحالة (اختياري)'}
                </label>
                <input
                  dir="ltr"
                  value={referralCode}
                  onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
                  placeholder="FR-XXXXX"
                  className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#0d1722] text-xs font-mono-num"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                {isEn ? 'WhatsApp Caption' : 'النص المصاحب في واتساب'}
              </label>
              <textarea
                rows={4}
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#0d1722] p-2.5 text-xs leading-relaxed focus:outline-none focus:border-[#c9a24b]"
              />
            </div>

            <div className="space-y-2 pt-1">
              <button
                type="button"
                disabled={!asset}
                onClick={() => void handleNativeShare()}
                className="w-full min-h-[44px] px-4 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                <Share2 className="w-4 h-4" />
                <span>{isEn ? 'Share Card Image + Caption' : 'مشاركة صورة الكارت + النص'}</span>
              </button>

              <div className="grid grid-cols-2 gap-2">
                <a
                  href={waUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => {
                    if (asset) void copyReceiptImageToClipboard(asset.blob);
                  }}
                  className="min-h-[42px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>{isEn ? 'Open WhatsApp' : 'فتح واتساب'}</span>
                </a>

                <button
                  type="button"
                  disabled={!asset}
                  onClick={() => {
                    if (!asset) return;
                    triggerImageDownload(asset.file, asset.filename);
                    onToast(isEn ? 'PNG Card Downloaded' : 'تم تنزيل صورة الكارت');
                  }}
                  className="min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#192b3b] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-4 h-4 text-[#c9a24b]" />
                  <span>{isEn ? 'Download PNG' : 'تنزيل PNG'}</span>
                </button>
              </div>

              <button
                type="button"
                disabled={!asset}
                onClick={async () => {
                  if (!asset) return;
                  const copied = await copyReceiptImageToClipboard(asset.blob);
                  if (copied) {
                    onToast(isEn ? 'Image copied to clipboard!' : 'تم نسخ صورة الكارت للحافظة');
                  } else {
                    void navigator.clipboard?.writeText(caption).catch(() => {});
                    onToast(isEn ? 'Caption copied to clipboard' : 'تم نسخ نص المنتج للحافظة');
                  }
                }}
                className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5 text-[#c9a24b]" />
                <span>{isEn ? 'Copy Card Image to Clipboard' : 'نسخ صورة الكارت للحافظة'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
