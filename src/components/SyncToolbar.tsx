import React, { useState } from 'react';
import { User } from 'firebase/auth';
import {
  Activity,
  AlertCircle,
  Cloud,
  CloudOff,
  Copy,
  Download,
  ExternalLink,
  LogIn,
  LogOut,
  Moon,
  RefreshCw,
  Sun,
  X,
} from 'lucide-react';
import firebaseConfig from '../../firebase-applet-config.json';
import { SyncState } from '../types/optics';
import { AuthErrorSummary } from '../utils/optics';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface SyncToolbarProps {
  variant?: 'bar' | 'card';
  user: User | null;
  syncState: SyncState;
  syncError: string | null;
  authError: AuthErrorSummary | null;
  pendingCount: number;
  errorLogsCount?: number;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onManualSync: () => Promise<void>;
  onOpenSyncStatus?: () => void;
  onDismissAuthError: () => void;
  onToast: (msg: string) => void;
}

export const SyncToolbar: React.FC<SyncToolbarProps> = ({
  variant = 'bar',
  user,
  syncState,
  syncError,
  authError,
  pendingCount,
  errorLogsCount = 0,
  theme,
  onToggleTheme,
  onSignIn,
  onSignOut,
  onManualSync,
  onOpenSyncStatus,
  onDismissAuthError,
  onToast,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [confirmingSignOut, setConfirmingSignOut] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [manualSyncing, setManualSyncing] = useState(false);

  const handleManualSyncClick = async () => {
    if (manualSyncing) return;
    setManualSyncing(true);
    try {
      await onManualSync();
      onToast('تمت مراجعة ومزامنة البيانات مع السحابة');
    } catch {
      onToast('تعذر إتمام المزامنة، أعد المحاولة');
    } finally {
      setManualSyncing(false);
    }
  };

  const handleCopyHostname = async (hostname: string) => {
    try {
      await navigator.clipboard.writeText(hostname);
      onToast(`تم نسخ النطاق: ${hostname}`);
    } catch {
      onToast(hostname);
    }
  };

  const handleAuthClick = async () => {
    if (user) {
      setConfirmingSignOut(true);
      return;
    }
    setAuthBusy(true);
    try {
      await onSignIn();
    } finally {
      setAuthBusy(false);
    }
  };

  const handleConfirmSignOut = async () => {
    setAuthBusy(true);
    try {
      await onSignOut();
      setConfirmingSignOut(false);
    } finally {
      setAuthBusy(false);
    }
  };

  const renderSyncLabel = () => {
    switch (syncState) {
      case 'synced':
        return {
          icon: Cloud,
          text: 'متزامن مع كل الأجهزة',
          tone: 'text-emerald-700 dark:text-emerald-400',
        };
      case 'syncing':
        return {
          icon: RefreshCw,
          text: pendingCount > 0 ? `جاري مزامنة ${pendingCount} عملية...` : 'جاري المزامنة...',
          tone: 'text-amber-700 dark:text-amber-400',
        };
      case 'offline':
        return {
          icon: CloudOff,
          text:
            pendingCount > 0
              ? `بدون إنترنت · ${pendingCount} تعديل محفوظ محلياً`
              : 'وضع عدم الاتصال · يعمل محلياً وسيُزامَن تلقائياً',
          tone: 'text-amber-700 dark:text-amber-400',
        };
      case 'error':
        return {
          icon: CloudOff,
          text: 'تعذر الاتصال بالسحابة · محفوظ محلياً',
          tone: 'text-rose-700 dark:text-rose-400',
        };
      default:
        return {
          icon: CloudOff,
          text:
            pendingCount > 0
              ? `محفوظ على هذا الجهاز (${pendingCount} بانتظار تسجيل الدخول)`
              : 'محفوظ على هذا الجهاز · سجّل الدخول للمزامنة عبر الأجهزة',
          tone: 'text-slate-600 dark:text-slate-300',
        };
    }
  };

  const syncInfo = renderSyncLabel();
  const SyncIcon = syncInfo.icon;

  const isCard = variant === 'card';
  const outerClassName = isCard
    ? 'rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 sm:p-5 space-y-3'
    : 'border-b border-slate-200/70 dark:border-slate-800/80 bg-[#e9f4fb]/70 dark:bg-[#13212e]/70';
  const innerClassName = isCard
    ? 'flex flex-wrap items-center justify-between gap-3 text-xs'
    : 'max-w-7xl mx-auto px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-xs';
  const alertWrapperClassName = isCard ? '' : 'max-w-7xl mx-auto px-4 sm:px-6 pb-2.5';

  return (
    <>
      <div className={outerClassName}>
        {isCard && (
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm sm:text-base font-extrabold flex items-center gap-2 text-slate-900 dark:text-slate-100">
              <Cloud className="w-4 h-4 text-[#c9a24b]" />
              <span>الحساب والمزامنة السحابية والمظهر</span>
            </h2>
          </div>
        )}

        <div className={innerClassName}>
          {/* Real connectivity & Firebase sync telemetry */}
          <div className={`flex flex-wrap items-center gap-2 font-medium ${syncInfo.tone}`}>
            <SyncIcon
              className={`w-4 h-4 shrink-0 ${syncState === 'syncing' ? 'animate-spin' : ''}`}
            />
            <span>{syncInfo.text}</span>
            {user && syncState !== 'offline' && (
              <button
                type="button"
                disabled={manualSyncing || syncState === 'syncing'}
                onClick={() => void handleManualSyncClick()}
                className="inline-flex items-center gap-1 underline hover:opacity-80 disabled:opacity-50 font-semibold cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className={`w-3 h-3 ${manualSyncing ? 'animate-spin' : ''}`} />
                <span>{manualSyncing ? 'جاري المزامنة...' : 'مزامنة الآن'}</span>
              </button>
            )}
            {onOpenSyncStatus && (
              <button
                type="button"
                onClick={onOpenSyncStatus}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  syncState === 'error' || errorLogsCount > 0
                    ? 'border-rose-300 dark:border-rose-700 bg-rose-100/80 dark:bg-rose-950/50 text-rose-800 dark:text-rose-200 hover:bg-rose-200/80'
                    : pendingCount > 0
                    ? 'border-amber-300 dark:border-amber-700 bg-amber-100/70 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 hover:bg-amber-200/70'
                    : 'border-slate-300/80 dark:border-slate-700 bg-white/80 dark:bg-[#192b3b] text-slate-700 dark:text-slate-200 hover:border-[#c9a24b]'
                }`}
              >
                <Activity className="w-3.5 h-3.5 shrink-0" />
                <span>التشخيص</span>
                {(errorLogsCount > 0 || pendingCount > 0) && (
                  <span className="tabular-nums">
                    ({errorLogsCount > 0 ? `${errorLogsCount} خطأ` : `${pendingCount} معلق`})
                  </span>
                )}
              </button>
            )}
          </div>

          {/* Account, PWA Install & Theme Controls */}
          <div className="flex items-center gap-2 flex-wrap">
            {!isInstalled && isInstallable && (
              <button
                type="button"
                onClick={() => void install()}
                className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#c9a24b]/15 hover:bg-[#c9a24b]/25 text-[#8f6c1e] dark:text-[#e8cf8b] font-semibold inline-flex items-center gap-1.5 shadow-xs transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>تثبيت التطبيق</span>
              </button>
            )}

            {!isInstalled && !isInstallable && isIOS && (
              <button
                type="button"
                onClick={() => setShowIOSGuide(true)}
                className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-semibold inline-flex items-center gap-1.5 hover:bg-white/60 dark:hover:bg-slate-800 shadow-xs transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>تثبيت على iPhone</span>
              </button>
            )}

            <button
              type="button"
              disabled={authBusy}
              onClick={() => void handleAuthClick()}
              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white dark:bg-[#192b3b] border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:border-[#c9a24b] font-semibold inline-flex items-center gap-1.5 shadow-xs transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              {user ? (
                <>
                  <LogOut className="w-3.5 h-3.5 text-[#c9a24b]" />
                  <span className="max-w-[160px] truncate" dir="ltr">
                    {user.email || 'حساب متصل'}
                  </span>
                  <span className="text-slate-400">·</span>
                  <span>تسجيل خروج</span>
                </>
              ) : (
                <>
                  <LogIn className="w-3.5 h-3.5 text-[#c9a24b]" />
                  <span>ربط الحساب عبر الأجهزة</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? 'التبديل للوضع الفاتح' : 'التبديل للوضع الداكن'}
              title={theme === 'dark' ? 'الوضع الفاتح' : 'الوضع الداكن'}
              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white dark:bg-[#192b3b] border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-[#c9a24b] inline-flex items-center justify-center gap-1.5 shadow-xs transition-all active:scale-[0.98] cursor-pointer font-semibold"
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="w-4 h-4 text-[#c9a24b]" />
                  {isCard && <span>الوضع الفاتح</span>}
                </>
              ) : (
                <>
                  <Moon className="w-4 h-4 text-[#8f6c1e]" />
                  {isCard && <span>الوضع الداكن</span>}
                </>
              )}
            </button>
          </div>
        </div>

        {(authError || syncError || (user && !user.emailVerified)) && (
          <div className={alertWrapperClassName}>
            <div
              role="alert"
              className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/45 px-3.5 py-2.5 text-xs text-rose-900 dark:text-rose-200 flex flex-wrap items-center justify-between gap-2.5"
            >
              <div className="flex items-start gap-2 min-w-0">
                <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                <div className="space-y-0.5 min-w-0">
                  <p className="font-bold">
                    {authError
                      ? authError.title
                      : user && !user.emailVerified
                      ? 'بريد هذا الحساب غير مُفعّل للمزامنة السحابية'
                      : 'تعذر إتمام المزامنة مع السحابة'}
                  </p>
                  <p className="opacity-90 break-words">
                    {authError
                      ? authError.details
                      : user && !user.emailVerified
                      ? 'سجّل الدخول بحساب Google مُفعّل لتفعيل المزامنة بين الأجهزة.'
                      : syncError}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {onOpenSyncStatus && (
                  <button
                    type="button"
                    onClick={onOpenSyncStatus}
                    className="min-h-[34px] px-3 py-1 rounded-lg bg-rose-700 hover:bg-rose-800 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Activity className="w-3.5 h-3.5" />
                    <span>فتح تشخيص المزامنة</span>
                  </button>
                )}
                {authError?.isUnauthorizedDomain && (
                  <a
                    href={`https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/settings`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[34px] px-3 py-1 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-bold inline-flex items-center gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>فتح إعدادات Firebase</span>
                  </a>
                )}
                {authError?.isUnauthorizedDomain && authError.hostname && (
                  <button
                    type="button"
                    onClick={() => void handleCopyHostname(authError.hostname)}
                    className="min-h-[34px] px-3 py-1 rounded-lg bg-rose-700 hover:bg-rose-800 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>نسخ النطاق ({authError.hostname})</span>
                  </button>
                )}
                {authError && (
                  <button
                    type="button"
                    onClick={onDismissAuthError}
                    aria-label="إغلاق تنبيه الخطأ"
                    className="min-h-[34px] min-w-[34px] rounded-lg hover:bg-rose-200/60 dark:hover:bg-rose-900/50 grid place-items-center cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {confirmingSignOut && user && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="تأكيد تسجيل الخروج"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
          onClick={() => !authBusy && setConfirmingSignOut(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#15232f] border border-slate-200 dark:border-slate-700 p-5 sm:p-6 shadow-xl space-y-4 text-right"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <span className="w-10 h-10 rounded-xl bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 grid place-items-center shrink-0">
                <LogOut className="w-5 h-5" />
              </span>
              <div className="space-y-1 min-w-0">
                <h3 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
                  هل تريد تسجيل الخروج؟
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  سيتم تسجيل خروج الحساب{' '}
                  <span dir="ltr" className="font-mono-num font-bold">
                    {user.email || 'المتصل حالياً'}
                  </span>
                  ، وستبقى بياناتك محفوظة بأمان.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                disabled={authBusy}
                onClick={() => void handleConfirmSignOut()}
                className="flex-1 min-h-[44px] px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 transition-colors"
              >
                <LogOut className="w-4 h-4" />
                <span>{authBusy ? 'جاري تسجيل الخروج...' : 'تأكيد تسجيل الخروج'}</span>
              </button>
              <button
                type="button"
                disabled={authBusy}
                onClick={() => setConfirmingSignOut(false)}
                className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#192b3b] text-slate-700 dark:text-slate-200 hover:border-[#c9a24b] text-sm font-semibold cursor-pointer disabled:opacity-60"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}

      {showIOSGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setShowIOSGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#15232f] border border-slate-200 dark:border-slate-800 p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-bold mb-2">تثبيت Mido Optics على iPhone / iPad</h3>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed mb-4">
              1. اضغط على زر <strong>المشاركة (Share)</strong> في شريط Safari.
              <br />
              2. اختر <strong>إضافة إلى الشاشة الرئيسية (Add to Home Screen)</strong> للعمل بدون إنترنت في أي وقت.
            </p>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="w-full min-h-[44px] rounded-xl bg-[#c9a24b] text-white font-semibold text-sm cursor-pointer"
            >
              فهمت
            </button>
          </div>
        </div>
      )}
    </>
  );
};
