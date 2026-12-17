import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  CloudOff,
  Download,
  RefreshCw,
  Upload,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type { SyncStatus } from '../types/inventory';
import { PWAInstallButton } from './PWAInstallButton';

declare global {
  interface Window {
    __PWA_OFFLINE_READY__?: boolean;
  }
}

interface CloudSyncViewProps {
  user: User | null;
  syncStatus?: SyncStatus;
  syncError: string;
  isOnline: boolean;
  onPushNow: () => Promise<void>;
  onPullFromCloud?: () => Promise<void>;
  onExportBackup: () => void;
  onImportBackup: (file: File) => Promise<{ ok: boolean; message: string }>;
}

export function CloudSyncView({
  user,
  syncStatus = 'local',
  syncError,
  isOnline,
  onPushNow,
  onPullFromCloud,
  onExportBackup,
  onImportBackup,
}: CloudSyncViewProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [feedback, setFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [pendingRestoreFile, setPendingRestoreFile] = useState<File | null>(null);
  const [offlineReady, setOfflineReady] = useState(() => {
    if (typeof window === 'undefined') return false;
    return Boolean(window.__PWA_OFFLINE_READY__ || navigator.serviceWorker?.controller);
  });

  useEffect(() => {
    const handleReady = () => setOfflineReady(true);
    window.addEventListener('pwa-offline-ready', handleReady);
    return () => window.removeEventListener('pwa-offline-ready', handleReady);
  }, []);

  const handlePush = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      await onPushNow();
      setFeedback({
        type: 'ok',
        text: isOnline
          ? 'تم تحديث السحابة ومزامنة جميع البيانات على كل الأجهزة بنجاح.'
          : 'البيانات محفوظة محليًا الآن وستتم مزامنتها تلقائيًا فور عودة الإنترنت.',
      });
    } catch (e) {
      setFeedback({
        type: 'err',
        text: e instanceof Error ? e.message : 'تعذر الرفع إلى السحابة',
      });
    } finally {
      setBusy(false);
    }
  };

  const handlePull = async () => {
    if (!onPullFromCloud) return;
    setBusy(true);
    setFeedback(null);
    try {
      await onPullFromCloud();
      setFeedback({
        type: 'ok',
        text: 'تم سحب أحدث نسخة من مخزن العدسات المشترك بنجاح.',
      });
    } catch (e) {
      setFeedback({
        type: 'err',
        text: e instanceof Error ? e.message : 'تعذر التحديث من السحابة',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleFileSelected = (file: File | undefined) => {
    if (!file) return;
    setFeedback(null);
    setPendingRestoreFile(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleConfirmRestore = async () => {
    if (!pendingRestoreFile) return;
    const file = pendingRestoreFile;
    setPendingRestoreFile(null);
    setBusy(true);
    setFeedback(null);
    const res = await onImportBackup(file);
    setFeedback({ type: res.ok ? 'ok' : 'err', text: res.message });
    setBusy(false);
  };

  return (
    <section className="space-y-6 max-w-2xl">
      <div className="space-y-1">
        <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
          المزامنة بين الأجهزة والنسخ الاحتياطي (JSON)
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          يتزامن مخزن العدسات لحظيًا بين جميع الأجهزة المسجلة بحسابات الإدارة المعتمدة، مع إمكانية حفظ أو استرجاع نسخة احتياطية JSON.
        </p>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div
          className={`flex items-start gap-2.5 text-xs sm:text-sm px-3.5 py-2.5 rounded-lg border ${
            user && isOnline && syncStatus !== 'error'
              ? 'bg-blue-50/70 dark:bg-blue-950/30 border-blue-200 dark:border-blue-900/60 text-blue-800 dark:text-blue-200'
              : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
          }`}
        >
          {user && isOnline ? (
            <Cloud className="w-4 h-4 shrink-0 mt-0.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
          ) : (
            <CloudOff className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
          )}
          <div className="space-y-0.5">
            <div className="font-semibold">
              {user
                ? isOnline
                  ? syncStatus === 'syncing' || syncStatus === 'connecting'
                    ? 'جاري مزامنة مخزن العدسات الموحد...'
                    : syncStatus === 'error'
                      ? 'تعذر الاتصال اللحظي بمخزن السحابة'
                      : 'المزامنة الموحدة مفعّلة على جميع الأجهزة'
                  : 'أنت الآن في وضع الأوفلاين — التعديلات محفوظة وستُرفع عند عودة الإنترنت'
                : 'سجّل الدخول بحساب الإدارة المعتمد لتفعيل المزامنة بين الأجهزة'}
            </div>
            {user?.email && (
              <div className="text-xs opacity-85">
                الحساب الحالي:{' '}
                <span dir="ltr" className="font-mono font-medium">
                  {user.email}
                </span>
              </div>
            )}
          </div>
        </div>

        {offlineReady && (
          <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 px-3 py-2 rounded-lg">
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>التطبيق مخزّن على الجهاز وجاهز للعمل بدون إنترنت (أوفلاين).</span>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onExportBackup}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-100 rounded-lg transition-colors"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            <span>حفظ نسخة احتياطية</span>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium border border-slate-200 dark:border-slate-700 hover:border-blue-500 text-slate-800 dark:text-slate-200 rounded-lg transition-colors"
          >
            <Upload className="w-4 h-4" aria-hidden="true" />
            <span>استرجاع نسخة (.json)</span>
          </button>

          {user && (
            <>
              <button
                type="button"
                disabled={busy || !isOnline}
                onClick={handlePush}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white rounded-lg transition-colors"
              >
                <RefreshCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span>{isOnline ? 'مزامنة الآن' : 'سيتم التزامن تلقائيًا'}</span>
              </button>

              {onPullFromCloud && (
                <button
                  type="button"
                  disabled={busy || !isOnline}
                  onClick={handlePull}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/40 disabled:opacity-60 rounded-lg transition-colors"
                >
                  <Cloud className="w-4 h-4" aria-hidden="true" />
                  <span>تحديث من السحابة</span>
                </button>
              )}
            </>
          )}

          <PWAInstallButton variant="card" />

          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(e) => handleFileSelected(e.target.files?.[0])}
          />
        </div>

        {(syncError || feedback) && (
          <div
            role={feedback?.type === 'err' || syncError ? 'alert' : 'status'}
            className={`text-sm p-3.5 rounded-lg border flex items-start gap-2 ${
              feedback?.type === 'ok' && !syncError
                ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                : 'bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200'
            }`}
          >
            {feedback?.type === 'ok' && !syncError && (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            )}
            <span>{syncError || feedback?.text}</span>
          </div>
        )}

        {pendingRestoreFile && (
          <div
            role="alertdialog"
            aria-labelledby="restore-confirm-title"
            className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 space-y-3"
          >
            <p id="restore-confirm-title" className="text-sm font-medium text-amber-950 dark:text-amber-200">
              استرجاع الملف{' '}
              <strong dir="ltr" className="font-mono">
                {pendingRestoreFile.name}
              </strong>{' '}
              سيستبدل بيانات المخزن الحالية{' '}
              {user ? 'وسيستبدل البيانات المحفوظة على السحابة بالكامل' : 'على هذا الجهاز'}. هل تريد المتابعة؟
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleConfirmRestore()}
                className="px-3.5 py-1.5 text-sm font-medium bg-amber-600 hover:bg-amber-700 text-white rounded-lg transition-colors disabled:opacity-60"
              >
                تأكيد الاسترجاع والاستبدال
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setPendingRestoreFile(null)}
                className="px-3 py-1.5 text-sm font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors"
              >
                إلغاء
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
