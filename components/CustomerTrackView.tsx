import React, { useEffect, useState } from 'react';
import { doc, getDocFromServer, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  Glasses,
  Star,
  Wrench,
} from 'lucide-react';
import { db } from '../lib/firebase';
import {
  CustomerRecord,
  EyeTuple,
  InvoiceGlassesItem,
  ORDER_STAGES,
  OrderFeedbackInput,
  OrderFeedbackRecord,
  REPAIR_STAGES,
  RepairRecord,
  USAGE_TYPE_LABELS,
  UsageType,
} from '../types/optics';
import {
  calculateRemaining,
  formatArabicDateTime,
  formatArabicPickupDate,
  normalizeGlassesItems,
  normalizeOrderFeedbackRecord,
  normalizeUsageType,
  sanitizeFeedbackRating,
  sanitizeId,
  sanitizeOptionalEyeTuple,
  sanitizePickupDate,
} from '../utils/optics';
import { extractPublicTrackToken } from '../utils/adminAuth';
import { hasRxTupleValues } from '../utils/family';

interface TrackDisplayData {
  mode: 'customer' | 'repair';
  shopName: string;
  name: string;
  frame: string;
  lens: string;
  glassesType: string;
  weldingType: string;
  representativeName: string;
  total: number | null;
  paid: number | null;
  photo: string;
  r: EyeTuple;
  l: EyeTuple;
  readingR: EyeTuple | null;
  readingL: EyeTuple | null;
  glassesItems: InvoiceGlassesItem[];
  add: string;
  ipd: string;
  usageType: UsageType;
  status: number;
  hist: Array<number | null>;
  pickupDate: string;
  delivered: boolean;
}

interface CustomerTrackViewProps {
  token: string;
  mode?: 'customer' | 'repair';
  localCustomers?: CustomerRecord[];
  localRepairs?: RepairRecord[];
  localFeedback?: OrderFeedbackRecord | null;
  allowAdminBack?: boolean;
  onSubmitFeedback?: (
    tok: string,
    input: OrderFeedbackInput,
    meta?: { ownerId?: string; customerId?: string; customerName?: string }
  ) => Promise<OrderFeedbackRecord | null>;
  onBack?: () => void;
  onRetryLookup?: () => void;
}

const ADJUSTMENT_QUICK_CHIPS = [
  'ضبط استقامة الشمبر',
  'تعديل الأذرع',
  'مخدات الأنف',
  'مراجعة العدسات',
  'ملاحظة على الخدمة',
];

