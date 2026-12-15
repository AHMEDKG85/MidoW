import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, Send, Sparkles, Trash2, X } from 'lucide-react';
import { auth } from '../lib/firebase';
import type { CustomerRecord, RepairRecord } from '../types/optics';
import { buildAssistantContext } from '../utils/assistantContext';

interface AssistantPanelProps {
  shopName: string;
  customers: CustomerRecord[];
  repairs: RepairRecord[];
}

interface ChatMessage {
  role: 'user' | 'assistant';
  text: string;
}

const SUGGESTIONS = [
  'لخّصلي حالة الطلبات النهارده',
  'مين اتأخر عن موعد التسليم؟',
  'اكتبلي رسالة واتساب للعملاء اللي عليهم باقي',
  'Explain progressive lenses to a customer',
];

export const AssistantPanel: React.FC<AssistantPanelProps> = ({ shopName, customers, repairs }) => {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, loading, open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const send = async (raw: string) => {
    const text = raw.trim();
    if (!text || loading) return;
    const next: ChatMessage[] = [...messages, { role: 'user', text }];
    setMessages(next);
    setInput('');
    setError('');
    setLoading(true);

    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      const idToken = await auth.currentUser?.getIdToken();
      if (idToken) headers.Authorization = `Bearer ${idToken}`;

      const res = await fetch('/api/assistant/chat', {
        method: 'POST',
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          messages: next.slice(-12),
          context: buildAssistantContext(shopName, customers, repairs),
        }),
      });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; reply?: string; error?: string } | null;
      if (!res.ok || !data?.ok || !data.reply) {
        throw new Error(data?.error || 'تعذر الوصول للمساعد حالياً.');
      }
      setMessages((prev) => [...prev, { role: 'assistant', text: data.reply as string }]);
    } catch (err) {
      if ((err as Error).name === 'AbortError') return;
      setError(err instanceof Error ? err.message : 'حصل خطأ غير متوقع.');
    } finally {
      setLoading(false);
    }
  };

  const copy = async (text: string, index: number) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedIndex(index);
      window.setTimeout(() => setCopiedIndex((i) => (i === index ? null : i)), 1500);
    } catch {
      // الحافظة غير متاحة
    }
  };

  const clear = () => {
    abortRef.current?.abort();
    setMessages([]);
    setError('');
    setLoading(false);
  };

  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="فتح المساعد الذكي"
          className="fixed z-40 left-4 bottom-[calc(92px+env(safe-area-inset-bottom,0px))] md:bottom-6 w-14 h-14 rounded-full border border-white/60 bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white grid place-items-center shadow-lg active:scale-95 transition-transform cursor-pointer print:hidden"
        >
          <Sparkles className="w-6 h-6" />
        </button>
      )}

      {open && (
        <div className="fixed inset-0 z-[60] print:hidden" role="dialog" aria-modal="true" aria-label="المساعد الذكي">
          <div className="absolute inset-0 bg-black/40" onClick={() => setOpen(false)} aria-hidden="true" />
          <article
            className="lg-customer-card absolute inset-x-2 bottom-2 top-16 md:inset-x-auto md:left-6 md:bottom-6 md:top-auto md:w-[420px] md:h-[640px] md:max-h-[85vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] overflow-hidden"
          >
            <header className="flex items-center justify-between gap-2 px-4 py-3 border-b border-slate-200/70 dark:border-slate-700/60">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-9 h-9 rounded-full bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white grid place-items-center shrink-0">
                  <Sparkles className="w-5 h-5" />
                </span>
                <div className="min-w-0">
                  <h2 className="text-sm font-extrabold leading-tight">مساعد ميدو · Mido Assistant</h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">عربي / English</p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {messages.length > 0 && (
                  <button
                    type="button"
                    onClick={clear}
                    aria-label="مسح المحادثة"
                    className="w-9 h-9 rounded-full border border-slate-200 dark:border-slate-700 grid place-items-center text-slate-600 dark:text-slate-300 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="إغلاق"
                  className="w-9 h-9 rounded-full border border-slate-200 dark:border-slate-700 grid place-items-center text-slate-600 dark:text-slate-300 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </header>

            <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-3">
              {messages.length === 0 && (
                <div className="space-y-3">
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed" dir="auto">
                    أهلاً! اسألني عن الطلبات والتصليحات والمواعيد والأرصدة، أو خليني أكتبلك رسائل واتساب للعملاء.
                    <br />
                    Hi! Ask me about orders, repairs, balances, or lens questions in Arabic or English.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {SUGGESTIONS.map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => void send(s)}
                        dir="auto"
                        className="lg-tile px-3 py-2 rounded-full border border-slate-200 dark:border-slate-700 text-xs font-semibold text-[#8f6c1e] dark:text-[#e8cf8b] hover:border-[#c9a24b] cursor-pointer text-start"
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {messages.map((m, i) => (
                <div key={i} className={`flex ${m.role === 'user' ? 'justify-start' : 'justify-end'}`}>
                  <div
                    className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap break-words ${
                      m.role === 'user'
                        ? 'bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white'
                        : 'lg-tile border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#1b3042]/70'
                    }`}
                    dir="auto"
                  >
                    {m.text}
                    {m.role === 'assistant' && (
                      <button
                        type="button"
                        onClick={() => void copy(m.text, i)}
                        aria-label="نسخ الرد"
                        className="mt-2 flex items-center gap-1 text-[11px] font-semibold text-[#8f6c1e] dark:text-[#e8cf8b] cursor-pointer"
                      >
                        {copiedIndex === i ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedIndex === i ? 'تم النسخ' : 'نسخ'}</span>
                      </button>
                    )}
                  </div>
                </div>
              ))}

              {loading && (
                <div className="flex justify-end">
                  <div className="lg-tile rounded-2xl border border-slate-200 dark:border-slate-700 px-4 py-3 flex gap-1.5" aria-label="جاري الكتابة">
                    {[0, 1, 2].map((d) => (
                      <span
                        key={d}
                        className="w-1.5 h-1.5 rounded-full bg-[#c9a24b] animate-bounce"
                        style={{ animationDelay: `${d * 120}ms` }}
                      />
                    ))}
                  </div>
                </div>
              )}

              {error && (
                <p role="alert" className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50/80 dark:bg-rose-950/30 px-3 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300" dir="auto">
                  {error}
                </p>
              )}
              <div ref={endRef} />
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void send(input);
              }}
              className="flex items-end gap-2 px-3 py-3 border-t border-slate-200/70 dark:border-slate-700/60"
            >
              <textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && window.matchMedia('(min-width: 768px)').matches) {
                    e.preventDefault();
                    void send(input);
                  }
                }}
                rows={1}
                dir="auto"
                maxLength={2000}
                placeholder="اكتب سؤالك... / Ask anything..."
                aria-label="رسالتك للمساعد"
                className="flex-1 min-h-[44px] max-h-32 resize-none px-4 py-2.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-sm focus:outline-none focus:border-[#c9a24b]"
              />
              <button
                type="submit"
                disabled={loading || !input.trim()}
                aria-label="إرسال"
                className="w-11 h-11 rounded-full bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white grid place-items-center shrink-0 disabled:opacity-50 cursor-pointer"
              >
                <Send className="w-5 h-5 -scale-x-100" />
              </button>
            </form>
          </article>
        </div>
      )}
    </>
  );
};
