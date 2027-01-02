import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  MessageCircle,
  RotateCcw,
  Search,
  Send,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import type { CustomerProfile, CustomerRecord } from '../types/optics';
import {
  buildBroadcastWhatsAppUrl,
  buildUniqueBroadcastRecipients,
  DEFAULT_NEW_YEAR_GREETING_MESSAGE,
  formatBroadcastCsv,
  loadSavedBroadcastState,
  renderBroadcastMessage,
  saveBroadcastState,
} from '../utils/whatsappBroadcast';

interface WhatsAppBroadcastModalProps {
  isOpen: boolean;
  customers: CustomerRecord[];
  customerProfiles?: CustomerProfile[];
  onClose: () => void;
  onToast: (msg: string) => void;
}

export const WhatsAppBroadcastModal: React.FC<WhatsAppBroadcastModalProps> = ({
  isOpen,
  customers,
  customerProfiles = [],
  onClose,
  onToast,
}) => {
  const [message, setMessage] = useState<string>(() => loadSavedBroadcastState().message);
  const [personalize, setPersonalize] = useState<boolean>(
    () => loadSavedBroadcastState().personalize
  );
  const [sentPhones, setSentPhones] = useState<string[]>(
    () => loadSavedBroadcastState().sentPhones
  );
  const [filter, setFilter] = useState<'all' | 'pending' | 'sent'>('pending');
  const [search, setSearch] = useState('');
  const [armedReset, setArmedReset] = useState(false);

  useEffect(() => {
    saveBroadcastState({ message, personalize, sentPhones });
  }, [message, personalize, sentPhones]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!armedReset) return;
    const t = window.setTimeout(() => setArmedReset(false), 3800);
    return () => window.clearTimeout(t);
  }, [armedReset]);

  const { recipients, skippedCount } = useMemo(
    () => buildUniqueBroadcastRecipients(customers, customerProfiles),
    [customers, customerProfiles]
  );

  const sentSet = useMemo(() => new Set(sentPhones), [sentPhones]);
  const sentCount = useMemo(
    () => recipients.filter((r) => sentSet.has(r.waPhone)).length,
    [recipients, sentSet]
  );
  const pendingRecipients = useMemo(
    () => recipients.filter((r) => !sentSet.has(r.waPhone)),
    [recipients, sentSet]
  );
  const nextRecipient = pendingRecipients[0] ?? null;
  const progressPct =
    recipients.length > 0 ? Math.round((sentCount / recipients.length) * 100) : 0;

  const filteredRecipients = useMemo(() => {
    const q = search.trim().toLowerCase();
    return recipients.filter((r) => {
      const isSent = sentSet.has(r.waPhone);
      if (filter === 'pending' && isSent) return false;
      if (filter === 'sent' && !isSent) return false;
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        r.rawPhone.toLowerCase().includes(q) ||
        r.waPhone.includes(q)
      );
    });
  }, [recipients, sentSet, filter, search]);

  if (!isOpen) return null;

  const markSent = (waPhone: string) => {
    setSentPhones((prev) => (prev.includes(waPhone) ? prev : [...prev, waPhone]));
  };

  const toggleSent = (waPhone: string) => {
    setSentPhones((prev) =>
      prev.includes(waPhone) ? prev.filter((p) => p !== waPhone) : [...prev, waPhone]
    );
  };

  const handleCopyMessage = async () => {
    try {
      await navigator.clipboard.writeText(message.trim());
      onToast('تم نسخ نص رسالة التهنئة بنجاح');
    } catch {
      onToast('تعذر النسخ التلقائي — يمكنك نسخ النص يدوياً من المربع');
    }
  };

  const handleCopyAllNumbers = async () => {
    if (recipients.length === 0) return;
    const text = recipients.map((r) => `+${r.waPhone}`).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      onToast(`تم نسخ ${recipients.length} رقم هاتف بنجاح`);
    } catch {
      onToast('تعذر نسخ الأرقام تلقائياً');
    }
  };

  const handleExportCsv = () => {
    if (recipients.length === 0) return;
    const csv = formatBroadcastCsv(recipients);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `mido-optics-whatsapp-list-${new Date().toISOString().slice(0, 10)}.csv`;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    onToast(`تم تصدير قائمة ${recipients.length} عميل بصيغة CSV`);
  };

  const handleResetProgress = () => {
    if (!armedReset) {
      setArmedReset(true);
      return;
    }
    setSentPhones([]);
    setArmedReset(false);
    setFilter('pending');
    onToast('تمت إعادة تعيين علامات الإرسال للبدء من جديد');
  };

  const nextWaUrl = nextRecipient
    ? buildBroadcastWhatsAppUrl(
        nextRecipient.waPhone,
        renderBroadcastMessage(message, { personalize, name: nextRecipient.name })
      )
    : '#';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="إرسال رسالة جماعية وتهنئة عبر واتساب"
      dir="rtl"
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[92vh] flex flex-col rounded-3xl bg-white dark:bg-[#15232f] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-gradient-to-br from-emerald-600 via-teal-600 to-[#a8832f] text-white px-5 py-4 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-white/20 grid place-items-center shrink-0">
              <MessageCircle className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-extrabold truncate">
                تهنئة ورسالة جماعية عبر واتساب
              </h2>
              <p className="text-[11px] text-white/85 truncate">
                إرسال سريع بالترتيب لجميع العملاء بدون تكرار مع حفظ التقدم تلقائياً
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="w-8 h-8 rounded-lg bg-white/20 hover:bg-white/30 grid place-items-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1">
          {/* KPI Summary + Progress */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/80 dark:bg-[#0d1722]/70 p-3.5 space-y-3">
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-white dark:bg-[#15232f] border border-slate-200/80 dark:border-slate-700/70 py-2 px-2">
                <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  إجمالي العملاء
                </div>
                <div className="text-lg font-extrabold text-slate-900 dark:text-white tabular-nums">
                  {recipients.length}
                </div>
              </div>
              <div className="rounded-xl bg-emerald-50/80 dark:bg-emerald-950/35 border border-emerald-200/80 dark:border-emerald-800/60 py-2 px-2">
                <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                  تم الإرسال
                </div>
                <div className="text-lg font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums">
                  {sentCount}
                </div>
              </div>
              <div className="rounded-xl bg-amber-50/80 dark:bg-amber-950/35 border border-amber-200/80 dark:border-amber-800/60 py-2 px-2">
                <div className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                  متبقي
                </div>
                <div className="text-lg font-extrabold text-amber-800 dark:text-amber-300 tabular-nums">
                  {pendingRecipients.length}
                </div>
              </div>
            </div>

            <div className="space-y-1">
              <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-l from-emerald-500 to-[#c9a24b] transition-all duration-300"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                <span>نسبة الإنجاز: {progressPct}%</span>
                {skippedCount > 0 && (
                  <span>تم استبعاد {skippedCount} سجل بدون رقم هاتف صالح</span>
                )}
              </div>
            </div>
          </div>

          {/* Message Editor */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="wa-broadcast-message"
                className="text-xs font-extrabold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#c9a24b]" />
                <span>نص رسالة التهنئة</span>
              </label>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleCopyMessage()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:border-[#c9a24b] cursor-pointer"
                >
                  <Copy className="w-3 h-3 text-[#c9a24b]" />
                  <span>نسخ الرسالة</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMessage(DEFAULT_NEW_YEAR_GREETING_MESSAGE);
                    onToast('تمت استعادة رسالة تهنئة رأس السنة');
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:border-[#c9a24b] cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>تهنئة رأس السنة</span>
                </button>
              </div>
            </div>

            <textarea
              id="wa-broadcast-message"
              rows={8}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="w-full rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#c9a24b] resize-y"
            />

            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={personalize}
                onChange={(e) => setPersonalize(e.target.checked)}
                className="w-4 h-4 rounded accent-[#c9a24b]"
              />
              <span>إضافة اسم العميل تلقائياً في بداية الرسالة (أهلاً أ/ الاسم،)</span>
            </label>
          </div>

          {/* Primary Next-Recipient CTA + Secondary Export Actions */}
          <div className="flex flex-wrap items-center gap-2">
            {nextRecipient && message.trim() ? (
              <a
                href={nextWaUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => markSent(nextRecipient.waPhone)}
                className="flex-1 min-w-[210px] min-h-[44px] px-4 py-2.5 rounded-2xl bg-gradient-to-l from-emerald-600 to-emerald-500 hover:from-emerald-700 hover:to-emerald-600 text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-md transition active:scale-[0.98]"
              >
                <Send className="w-4 h-4 shrink-0" />
                <span className="truncate">
                  إرسال للتالي: {nextRecipient.name} ({pendingRecipients.length})
                </span>
                <ExternalLink className="w-3.5 h-3.5 shrink-0 opacity-85" />
              </a>
            ) : (
              <div className="flex-1 min-w-[210px] min-h-[44px] px-4 py-2.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  {recipients.length === 0
                    ? 'لا توجد أرقام عملاء صالحة للإرسال'
                    : 'تم إرسال التهنئة لجميع العملاء المسجلين!'}
                </span>
              </div>
            )}

            <button
              type="button"
              disabled={recipients.length === 0}
              onClick={() => void handleCopyAllNumbers()}
              className="min-h-[44px] px-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-[#c9a24b] disabled:opacity-45 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Copy className="w-3.5 h-3.5 text-[#c9a24b]" />
              <span>نسخ الأرقام</span>
            </button>

            <button
              type="button"
              disabled={recipients.length === 0}
              onClick={handleExportCsv}
              className="min-h-[44px] px-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-[#c9a24b] disabled:opacity-45 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-[#c9a24b]" />
              <span>CSV</span>
            </button>

            {sentCount > 0 && (
              <button
                type="button"
                onClick={handleResetProgress}
                className={`min-h-[44px] px-3 rounded-2xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition ${
                  armedReset
                    ? 'border-rose-500 bg-rose-600 text-white'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-slate-600 dark:text-slate-300 hover:border-rose-400'
                }`}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{armedReset ? 'تأكيد المسح؟' : 'تصفير'}</span>
              </button>
            )}
          </div>

          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
            تنويه: يفتح واتساب مباشرة برسالة جاهزة لكل عميل على حدة لحماية رقم المحل من الحظر التلقائي. يمكنك أيضاً نسخ الأرقام أو تصديرها لعمل قائمة بث جماعية (Broadcast List) داخل تطبيق واتساب على الهاتف.
          </p>

          {/* Filter & Search */}
          <div className="space-y-2.5 pt-1 border-t border-slate-200 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1 bg-slate-100 dark:bg-[#0d1722] p-1 rounded-xl">
                {(
                  [
                    { id: 'pending', label: `لم يُرسل (${pendingRecipients.length})` },
                    { id: 'sent', label: `تم الإرسال (${sentCount})` },
                    { id: 'all', label: `الكل (${recipients.length})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilter(tab.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer whitespace-nowrap ${
                      filter === tab.id
                        ? 'bg-white dark:bg-[#15232f] text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="relative flex-1 min-w-[160px] max-w-[260px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="بحث بالاسم أو الرقم..."
                  className="w-full min-h-[34px] pr-8 pl-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-xs focus:outline-none focus:border-[#c9a24b]"
                />
              </div>
            </div>

            {/* Recipient Queue List */}
            {filteredRecipients.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                <Users className="w-7 h-7 mx-auto mb-1.5 opacity-50" />
                <span>لا يوجد عملاء في هذه القائمة حالياً.</span>
              </div>
            ) : (
              <div className="max-h-[260px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d1722]">
                {filteredRecipients.map((recipient) => {
                  const isSent = sentSet.has(recipient.waPhone);
                  const waUrl = buildBroadcastWhatsAppUrl(
                    recipient.waPhone,
                    renderBroadcastMessage(message, { personalize, name: recipient.name })
                  );
                  return (
                    <div
                      key={recipient.waPhone}
                      className={`flex items-center justify-between gap-2 px-3 py-2.5 text-xs transition ${
                        isSent ? 'bg-emerald-50/40 dark:bg-emerald-950/15' : ''
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="font-bold text-slate-900 dark:text-slate-100 truncate">
                            {recipient.name}
                          </span>
                          {recipient.sourcesCount > 1 && (
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-semibold text-slate-500 dark:text-slate-400 shrink-0">
                              {recipient.sourcesCount} سجلات
                            </span>
                          )}
                        </div>
                        <div
                          dir="ltr"
                          className="text-[11px] font-mono text-slate-500 dark:text-slate-400 text-right tabular-nums"
                        >
                          +{recipient.waPhone}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => toggleSent(recipient.waPhone)}
                          title={isSent ? 'إلغاء علامة الإرسال' : 'تعليم كمُرسل يدوياً'}
                          className={`min-h-[32px] px-2 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition ${
                            isSent
                              ? 'border-emerald-300 dark:border-emerald-700 bg-emerald-100 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-200'
                              : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:border-emerald-400'
                          }`}
                        >
                          <Check className="w-3 h-3" />
                          <span>{isSent ? 'تم' : 'تحديد'}</span>
                        </button>

                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => markSent(recipient.waPhone)}
                          className="min-h-[32px] px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1 transition"
                        >
                          <Send className="w-3 h-3" />
                          <span>{isSent ? 'إعادة' : 'إرسال'}</span>
                        </a>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
