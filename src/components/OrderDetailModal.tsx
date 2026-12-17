import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { animateGenieMenu } from './lensEffect';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Calendar,
  CheckCircle2,
  Copy,
  Edit3,
  ExternalLink,
  Gift,
  Glasses,
  MessageCircle,
  MessageSquare,
  Package,
  Printer,
  RotateCcw,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  CustomerRecord,
  FamilyGroup,
  LensInventorySnapshot,
  ORDER_READY_STAGE,
  ORDER_STAGE_ITEMS,
  ShopSettings,
  USAGE_TYPE_LABELS,
} from '../types/optics';
import { InvSaleLink } from '../inventory/types';
import {
  buildStageWhatsAppDispatch,
  formatArabicDateTime,
  formatArabicPickupDate,
  getPickupUrgency,
  normalizeCustomerStageValue,
  resolveCustomerTrackingUrl,
} from '../utils/optics';
import { formatFamilyRelationshipLabel, hasRxTupleValues } from '../utils/family';
import {
  formatMissingLensOrderSummary,
  getDeductedLensesCount,
  hasActiveDeductedLenses,
  LensMissingOrder,
  LensOrderLedgerEntry,
} from '../utils/lensOrders';
import { deriveTrackingCode, sanitizeTrackingPin } from '../utils/trackingSync';
import { deriveCustomerReferralCode, renderReferralInviteWhatsApp } from '../utils/shopFeatures';
import { EyeLensStatusBadge } from './EyeLensStatusBadge';

interface OrderDetailModalProps {
  customer: CustomerRecord | null;
  settings: ShopSettings;
  lensInventory: LensInventorySnapshot | null;
  lensLedger?: LensOrderLedgerEntry | null;
  lensMissingOrders?: LensMissingOrder[];
  families?: FamilyGroup[];
  saleLink?: InvSaleLink;
  onClose: () => void;
  onReturnLensesToStock?: (customerId: string) => void | Promise<void>;
  onSetStage: (customerId: string, stage: number) => void;
  onMarkDelivered: (customerId: string) => void | Promise<boolean | void>;
  isDelivering?: boolean;
  onRestoreOrder?: (customerId: string) => void;
  onCancelSale?: (customerId: string) => void;
  onEditCustomer: (customer: CustomerRecord) => void;
  onOpenInvoice: (customer: CustomerRecord) => void;
  onOpenProfile?: (customer: CustomerRecord) => void;
  onToast: (msg: string) => void;
}

