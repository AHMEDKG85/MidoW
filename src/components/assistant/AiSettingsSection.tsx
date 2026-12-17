import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Bot,
  CheckCircle2,
  KeyRound,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Terminal,
  Volume2,
  Wifi,
  XCircle,
} from 'lucide-react';
import { auth } from '../../lib/firebase';
import {
  loadMidoAiPreferences,
  saveMidoAiPreferences,
} from '../../utils/assistantStorage';
import type {
  AiEventLogEntry,
  AiUsageSummary,
  AllowedChatModel,
  AllowedLiveVoice,
  MidoAiLanguagePref,
  MidoAiPreferences,
  MidoAiSpeedMode,
  ProviderHealthStatus,
} from '../../utils/midoAiTypes';

interface AiSettingsSectionProps {
  userId?: string | null;
  uiLanguage: 'ar' | 'en';
  onToast: (msg: string) => void;
}

interface StatusPayload {
  ok: boolean;
  defaultModel: AllowedChatModel;
  liveModel: string;
  transcribeModel: string;
  ttsModel: string;
  usage: AiUsageSummary;
  providers: ProviderHealthStatus[];
}

interface TestResultItem {
  id: ProviderHealthStatus['id'];
  ok: boolean;
  latencyMs: number;
  messageAr: string;
  messageEn: string;
}