export const CustomerTrackView: React.FC<CustomerTrackViewProps> = ({
  token,
  mode = 'customer',
  localCustomers = [],
  localRepairs = [],
  localFeedback = null,
  allowAdminBack = false,
  onSubmitFeedback,
  onBack,
  onRetryLookup,
}) => {
  const [data, setData] = useState<TrackDisplayData | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [trackMeta, setTrackMeta] = useState<{
    ownerId?: string;
    customerId?: string;
    customerName?: string;
  }>({});
  const [remoteFeedback, setRemoteFeedback] = useState<OrderFeedbackRecord | null>(null);
  const [glassesRating, setGlassesRating] = useState<number>(5);
  const [serviceRating, setServiceRating] = useState<number>(5);
  const [needsAdjustment, setNeedsAdjustment] = useState<boolean>(false);
  const [adjustmentDetails, setAdjustmentDetails] = useState<string>('');
  const [feedbackComment, setFeedbackComment] = useState<string>('');
  const [feedbackSubmitting, setFeedbackSubmitting] = useState<boolean>(false);
  const [feedbackFormError, setFeedbackFormError] = useState<string | null>(null);
  const [feedbackJustSubmitted, setFeedbackJustSubmitted] = useState<boolean>(false);

  useEffect(() => {
    let active = true;
    const cleanTok = extractPublicTrackToken(token);
    if (!cleanTok) {
      setData(null);
      setLoading(false);
      setErrorMsg('رابط المتابعة غير صالح');
      return;
    }

    const isRepair = mode === 'repair';
    const localCustomer = !isRepair
      ? localCustomers.find((c) => c.tok === cleanTok)
      : undefined;
    const localRepair = isRepair
      ? localRepairs.find((r) => r.tok === cleanTok)
      : undefined;

    if (localCustomer) {
      setTrackMeta({
        ownerId: localCustomer.ownerId,
        customerId: localCustomer.id,
        customerName: localCustomer.name,
      });
      setData({
        mode: 'customer',
        shopName: 'Mido Optics',
        name: localCustomer.name,
        frame: localCustomer.frame,
        lens: localCustomer.lens,
        glassesType: '',
        weldingType: '',
        representativeName: '',
        total: localCustomer.total,
        paid: localCustomer.paid,
        photo: localCustomer.photo,
        r: localCustomer.r,
        l: localCustomer.l,
        readingR: localCustomer.readingR ?? null,
        readingL: localCustomer.readingL ?? null,
        glassesItems: Array.isArray(localCustomer.glassesItems)
          ? localCustomer.glassesItems
          : [],
        add: localCustomer.add || '',
        ipd: localCustomer.ipd || '',
        usageType: localCustomer.usageType || '',
        status: localCustomer.status,
        hist: localCustomer.hist,
        pickupDate: localCustomer.pickupDate || '',
        delivered: Boolean(localCustomer.delivered),
      });
      setLoading(false);
    } else if (localRepair) {
      setData({
        mode: 'repair',
        shopName: 'Mido Optics',
        name: localRepair.name,
        frame: '',
        lens: '',
        glassesType: localRepair.glassesType,
        weldingType: localRepair.weldingType,
        representativeName: localRepair.representativeName,
        total: localRepair.cost,
        paid: localRepair.paid,
        photo: '',
        r: ['-', '-', '-'],
        l: ['-', '-', '-'],
        readingR: null,
        readingL: null,
        glassesItems: [],
        add: '',
        ipd: '',
        usageType: '',
        status: localRepair.status,
        hist: localRepair.hist,
        pickupDate: localRepair.pickupDate || '',
        delivered: Boolean(localRepair.delivered),
      });
      setLoading(false);
    } else {
      setLoading(true);
      setErrorMsg(null);
    }

    const trackRef = doc(db, isRepair ? 'repairTrack' : 'track', cleanTok);

    const applySnapshotData = (d: Record<string, unknown>) => {
      if (!active) return;
      setErrorMsg(null);
      setLoading(false);
      if (isRepair) {
        setData({
          mode: 'repair',
          shopName: String(d.shopName || 'Mido Optics'),
          name: String(d.n || ''),
          frame: '',
          lens: '',
          glassesType: String(d.glassesType || ''),
          weldingType: String(d.weldingType || ''),
          representativeName: String(d.representativeName || ''),
          total:
            typeof d.cost === 'number' && Number.isFinite(d.cost)
              ? d.cost
              : localRepair?.cost ?? null,
          paid:
            typeof d.paid === 'number' && Number.isFinite(d.paid)
              ? d.paid
              : localRepair?.paid ?? null,
          photo: '',
          r: ['-', '-', '-'],
          l: ['-', '-', '-'],
          readingR: null,
          readingL: null,
          glassesItems: [],
          add: '',
          ipd: '',
          usageType: '',
          status: Number(d.s || 0),
          hist: Array.isArray(d.h) ? (d.h as Array<number | null>) : [],
          pickupDate: sanitizePickupDate(d.pickupDate ?? localRepair?.pickupDate ?? ''),
          delivered:
            typeof d.delivered === 'boolean'
              ? d.delivered
              : Boolean(localRepair?.delivered),
        });
      } else {
        setTrackMeta({
          ownerId: typeof d.ownerId === 'string' ? d.ownerId : localCustomer?.ownerId,
          customerId: typeof d.customerId === 'string' ? d.customerId : localCustomer?.id,
          customerName: String(d.n || localCustomer?.name || ''),
        });
        const rawUsage = normalizeUsageType(d.usageType);
        const parsedGlasses = normalizeGlassesItems(d.glassesItems);
        setData({
          mode: 'customer',
          shopName: String(d.shopName || 'Mido Optics'),
          name: String(d.n || ''),
          frame: String(d.frame || ''),
          lens: String(d.lens || ''),
          glassesType: '',
          weldingType: '',
          representativeName: '',
          total:
            typeof d.total === 'number' && Number.isFinite(d.total)
              ? d.total
              : localCustomer?.total ?? null,
          paid:
            typeof d.paid === 'number' && Number.isFinite(d.paid)
              ? d.paid
              : localCustomer?.paid ?? null,
          photo: String(d.ph || ''),
          r: Array.isArray(d.r)
            ? ([d.r[0] || '-', d.r[1] || '-', d.r[2] || '-'] as EyeTuple)
            : ['-', '-', '-'],
          l: Array.isArray(d.l)
            ? ([d.l[0] || '-', d.l[1] || '-', d.l[2] || '-'] as EyeTuple)
            : ['-', '-', '-'],
          readingR:
            sanitizeOptionalEyeTuple(d.readingR) || localCustomer?.readingR || null,
          readingL:
            sanitizeOptionalEyeTuple(d.readingL) || localCustomer?.readingL || null,
          glassesItems:
            parsedGlasses.length > 0
              ? parsedGlasses
              : localCustomer?.glassesItems || [],
          add: String(d.add ?? localCustomer?.add ?? ''),
          ipd: String(d.ipd ?? localCustomer?.ipd ?? ''),
          usageType: rawUsage || localCustomer?.usageType || '',
          status: Number(d.s || 0),
          hist: Array.isArray(d.h) ? (d.h as Array<number | null>) : [],
          pickupDate: sanitizePickupDate(d.pickupDate ?? localCustomer?.pickupDate ?? ''),
          delivered:
            typeof d.delivered === 'boolean'
              ? d.delivered
              : Boolean(localCustomer?.delivered),
        });
      }
    };

    const hasLocalFallback = Boolean(localCustomer || localRepair);

    const unsub = onSnapshot(
      trackRef,
      { includeMetadataChanges: true },
      async (snap) => {
        if (!active) return;
        if (!snap.exists()) {
          if (snap.metadata.fromCache) {
            try {
              const serverSnap = await getDocFromServer(trackRef);
              if (!active) return;
              if (serverSnap.exists()) {
                applySnapshotData(serverSnap.data());
                return;
              }
            } catch {
              if (!active) return;
              if (!hasLocalFallback) {
                setLoading(false);
                setErrorMsg(
                  'تعذر الاتصال بالخادم، تأكد من الاتصال بالإنترنت وأعد المحاولة.'
                );
              }
              return;
            }
          }

          setLoading(false);
          if (!hasLocalFallback) {
            setData(null);
            setErrorMsg(
              'لم يتم العثور على هذا الطلب، تأكد من الرابط أو من مزامنة الطلب من جهاز المحل.'
            );
          }
          return;
        }

        applySnapshotData(snap.data());
      },
      () => {
        if (!active) return;
        setLoading(false);
        if (!hasLocalFallback) {
          setErrorMsg('تعذر تحميل حالة الطلب حالياً، يرجى المحاولة مرة أخرى.');
        }
      }
    );

    return () => {
      active = false;
      unsub();
    };
  }, [token, mode, localCustomers, localRepairs]);

  useEffect(() => {
    const cleanTok = extractPublicTrackToken(token);
    if (mode !== 'customer' || !cleanTok) {
      setRemoteFeedback(null);
      return;
    }

    const feedbackRef = doc(db, 'orderFeedback', cleanTok);
    const unsubFeedback = onSnapshot(
      feedbackRef,
      (snap) => {
        if (!snap.exists()) {
          setRemoteFeedback(null);
          return;
        }
        const normalized = normalizeOrderFeedbackRecord(snap.data());
        setRemoteFeedback(normalized);
      },
      () => {
        // Ignore network/permission issues offline and rely on localFeedback
      }
    );

    return () => {
      unsubFeedback();
    };
  }, [token, mode]);

  const stage = data ? Math.max(0, Math.min(4, data.status)) : 0;
  const stagesList = data?.mode === 'repair' || mode === 'repair' ? REPAIR_STAGES : ORDER_STAGES;
  const hasFinancials =
    data !== null && typeof data.total === 'number' && typeof data.paid === 'number';
  const remaining = hasFinancials
    ? calculateRemaining(data.total as number, data.paid as number)
    : 0;

  const showAdminBack = Boolean(allowAdminBack && onBack);

  const isRepairView = data?.mode === 'repair' || mode === 'repair';
  const cleanTok = extractPublicTrackToken(token);
  const submittedFeedback = remoteFeedback ?? localFeedback ?? null;

  const appendAdjustmentChip = (chip: string) => {
    setNeedsAdjustment(true);
    setFeedbackFormError(null);
    setAdjustmentDetails((prev) => {
      const trimmed = prev.trim();
      if (!trimmed) return chip;
      if (trimmed.includes(chip)) return prev;
      return `${trimmed}، ${chip}`;
    });
  };

  const handleFeedbackSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cleanTok || !data) return;
    if (needsAdjustment && !adjustmentDetails.trim()) {
      setFeedbackFormError('يرجى كتابة أو اختيار الجزء الذي يحتاج إلى ضبط');
      return;
    }

    setFeedbackFormError(null);
    setFeedbackSubmitting(true);
    const payload: OrderFeedbackInput = {
      serviceRating: sanitizeFeedbackRating(serviceRating),
      glassesRating: sanitizeFeedbackRating(glassesRating),
      needsAdjustment,
      adjustmentDetails: needsAdjustment ? adjustmentDetails.trim() : '',
      comment: feedbackComment.trim(),
    };

    try {
      if (onSubmitFeedback) {
        const saved = await onSubmitFeedback(cleanTok, payload, {
          ownerId: trackMeta.ownerId,
          customerId: trackMeta.customerId,
          customerName: trackMeta.customerName || data.name,
        });
        if (saved) {
          setRemoteFeedback(saved);
        }
      } else if (trackMeta.ownerId && trackMeta.customerId) {
        const nowMs = Date.now();
        const customerIdClean = sanitizeId(trackMeta.customerId);
        const customerNameClean = (trackMeta.customerName || data.name || 'عميل').trim().slice(0, 120);
        const adjustmentStatus = payload.needsAdjustment ? 'pending' : 'none';
        const adjustmentDetailsClean = payload.adjustmentDetails ?? '';
        const commentClean = payload.comment ?? '';
        await setDoc(doc(db, 'orderFeedback', cleanTok), {
          tok: cleanTok,
          ownerId: trackMeta.ownerId,
          customerId: customerIdClean,
          customerName: customerNameClean,
          serviceRating: payload.serviceRating,
          glassesRating: payload.glassesRating,
          needsAdjustment: payload.needsAdjustment,
          adjustmentDetails: adjustmentDetailsClean,
          comment: commentClean,
          adjustmentStatus,
          submittedAtMs: nowMs,
          updatedAtMs: nowMs,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setRemoteFeedback({
          tok: cleanTok,
          ownerId: trackMeta.ownerId,
          customerId: customerIdClean,
          customerName: customerNameClean,
          serviceRating: payload.serviceRating,
          glassesRating: payload.glassesRating,
          needsAdjustment: payload.needsAdjustment,
          adjustmentDetails: adjustmentDetailsClean,
          comment: commentClean,
          adjustmentStatus,
          submittedAtMs: nowMs,
          updatedAtMs: nowMs,
        });
      } else {
        throw new Error('Missing tracking metadata');
      }
      setFeedbackJustSubmitted(true);
    } catch {
      setFeedbackFormError('تعذر إرسال التقييم حالياً، تأكد من الاتصال وحاول مرة أخرى');
    } finally {
      setFeedbackSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[#f3f9fd] dark:bg-[#0d1722]">
      <main className="w-full max-w-md rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-6 shadow-sm space-y-5 text-center">
        <div
          className={`flex items-center gap-2 ${
            showAdminBack ? 'justify-between' : 'justify-center'
          }`}
        >
          {showAdminBack && onBack && (
            <button
              type="button"
              onClick={onBack}
              className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#1b3042] text-slate-700 dark:text-slate-200 hover:border-[#c9a24b] text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <ArrowRight className="w-4 h-4" />
              <span>رجوع للخلف</span>
            </button>
          )}
          <span className="text-xs font-bold text-[#a8832f] dark:text-[#e8cf8b]">
            {data?.shopName || 'Mido Optics'}
          </span>
        </div>

        <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#e8cf8b] to-[#a8832f] text-white grid place-items-center mx-auto">
          {isRepairView ? <Wrench className="w-6 h-6" /> : <Glasses className="w-6 h-6" />}
        </div>

        <div>
          <h1 className="text-xl font-extrabold">
            {isRepairView
              ? data?.name
                ? `متابعة تصليح نظارة ${data.name}`
                : 'متابعة حالة التصليح'
              : data?.name
              ? `متابعة نظارة ${data.name}`
              : 'متابعة حالة النظارة'}
          </h1>

          {isRepairView && data && (
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 space-y-0.5">
              {(data.glassesType || data.weldingType) && (
                <p>{[data.glassesType, data.weldingType].filter(Boolean).join(' · ')}</p>
              )}
              {data.representativeName && (
                <p className="font-semibold text-slate-600 dark:text-slate-300">
                  المندوب المسؤول: {data.representativeName}
                </p>
              )}
            </div>
          )}

          {!isRepairView && data && (data.frame || data.lens || data.usageType) && (
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {[
                data.frame,
                data.lens,
                data.usageType ? USAGE_TYPE_LABELS[data.usageType] : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          )}

          {!isRepairView && data?.pickupDate && (
            <p className="text-xs font-semibold text-[#8f6c1e] dark:text-[#e8cf8b] mt-1.5 inline-flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5" />
              <span>موعد الاستلام: {formatArabicPickupDate(data.pickupDate)}</span>
            </p>
          )}
        </div>

        {data && !isRepairView && (
          <details className="rounded-3xl border border-[#c9a24b]/40 p-3 text-sm text-start">
            <summary className="cursor-pointer font-bold text-center">إزاي تحافظ على نظارتك</summary>
            <ul className="list-disc ps-5 pt-2 space-y-1">
              <li>اغسل العدسة بمية فاترة ونقطة صابون خفيف.</li>
              <li>امسحها بفوطة مايكروفايبر، مش بالهدوم أو المناديل.</li>
              <li>البسها واخلعها بإيديك الاتنين.</li>
              <li>حطها في العلبة، وبلاش تسيبها في العربية في الحر.</li>
            </ul>
          </details>
        )}

        {loading && !data && (
          <p className="text-sm text-slate-500 dark:text-slate-400 py-6">
            جاري تحميل حالة الطلب...
          </p>
        )}

        {errorMsg && !data && (
          <div className="py-4 space-y-3">
            <p className="text-sm text-rose-600 dark:text-rose-400">{errorMsg}</p>
            {!showAdminBack && onRetryLookup && (
              <button
                type="button"
                onClick={onRetryLookup}
                className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#1b3042] text-slate-700 dark:text-slate-200 hover:border-[#c9a24b] text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <span>إدخال رمز أو رابط متابعة آخر</span>
              </button>
            )}
          </div>
        )}

        {data && (
          <>
            {!isRepairView && data.photo && data.photo.startsWith('data:image/') && (
              <img
                src={data.photo}
                alt="صورة الشمبر"
                referrerPolicy="no-referrer"
                className="w-full max-h-48 object-contain rounded-2xl bg-[#f3f9fd] dark:bg-[#1b3042] border border-slate-200 dark:border-slate-700"
              />
            )}

            {/* Financial Summary: Total/Cost, Paid, Remaining */}
            {hasFinancials && (
              <div
                aria-label="ملخص الحساب"
                className="grid grid-cols-3 gap-2 rounded-2xl bg-[#f3f9fd] dark:bg-[#1b3042]/75 border border-slate-200 dark:border-slate-700 p-3 text-center tabular-nums"
              >
                <div>
                  <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    {isRepairView ? 'التكلفة' : 'المبلغ الكلي'}
                  </div>
                  <div className="text-sm sm:text-base font-extrabold mt-0.5 text-slate-900 dark:text-white">
                    {data.total} ج
                  </div>
                </div>
                <div>
                  <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    المدفوع
                  </div>
                  <div className="text-sm sm:text-base font-extrabold mt-0.5 text-emerald-700 dark:text-emerald-400">
                    {data.paid} ج
                  </div>
                </div>
                <div>
                  <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    الباقي
                  </div>
                  <div
                    className={`text-sm sm:text-base font-extrabold mt-0.5 ${
                      remaining > 0
                        ? 'text-rose-700 dark:text-rose-400'
                        : 'text-emerald-700 dark:text-emerald-400'
                    }`}
                  >
                    {remaining > 0 ? `${remaining} ج` : 'خالص'}
                  </div>
                </div>
              </div>
            )}

            {!isRepairView && (
              data.glassesItems && data.glassesItems.length > 0 ? (
                <div className="space-y-3">
                  {data.glassesItems.map((item, itemIdx) => {
                    const showReading =
                      item.usageType === 'distance_reading' ||
                      hasRxTupleValues(item.readingR) ||
                      hasRxTupleValues(item.readingL);
                    return (
                      <div
                        key={item.id || itemIdx}
                        className="rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden"
                      >
                        <div className="bg-[#f3f9fd] dark:bg-[#1b3042]/70 px-3 py-1.5 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between text-xs">
                          <span className="font-bold text-slate-800 dark:text-slate-100">
                            {data.glassesItems.length > 1 ? `نظارة ${itemIdx + 1}` : 'المقاسات'}
                            {item.frame || item.lens
                              ? ` · ${[item.frame, item.lens].filter(Boolean).join(' · ')}`
                              : ''}
                          </span>
                          {item.usageType && (
                            <span className="font-bold text-[#8f6c1e] dark:text-[#e8cf8b]">
                              {USAGE_TYPE_LABELS[item.usageType]}
                            </span>
                          )}
                        </div>
                        {showReading && (
                          <div className="bg-[#f3f9fd]/50 dark:bg-[#1b3042]/40 px-3 py-1 text-[11px] font-bold text-[#8f6c1e] dark:text-[#e8cf8b] border-b border-slate-200 dark:border-slate-700 text-right">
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
                            <div className="bg-sky-50 dark:bg-sky-950/30 px-3 py-1 text-[11px] font-bold text-sky-800 dark:text-sky-300 border-y border-slate-200 dark:border-slate-700 text-right">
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
                  {(data.usageType === 'distance_reading' ||
                    hasRxTupleValues(data.readingR) ||
                    hasRxTupleValues(data.readingL)) && (
                    <div className="bg-[#f3f9fd]/50 dark:bg-[#1b3042]/40 px-3 py-1 text-[11px] font-bold text-[#8f6c1e] dark:text-[#e8cf8b] border-b border-slate-200 dark:border-slate-700 text-right">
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
                        {data.r.map((val, idx) => (
                          <td key={idx} className="py-2 px-2">
                            {val}
                          </td>
                        ))}
                      </tr>
                      <tr>
                        <td className="py-2 px-2 font-bold">L</td>
                        {data.l.map((val, idx) => (
                          <td key={idx} className="py-2 px-2">
                            {val}
                          </td>
                        ))}
                      </tr>
                      {data.add && (
                        <tr className="bg-[#f3f9fd]/70 dark:bg-[#1b3042]/40">
                          <td className="py-1.5 px-2 font-bold text-[#8f6c1e] dark:text-[#e8cf8b]">
                            ADD
                          </td>
                          <td colSpan={3} className="py-1.5 px-2 font-bold">
                            {data.add}
                          </td>
                        </tr>
                      )}
                      {data.ipd && (
                        <tr className="bg-[#f3f9fd]/70 dark:bg-[#1b3042]/40">
                          <td className="py-1.5 px-2 font-bold text-[#8f6c1e] dark:text-[#e8cf8b]">
                            IPD
                          </td>
                          <td colSpan={3} className="py-1.5 px-2 font-bold">
                            {data.ipd}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                  {(data.usageType === 'distance_reading' ||
                    hasRxTupleValues(data.readingR) ||
                    hasRxTupleValues(data.readingL)) && (
                    <>
                      <div className="bg-sky-50 dark:bg-sky-950/30 px-3 py-1 text-[11px] font-bold text-sky-800 dark:text-sky-300 border-y border-slate-200 dark:border-slate-700 text-right">
                        مقاس القراءة (Reading)
                      </div>
                      <table className="w-full text-center text-xs font-mono-num" dir="ltr">
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          <tr>
                            <td className="py-2 px-2 font-bold text-sky-700 dark:text-sky-300">R</td>
                            {(data.readingR || ['-', '-', '-']).map((val, idx) => (
                              <td key={idx} className="py-2 px-2">
                                {val}
                              </td>
                            ))}
                          </tr>
                          <tr>
                            <td className="py-2 px-2 font-bold text-sky-700 dark:text-sky-300">L</td>
                            {(data.readingL || ['-', '-', '-']).map((val, idx) => (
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
              )
            )}

            <div className="space-y-2 text-right">
              {stagesList.map((label, idx) => {
                const isDone = idx < stage;
                const isCurrent = idx === stage;
                const ts = data.hist?.[idx];
                return (
                  <div
                    key={label}
                    className={`px-3.5 py-2.5 rounded-xl border flex items-center gap-3 ${
                      isCurrent
                        ? 'border-[#c9a24b] bg-[#f3f9fd] dark:bg-[#1b3042]'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d1722]/60'
                    }`}
                  >
                    <span
                      className={`w-7 h-7 rounded-full text-xs font-bold grid place-items-center shrink-0 ${
                        isDone
                          ? 'bg-emerald-600 text-white'
                          : isCurrent
                          ? 'bg-[#c9a24b] text-white'
                          : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {idx <= stage ? '✓' : idx + 1}
                    </span>
                    <span className="flex-1 text-sm font-semibold">{label}</span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {ts ? formatArabicDateTime(ts) : ''}
                    </span>
                  </div>
                );
              })}
            </div>

            <p className="text-sm font-semibold flex items-center justify-center gap-1.5 text-slate-600 dark:text-slate-300">
              {data.delivered ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  <span className="text-emerald-700 dark:text-emerald-400">
                    {isRepairView
                      ? 'تم تسليم النظارة بعد التصليح بنجاح'
                      : 'تم تسليم النظارة للعميل بنجاح'}
                  </span>
                </>
              ) : stage === 4 ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  <span className="text-emerald-700 dark:text-emerald-400">
                    {isRepairView
                      ? 'التصليح جاهز الآن، تفضل بالاستلام!'
                      : 'نظارتك جاهزة الآن، تفضل بالاستلام!'}
                  </span>
                </>
              ) : (
                <span>
                  {isRepairView
                    ? 'يتم تحديث حالة التصليح أولاً بأول'
                    : 'يتم تحديث حالة النظارة أولاً بأول'}
                </span>
              )}
            </p>

            {/* Post-Delivery Evaluation & Adjustment Request Section */}
            {!isRepairView && data.delivered && (
              <section
                aria-label="تقييم النظارة والخدمة"
                className="rounded-2xl border border-[#e3cc92] dark:border-[#6e5621] bg-[#fbf6ea]/70 dark:bg-[#1a2936] p-4 sm:p-5 text-right space-y-4"
              >
                <div className="space-y-1">
                  <h2 className="text-sm sm:text-base font-extrabold flex items-center gap-2 text-[#8f6c1e] dark:text-[#e8cf8b]">
                    <Star className="w-4 h-4 fill-[#c9a24b] text-[#c9a24b]" />
                    <span>تقييم النظارة والخدمة وطلب الضبط</span>
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    رأيك يهمنا في {data.shopName || 'Mido Optics'} — قيّم جودة النظارة والخدمة، وأخبرنا فوراً إذا كان هناك أي شيء يحتاج ضبطاً.
                  </p>
                </div>

                {submittedFeedback ? (
                  <div className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] p-3.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-xs font-extrabold text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4" />
                        <span>
                          {feedbackJustSubmitted
                            ? 'شكراً لك! تم استلام تقييمك بنجاح'
                            : 'تم تسجيل تقييمك لهذا الطلب'}
                        </span>
                      </span>
                      <span className="text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
                        {formatArabicDateTime(submittedFeedback.submittedAtMs)}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="rounded-lg bg-[#f3f9fd] dark:bg-[#0d1722] p-2.5">
                        <div className="text-slate-500 dark:text-slate-400">تقييم النظارة</div>
                        <div className="font-extrabold text-[#a8832f] dark:text-[#e8cf8b] mt-0.5 tabular-nums">
                          {submittedFeedback.glassesRating} / 5 نجوم
                        </div>
                      </div>
                      <div className="rounded-lg bg-[#f3f9fd] dark:bg-[#0d1722] p-2.5">
                        <div className="text-slate-500 dark:text-slate-400">تقييم الخدمة</div>
                        <div className="font-extrabold text-[#a8832f] dark:text-[#e8cf8b] mt-0.5 tabular-nums">
                          {submittedFeedback.serviceRating} / 5 نجوم
                        </div>
                      </div>
                    </div>

                    {submittedFeedback.needsAdjustment ? (
                      <div
                        className={`rounded-xl border p-3 text-xs space-y-1 ${
                          submittedFeedback.adjustmentStatus === 'resolved'
                            ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200'
                            : 'border-amber-300 dark:border-amber-700 bg-amber-50/80 dark:bg-amber-950/35 text-amber-900 dark:text-amber-200'
                        }`}
                      >
                        <div className="font-extrabold flex items-center gap-1.5">
                          <Wrench className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {submittedFeedback.adjustmentStatus === 'resolved'
                              ? 'تم تنفيذ طلب الضبط بنجاح'
                              : 'تم إرسال طلب الضبط للإدارة — سنتواصل معك فوراً'}
                          </span>
                        </div>
                        {submittedFeedback.adjustmentDetails && (
                          <p className="leading-relaxed">
                            التفاصيل: {submittedFeedback.adjustmentDetails}
                          </p>
                        )}
                      </div>
                    ) : (
                      <p className="text-xs text-emerald-700 dark:text-emerald-400 font-semibold">
                        لا توجد ملاحظات تحتاج إلى ضبط — نتمنى لك رؤية مريحة دائماً.
                      </p>
                    )}

                    {submittedFeedback.comment && (
                      <p className="text-xs text-slate-600 dark:text-slate-300 bg-[#f3f9fd] dark:bg-[#0d1722] rounded-lg p-2.5">
                        تعليقك: {submittedFeedback.comment}
                      </p>
                    )}
                  </div>
                ) : (
                  <form onSubmit={(e) => void handleFeedbackSubmit(e)} className="space-y-3.5">
                    {/* Glasses Rating */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs font-bold">
                        <span>تقييم النظارة والعدسات</span>
                        <span className="text-[#a8832f] dark:text-[#e8cf8b] tabular-nums">
                          {glassesRating} / 5
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-1.5 bg-white dark:bg-[#15232f] border border-slate-200 dark:border-slate-700 rounded-xl p-2">
                        {[1, 2, 3, 4, 5].map((starVal) => {
                          const active = starVal <= glassesRating;
                          return (
                            <button
                              key={`g-star-${starVal}`}
                              type="button"
                              aria-label={`تقييم النظارة ${starVal} من 5`}
                              onClick={() => setGlassesRating(starVal)}
                              className="flex-1 min-h-[38px] rounded-lg flex items-center justify-center transition-transform active:scale-95 cursor-pointer"
                            >
                              <Star
                                className={`w-6 h-6 ${
                                  active
                                    ? 'fill-[#c9a24b] text-[#c9a24b]'
                                    : 'text-slate-300 dark:text-slate-600'
                                }`}
                              />
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Service Rating */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs font-bold">
                        <span>تقييم الخدمة والتعامل</span>
                        <span className="text-[#a8832f] dark:text-[#e8cf8b] tabular-nums">
                          {serviceRating} / 5
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-1.5 bg-white dark:bg-[#15232f] border border-slate-200 dark:border-slate-700 rounded-xl p-2">
                        {[1, 2, 3, 4, 5].map((starVal) => {
                          const active = starVal <= serviceRating;
                          return (
                            <button
                              key={`s-star-${starVal}`}
                              type="button"
                              aria-label={`تقييم الخدمة ${starVal} من 5`}
                              onClick={() => setServiceRating(starVal)}
                              className="flex-1 min-h-[38px] rounded-lg flex items-center justify-center transition-transform active:scale-95 cursor-pointer"
                            >
                              <Star
                                className={`w-6 h-6 ${
                                  active
                                    ? 'fill-[#c9a24b] text-[#c9a24b]'
                                    : 'text-slate-300 dark:text-slate-600'
                                }`}
                              />
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Adjustment Needed Toggle */}
                    <div className="space-y-1.5">
                      <span className="block text-xs font-bold">
                        هل يوجد شيء يحتاج ضبط أو تعديل في النظارة أو الخدمة؟
                      </span>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setNeedsAdjustment(false);
                            setFeedbackFormError(null);
                          }}
                          className={`min-h-[42px] px-3 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                            !needsAdjustment
                              ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          كل شيء ممتاز ✓
                        </button>
                        <button
                          type="button"
                          onClick={() => setNeedsAdjustment(true)}
                          className={`min-h-[42px] px-3 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                            needsAdjustment
                              ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          نعم، يحتاج ضبط
                        </button>
                      </div>
                    </div>

                    {needsAdjustment && (
                      <div className="space-y-2 rounded-xl border border-amber-300 dark:border-amber-700 bg-white dark:bg-[#15232f] p-3">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          {ADJUSTMENT_QUICK_CHIPS.map((chip) => (
                            <button
                              key={chip}
                              type="button"
                              onClick={() => appendAdjustmentChip(chip)}
                              className="px-2 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 font-semibold hover:opacity-85 cursor-pointer"
                            >
                              + {chip}
                            </button>
                          ))}
                        </div>
                        <textarea
                          rows={2}
                          value={adjustmentDetails}
                          onChange={(e) => {
                            setAdjustmentDetails(e.target.value);
                            setFeedbackFormError(null);
                          }}
                          placeholder="اكتب ما يحتاج ضبط (مثلاً: الشمبر يحتاج شد من الذراع اليمين)..."
                          aria-label="تفاصيل ما يحتاج ضبط"
                          className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#0d1722] p-2.5 text-xs focus:outline-none focus:border-[#c9a24b]"
                        />
                      </div>
                    )}

                    <div className="space-y-1">
                      <label
                        htmlFor="track-feedback-comment"
                        className="block text-xs font-bold"
                      >
                        ملاحظات أو رأيك في التجربة (اختياري)
                      </label>
                      <textarea
                        id="track-feedback-comment"
                        rows={2}
                        value={feedbackComment}
                        onChange={(e) => setFeedbackComment(e.target.value)}
                        placeholder="شاركنا رأيك في جودة النظارة والتعامل..."
                        className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] p-2.5 text-xs focus:outline-none focus:border-[#c9a24b]"
                      />
                    </div>

                    {feedbackFormError && (
                      <p className="text-xs font-semibold text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>{feedbackFormError}</span>
                      </p>
                    )}

                    <button
                      type="submit"
                      disabled={feedbackSubmitting}
                      className="w-full min-h-[44px] px-4 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] hover:from-[#e3c26e] hover:to-[#977427] text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-60"
                    >
                      <Star className="w-4 h-4" />
                      <span>{feedbackSubmitting ? 'جاري الإرسال...' : 'إرسال التقييم'}</span>
                    </button>
                  </form>
                )}
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
};
