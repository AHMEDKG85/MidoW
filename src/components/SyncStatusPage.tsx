import React, { useState } from 'react';
import { User } from 'firebase/auth';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Clock,
  Cloud,
  CloudOff,
  Copy,
  Database,
  ExternalLink,
  LogIn,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  FirestoreConnectionCheck,
  PendingSyncSummaryItem,
  SyncCollectionKey,
  SyncErrorLogEntry,
  SyncState,
} from '../types/optics';
import { formatArabicDateTime, formatSyncRelativeAge } from '../utils/optics';

interface SyncStatusPageProps {
  firebaseProjectId: string;
  firestoreDatabaseId: string;
  user: User | null;
  isOnline: boolean;
  syncState: SyncState;
  syncError: string | null;
  firestorePendingWrites: boolean;
  lastSuccessfulSyncAt: number | null;
  connectionCheck: FirestoreConnectionCheck;
  pendingSyncBreakdown: {
    total: number;
    counts: Record<SyncCollectionKey, number>;
    items: PendingSyncSummaryItem[];
  };
  syncErrorLogs: SyncErrorLogEntry[];
  onManualSync: () => Promise<void>;
  onCheckConnection: () => Promise<FirestoreConnectionCheck>;
  onClearErrorLogs: () => void;
  onRemovePendingOp: (collection: SyncCollectionKey, opId: string) => void;
  onSignIn: () => Promise<void>;
  onToast: (msg: string) => void;
}

const COLLECTION_LABELS: Record<SyncCollectionKey, string> = {
  customers: 'العملاء',
  customerProfiles: 'ملفات العملاء',
  families: 'العائلات',
  prices: 'الأسعار',
  repairs: 'التصليحات',
  webProducts: 'منتجات الموقع',
  webOrders: 'طلبات الموقع',
};

const SOURCE_LABELS: Record<SyncErrorLogEntry['source'], string> = {
  flush: 'مزامنة الطابور (Write/Delete)',
  firestore: 'عملية Firestore مباشرة',
  listener: 'مراقب السحابة المباشر (Listener)',
  settings: 'مزامنة الإعدادات (Settings)',
  connection: 'فحص الاتصال (Connection)',
  storefront: 'قاعدة بيانات المتجر (Storefront)',
};

