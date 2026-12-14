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
    setAuthBusy(true);
    try {
      if (user) {
        await onSignOut();
      } else {
        await onSignIn();
      }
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
          short: 'متزامن',
          tone: 'text-emerald-700 dark:text-emerald-400',
        };
      case 'syncing':
        return {
          icon: RefreshCw,
          short: 'جاري المزامنة',
          text: pendingCount > 0 ? `جاري مزامنة ${pendingCount} عملية...` : 'جاري المزامنة...',
          tone: 'text-amber-700 dark:text-amber-400',
        };
      case 'offline':
        return {
          icon: CloudOff,
          short: 'بدون إنترنت',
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
          short: 'تعذرت المزامنة',
          tone: 'text-rose-700 dark:text-rose-400',
        };
      default:
        return {
          icon: CloudOff,
          short: 'محفوظ محلياً',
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

  return (
    <>
      <div>
        <div className="lg-statusbar">
          {/* حالة المزامنة: الضغط عليها يزامن فوراً */}
          <button
            type="button"
            disabled={!user || syncState === 'offline' || syncState === 'syncing' || manualSyncing}
            onClick={() => void handleManualSyncClick()}
            title={syncInfo.text}
            aria-label={user && syncState !== 'offline' ? `${syncInfo.text}، اضغط للمزامنة الآن` : syncInfo.text}
            className={`lg-status-sync ${syncInfo.tone}`}
          >
            <SyncIcon className={`w-4 h-4 shrink-0 ${syncState === 'syncing' || manualSyncing ? 'animate-spin' : ''}`} />
            <span className="truncate">
              {manualSyncing ? 'جاري المزامنة' : syncInfo.short}
              {pendingCount > 0 && ` (${pendingCount})`}
            </span>
            {user && syncState === 'synced' && !manualSyncing && <RefreshCw className="w-3 h-3 shrink-0 opacity-60" />}
          </button>

          {!isInstalled && (isInstallable || isIOS) && (
            <button
              type="button"
              onClick={() => (isInstallable ? void install() : setShowIOSGuide(true))}
              aria-label="تثبيت التطبيق"
              title="تثبيت التطبيق"
              className="lg-status-btn text-[#a8832f] dark:text-[#e8cf8b]"
            >
              <Download className="w-4 h-4" />
            </button>
          )}

          {onOpenSyncStatus && (
            <button
              type="button"
              onClick={onOpenSyncStatus}
              aria-label="التشخيص"
              title="التشخيص"
              className={`lg-status-btn ${errorLogsCount > 0 || syncState === 'error' ? 'text-rose-600 dark:text-rose-400' : ''}`}
            >
              <Activity className="w-4 h-4" />
              {errorLogsCount > 0 && <span className="lg-status-badge">{errorLogsCount}</span>}
            </button>
          )}

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'التبديل للوضع الفاتح' : 'التبديل للوضع الداكن'}
            title={theme === 'dark' ? 'الوضع الفاتح' : 'الوضع الداكن'}
            className="lg-status-btn text-[#a8832f] dark:text-[#e8cf8b]"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          <button
            type="button"
            disabled={authBusy}
            onClick={() => void handleAuthClick()}
            title={user?.email ?? undefined}
            className="lg-status-account"
          >
            {user ? (
              <>
                <span className="truncate max-w-[88px] sm:max-w-[220px]" dir="ltr">
                  {user.email?.split('@')[0] || 'حساب'}
                </span>
                <span className="text-[#a8832f] dark:text-[#e8cf8b]">خروج</span>
                <LogOut className="w-3.5 h-3.5 shrink-0 text-[#c9a24b]" />
              </>
            ) : (
              <>
                <LogIn className="w-3.5 h-3.5 shrink-0 text-[#c9a24b]" />
                <span>ربط الحساب</span>
              </>
            )}
          </button>
        </div>

        {(authError || syncError || (user && !user.emailVerified)) && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 pb-2.5">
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