export const OrderDetailModal: React.FC<OrderDetailModalProps> = ({
  customer: customerProp,
  settings,
  lensInventory,
  lensLedger = null,
  lensMissingOrders = [],
  families = [],
  saleLink,
  onClose,
  onReturnLensesToStock,
  onSetStage,
  onMarkDelivered,
  isDelivering = false,
  onRestoreOrder,
  onCancelSale,
  onEditCustomer,
  onOpenInvoice,
  onOpenProfile,
  onToast,
}) => {
  const qrCanvasRef = useRef<HTMLCanvasElement>(null);
  const [confirmCancelSale, setConfirmCancelSale] = useState(false);
  const [confirmReturnLenses, setConfirmReturnLenses] = useState(false);
  const [isReturningLenses, setIsReturningLenses] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const lastCustomerRef = useRef<CustomerRecord | null>(null);
  const prevCustomerIdRef = useRef<string | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const animRef = useRef<Animation | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  const nextPropId = customerProp?.id ?? null;
  if (nextPropId && prevCustomerIdRef.current !== nextPropId && typeof document !== 'undefined') {
    const activeEl = document.activeElement;
    triggerRef.current =
      activeEl instanceof HTMLElement &&
      activeEl !== document.body &&
      activeEl !== document.documentElement
        ? activeEl
        : null;
  }
  prevCustomerIdRef.current = nextPropId;
  if (customerProp) {
    lastCustomerRef.current = customerProp;
  }
  const activeCustomer = customerProp ?? (isClosing ? lastCustomerRef.current : null);

  useEffect(() => {
    setConfirmCancelSale(false);
    setConfirmReturnLenses(false);
    setIsReturningLenses(false);
  }, [activeCustomer?.id]);

  const handleRequestClose = useCallback(() => {
    if (!customerProp || isClosing) return;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      onClose();
      return;
    }
    const dialogEl = dialogRef.current;
    if (!dialogEl) {
      onClose();
      return;
    }
    setIsClosing(true);
    animRef.current?.cancel();
    animRef.current = null;
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    const finishClose = () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      setIsClosing(false);
      onClose();
    };
    const anim = animateGenieMenu(dialogEl, triggerRef.current, 'close', {
      durationMs: 840,
      expressive: true,
      silky: true,
    });
    if (anim) {
      animRef.current = anim;
      anim.onfinish = () => {
        if (animRef.current === anim) animRef.current = null;
        finishClose();
      };
      closeTimerRef.current = window.setTimeout(finishClose, 910);
    } else {
      finishClose();
    }
  }, [customerProp, isClosing, onClose]);

  useLayoutEffect(() => {
    if (!customerProp || !dialogRef.current) return;
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setIsClosing(false);
    animRef.current?.cancel();
    const anim = animateGenieMenu(dialogRef.current, triggerRef.current, 'open', {
      durationMs: 940,
      expressive: true,
      silky: true,
    });
    animRef.current = anim;
    if (anim) {
      anim.onfinish = () => {
        if (animRef.current === anim) animRef.current = null;
      };
    }
  }, [customerProp?.id]);

  useEffect(() => {
    if (!customerProp) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleRequestClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [customerProp, handleRequestClose]);

  useEffect(() => {
    return () => {
      animRef.current?.cancel();
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const pathname = typeof window !== 'undefined' ? window.location.pathname : '/';
  const trackingUrl = activeCustomer
    ? resolveCustomerTrackingUrl({
        origin,
        pathname,
        customer: activeCustomer,
        publicBaseUrl: settings.publicBaseUrl,
        trackingPortalUrl: settings.trackingPortalUrl,
      })
    : '';
  const trackingCode = activeCustomer ? deriveTrackingCode(activeCustomer) : '';
  const trackingPin = activeCustomer ? sanitizeTrackingPin(activeCustomer.trackingPin) : '';

  useEffect(() => {
    if (!activeCustomer || !qrCanvasRef.current) return;
    void QRCode.toCanvas(qrCanvasRef.current, trackingUrl, {
      width: 170,
      margin: 2,
      color: {
        dark: '#1d2733',
        light: '#ffffff',
      },
    });
  }, [activeCustomer, trackingUrl]);

  if (!activeCustomer) return null;
  const customer = activeCustomer;

  const stage = normalizeCustomerStageValue(customer.status);
  const stageStepIdx = stage === ORDER_READY_STAGE ? 1 : 0;
  const dispatch = buildStageWhatsAppDispatch({
    customer,
    trackingUrl,
    template: settings.waTemplate,
    readyTemplate: settings.readyWaTemplate,
    shopName: settings.shopName,
  });
  const readyMessage = dispatch.message;
  const waUrl = dispatch.waUrl;
  const smsUrl = dispatch.smsUrl;

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(trackingUrl);
      onToast('تم نسخ رابط المتابعة');
    } catch {
      onToast('تعذر النسخ التلقائي، حدد الرابط وانسخه');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="order-detail-title"
      className={`lg-genie-backdrop lg-modal-backdrop ${isClosing ? 'is-closing' : ''} fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-3 sm:p-4`}
      onClick={handleRequestClose}
    >
      <div
        ref={dialogRef}
        className={`lg-genie-dialog lg-modal-dialog ${isClosing ? 'is-closing pointer-events-none' : ''} w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-3xl bg-white dark:bg-[#15232f] border border-slate-200 dark:border-slate-800 shadow-2xl`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-gradient-to-br from-[#e8cf8b] via-[#c9a24b] to-[#a8832f] text-white px-5 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Glasses className="w-7 h-7 shrink-0" />
            <div className="min-w-0">
              <h2 id="order-detail-title" className="text-lg font-extrabold truncate">
                {customer.name}
              </h2>
              <p className="text-xs opacity-90 font-mono-num" dir="ltr">
                {customer.phone || 'بدون رقم هاتف'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleRequestClose}
            aria-label="إغلاق تفاصيل الطلب"
            className="min-h-[38px] min-w-[38px] rounded-xl bg-white/20 hover:bg-white/30 text-white grid place-items-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {customer.pickupDate && (() => {
            const urgency = getPickupUrgency(customer.pickupDate, customer.delivered);
            const isAlert =
              urgency.level === 'overdue' ||
              urgency.level === 'today' ||
              urgency.level === 'soon';
            return (
              <div
                className={`rounded-2xl border px-3.5 py-2.5 text-xs flex items-center justify-between gap-2 ${
                  urgency.level === 'overdue' || urgency.level === 'today'
                    ? 'border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/35 text-rose-800 dark:text-rose-200'
                    : urgency.level === 'soon'
                    ? 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/35 text-amber-800 dark:text-amber-200'
                    : 'border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#1b3042] text-slate-700 dark:text-slate-200'
                }`}
              >
                <span className="inline-flex items-center gap-1.5 font-bold">
                  {isAlert ? (
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                  ) : (
                    <Calendar className="w-4 h-4 shrink-0 text-[#c9a24b]" />
                  )}
                  <span>
                    موعد الاستلام: {formatArabicPickupDate(customer.pickupDate)}
                  </span>
                </span>
                {urgency.label && <span className="font-bold">{urgency.label}</span>}
              </div>
            );
          })()}

          {customer.familyId && (() => {
            const linkedFamily = families.find((f) => f.id === customer.familyId);
            if (!linkedFamily && !customer.familyRole) return null;
            return (
              <div className="rounded-2xl border border-[#c9a24b]/50 bg-[#f3f9fd] dark:bg-[#1b3042] px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <Users className="w-4 h-4 text-[#c9a24b] shrink-0" />
                  <span className="font-bold text-[#8f6c1e] dark:text-[#e8cf8b] truncate">
                    {linkedFamily?.name || 'عائلة مرتبطة'}
                    {customer.familyRole
                      ? ` · ${formatFamilyRelationshipLabel(customer.familyRole)}`
                      : ''}
                  </span>
                </div>
                {onOpenProfile && (
                  <button
                    type="button"
                    onClick={() => onOpenProfile(customer)}
                    className="px-2.5 py-1 rounded-lg border border-[#c9a24b]/60 bg-white dark:bg-[#15232f] text-[#8f6c1e] dark:text-[#e8cf8b] font-bold cursor-pointer whitespace-nowrap"
                  >
                    ملف العائلة
                  </button>
                )}
              </div>
            );
          })()}

          {customer.photo && (
            <img
              src={customer.photo}
              alt={`صورة نظارة ${customer.name}`}
              referrerPolicy="no-referrer"
              className="w-full max-h-48 object-contain rounded-2xl bg-[#f3f9fd] dark:bg-[#1b3042] border border-slate-200 dark:border-slate-700"
            />
          )}

          {/* Eye Prescription Summary (Multi-glasses or Single) */}
          {Array.isArray(customer.glassesItems) && customer.glassesItems.length > 0 ? (
            <div className="space-y-3">
              {customer.glassesItems.map((item, itemIdx) => {
                const showReading =
                  item.usageType === 'distance_reading' ||
                  hasRxTupleValues(item.readingR) ||
                  hasRxTupleValues(item.readingL);
                const itemTotal = (item.framePrice || 0) + (item.lensPrice || 0);
                return (
                  <div
                    key={item.id || itemIdx}
                    className="rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden"
                  >
                    <div className="bg-[#f3f9fd] dark:bg-[#1b3042]/60 px-3 py-2 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-slate-800 dark:text-slate-100">
                        {customer.glassesItems!.length > 1
                          ? `نظارة ${itemIdx + 1}`
                          : 'النظارة والمقاسات'}
                        {item.frame || item.lens
                          ? ` · ${[item.frame, item.lens].filter(Boolean).join(' · ')}`
                          : ''}
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        {item.usageType && (
                          <span className="font-bold text-[#8f6c1e] dark:text-[#e8cf8b]">
                            {USAGE_TYPE_LABELS[item.usageType]}
                          </span>
                        )}
                        {itemTotal > 0 && (
                          <span className="font-bold tabular-nums text-slate-700 dark:text-slate-200">
                            {itemTotal} ج
                          </span>
                        )}
                      </div>
                    </div>
                    {showReading && (
                      <div className="bg-[#f3f9fd]/60 dark:bg-[#1b3042]/40 px-3 py-1 text-[11px] font-bold text-[#8f6c1e] dark:text-[#e8cf8b] border-b border-slate-200 dark:border-slate-700">
                        مقاس المسافات (Distance)
                      </div>
                    )}
                    <table className="w-full text-center text-xs font-mono-num" dir="ltr">
                      <thead className="bg-[#e3f2fb] dark:bg-[#1b3042] text-[#8f6c1e] dark:text-[#e8cf8b]">
                        <tr>
                          <th className="py-2 px-2"></th>
                          <th className="py-2 px-2">SPH</th>
                          <th className="py-2 px-2">CYL</th>
                          <th className="py-2 px-2">AXIS</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        <tr>
                          <td className="py-2 px-2 font-bold">R</td>
                          {item.r.map((val, idx) => (
                            <td key={idx} className="py-2 px-2">
                              {val}
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <td className="py-2 px-2 font-bold">L</td>
                          {item.l.map((val, idx) => (
                            <td key={idx} className="py-2 px-2">
                              {val}
                            </td>
                          ))}
                        </tr>
                      </tbody>
                    </table>
                    {showReading && (
                      <>
                        <div className="bg-sky-50 dark:bg-sky-950/30 px-3 py-1 text-[11px] font-bold text-sky-800 dark:text-sky-300 border-y border-slate-200 dark:border-slate-700">
                          مقاس القراءة (Reading)
                        </div>
                        <table className="w-full text-center text-xs font-mono-num" dir="ltr">
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            <tr>
                              <td className="py-2 px-2 font-bold text-sky-700 dark:text-sky-300">R</td>
                              {(item.readingR || ['-', '-', '-']).map((val, idx) => (
                                <td key={idx} className="py-2 px-2">
                                  {val}
                                </td>
                              ))}
                            </tr>
                            <tr>
                              <td className="py-2 px-2 font-bold text-sky-700 dark:text-sky-300">L</td>
                              {(item.readingL || ['-', '-', '-']).map((val, idx) => (
                                <td key={idx} className="py-2 px-2">
                                  {val}
                                </td>
                              ))}
                            </tr>
                          </tbody>
                        </table>
                      </>
                    )}
                    {(item.add || item.ipd) && (
                      <div
                        className="bg-[#f3f9fd]/70 dark:bg-[#1b3042]/40 px-3 py-1.5 border-t border-slate-200 dark:border-slate-700 flex items-center justify-center gap-4 text-xs font-mono-num font-bold text-[#8f6c1e] dark:text-[#e8cf8b]"
                        dir="ltr"
                      >
                        {item.add && <span>ADD: {item.add}</span>}
                        {item.ipd && <span>IPD: {item.ipd}</span>}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden">
              {customer.usageType && (
                <div className="bg-[#f3f9fd] dark:bg-[#1b3042]/60 px-3 py-1.5 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between text-xs">
                  <span className="text-slate-500 dark:text-slate-400">نوع النظارة</span>
                  <span className="font-bold text-[#8f6c1e] dark:text-[#e8cf8b]">
                    {USAGE_TYPE_LABELS[customer.usageType]}
                  </span>
                </div>
              )}
              {(customer.usageType === 'distance_reading' ||
                hasRxTupleValues(customer.readingR) ||
                hasRxTupleValues(customer.readingL)) && (
                <div className="bg-[#f3f9fd]/60 dark:bg-[#1b3042]/40 px-3 py-1 text-[11px] font-bold text-[#8f6c1e] dark:text-[#e8cf8b] border-b border-slate-200 dark:border-slate-700">
                  مقاس المسافات (Distance)
                </div>
              )}
              <table className="w-full text-center text-xs font-mono-num" dir="ltr">
                <thead className="bg-[#e3f2fb] dark:bg-[#1b3042] text-[#8f6c1e] dark:text-[#e8cf8b]">
                  <tr>
                    <th className="py-2 px-2"></th>
                    <th className="py-2 px-2">SPH</th>
                    <th className="py-2 px-2">CYL</th>
                    <th className="py-2 px-2">AXIS</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  <tr>
                    <td className="py-2 px-2 font-bold">R</td>
                    {customer.r.map((val, idx) => (
                      <td key={idx} className="py-2 px-2">
                        {val}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-2 px-2 font-bold">L</td>
                    {customer.l.map((val, idx) => (
                      <td key={idx} className="py-2 px-2">
                        {val}
                      </td>
                    ))}
                  </tr>
                  {customer.add && (
                    <tr className="bg-[#f3f9fd]/70 dark:bg-[#1b3042]/40">
                      <td className="py-1.5 px-2 font-bold text-[#8f6c1e] dark:text-[#e8cf8b]">
                        ADD
                      </td>
                      <td colSpan={3} className="py-1.5 px-2 font-bold">
                        {customer.add}
                      </td>
                    </tr>
                  )}
                  {customer.ipd && (
                    <tr className="bg-[#f3f9fd]/70 dark:bg-[#1b3042]/40">
                      <td className="py-1.5 px-2 font-bold text-[#8f6c1e] dark:text-[#e8cf8b]">
                        IPD
                      </td>
                      <td colSpan={3} className="py-1.5 px-2 font-bold">
                        {customer.ipd}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
              {(customer.usageType === 'distance_reading' ||
                hasRxTupleValues(customer.readingR) ||
                hasRxTupleValues(customer.readingL)) && (
                <>
                  <div className="bg-sky-50 dark:bg-sky-950/30 px-3 py-1 text-[11px] font-bold text-sky-800 dark:text-sky-300 border-y border-slate-200 dark:border-slate-700">
                    مقاس القراءة (Reading)
                  </div>
                  <table className="w-full text-center text-xs font-mono-num" dir="ltr">
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      <tr>
                        <td className="py-2 px-2 font-bold text-sky-700 dark:text-sky-300">R</td>
                        {(customer.readingR || ['-', '-', '-']).map((val, idx) => (
                          <td key={idx} className="py-2 px-2">
                            {val}
                          </td>
                        ))}
                      </tr>
                      <tr>
                        <td className="py-2 px-2 font-bold text-sky-700 dark:text-sky-300">L</td>
                        {(customer.readingL || ['-', '-', '-']).map((val, idx) => (
                          <td key={idx} className="py-2 px-2">
                            {val}
                          </td>
                        ))}
                      </tr>
                    </tbody>
                  </table>
                </>
              )}
            </div>
          )}

          {/* Automatic R & L Lens Inventory Check (with preferred lens sheet & multi-item / reading support) */}
          {Array.isArray(customer.glassesItems) && customer.glassesItems.length > 0 ? (
            <div className="space-y-2">
              {customer.glassesItems.map((item, idx) => {
                const showReading =
                  item.usageType === 'distance_reading' ||
                  hasRxTupleValues(item.readingR) ||
                  hasRxTupleValues(item.readingL);
                const preferred = item.lens || customer.lens;
                return (
                  <div key={item.id || idx} className="space-y-1.5">
                    {customer.glassesItems!.length > 1 && (
                      <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                        فحص عدسات نظارة {idx + 1} ({preferred || 'عدسة عامة'}):
                      </div>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <EyeLensStatusBadge
                        eye="R"
                        tuple={item.r}
                        inventory={lensInventory}
                        preferredLensName={preferred}
                        compact
                      />
                      <EyeLensStatusBadge
                        eye="L"
                        tuple={item.l}
                        inventory={lensInventory}
                        preferredLensName={preferred}
                        compact
                      />
                    </div>
                    {showReading && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <EyeLensStatusBadge
                          eye="R"
                          tuple={item.readingR || ['-', '-', '-']}
                          inventory={lensInventory}
                          preferredLensName={preferred}
                          compact
                        />
                        <EyeLensStatusBadge
                          eye="L"
                          tuple={item.readingL || ['-', '-', '-']}
                          inventory={lensInventory}
                          preferredLensName={preferred}
                          compact
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="space-y-2">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <EyeLensStatusBadge
                  eye="R"
                  tuple={customer.r}
                  inventory={lensInventory}
                  preferredLensName={customer.lens}
                  compact
                />
                <EyeLensStatusBadge
                  eye="L"
                  tuple={customer.l}
                  inventory={lensInventory}
                  preferredLensName={customer.lens}
                  compact
                />
              </div>
              {(customer.usageType === 'distance_reading' ||
                hasRxTupleValues(customer.readingR) ||
                hasRxTupleValues(customer.readingL)) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <EyeLensStatusBadge
                    eye="R"
                    tuple={customer.readingR || ['-', '-', '-']}
                    inventory={lensInventory}
                    preferredLensName={customer.lens}
                    compact
                  />
                  <EyeLensStatusBadge
                    eye="L"
                    tuple={customer.readingL || ['-', '-', '-']}
                    inventory={lensInventory}
                    preferredLensName={customer.lens}
                    compact
                  />
                </div>
              )}
            </div>
          )}

          {hasActiveDeductedLenses(lensLedger) && onReturnLensesToStock && (
            <div className="rounded-2xl border border-amber-300 dark:border-amber-700 bg-amber-50/90 dark:bg-amber-950/35 p-3 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="font-extrabold text-amber-900 dark:text-amber-200 inline-flex items-center gap-1.5">
                  <RotateCcw className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                  <span>
                    مخزون العدسات: تم خصم {getDeductedLensesCount(lensLedger)} عدسة من الاستوك
                  </span>
                </span>
              </div>
              {confirmReturnLenses ? (
                <div className="flex items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    disabled={isReturningLenses}
                    onClick={async () => {
                      if (isReturningLenses) return;
                      setIsReturningLenses(true);
                      try {
                        await onReturnLensesToStock(customer.id);
                        setConfirmReturnLenses(false);
                      } finally {
                        setIsReturningLenses(false);
                      }
                    }}
                    className="flex-1 min-h-[38px] px-3 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>
                      {isReturningLenses
                        ? 'جاري إرجاع العدسات...'
                        : 'تأكيد إرجاع العدسات للاستوك'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmReturnLenses(false)}
                    className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-xs font-semibold cursor-pointer"
                  >
                    تراجع
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmReturnLenses(true)}
                  className="min-h-[38px] px-3 rounded-xl border border-amber-300 dark:border-amber-700 bg-white dark:bg-[#15232f] text-amber-800 dark:text-amber-300 hover:border-amber-500 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>إرجاع العدسات للاستوك</span>
                </button>
              )}
            </div>
          )}

          {lensMissingOrders.length > 0 && (
            <div className="rounded-2xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/35 p-3 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-extrabold text-rose-800 dark:text-rose-200">
                  طلب عدسة ناقصة للشركة (الكمية الناقصة فقط)
                </span>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard
                      ?.writeText(
                        lensMissingOrders.map((o) => formatMissingLensOrderSummary(o)).join('\n---\n')
                      )
                      .then(() => onToast('تم نسخ طلب العدسة الناقصة فقط'))
                      .catch(() => onToast('تعذر النسخ التلقائي'));
                  }}
                  className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#15232f] border border-rose-200 dark:border-rose-800 text-[11px] font-bold text-rose-700 dark:text-rose-300 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Copy className="w-3 h-3" />
                  <span>نسخ الطلب</span>
                </button>
              </div>
              {lensMissingOrders.map((mo) => (
                <div key={mo.id} className="text-[11px] text-rose-900 dark:text-rose-100 font-semibold">
                  • العين {mo.eye === 'R' ? 'اليمين (R)' : 'الشمال (L)'} (
                  {mo.usageRole === 'reading' ? 'قراءة' : 'مسافات'}) · {mo.lensType} ·{' '}
                  <span dir="ltr" className="font-mono-num">
                    {mo.sph} / {mo.cyl} / {mo.axis}
                  </span>{' '}
                  · الكمية: {mo.qty}
                </div>
              ))}
            </div>
          )}

          {/* 2 Stages */}
          <div className="space-y-2">
            {ORDER_STAGE_ITEMS.map((item, idx) => {
              const isDone = idx < stageStepIdx;
              const isCurrent = idx === stageStepIdx;
              const ts = customer.hist?.[item.value];
              return (
                <button
                  key={item.value}
                  type="button"
                  onClick={() => onSetStage(customer.id, item.value)}
                  className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border text-right flex items-center gap-3 transition-colors cursor-pointer ${
                    isCurrent
                      ? 'border-[#c9a24b] bg-[#f3f9fd] dark:bg-[#1b3042]'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d1722]/60 hover:border-[#c9a24b]/60'
                  }`}
                >
                  <span
                    className={`w-7 h-7 rounded-full text-xs font-bold grid place-items-center shrink-0 ${
                      isDone
                        ? 'bg-emerald-600 text-white'
                        : isCurrent
                        ? 'bg-[#c9a24b] text-white'
                        : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {idx <= stageStepIdx ? '✓' : idx + 1}
                  </span>
                  <span className="flex-1 text-sm font-semibold">{item.label}</span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    {ts ? formatArabicDateTime(ts) : ''}
                  </span>
                </button>
              );
            })}
          </div>

          {stage === ORDER_READY_STAGE && !customer.delivered && (
            <div className="rounded-2xl border border-emerald-300 dark:border-emerald-700 bg-emerald-50/90 dark:bg-emerald-950/40 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-xs font-extrabold text-emerald-800 dark:text-emerald-300">
                  النظارة جاهزة للاستلام — أرسل إشعار التوجّه للفرع لهاتف العميل
                </span>
                {customer.phone && (
                  <span dir="ltr" className="font-mono-num text-[11px] font-bold text-emerald-900 dark:text-emerald-200">
                    {customer.phone}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 whitespace-pre-line">
                {readyMessage}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={waUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 min-h-[40px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>إشعار واتساب</span>
                </a>
                <a
                  href={smsUrl}
                  className="flex-1 min-h-[40px] px-3 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
                >
                  <MessageSquare className="w-4 h-4" />
                  <span>إشعار SMS</span>
                </a>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {stage > 0 && (
              <button
                type="button"
                onClick={() => onSetStage(customer.id, 0)}
                className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#192b3b] text-slate-700 dark:text-slate-200 hover:border-[#c9a24b] text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ArrowRight className="w-4 h-4" />
                <span>المرحلة السابقة</span>
              </button>
            )}
            {stage < ORDER_READY_STAGE && (
              <button
                type="button"
                onClick={() => onSetStage(customer.id, ORDER_READY_STAGE)}
                className="min-h-[44px] px-4 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>المرحلة التالية</span>
              </button>
            )}
            {!customer.delivered ? (
              <button
                type="button"
                disabled={isDelivering}
                onClick={async () => {
                  const res = await onMarkDelivered(customer.id);
                  if (res !== false) {
                    onClose();
                  }
                }}
                className="min-h-[44px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 disabled:cursor-not-allowed text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{isDelivering ? 'جاري خصم المخزون...' : 'استلام النظارة'}</span>
              </button>
            ) : (
              onRestoreOrder && (
                <button
                  type="button"
                  onClick={() => {
                    onRestoreOrder(customer.id);
                    onClose();
                  }}
                  className="min-h-[44px] px-4 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>استرجاع للطلبات النشطة</span>
                </button>
              )
            )}
            <button
              type="button"
              onClick={() => onEditCustomer(customer)}
              className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Edit3 className="w-4 h-4" />
              <span>تعديل بيانات العميل</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenInvoice(customer);
              }}
              className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#1b3042] text-[#8f6c1e] dark:text-[#e8cf8b] text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>فاتورة وصورة كاشير</span>
            </button>
          </div>

          {saleLink && saleLink.lines.length > 0 && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#1b3042]/70 p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-extrabold text-[#8f6c1e] dark:text-[#e8cf8b] inline-flex items-center gap-1.5">
                  <Package className="w-4 h-4" />
                  <span>ربط المخزون</span>
                </span>
                <span
                  className={`font-bold ${
                    saleLink.state === 'deducted'
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : saleLink.state === 'cancelled'
                      ? 'text-slate-500'
                      : saleLink.state === 'shortfall'
                      ? 'text-rose-700 dark:text-rose-400'
                      : 'text-amber-700 dark:text-amber-300'
                  }`}
                >
                  {saleLink.state === 'deducted'
                    ? 'تم خصم الكمية عند التسليم'
                    : saleLink.state === 'cancelled'
                    ? 'تم إلغاء البيع واسترجاع المخزون'
                    : saleLink.state === 'shortfall'
                    ? 'نقص رصيد في المخزون'
                    : 'معلق (يُخصم عند التسليم)'}
                </span>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-300">
                {saleLink.lines.map((l) => `${l.modelName} · ${l.colorName} ×${l.qty}`).join(' · ')}
              </p>
              {saleLink.branchName && (
                <p className="text-[11px] font-bold text-[#8f6c1e] dark:text-[#e8cf8b]">
                  الفرع: {saleLink.branchName}
                </p>
              )}
              {saleLink.shortfallNote && (
                <p className="text-[11px] text-rose-700 dark:text-rose-400 font-semibold">
                  {saleLink.shortfallNote}
                </p>
              )}
              {onCancelSale && saleLink.state !== 'cancelled' && (
                <div>
                  {confirmCancelSale ? (
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          onCancelSale(customer.id);
                          setConfirmCancelSale(false);
                        }}
                        className="flex-1 min-h-[36px] px-3 rounded-xl bg-rose-600 text-white text-xs font-bold cursor-pointer"
                      >
                        تأكيد إلغاء البيع واسترجاع المخزون
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmCancelSale(false)}
                        className="min-h-[36px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                      >
                        تراجع
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmCancelSale(true)}
                      className="min-h-[36px] px-3 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>إلغاء فاتورة البيع واسترجاع المخزون</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Bring a Friend Referral Card */}
          {settings.referralEnabled !== false && (() => {
            const refCode = deriveCustomerReferralCode(customer);
            const invite = renderReferralInviteWhatsApp({
              name: customer.name,
              phone: customer.phone,
              code: refCode,
              settings,
            });
            return (
              <div className="rounded-2xl border border-[#c9a24b]/50 bg-[#fbf6ea] dark:bg-[#1a2936] p-3.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-[#8f6c1e] dark:text-[#e8cf8b] inline-flex items-center gap-1.5">
                    <Gift className="w-4 h-4" />
                    <span>كود "هات صاحبك" للعميل</span>
                  </span>
                  <span dir="ltr" className="font-mono-num text-xs font-extrabold px-2.5 py-0.5 rounded-lg bg-white dark:bg-[#0d1722] border border-[#c9a24b]/40">
                    {refCode}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(refCode).catch(() => {});
                      onToast(`تم نسخ كود الإحالة: ${refCode}`);
                    }}
                    className="min-h-[36px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5 text-[#c9a24b]" />
                    <span>نسخ الكود</span>
                  </button>
                  {invite.waUrl && (
                    <a
                      href={invite.waUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 min-h-[36px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>إرسال كود الإحالة على واتساب</span>
                    </a>
                  )}
                </div>
              </div>
            );
          })()}

          {/* QR & WhatsApp Link Section */}
          <div className="rounded-2xl bg-[#f3f9fd] dark:bg-[#1b3042]/70 border border-slate-200 dark:border-slate-700 p-4 text-center space-y-3">
            <h3 className="text-sm font-bold text-[#8f6c1e] dark:text-[#e8cf8b]">
              QR ورابط متابعة العميل
            </h3>
            <div className="inline-block bg-white p-2.5 rounded-xl border border-slate-200">
              <canvas ref={qrCanvasRef} />
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(trackingCode).catch(() => {});
                  onToast('تم نسخ رمز الطلب');
                }}
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] px-3 py-2 flex items-center justify-between gap-2 cursor-pointer hover:border-[#c9a24b]"
              >
                <span className="text-slate-500 dark:text-slate-400">رمز الطلب</span>
                <span dir="ltr" className="font-mono-num font-bold text-slate-900 dark:text-white">
                  {trackingCode}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!trackingPin) {
                    onToast('اضغط مزامنة الطلبات من الإعدادات لتوليد رمز PIN');
                    return;
                  }
                  void navigator.clipboard?.writeText(trackingPin).catch(() => {});
                  onToast('تم نسخ رمز الدخول المبدئي (PIN)');
                }}
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] px-3 py-2 flex items-center justify-between gap-2 cursor-pointer hover:border-[#c9a24b]"
              >
                <span className="text-slate-500 dark:text-slate-400">رمز الدخول (PIN)</span>
                <span dir="ltr" className="font-mono-num font-bold text-[#8f6c1e] dark:text-[#e8cf8b]">
                  {trackingPin || '—'}
                </span>
              </button>
            </div>
            <input
              readOnly
              dir="ltr"
              aria-label="رابط متابعة العميل"
              value={trackingUrl}
              onFocus={(e) => e.currentTarget.select()}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-xs font-mono-num"
            />
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopyLink()}
                className="flex-1 min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Copy className="w-4 h-4" />
                <span>نسخ الرابط</span>
              </button>
              <a
                href={trackingUrl || `#track-${customer.tok}`}
                target={trackingUrl.startsWith('http') ? '_blank' : undefined}
                rel={trackingUrl.startsWith('http') ? 'noopener noreferrer' : undefined}
                className="min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-xs font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <ExternalLink className="w-4 h-4" />
                <span>معاينة</span>
              </a>
              <a
                href={waUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 min-h-[44px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <MessageCircle className="w-4 h-4" />
                <span>إرسال واتساب</span>
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