export const AiSettingsSection: React.FC<AiSettingsSectionProps> = ({
  userId,
  uiLanguage,
  onToast,
}) => {
  const isEn = uiLanguage === 'en';
  const effectiveUid = userId ?? auth.currentUser?.uid ?? null;

  const [prefs, setPrefs] = useState<MidoAiPreferences>(() => loadMidoAiPreferences(effectiveUid));
  const [statusData, setStatusData] = useState<StatusPayload | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResults, setTestResults] = useState<TestResultItem[] | null>(null);
  const [logs, setLogs] = useState<AiEventLogEntry[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [showLogs, setShowLogs] = useState(false);
  const [statusError, setStatusError] = useState('');

  useEffect(() => {
    setPrefs(loadMidoAiPreferences(effectiveUid));
  }, [effectiveUid]);

  const getAuthHeaders = useCallback(async () => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const token = await auth.currentUser?.getIdToken().catch(() => undefined);
    if (token) headers.Authorization = `Bearer ${token}`;
    return headers;
  }, []);

  const fetchStatus = useCallback(async () => {
    setLoadingStatus(true);
    setStatusError('');
    try {
      const res = await fetch('/api/assistant/status', {
        headers: await getAuthHeaders(),
      });
      const data = (await res.json().catch(() => null)) as StatusPayload | { error?: string } | null;
      if (!res.ok || !data || !('providers' in data)) {
        throw new Error(
          (data as { error?: string } | null)?.error ||
            (isEn ? 'Unable to load AI status' : 'تعذر تحميل حالة خدمات الذكاء الاصطناعي'),
        );
      }
      setStatusData(data);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingStatus(false);
    }
  }, [getAuthHeaders, isEn]);

  const fetchLogs = useCallback(async () => {
    setLoadingLogs(true);
    try {
      const res = await fetch('/api/assistant/logs?limit=20', {
        headers: await getAuthHeaders(),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        logs?: AiEventLogEntry[];
      } | null;
      if (res.ok && data?.ok && Array.isArray(data.logs)) {
        setLogs(data.logs);
      }
    } finally {
      setLoadingLogs(false);
    }
  }, [getAuthHeaders]);

  useEffect(() => {
    void fetchStatus();
  }, [fetchStatus]);

  const runConnectionTest = async () => {
    if (testing) return;
    setTesting(true);
    setStatusError('');
    try {
      const res = await fetch('/api/assistant/test', {
        method: 'POST',
        headers: await getAuthHeaders(),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        results?: TestResultItem[];
        error?: string;
      } | null;
      if (!res.ok || !data || !Array.isArray(data.results)) {
        throw new Error(
          data?.error || (isEn ? 'Connection test failed' : 'فشل اختبار الاتصال بالخدمات'),
        );
      }
      setTestResults(data.results);
      void fetchStatus();
      if (showLogs) void fetchLogs();
      onToast(
        data.ok
          ? isEn
            ? 'AI connection check completed'
            : 'تم فحص اتصال خدمات Mido AI'
          : isEn
            ? 'Some AI providers are not configured yet'
            : 'بعض الخدمات تحتاج ضبط مفاتيح الخادم',
      );
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : String(err));
    } finally {
      setTesting(false);
    }
  };

  const updatePref = <K extends keyof MidoAiPreferences>(key: K, value: MidoAiPreferences[K]) => {
    const next = { ...prefs, [key]: value };
    setPrefs(next);
    saveMidoAiPreferences(next, effectiveUid);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('mido-ai-prefs-updated', { detail: next }));
    }
  };

  return (
    <article
      aria-label={isEn ? 'Mido AI Assistant Settings' : 'إعدادات مساعد Mido AI الذكي'}
      className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 sm:p-6 space-y-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-base sm:text-lg font-extrabold flex items-center gap-2">
            <Bot className="w-5 h-5 text-[#c9a24b]" />
            <span>
              {isEn
                ? 'Mido AI Assistant & Live Voice Configuration'
                : 'مساعد Mido AI والصوت المباشر والبحث'}
            </span>
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            {isEn
              ? 'Configure Gemini models, Live Voice speaker, web search, usage quotas, and inspect server provider health.'
              : 'تحكم في نموذج Gemini، صوت المحادثة المباشرة، بحث الإنترنت، حدود الاستهلاك، وحالة الاتصال بالخادم.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={loadingStatus}
            onClick={() => void fetchStatus()}
            className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#1b3042] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#c9a24b] ${loadingStatus ? 'animate-spin' : ''}`} />
            <span>{isEn ? 'Refresh Status' : 'تحديث الحالة'}</span>
          </button>
          <button
            type="button"
            disabled={testing}
            onClick={() => void runConnectionTest()}
            className="min-h-[38px] px-3.5 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wifi className="w-3.5 h-3.5" />}
            <span>{isEn ? 'Test Connection' : 'اختبار الاتصال'}</span>
          </button>
        </div>
      </div>

      {statusError && (
        <div className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50/85 dark:bg-rose-950/35 px-3 py-2 text-xs text-rose-800 dark:text-rose-200">
          {statusError}
        </div>
      )}

      {/* Provider Health Cards */}
      {statusData && (
        <div className="space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {statusData.providers.map((prov) => {
              const testHit = testResults?.find((r) => r.id === prov.id);
              const isReady = testHit ? testHit.ok : prov.configured;
              return (
                <div
                  key={prov.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-700/80 bg-[#f8fbfd] dark:bg-[#101c28] p-3 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                      {isEn ? prov.labelEn : prov.labelAr}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold inline-flex items-center gap-1 shrink-0 ${
                        isReady
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                      }`}
                    >
                      {isReady ? (
                        <CheckCircle2 className="w-3 h-3" />
                      ) : (
                        <XCircle className="w-3 h-3" />
                      )}
                      <span>
                        {isReady
                          ? isEn
                            ? 'Ready'
                            : 'جاهز'
                          : isEn
                            ? 'Not Set'
                            : 'غير مضبوط'}
                      </span>
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                    {testHit
                      ? isEn
                        ? testHit.messageEn
                        : testHit.messageAr
                      : isEn
                        ? prov.detailEn
                        : prov.detailAr}
                  </p>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 dark:border-slate-700/70 bg-[#f3f9fd] dark:bg-[#0d1722] px-3 py-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-bold text-slate-700 dark:text-slate-200">
              <Activity className="w-4 h-4 text-[#c9a24b]" />
              <span>
                {isEn
                  ? `Server Usage Today: ${statusData.usage.dailyCount} / ${prefs.dailyLimit} · Last Minute: ${statusData.usage.minuteCount} / ${prefs.minuteLimit}`
                  : `الاستهلاك اليوم على الخادم: ${statusData.usage.dailyCount} / ${prefs.dailyLimit} · آخر دقيقة: ${statusData.usage.minuteCount} / ${prefs.minuteLimit}`}
              </span>
            </span>
            <button
              type="button"
              onClick={() => {
                const next = !showLogs;
                setShowLogs(next);
                if (next) void fetchLogs();
              }}
              className="text-[11px] font-bold text-[#8f6c1e] dark:text-[#e8cf8b] inline-flex items-center gap-1 cursor-pointer"
            >
              <Terminal className="w-3.5 h-3.5" />
              <span>{showLogs ? (isEn ? 'Hide AI Logs' : 'إخفاء السجلات') : isEn ? 'View AI Logs' : 'عرض سجلات الأخطاء'}</span>
            </button>
          </div>
        </div>
      )}

      {showLogs && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-950 text-slate-100 p-3 space-y-2 text-[11px] font-mono">
          <div className="flex items-center justify-between">
            <span className="font-bold text-[#e8cf8b]">
              {isEn ? 'Recent Server AI Events' : 'أحدث أحداث وسجلات الذكاء الاصطناعي'}
            </span>
            <button
              type="button"
              disabled={loadingLogs}
              onClick={() => void fetchLogs()}
              className="text-sky-300 hover:underline cursor-pointer"
            >
              {loadingLogs ? '...' : isEn ? 'Refresh' : 'تحديث'}
            </button>
          </div>
          {logs.length === 0 ? (
            <div className="text-slate-400">
              {isEn ? 'No recent errors or events recorded.' : 'لا توجد أخطاء أو أحداث مسجلة مؤخراً.'}
            </div>
          ) : (
            <div className="max-h-40 overflow-y-auto space-y-1">
              {logs.map((entry) => (
                <div key={entry.id} className="flex items-start gap-2">
                  <span className="text-slate-400 shrink-0">
                    {new Date(entry.atMs).toLocaleTimeString('en-GB')}
                  </span>
                  <span
                    className={`uppercase font-bold shrink-0 ${
                      entry.level === 'error'
                        ? 'text-rose-400'
                        : entry.level === 'warn'
                          ? 'text-amber-300'
                          : 'text-emerald-300'
                    }`}
                  >
                    [{entry.area}]
                  </span>
                  <span className="break-all">{entry.message}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* AI Preferences Controls */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f8fbfd] dark:bg-[#101c28] p-3 space-y-1.5">
          <label htmlFor="mido-ai-lang" className="block font-extrabold text-slate-700 dark:text-slate-200">
            {isEn ? 'Assistant Language Mode' : 'لغة رد المساعد'}
          </label>
          <select
            id="mido-ai-lang"
            value={prefs.language}
            onChange={(e) => updatePref('language', e.target.value as MidoAiLanguagePref)}
            className="w-full min-h-[38px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] font-bold"
          >
            <option value="auto">{isEn ? 'Auto (Arabic + English)' : 'تلقائي (مصري + فصحى + English)'}</option>
            <option value="ar">{isEn ? 'Egyptian Arabic Primary' : 'العربية (لهجة مصرية / فصحى)'}</option>
            <option value="en">{isEn ? 'English Primary' : 'English'}</option>
          </select>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f8fbfd] dark:bg-[#101c28] p-3 space-y-1.5">
          <label htmlFor="mido-ai-model" className="block font-extrabold text-slate-700 dark:text-slate-200">
            {isEn ? 'Primary Gemini Model' : 'نموذج Gemini الأساسي'}
          </label>
          <select
            id="mido-ai-model"
            value={prefs.preferredModel}
            onChange={(e) => updatePref('preferredModel', e.target.value as AllowedChatModel)}
            className="w-full min-h-[38px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] font-bold"
          >
            <option value="gemini-4-hydrogen">gemini-4-hydrogen (الأذكى والأحدث)</option>
            <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite (فائق السرعة)</option>
          </select>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f8fbfd] dark:bg-[#101c28] p-3 space-y-1.5">
          <label htmlFor="mido-ai-speed" className="block font-extrabold text-slate-700 dark:text-slate-200">
            {isEn ? 'Thinking & Response Speed' : 'سرعة التفكير والرد'}
          </label>
          <select
            id="mido-ai-speed"
            value={prefs.speedMode === 'balanced' ? 'balanced' : 'fast'}
            onChange={(e) => updatePref('speedMode', e.target.value as MidoAiSpeedMode)}
            className="w-full min-h-[38px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] font-bold"
          >
            <option value="fast">
              {isEn ? 'Ultra Fast (Instant Lite + Streaming Voice)' : 'سريع جداً (استجابة فورية + بث صوتي)'}
            </option>
            <option value="balanced">
              {isEn ? 'Deep Analysis (Full Reasoning Priority)' : 'متوازن (أولوية للتحليل العميق)'}
            </option>
          </select>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f8fbfd] dark:bg-[#101c28] p-3 space-y-1.5">
          <label htmlFor="mido-ai-voice" className="block font-extrabold text-slate-700 dark:text-slate-200">
            <span className="inline-flex items-center gap-1">
              <Volume2 className="w-3.5 h-3.5 text-[#c9a24b]" />
              <span>{isEn ? 'Live Voice Speaker' : 'صوت المتحدث المباشر'}</span>
            </span>
          </label>
          <select
            id="mido-ai-voice"
            value={prefs.voiceName}
            onChange={(e) => updatePref('voiceName', e.target.value as AllowedLiveVoice)}
            className="w-full min-h-[38px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] font-bold"
          >
            <option value="Kore">Kore (واضح ومتزن)</option>
            <option value="Zephyr">Zephyr (هادئ وطبيعي)</option>
            <option value="Aoede">Aoede (حيوي وسلس)</option>
            <option value="Puck">Puck (سريع وعملي)</option>
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <label className="rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f8fbfd] dark:bg-[#101c28] p-3 flex items-start gap-2.5 cursor-pointer">
          <input
            type="checkbox"
            checked={prefs.allowWebSearch}
            onChange={(e) => updatePref('allowWebSearch', e.target.checked)}
            className="mt-0.5 w-4 h-4 accent-[#c9a24b] cursor-pointer shrink-0"
          />
          <span className="space-y-0.5">
            <span className="block font-extrabold text-slate-800 dark:text-slate-100">
              {isEn ? 'Enable Live Web Search' : 'تفعيل بحث الإنترنت والموضة'}
            </span>
            <span className="block text-[11px] text-slate-500 dark:text-slate-400">
              {isEn ? 'Uses Tavily + Gemini Search grounding' : 'يستخدم Tavily وبحث Google عند الحاجة'}
            </span>
          </span>
        </label>

        <label className="rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f8fbfd] dark:bg-[#101c28] p-3 flex items-start gap-2.5 cursor-pointer">
          <input
            type="checkbox"
            checked={prefs.autoSpeakReplies}
            onChange={(e) => updatePref('autoSpeakReplies', e.target.checked)}
            className="mt-0.5 w-4 h-4 accent-[#c9a24b] cursor-pointer shrink-0"
          />
          <span className="space-y-0.5">
            <span className="block font-extrabold text-slate-800 dark:text-slate-100">
              {isEn ? 'Auto-Speak Voice Replies' : 'نطق الردود تلقائياً'}
            </span>
            <span className="block text-[11px] text-slate-500 dark:text-slate-400">
              {isEn ? 'Speaks back replies after voice messages' : 'يشغّل الرد صوتياً بعد الرسائل الصوتية'}
            </span>
          </span>
        </label>

        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f8fbfd] dark:bg-[#101c28] p-3 space-y-1">
          <label htmlFor="mido-ai-daily-cap" className="block font-extrabold text-slate-800 dark:text-slate-100">
            {isEn ? 'Daily Usage Limit' : 'حد الاستخدام اليومي (طلب)'}
          </label>
          <input
            id="mido-ai-daily-cap"
            type="number"
            min={20}
            max={1000}
            value={prefs.dailyLimit}
            onChange={(e) =>
              updatePref('dailyLimit', Math.max(20, Math.min(1000, Math.trunc(Number(e.target.value) || 250))))
            }
            className="w-full min-h-[36px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] font-bold tabular-nums"
          />
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f8fbfd] dark:bg-[#101c28] p-3 space-y-1">
          <label htmlFor="mido-ai-min-cap" className="block font-extrabold text-slate-800 dark:text-slate-100">
            {isEn ? 'Per-Minute Limit' : 'حد الطلبات في الدقيقة'}
          </label>
          <input
            id="mido-ai-min-cap"
            type="number"
            min={5}
            max={60}
            value={prefs.minuteLimit}
            onChange={(e) =>
              updatePref('minuteLimit', Math.max(5, Math.min(60, Math.trunc(Number(e.target.value) || 20))))
            }
            className="w-full min-h-[36px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] font-bold tabular-nums"
          />
        </div>
      </div>

      {/* Secure Server Keys Notice (Strictly zero secret inputs in browser UI) */}
      <div className="rounded-xl border border-emerald-300/70 dark:border-emerald-800/70 bg-emerald-50/75 dark:bg-emerald-950/30 p-3 flex items-start gap-2.5 text-xs">
        <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
        <div className="space-y-1 text-emerald-950 dark:text-emerald-100">
          <div className="font-extrabold flex items-center gap-1.5">
            <KeyRound className="w-3.5 h-3.5" />
            <span>
              {isEn
                ? 'Server-Only API Key Security'
                : 'حماية مفاتيح الربط على الخادم فقط (Server Secrets)'}
            </span>
          </div>
          <p className="text-[11px] leading-relaxed opacity-90">
            {isEn
              ? 'API keys are never entered or exposed in the browser. Configure GEMINI_API_KEY (primary), GROQ_API_KEY (ultra-fast chat & Whisper STT), BAZAARLINK_API_KEY / NVIDIA_API_KEY (text fallback), TAVILY_API_KEY (web search cards), and PEXELS_API_KEY (eyewear photo gallery) in your server environment variables.'
              : 'لا يتم إدخال أو تخزين أي مفاتيح API داخل المتصفح مطلقاً. يتم ضبط GEMINI_API_KEY (أساسي)، وGROQ_API_KEY (للرد السريع وتفريغ الصوت)، وBAZAARLINK_API_KEY / NVIDIA_API_KEY (بدائل المحادثة)، وTAVILY_API_KEY (لبحث الويب المتقدم)، وPEXELS_API_KEY (لمعرض صور النظارات) في إعدادات متغيرات البيئة على الخادم.'}
          </p>
        </div>
      </div>
    </article>
  );
};
