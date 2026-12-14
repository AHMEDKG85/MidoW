import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  AlertCircle,
  ArrowRight,
  Glasses,
  Lock,
  LogIn,
  LogOut,
  Moon,
  ShieldAlert,
  Sun,
} from 'lucide-react';
import { auth, signInWithGoogle, signOutUser } from '../lib/firebase';
import { isAuthorizedAdminUser } from '../utils/adminAuth';
import { AuthErrorSummary, formatFirebaseAuthError } from '../utils/optics';
import { InventoryShell } from './components/InventoryShell';
import { useInventoryStore } from './hooks/useInventoryStore';
import { getInvDict } from './i18n';

function getInitialTheme(): 'light' | 'dark' {
  try {
    const saved = localStorage.getItem('mido_theme');
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // ignore storage error
  }
  return 'light';
}

interface InventoryWorkspaceProps {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

function InventoryWorkspace({ theme, onToggleTheme }: InventoryWorkspaceProps) {
  const store = useInventoryStore('inventory_website');
  const lang = store.settings.language;
  const dict = getInvDict(lang);

  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
  }, []);

  useEffect(() => {
    if (!toastMsg) return;
    const timer = window.setTimeout(() => setToastMsg(null), 3000);
    return () => window.clearTimeout(timer);
  }, [toastMsg]);

  const handleSignIn = async () => {
    try {
      await signInWithGoogle();
      showToast(lang === 'en' ? 'Signed in and syncing...' : 'تم تسجيل الدخول وجاري المزامنة...');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Sign-in failed');
    }
  };

  const handleSignOut = async () => {
    await signOutUser();
    showToast(lang === 'en' ? 'Signed out' : 'تم تسجيل الخروج');
  };

  return (
    <div
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
      className="min-h-screen flex flex-col bg-[#f3f9fd] dark:bg-[#0d1722] text-[#1d2733] dark:text-[#eef3f8]"
    >
      {/* Standalone Top Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 dark:border-slate-800 bg-white/95 dark:bg-[#101c28]/95 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#e8cf8b] via-[#c9a24b] to-[#a8832f] text-white grid place-items-center shadow-sm shrink-0">
              <Glasses className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <p className="text-xs sm:text-base font-extrabold truncate">
                {dict.brandName}
                <span className="hidden sm:inline"> · {lang === 'en' ? 'Inventory' : 'المخزون'}</span>
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {store.user?.email || (lang === 'en' ? 'Standalone Inventory Portal' : 'بوابة المخزون المستقلة')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <a
              href="/#inventory"
              aria-label={dict.backToOps}
              title={dict.backToOps}
              className="min-h-[38px] px-2.5 sm:px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-xs font-bold inline-flex items-center gap-1.5 hover:border-[#c9a24b]"
            >
              <ArrowRight className="w-3.5 h-3.5 text-[#c9a24b]" />
              <span className="hidden sm:inline">{dict.backToOps}</span>
            </a>

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label="Toggle theme"
              className="min-h-[38px] w-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] grid place-items-center cursor-pointer hover:border-[#c9a24b]"
            >
              {theme === 'dark' ? (
                <Sun className="w-4 h-4 text-[#e8cf8b]" />
              ) : (
                <Moon className="w-4 h-4 text-slate-700" />
              )}
            </button>

            {store.user ? (
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="min-h-[38px] px-2.5 sm:px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{lang === 'en' ? 'Sign out' : 'خروج'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleSignIn()}
                className="min-h-[38px] px-2.5 sm:px-3.5 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>{lang === 'en' ? 'Google Sign-In' : 'دخول Google'}</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 py-5 sm:py-6">
        <InventoryShell store={store} mode="standalone" onToast={showToast} />
      </main>

      {toastMsg && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 max-w-[calc(100vw-2rem)] px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs sm:text-sm font-semibold shadow-lg text-center"
        >
          {toastMsg}
        </div>
      )}
    </div>
  );
}

export function InventoryApp() {
  const [theme, setTheme] = useState<'light' | 'dark'>(getInitialTheme);
  const [authReady, setAuthReady] = useState(false);
  const [authUser, setAuthUser] = useState<User | null>(() => auth.currentUser);
  const [busy, setBusy] = useState(false);
  const [authError, setAuthError] = useState<AuthErrorSummary | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    root.setAttribute('data-theme', theme);
    try {
      localStorage.setItem('mido_theme', theme);
    } catch {
      // ignore storage error
    }
  }, [theme]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setAuthUser(u);
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const handleGateSignIn = async () => {
    setBusy(true);
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      const hostname = typeof window !== 'undefined' ? window.location.hostname : '';
      setAuthError(formatFirebaseAuthError(err, hostname));
    } finally {
      setBusy(false);
    }
  };

  const handleGateSignOut = async () => {
    setBusy(true);
    setAuthError(null);
    try {
      await signOutUser();
    } finally {
      setBusy(false);
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-[#f3f9fd] dark:bg-[#0d1722] text-[#1d2733] dark:text-[#eef3f8]">
        <div className="w-full max-w-sm rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-6 text-center space-y-3 shadow-sm">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#e8cf8b] to-[#a8832f] text-white grid place-items-center mx-auto">
            <Glasses className="w-6 h-6" />
          </div>
          <p className="text-sm font-bold">Mido Optics</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            جاري التحقق من صلاحية الدخول للمخزون...
          </p>
        </div>
      </div>
    );
  }

  if (isAuthorizedAdminUser(authUser)) {
    return <InventoryWorkspace theme={theme} onToggleTheme={toggleTheme} />;
  }

  const isWrongOrUnverified = Boolean(authUser);

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[#f3f9fd] dark:bg-[#0d1722] text-[#1d2733] dark:text-[#eef3f8]">
      <main className="w-full max-w-md rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-6 sm:p-7 shadow-sm space-y-5 text-center">
        <div className="flex items-center justify-between">
          <span className="text-xs font-extrabold tracking-wide text-[#a8832f] dark:text-[#e8cf8b]">
            Mido Optics · المخزون
          </span>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Toggle theme"
            className="min-h-[38px] w-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#1b3042] grid place-items-center cursor-pointer hover:border-[#c9a24b]"
          >
            {theme === 'dark' ? (
              <Sun className="w-4 h-4 text-[#e8cf8b]" />
            ) : (
              <Moon className="w-4 h-4 text-[#8f6c1e]" />
            )}
          </button>
        </div>

        <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-[#e8cf8b] via-[#c9a24b] to-[#a8832f] text-white grid place-items-center mx-auto shadow-sm">
          {isWrongOrUnverified ? (
            <ShieldAlert className="w-7 h-7" />
          ) : (
            <Lock className="w-7 h-7" />
          )}
        </div>

        <div className="space-y-2">
          <h1 className="text-lg sm:text-xl font-extrabold">
            {isWrongOrUnverified
              ? 'غير مصرح لهذا الحساب بالوصول للمخزون'
              : 'تسجيل دخول إدارة المخزون'}
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            {isWrongOrUnverified
              ? 'يرجى تسجيل الدخول بحساب الإدارة المعتمد للوصول إلى مخزون ميدو أوبتكس.'
              : 'بوابة المخزون مخصصة لإدارة المحل فقط. سجّل الدخول بحساب الإدارة المعتمد للمتابعة.'}
          </p>
        </div>

        {authError && (
          <div
            role="alert"
            className="rounded-2xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/45 p-3.5 text-right text-xs text-rose-900 dark:text-rose-200 flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">{authError.title}</p>
              <p className="opacity-90 break-words">{authError.details}</p>
            </div>
          </div>
        )}

        <div className="space-y-2.5 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleGateSignIn()}
            className="w-full min-h-[46px] px-4 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-sm font-bold inline-flex items-center justify-center gap-2 shadow-sm cursor-pointer disabled:opacity-60"
          >
            <LogIn className="w-4 h-4" />
            <span>
              {busy
                ? 'جاري تسجيل الدخول...'
                : isWrongOrUnverified
                  ? 'تبديل الحساب والدخول بحساب الإدارة'
                  : 'تسجيل الدخول بحساب Google المعتمد'}
            </span>
          </button>

          {isWrongOrUnverified && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleGateSignOut()}
              className="w-full min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#1b3042] text-slate-700 dark:text-slate-200 text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <LogOut className="w-4 h-4" />
              <span>تسجيل الخروج</span>
            </button>
          )}
        </div>
      </main>
    </div>
  );
}
