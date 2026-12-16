import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Eye,
  Glasses,
  Printer,
  QrCode,
  Wrench,
  X,
} from 'lucide-react';
import { BarcodeScannerModal } from '../inventory/components/BarcodeScannerModal';
import { CustomerRecord, RepairRecord, UiLanguage } from '../types/optics';
import { calculateRemaining } from '../utils/optics';
import { decodeReceiptQrPayload } from '../utils/shopFeatures';
import { deriveTrackingCode } from '../utils/trackingSync';

interface QuickQrDeliverModalProps {
  isOpen: boolean;
  lang: UiLanguage;
  customers: CustomerRecord[];
  repairs: RepairRecord[];
  onClose: () => void;
  onDeliverCustomer: (customerId: string) => Promise<boolean>;
  onDeliverRepair: (repairId: string) => void;
  onOpenCustomerOrder: (customer: CustomerRecord) => void;
  onOpenCustomerInvoice: (customer: CustomerRecord) => void;
  onOpenRepairInvoice: (repair: RepairRecord) => void;
  onToast: (msg: string) => void;
}

export const QuickQrDeliverModal: React.FC<QuickQrDeliverModalProps> = ({
  isOpen,
  lang,
  customers,
  repairs,
  onClose,
  onDeliverCustomer,
  onDeliverRepair,
  onOpenCustomerOrder,
  onOpenCustomerInvoice,
  onOpenRepairInvoice,
  onToast,
}) => {
  const isEn = lang === 'en';
  const [rawInput, setRawInput] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [busyDeliver, setBusyDeliver] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setBusyDeliver(false);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !scannerOpen) {
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isOpen, scannerOpen, onClose]);

  const decoded = useMemo(
    () =>
      decodeReceiptQrPayload({
        rawPayload: rawInput,
        customers,
        repairs,
      }),
    [rawInput, customers, repairs]
  );

  if (!isOpen) return null;

  const handleConfirmDeliverCustomer = async (customer: CustomerRecord) => {
    setBusyDeliver(true);
    try {
      const ok = await onDeliverCustomer(customer.id);
      if (ok) {
        onClose();
      }
    } finally {
      setBusyDeliver(false);
    }
  };

  const handleConfirmDeliverRepair = (repair: RepairRecord) => {
    onDeliverRepair(repair.id);
    onClose();
  };

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="quick-qr-deliver-title"
        className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-3 sm:p-5"
        onClick={onClose}
      >
        <div
          dir={isEn ? 'ltr' : 'rtl'}
          className="w-full max-w-lg rounded-3xl bg-white dark:bg-[#15232f] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="bg-gradient-to-br from-[#e8cf8b] via-[#c9a24b] to-[#a8832f] text-white px-5 py-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <QrCode className="w-6 h-6 shrink-0" />
              <div className="min-w-0">
                <h2 id="quick-qr-deliver-title" className="text-base font-extrabold truncate">
                  {isEn ? 'One-Tap QR Receipt Delivery' : 'تسليم طلب بضغطة (مسح QR الإيصال)'}
                </h2>
                <p className="text-[11px] opacity-90 truncate">
                  {isEn
                    ? 'Scan receipt QR or paste order code to deliver & settle remaining balance'
                    : 'امسح QR الوصل أو الصق رابط/كود الطلب لتسليمه وتحصيل المتبقي فوراً'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={isEn ? 'Close QR deliver modal' : 'إغلاق نافذة تسليم QR'}
              className="min-h-[36px] min-w-[36px] rounded-xl bg-white/20 hover:bg-white/30 text-white grid place-items-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-5 space-y-4">
            {/* Scan + Input */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setScannerOpen(true)}
                  className="flex-1 min-h-[46px] px-4 rounded-2xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] hover:from-[#e3c26e] hover:to-[#977427] text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-sm cursor-pointer"
                >
                  <Camera className="w-5 h-5" />
                  <span>{isEn ? 'Scan Receipt QR with Camera' : 'مسح QR الإيصال بالكاميرا'}</span>
                </button>
              </div>

              <div>
                <label
                  htmlFor="quick-qr-input"
                  className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1"
                >
                  {isEn
                    ? 'Or paste tracking URL / order code (MDO-... / #track-...)'
                    : 'أو الصق رابط المتابعة / كود الطلب يدوياً أو بقارئ الباركود:'}
                </label>
                <input
                  id="quick-qr-input"
                  dir="ltr"
                  value={rawInput}
                  onChange={(e) => setRawInput(e.target.value)}
                  placeholder="https://.../#track-...  or  MDO-XXXX"
                  className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#0d1722] text-sm font-mono-num focus:outline-none focus:border-[#c9a24b]"
                />
              </div>
            </div>

            {/* Decoded Match Card */}
            {rawInput.trim() && decoded.kind === 'none' && (
              <div className="rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-3.5 flex items-center gap-2.5 text-xs text-amber-900 dark:text-amber-200">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>
                  {isEn
                    ? `No customer or repair order found matching "${decoded.extractedCode || rawInput}".`
                    : `لم يتم العثور على طلب عميل أو تصليح مطابق للكود "${decoded.extractedCode || rawInput}".`}
                </span>
              </div>
            )}

            {decoded.kind === 'customer' && (() => {
              const cust = decoded.customer;
              const rest = calculateRemaining(cust.total, cust.paid);
              const code = deriveTrackingCode(cust);
              return (
                <div className="rounded-2xl border-2 border-[#c9a24b] bg-[#fbf6ea] dark:bg-[#1a2936] p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-2">
                        <Glasses className="w-4 h-4 text-[#c9a24b]" />
                        <h3 className="text-base font-extrabold text-slate-900 dark:text-white truncate">
                          {cust.name}
                        </h3>
                      </div>
                      <p className="text-xs font-mono-num text-slate-500 dark:text-slate-300">
                        {code} · {cust.phone || '—'}
                      </p>
                      <p className="text-xs text-slate-600 dark:text-slate-300">
                        {[cust.frame, cust.lens].filter(Boolean).join(' · ') || '—'}
                      </p>
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded-xl text-xs font-extrabold ${
                        cust.delivered
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                      }`}
                    >
                      {cust.delivered
                        ? isEn
                          ? 'Already Delivered'
                          : 'مُسلّم مسبقاً'
                        : isEn
                        ? 'Pending Delivery'
                        : 'جاهز للتسليم'}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-xl bg-white dark:bg-[#0d1722] p-2 border border-slate-200 dark:border-slate-700">
                      <span className="text-[11px] text-slate-500 block">
                        {isEn ? 'Total' : 'الإجمالي'}
                      </span>
                      <span className="text-sm font-extrabold tabular-nums">{cust.total}</span>
                    </div>
                    <div className="rounded-xl bg-white dark:bg-[#0d1722] p-2 border border-slate-200 dark:border-slate-700">
                      <span className="text-[11px] text-slate-500 block">
                        {isEn ? 'Paid' : 'المدفوع'}
                      </span>
                      <span className="text-sm font-extrabold tabular-nums text-emerald-600 dark:text-emerald-400">
                        {cust.paid}
                      </span>
                    </div>
                    <div className="rounded-xl bg-white dark:bg-[#0d1722] p-2 border border-slate-200 dark:border-slate-700">
                      <span className="text-[11px] text-slate-500 block">
                        {isEn ? 'Remaining Due' : 'المتبقي للتحصيل'}
                      </span>
                      <span
                        className={`text-sm font-extrabold tabular-nums ${
                          rest > 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {rest > 0 ? `${rest}` : isEn ? 'Paid' : 'خالص'}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {!cust.delivered && (
                      <button
                        type="button"
                        disabled={busyDeliver}
                        onClick={() => void handleConfirmDeliverCustomer(cust)}
                        className="flex-1 min-h-[44px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>
                          {busyDeliver
                            ? isEn
                              ? 'Delivering...'
                              : 'جاري التسليم...'
                            : rest > 0
                            ? isEn
                              ? `Deliver & Collect ${rest} EGP`
                              : `تم التسليم وتحصيل ${rest} ج.م`
                            : isEn
                            ? 'Mark Delivered'
                            : 'تأكيد التسليم الآن'}
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenCustomerOrder(cust);
                      }}
                      className="min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Eye className="w-4 h-4 text-[#c9a24b]" />
                      <span>{isEn ? 'Details' : 'التفاصيل'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenCustomerInvoice(cust);
                      }}
                      className="min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Printer className="w-4 h-4 text-[#c9a24b]" />
                      <span>{isEn ? 'Invoice' : 'إيصال'}</span>
                    </button>
                  </div>
                </div>
              );
            })()}

            {decoded.kind === 'repair' && (() => {
              const rep = decoded.repair;
              const rest = calculateRemaining(rep.cost, rep.paid);
              return (
                <div className="rounded-2xl border-2 border-sky-500/70 bg-sky-50/60 dark:bg-[#1a2936] p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-2">
                        <Wrench className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                        <h3 className="text-base font-extrabold text-slate-900 dark:text-white truncate">
                          {rep.name}
                        </h3>
                      </div>
                      <p className="text-xs font-mono-num text-slate-500 dark:text-slate-300">
                        {rep.phone || '—'} · {rep.weldingType || rep.glassesType || '—'}
                      </p>
                    </div>
                    <span className="px-2.5 py-1 rounded-xl text-xs font-extrabold bg-white dark:bg-[#0d1722] border border-sky-200 dark:border-sky-800">
                      {rep.delivered
                        ? isEn
                          ? 'Delivered'
                          : 'مُسلّم'
                        : isEn
                        ? 'Active Repair'
                        : 'تصليح نشط'}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-xl bg-white dark:bg-[#0d1722] p-2 border border-slate-200 dark:border-slate-700">
                      <span className="text-[11px] text-slate-500 block">
                        {isEn ? 'Cost' : 'التكلفة'}
                      </span>
                      <span className="text-sm font-extrabold tabular-nums">{rep.cost}</span>
                    </div>
                    <div className="rounded-xl bg-white dark:bg-[#0d1722] p-2 border border-slate-200 dark:border-slate-700">
                      <span className="text-[11px] text-slate-500 block">
                        {isEn ? 'Paid' : 'المدفوع'}
                      </span>
                      <span className="text-sm font-extrabold tabular-nums text-emerald-600 dark:text-emerald-400">
                        {rep.paid}
                      </span>
                    </div>
                    <div className="rounded-xl bg-white dark:bg-[#0d1722] p-2 border border-slate-200 dark:border-slate-700">
                      <span className="text-[11px] text-slate-500 block">
                        {isEn ? 'Due' : 'المتبقي'}
                      </span>
                      <span className="text-sm font-extrabold tabular-nums text-rose-600 dark:text-rose-400">
                        {rest > 0 ? `${rest}` : isEn ? 'Paid' : 'خالص'}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {!rep.delivered && (
                      <button
                        type="button"
                        onClick={() => handleConfirmDeliverRepair(rep)}
                        className="flex-1 min-h-[44px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>
                          {rest > 0
                            ? isEn
                              ? `Deliver Repair & Collect ${rest} EGP`
                              : `تسليم التصليح وتحصيل ${rest} ج.م`
                            : isEn
                            ? 'Mark Repair Delivered'
                            : 'تأكيد تسليم التصليح'}
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenRepairInvoice(rep);
                      }}
                      className="min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Printer className="w-4 h-4 text-[#c9a24b]" />
                      <span>{isEn ? 'Receipt' : 'إيصال'}</span>
                    </button>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      </div>

      <BarcodeScannerModal
        isOpen={scannerOpen}
        lang={lang}
        onDetected={(code) => {
          setScannerOpen(false);
          setRawInput(code);
          const check = decodeReceiptQrPayload({ rawPayload: code, customers, repairs });
          if (check.kind === 'none') {
            onToast(
              isEn
                ? `Scanned code "${code}" didn't match an order`
                : `لم يطابق الكود "${code}" أي طلب مسجل`
            );
          }
        }}
        onClose={() => setScannerOpen(false)}
      />
    </>
  );
};
