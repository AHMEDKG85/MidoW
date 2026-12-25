import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserX,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import {
  addAllowedAccount,
  type AllowedAccountRecord,
  listAllowedAccounts,
  removeAllowedAccount,
  setAllowedAccountEnabled,
  subscribeAllowedAccounts,
} from '../lib/allowedAccounts';
import { isOwnerAdminUser, OWNER_ADMIN_EMAIL, SYNCED_CO_ADMIN_EMAIL } from '../utils/adminAuth';

interface AllowedAccountsSectionProps {
  uiLanguage?: 'ar' | 'en';
  onToast: (msg: string) => void;
}

export const AllowedAccountsSection: React.FC<AllowedAccountsSectionProps> = ({
  uiLanguage = 'ar',
  onToast,
}) => {
  const isEn = uiLanguage === 'en';
  const isOwner = isOwnerAdminUser(auth.currentUser);

  const [accounts, setAccounts] = useState<AllowedAccountRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [emailInput, setEmailInput] = useState('');
  const [labelInput, setLabelInput] = useState('');

  const loadAccounts = useCallback(async () => {
    if (!isOwner) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const list = await listAllowedAccounts();
      setAccounts(list);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setErrorMsg(
        msg.toLowerCase().includes('permission')
          ? isEn
            ? 'Firestore rules need to be published on Firebase Console to manage allowed accounts.'
            : 'يلزم نشر قواعد firestore.rules المحدّثة على Firebase Console لتفعيل قائمة الحسابات المسموحة.'
          : msg
      );
    } finally {
      setLoading(false);
    }
  }, [isEn, isOwner]);

  useEffect(() => {
    if (!isOwner) return;
    setLoading(true);
    setErrorMsg(null);
    const unsub = subscribeAllowedAccounts(
      (list) => {
        setAccounts(list);
        setLoading(false);
      },
      (err) => {
        const msg = err.message || String(err);
        setErrorMsg(
          msg.toLowerCase().includes('permission')
            ? isEn
              ? 'Firestore rules need to be published on Firebase Console to manage allowed accounts.'
              : 'يلزم نشر قواعد firestore.rules المحدّثة على Firebase Console لتفعيل قائمة الحسابات المسموحة.'
            : msg
        );
        setLoading(false);
      }
    );
    return () => unsub();
  }, [isEn, isOwner]);

  if (!isOwner) return null;

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSaving(true);
    try {
      const created = await addAllowedAccount({
        email: emailInput,
        label: labelInput,
      });
      setAccounts((prev) => [created, ...prev.filter((item) => item.id !== created.id)]);
      setEmailInput('');
      setLabelInput('');
      onToast(
        isEn
          ? `Added ${created.email} to allowed accounts.`
          : `تمت إضافة ${created.email} إلى الحسابات المسموح لها بالدخول.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (item: AllowedAccountRecord) => {
    setBusyId(item.id);
    setErrorMsg(null);
    try {
      await setAllowedAccountEnabled(item.id, !item.enabled);
      setAccounts((prev) =>
        prev.map((acc) => (acc.id === item.id ? { ...acc, enabled: !item.enabled } : acc))
      );
      onToast(
        !item.enabled
          ? isEn
            ? `Enabled ${item.email}.`
            : `تم تفعيل دخول ${item.email}.`
          : isEn
          ? `Disabled ${item.email}.`
          : `تم إيقاف دخول ${item.email}.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (item: AllowedAccountRecord) => {
    setBusyId(item.id);
    setErrorMsg(null);
    try {
      await removeAllowedAccount(item.id);
      setAccounts((prev) => prev.filter((acc) => acc.id !== item.id));
      setConfirmDeleteId(null);
      onToast(
        isEn
          ? `Removed ${item.email}.`
          : `تم حذف ${item.email} ومنعه من الدخول.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section
      aria-label={isEn ? 'Allowed Google Accounts' : 'الحسابات المصرّح لها بالدخول'}
      className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 sm:p-5 space-y-4 shadow-sm"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-[#e3f2fb] dark:bg-[#1b3042] text-[#a8832f] dark:text-[#e8cf8b] grid place-items-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-extrabold text-[#1d2733] dark:text-[#eef3f8]">
              {isEn ? 'Allowed Google Accounts' : 'الحسابات المصرّح لها بالدخول فقط'}
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
              {isEn
                ? 'Only the owner account and the verified Google accounts listed below can sign in.'
                : 'لا يستطيع أي حساب Google تسجيل الدخول للبرنامج إلا حساب المالك الرئيسي والحسابات التي تضيفها هنا فقط.'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadAccounts()}
          disabled={loading}
          className="min-h-[36px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#1b3042] text-xs font-bold inline-flex items-center gap-1.5 hover:border-[#c9a24b] disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>{isEn ? 'Refresh' : 'تحديث'}</span>
        </button>
      </div>

      {/* Add account form */}
      <form
        onSubmit={(e) => void handleAdd(e)}
        className="grid grid-cols-1 sm:grid-cols-[1fr_200px_auto] gap-2.5"
      >
        <input
          type="email"
          dir="ltr"
          required
          value={emailInput}
          onChange={(e) => setEmailInput(e.target.value)}
          placeholder="example@gmail.com"
          aria-label={isEn ? 'Google email address' : 'بريد Google / Gmail'}
          className="min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#0d1722] text-xs sm:text-sm font-medium focus:outline-none focus:border-[#c9a24b]"
        />
        <input
          type="text"
          maxLength={60}
          value={labelInput}
          onChange={(e) => setLabelInput(e.target.value)}
          placeholder={isEn ? 'Name / Role (optional)' : 'الاسم / المسمى (اختياري)'}
          aria-label={isEn ? 'Account label' : 'اسم أو ملاحظة الحساب'}
          className="min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#0d1722] text-xs sm:text-sm focus:outline-none focus:border-[#c9a24b]"
        />
        <button
          type="submit"
          disabled={saving || !emailInput.trim()}
          className="min-h-[42px] px-4 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] hover:from-[#e3c26e] hover:to-[#977427] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 shadow-sm disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
        >
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
          <span>{isEn ? 'Add Account' : 'إضافة حساب'}</span>
        </button>
      </form>

      {errorMsg && (
        <div
          role="alert"
          className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3 py-2.5 text-xs text-rose-800 dark:text-rose-200 flex items-start gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span className="break-words">{errorMsg}</span>
        </div>
      )}

      {/* Owner pinned row */}
      <div className="space-y-2">
        <div className="rounded-xl border border-[#c9a24b]/45 bg-[#fcf8ec] dark:bg-[#232119] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 flex items-center gap-2.5">
            <Lock className="w-4 h-4 text-[#a8832f] dark:text-[#e8cf8b] shrink-0" />
            <div className="min-w-0">
              <p dir="ltr" className="text-xs sm:text-sm font-mono-num font-bold text-[#1d2733] dark:text-[#eef3f8] truncate">
                {OWNER_ADMIN_EMAIL}
              </p>
              <p className="text-[11px] text-[#8f6c1e] dark:text-[#e8cf8b] font-semibold">
                {isEn ? 'Primary Owner (always allowed)' : 'المالك الرئيسي (مسموح دائماً ولا يمكن حذفه)'}
              </p>
            </div>
          </div>
          <span className="px-2.5 py-1 rounded-lg bg-[#a8832f]/15 text-[#8f6c1e] dark:text-[#e8cf8b] text-[11px] font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>{isEn ? 'Owner' : 'رئيسي'}</span>
          </span>
        </div>

        {/* Pre-authorized synced co-admin pinned row */}
        <div className="rounded-xl border border-emerald-300/60 dark:border-emerald-800/70 bg-emerald-50/60 dark:bg-emerald-950/25 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 flex items-center gap-2.5">
            <UserCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <div className="min-w-0">
              <p dir="ltr" className="text-xs sm:text-sm font-mono-num font-bold text-[#1d2733] dark:text-[#eef3f8] truncate">
                {SYNCED_CO_ADMIN_EMAIL}
              </p>
              <p className="text-[11px] text-emerald-700 dark:text-emerald-300 font-semibold">
                {isEn
                  ? 'Pre-authorized account with real-time shop sync'
                  : 'حساب معتمد بمزامنة فورية لجميع بيانات المحل'}
              </p>
            </div>
          </div>
          <span className="px-2.5 py-1 rounded-lg bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>{isEn ? 'Synced Admin' : 'معتمد للمزامنة'}</span>
          </span>
        </div>

        {/* Added accounts list */}
        {loading && accounts.length === 0 ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-4 text-center text-xs text-slate-500 dark:text-slate-400">
            {isEn ? 'Loading allowed accounts...' : 'جاري تحميل الحسابات المضافة...'}
          </div>
        ) : accounts.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 px-3 py-4 text-center text-xs text-slate-500 dark:text-slate-400">
            {isEn
              ? 'No extra accounts added yet. Only the pre-authorized accounts above can sign in.'
              : 'لم تُضَف حسابات إضافية بعد. الدخول محصور حالياً في الحسابات المعتمدة أعلاه فقط.'}
          </div>
        ) : (
          accounts.map((acc) => {
            const isBusy = busyId === acc.id;
            const confirming = confirmDeleteId === acc.id;
            return (
              <div
                key={acc.id}
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f8fbfd] dark:bg-[#101c28] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2"
              >
                <div className="min-w-0 flex items-center gap-2.5">
                  {acc.enabled ? (
                    <UserCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  ) : (
                    <UserX className="w-4 h-4 text-slate-400 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <p
                      dir="ltr"
                      className={`text-xs sm:text-sm font-mono-num font-bold truncate ${
                        acc.enabled
                          ? 'text-[#1d2733] dark:text-[#eef3f8]'
                          : 'text-slate-500 dark:text-slate-400 line-through'
                      }`}
                    >
                      {acc.email}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {acc.label || (acc.enabled ? (isEn ? 'Allowed' : 'مسموح بالدخول') : (isEn ? 'Disabled' : 'موقوف مؤقتاً'))}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleToggle(acc)}
                    className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-bold border transition cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                      acc.enabled
                        ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                        : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-[#15232f] text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {acc.enabled
                      ? isEn
                        ? 'Disable'
                        : 'إيقاف'
                      : isEn
                      ? 'Enable'
                      : 'تفعيل'}
                  </button>

                  {confirming ? (
                    <>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDelete(acc)}
                        className="min-h-[34px] px-2.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold cursor-pointer whitespace-nowrap disabled:opacity-50"
                      >
                        {isEn ? 'Confirm' : 'تأكيد الحذف'}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setConfirmDeleteId(null)}
                        className="min-h-[34px] px-2 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer whitespace-nowrap"
                      >
                        {isEn ? 'Cancel' : 'إلغاء'}
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={isBusy}
                      aria-label={isEn ? `Delete ${acc.email}` : `حذف ${acc.email}`}
                      onClick={() => setConfirmDeleteId(acc.id)}
                      className="min-h-[34px] w-[34px] rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/35 text-rose-600 dark:text-rose-400 grid place-items-center hover:bg-rose-100 cursor-pointer disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
};