export const SyncStatusPage: React.FC<SyncStatusPageProps> = ({
  firebaseProjectId,
  firestoreDatabaseId,
  user,
  isOnline,
  syncState,
  syncError,
  firestorePendingWrites,
  lastSuccessfulSyncAt,
  connectionCheck,
  pendingSyncBreakdown,
  syncErrorLogs,
  onManualSync,
  onCheckConnection,
  onClearErrorLogs,
  onRemovePendingOp,
  onSignIn,
  onToast,
}) => {
  const [syncBusy, setSyncBusy] = useState(false);
  const [checkBusy, setCheckBusy] = useState(false);

  const handleRunManualSync = async () => {
    if (syncBusy) return;
    setSyncBusy(true);
    try {
      await onManualSync();
      onToast('تم فحص الطابور ومحاولة مزامنة البيانات مع Firestore');
    } catch {
      onToast('تعذر إتمام المزامنة — راجع سجل الأخطاء أدناه');
    } finally {
      setSyncBusy(false);
    }
  };

  const handleRunConnectionCheck = async () => {
    if (checkBusy) return;
    setCheckBusy(true);
    try {
      const res = await onCheckConnection();
      if (res.status === 'connected') {
        onToast(`الاتصال بـ Firestore سليم (${res.latencyMs ?? 0}ms)`);
      } else {
        onToast(res.message || 'تعذر الوصول إلى Firestore');
      }
    } finally {
      setCheckBusy(false);
    }
  };

  const handleCopyReport = async () => {
    const report = {
      generatedAt: new Date().toISOString(),
      projectId: firebaseProjectId,
      firestoreDatabaseId,
      browserOnline: isOnline,
      syncState,
      activeSyncError: syncError,
      firestorePendingWrites,
      lastSuccessfulSyncAt: lastSuccessfulSyncAt
        ? new Date(lastSuccessfulSyncAt).toISOString()
        : null,
      connectionCheck,
      auth: user
        ? {
            uid: user.uid,
            email: user.email,
            emailVerified: user.emailVerified,
          }
        : null,
      pendingCounts: pendingSyncBreakdown.counts,
      pendingTotal: pendingSyncBreakdown.total,
      pendingItems: pendingSyncBreakdown.items.slice(0, 20).map((item) => ({
        collection: item.collection,
        type: item.type,
        docId: item.docId,
        queuedAt: item.queuedAt ? new Date(item.queuedAt).toISOString() : null,
      })),
      recentErrors: syncErrorLogs.slice(0, 15).map((log) => ({
        timestamp: new Date(log.timestamp).toISOString(),
        source: log.source,
        operationType: log.operationType,
        path: log.path,
        code: log.code,
        message: log.message,
        diagnosis: log.diagnosis,
      })),
    };

    try {
      await navigator.clipboard.writeText(JSON.stringify(report, null, 2));
      onToast('تم نسخ تقرير تشخيص المزامنة بصيغة JSON');
    } catch {
      onToast('تعذر النسخ التلقائي — تأكد من صلاحية الحافظة');
    }
  };

  const statusBadge = (() => {
    switch (syncState) {
      case 'synced':
        return {
          label: 'متزامن بالكامل',
          className:
            'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
          icon: CheckCircle2,
        };
      case 'syncing':
        return {
          label: 'جاري المزامنة / تعديلات بالانتظار',
          className:
            'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800',
          icon: RefreshCw,
        };
      case 'error':
        return {
          label: 'توقفت المزامنة بسبب خطأ',
          className:
            'bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 border-rose-200 dark:border-rose-800',
          icon: AlertCircle,
        };
      case 'offline':
        return {
          label: 'بدون إنترنت (محلي مؤقتاً)',
          className:
            'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800',
          icon: WifiOff,
        };
      default:
        return {
          label: 'وضع محلي (غير مسجل دخول)',
          className:
            'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700',
          icon: CloudOff,
        };
    }
  })();

  const StatusIcon = statusBadge.icon;

  const isQuotaText = (text?: string | null) => {
    if (!text) return false;
    const lower = text.toLowerCase();
    return (
      lower.includes('resource-exhausted') ||
      lower.includes('quota limit exceeded') ||
      lower.includes('quota exceeded') ||
      lower.includes('free daily read units') ||
      lower.includes('free daily write units') ||
      lower.includes('الحصة اليومية')
    );
  };

  const hasActiveQuotaError = isQuotaText(syncError) || isQuotaText(connectionCheck.message);
  const hasLoggedQuotaError = syncErrorLogs.some(
    (log) => log.code === 'resource-exhausted' || isQuotaText(log.message)
  );
  const latestErrorTimestamp = syncErrorLogs[0]?.timestamp ?? 0;
  const errorsAreHistorical =
    syncState === 'synced' &&
    Boolean(lastSuccessfulSyncAt) &&
    Number(lastSuccessfulSyncAt) > latestErrorTimestamp &&
    syncErrorLogs.length > 0 &&
    !syncError;

  const upgradeDatabaseUrl = `https://console.firebase.google.com/project/${encodeURIComponent(
    firebaseProjectId
  )}/firestore/databases/${encodeURIComponent(firestoreDatabaseId)}/data?openUpgradeDialog=true`;

  return (
    <section aria-label="حالة وتشخيص المزامنة" className="space-y-5">
      {/* Top Diagnostic Header & Controls */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 sm:p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <Activity className="w-5 h-5 text-[#c9a24b]" />
                <span>تشخيص وحالة المزامنة السحابية</span>
              </h1>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-bold ${statusBadge.className}`}
              >
                <StatusIcon
                  className={`w-3.5 h-3.5 ${syncState === 'syncing' ? 'animate-spin' : ''}`}
                />
                <span>{statusBadge.label}</span>
              </span>
            </div>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              متابعة آخر مزامنة ناجحة مع Firebase Firestore، التعديلات المعلقة في الطابور، وسجل أخطاء القواعد أو الشبكة.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {user ? (
              <button
                type="button"
                disabled={syncBusy || !isOnline}
                onClick={() => void handleRunManualSync()}
                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 shadow-xs disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${syncBusy ? 'animate-spin' : ''}`} />
                <span>{syncBusy ? 'جاري المزامنة...' : 'مزامنة الآن'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void onSignIn()}
                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 shadow-xs cursor-pointer"
              >
                <LogIn className="w-4 h-4" />
                <span>تسجيل الدخول للمزامنة</span>
              </button>
            )}

            <button
              type="button"
              disabled={checkBusy || connectionCheck.status === 'checking'}
              onClick={() => void handleRunConnectionCheck()}
              className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#101c28] hover:border-[#c9a24b] text-slate-800 dark:text-slate-100 text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              <Wifi className={`w-4 h-4 text-[#c9a24b] ${checkBusy ? 'animate-pulse' : ''}`} />
              <span>{checkBusy ? 'جاري الفحص...' : 'فحص اتصال Firestore'}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleCopyReport()}
              className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] hover:border-[#c9a24b] text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Copy className="w-4 h-4" />
              <span>نسخ تقرير التشخيص</span>
            </button>
          </div>
        </div>

        {syncError && (
          <div
            role="alert"
            className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs sm:text-sm text-rose-900 dark:text-rose-200 flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            <div className="min-w-0 space-y-0.5">
              <p className="font-bold">آخر رسالة خطأ نشطة:</p>
              <p className="break-words font-mono text-xs" dir="ltr">
                {syncError}
              </p>
            </div>
          </div>
        )}

        {(hasActiveQuotaError || hasLoggedQuotaError) && (
          <div
            role="note"
            className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/90 dark:bg-amber-950/35 px-4 py-3 text-xs sm:text-sm text-amber-950 dark:text-amber-100 space-y-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-extrabold flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                <span>
                  {hasActiveQuotaError
                    ? 'تم الوصول إلى الحد اليومي المجاني لقراءات Firestore'
                    : errorsAreHistorical
                    ? 'تنبيه سجل سابق: تم استهلاك الحصة المجانية سابقاً وتجددت الآن'
                    : 'تنبيه الحصة اليومية المجانية لـ Firestore'}
                </span>
              </p>
              {errorsAreHistorical && (
                <span className="px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-[11px] font-bold">
                  المزامنة تعمل الآن بشكل سليم
                </span>
              )}
            </div>
            <p className="leading-relaxed text-amber-900 dark:text-amber-200">
              تعتمد قاعدة البيانات المجانية (خطة Spark ضمن إصدار Enterprise) على حد يومي من وحدات القراءة (تُحسب كل 4 كيلوبايت من المستندات والصور المضمّنة كوحدة قراءة). تتجدد الحصة تلقائياً كل يوم في منتصف الليل بتوقيت المحيط الهادئ (Pacific).
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-0.5 text-xs font-bold">
              <a
                href={upgradeDatabaseUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[#8f6d21] dark:text-[#e7c772] underline hover:opacity-80"
              >
                <span>ترقية قاعدة البيانات في Firebase Console</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
              <a
                href="https://firebase.google.com/pricing#cloud-firestore"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-300 underline hover:opacity-80"
              >
                <span>تفاصيل حدود خطة Spark المجانية</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        )}
      </div>

      {/* 4 Diagnostic KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {/* Card 1: Last Successful Sync */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 space-y-2 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>آخر مزامنة ناجحة</span>
            <Clock className="w-4 h-4 text-[#c9a24b]" />
          </div>
          <p className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
            {lastSuccessfulSyncAt ? formatSyncRelativeAge(lastSuccessfulSyncAt) : 'لم تتم بعد'}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {lastSuccessfulSyncAt
              ? formatArabicDateTime(new Date(lastSuccessfulSyncAt).toISOString())
              : 'لم يتم تأكيد أي قراءة أو كتابة من الخادم حتى الآن'}
          </p>
        </div>

        {/* Card 2: Pending Changes */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 space-y-2 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>التعديلات المعلقة</span>
            <Cloud
              className={`w-4 h-4 ${
                pendingSyncBreakdown.total > 0 ? 'text-amber-500' : 'text-emerald-500'
              }`}
            />
          </div>
          <div className="flex items-baseline gap-2">
            <p className="text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums">
              {pendingSyncBreakdown.total}
            </p>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              عملية في الانتظار
              {firestorePendingWrites ? ' · كتابات SDK قيد الإرسال' : ''}
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5 text-[11px]">
            {(Object.keys(COLLECTION_LABELS) as SyncCollectionKey[]).map((key) => (
              <span
                key={key}
                className={`px-2 py-0.5 rounded-md border tabular-nums ${
                  pendingSyncBreakdown.counts[key] > 0
                    ? 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 font-bold'
                    : 'border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400'
                }`}
              >
                {COLLECTION_LABELS[key]}: {pendingSyncBreakdown.counts[key]}
              </span>
            ))}
          </div>
        </div>

        {/* Card 3: Firestore Connectivity & Auth */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 space-y-2 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>اتصال Firestore والحساب</span>
            <Database className="w-4 h-4 text-[#c9a24b]" />
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
                connectionCheck.status === 'connected'
                  ? 'bg-emerald-100 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300'
                  : connectionCheck.status === 'checking' || connectionCheck.status === 'unknown'
                  ? 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                  : 'bg-rose-100 dark:bg-rose-950/50 text-rose-800 dark:text-rose-300'
              }`}
            >
              {connectionCheck.status === 'connected'
                ? `متصل (${connectionCheck.latencyMs ?? 0}ms)`
                : connectionCheck.status === 'checking'
                ? 'جاري الفحص...'
                : connectionCheck.status === 'offline'
                ? 'السحابة غير قابلة للوصول'
                : connectionCheck.status === 'error'
                ? 'خطأ في الاتصال'
                : 'بانتظار الفحص'}
            </span>
            <span
              className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
                isOnline
                  ? 'bg-sky-100 dark:bg-sky-950/50 text-sky-800 dark:text-sky-300'
                  : 'bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300'
              }`}
            >
              {isOnline ? 'إنترنت متصل' : 'أوفلاين'}
            </span>
          </div>
          <div className="text-[11px] text-slate-600 dark:text-slate-300 space-y-0.5">
            <p className="truncate" dir="ltr" title={firebaseProjectId}>
              Project: <span className="font-mono">{firebaseProjectId}</span>
            </p>
            <p className="truncate" dir="ltr" title={firestoreDatabaseId}>
              DB: <span className="font-mono">{firestoreDatabaseId}</span>
            </p>
            <p className="flex items-center gap-1 truncate" dir="ltr">
              {user?.emailVerified ? (
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              ) : (
                <ShieldAlert className="w-3.5 h-3.5 text-amber-500 shrink-0" />
              )}
              <span className="truncate">
                {user ? `${user.email || user.uid} (${user.emailVerified ? 'verified' : 'unverified'})` : 'غير مسجّل دخول'}
              </span>
            </p>
          </div>
        </div>

        {/* Card 4: Error Log Summary */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 space-y-2 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>سجل أخطاء المزامنة</span>
            <AlertCircle
              className={`w-4 h-4 ${
                syncErrorLogs.length > 0 ? 'text-rose-500' : 'text-emerald-500'
              }`}
            />
          </div>
          <p className="text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums">
            {syncErrorLogs.length}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {syncErrorLogs.length > 0
              ? `آخر خطأ ${formatSyncRelativeAge(syncErrorLogs[0].timestamp)}`
              : 'لا توجد أخطاء مسجلة حالياً'}
          </p>
        </div>
      </div>

      {/* Pending Sync Queue Inspector */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 sm:p-5 space-y-3 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
              طابور التعديلات المعلقة ({pendingSyncBreakdown.total})
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              أي عملية تفشل مزامنتها تبقى هنا لإعادة المحاولة تلقائياً أو عند الضغط على «مزامنة الآن».
            </p>
          </div>
        </div>

        {pendingSyncBreakdown.items.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 py-6 px-4 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            لا توجد عمليات معلقة — جميع التعديلات المحلية متزامنة أو لم يتم تسجيل تعديلات جديدة بعد.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            {pendingSyncBreakdown.items.map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 bg-slate-50/60 dark:bg-[#101c28]/60 text-xs"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="px-2 py-0.5 rounded-md bg-slate-200/80 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-bold">
                      {COLLECTION_LABELS[item.collection]}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-md font-bold ${
                        item.type === 'delete'
                          ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300'
                          : 'bg-sky-100 dark:bg-sky-950/60 text-sky-800 dark:text-sky-300'
                      }`}
                    >
                      {item.type === 'delete' ? 'حذف' : 'حفظ / تحديث'}
                    </span>
                    <span className="font-bold text-slate-900 dark:text-white truncate">
                      {item.label}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                    <span className="font-mono" dir="ltr">
                      {item.collection}/{item.docId}
                    </span>
                    <span>·</span>
                    <span>أُضيف {formatSyncRelativeAge(item.queuedAt)}</span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    onRemovePendingOp(item.collection, item.id);
                    onToast(`تمت إزالة العملية المعلقة (${item.docId}) من الطابور`);
                  }}
                  title="إزالة العملية العالقة من طابور الإرسال"
                  className="min-h-[34px] px-2.5 py-1 rounded-lg border border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 inline-flex items-center gap-1 font-semibold cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>تخطي وإزالة</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Detailed Firestore Error Logs */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 sm:p-5 space-y-3 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                سجل أخطاء Firestore التفصيلي ({syncErrorLogs.length})
              </h2>
              {errorsAreHistorical && (
                <span className="px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-[11px] font-bold">
                  أخطاء سابقة — تعافت المزامنة لاحقاً
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              يُحفظ آخر 50 خطأ بالترتيب الزمني (الأحدث أولاً) مع تحليل السبب والمسار ونوع العملية.
            </p>
          </div>
          {syncErrorLogs.length > 0 && (
            <button
              type="button"
              onClick={() => {
                onClearErrorLogs();
                onToast('تم مسح سجل أخطاء المزامنة');
              }}
              className="min-h-[36px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-rose-400 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5 text-rose-500" />
              <span>مسح السجل</span>
            </button>
          )}
        </div>

        {syncErrorLogs.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 py-8 px-4 text-center space-y-1">
            <CheckCircle2 className="w-7 h-7 text-emerald-500 mx-auto" />
            <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
              سجل أخطاء المزامنة فارغ
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              سيظهر هنا أي رفض من قواعد Firestore أو انقطاع اتصال بمجرد حدوثه.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {syncErrorLogs.map((log) => (
              <article
                key={log.id}
                className="rounded-xl border border-rose-200/80 dark:border-rose-900/70 bg-rose-50/40 dark:bg-rose-950/20 p-3.5 space-y-2.5 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="px-2 py-0.5 rounded-md bg-rose-600 text-white font-bold">
                      {log.operationType.toUpperCase()}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-white dark:bg-[#101c28] border border-slate-200 dark:border-slate-700 font-semibold text-slate-800 dark:text-slate-200">
                      {SOURCE_LABELS[log.source]}
                    </span>
                    {log.path && (
                      <span
                        dir="ltr"
                        className="px-2 py-0.5 rounded-md bg-slate-900/5 dark:bg-slate-800 font-mono text-slate-700 dark:text-slate-300"
                      >
                        {log.path}
                      </span>
                    )}
                    {log.code && (
                      <span
                        dir="ltr"
                        className="px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/60 font-mono font-bold text-amber-800 dark:text-amber-300"
                      >
                        {log.code}
                      </span>
                    )}
                  </div>

                  <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    {formatSyncRelativeAge(log.timestamp)} ·{' '}
                    {formatArabicDateTime(new Date(log.timestamp).toISOString())}
                  </span>
                </div>

                {/* Readable Diagnosis */}
                <div className="rounded-lg bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800/70 px-3 py-2 text-amber-950 dark:text-amber-200 font-semibold leading-relaxed">
                  التشخيص: {log.diagnosis}
                </div>

                {/* Raw Error Message */}
                <p
                  dir="ltr"
                  className="font-mono text-[11px] sm:text-xs text-rose-900 dark:text-rose-200 bg-white/80 dark:bg-[#0d1722] border border-rose-200/70 dark:border-rose-900/50 rounded-lg px-3 py-2 break-words"
                >
                  {log.message}
                </p>

                {/* Auth metadata + optional raw JSON */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                  <div className="flex flex-wrap items-center gap-2" dir="ltr">
                    <span>Email: {log.authEmail || 'none'}</span>
                    <span>·</span>
                    <span>UID: {log.authUid ? `${log.authUid.slice(0, 10)}...` : 'none'}</span>
                    <span>·</span>
                    <span>
                      Verified:{' '}
                      {log.emailVerified === null ? 'unknown' : log.emailVerified ? 'true' : 'false'}
                    </span>
                  </div>
                </div>

                {log.rawJson && (
                  <details className="text-[11px]">
                    <summary className="cursor-pointer font-semibold text-slate-600 dark:text-slate-300 hover:text-[#a8832f]">
                      عرض التفاصيل التقنية الكاملة (JSON)
                    </summary>
                    <pre
                      dir="ltr"
                      className="mt-2 p-2.5 rounded-lg bg-slate-900 text-slate-100 overflow-x-auto text-[11px] leading-relaxed"
                    >
                      {(() => {
                        try {
                          return JSON.stringify(JSON.parse(log.rawJson), null, 2);
                        } catch {
                          return log.rawJson;
                        }
                      })()}
                    </pre>
                  </details>
                )}
              </article>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};
