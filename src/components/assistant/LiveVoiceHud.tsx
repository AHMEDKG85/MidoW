import React from 'react';
import {
  Check,
  Loader2,
  Mic,
  MicOff,
  PhoneOff,
  Radio,
  RefreshCw,
  Volume2,
  Waves,
} from 'lucide-react';
import type { LiveConnectionState, LiveTranscriptItem } from '../../utils/midoAiTypes';

interface LiveVoiceHudProps {
  state: LiveConnectionState;
  mode?: 'websocket' | 'turn_based';
  muted: boolean;
  micLevel: number;
  speechDetected?: boolean;
  speakerBlocked?: boolean;
  liveInputText: string;
  liveOutputText: string;
  recentTurns: LiveTranscriptItem[];
  errorMessage?: string;
  onToggleMute: () => void;
  onInterrupt: () => void;
  onCommitTurn?: () => void;
  onUnlockSpeaker?: () => void;
  onReconnect: () => void;
  onEndCall: () => void;
}

const STATE_LABELS: Record<LiveConnectionState, { ar: string; badgeClass: string }> = {
  idle: { ar: 'غير متصل', badgeClass: 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300' },
  connecting: { ar: 'جاري الاتصال بـ Gemini Live...', badgeClass: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300' },
  listening: { ar: 'أستمع إليك الآن (تحدث بحرية)', badgeClass: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300' },
  thinking: { ar: 'جاري الفهم وتنفيذ الأدوات...', badgeClass: 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300' },
  speaking: { ar: 'المساعد يتحدث (يمكنك مقاطعته)', badgeClass: 'bg-[#f9f3e3] text-[#8f6c1e] dark:bg-[#2a2417] dark:text-[#e8cf8b]' },
  reconnecting: { ar: 'انقطع الاتصال — جاري إعادة التوصيل...', badgeClass: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300' },
  error: { ar: 'تعذر الاتصال الصوتي', badgeClass: 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300' },
};

export const LiveVoiceHud: React.FC<LiveVoiceHudProps> = ({
  state,
  mode = 'websocket',
  muted,
  micLevel,
  speechDetected = false,
  speakerBlocked = false,
  liveInputText,
  liveOutputText,
  recentTurns,
  errorMessage,
  onToggleMute,
  onInterrupt,
  onCommitTurn,
  onUnlockSpeaker,
  onReconnect,
  onEndCall,
}) => {
  if (state === 'idle') return null;
  const meta = STATE_LABELS[state];
  const statusLabel =
    state === 'listening' && mode === 'turn_based'
      ? speechDetected
        ? 'أسمعك الآن... تكلّم أو اضغط إرسال'
        : 'مكالمة صوتية نشطة (تكلّم بحرية)'
      : state === 'speaking' && mode === 'turn_based'
        ? 'المساعد يتحدث (تكلّم لمقاطعته أو اضغط مقاطعة)'
        : meta.ar;
  const barMultipliers = [0.42, 0.78, 1.0, 0.72, 0.48];
  const normalizedLevel = muted ? 0.14 : Math.min(1, Math.max(0.18, micLevel * 6.5));

  return (
    <section
      aria-label="المحادثة الصوتية المباشرة"
      className="lg-voice-hud mx-3 mt-2.5 rounded-2xl p-3 space-y-2.5"
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div className="relative w-8 h-8 shrink-0 grid place-items-center">
            {(state === 'listening' || state === 'speaking') && !muted && (
              <span
                aria-hidden="true"
                className={`lg-voice-pulse absolute inset-0 rounded-full ${
                  state === 'speaking' ? 'bg-[#c9a24b]/45' : 'bg-emerald-500/35'
                }`}
              />
            )}
            <span className="relative w-8 h-8 rounded-full bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white grid place-items-center shadow-xs">
              {state === 'connecting' || state === 'reconnecting' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : state === 'speaking' ? (
                <Volume2 className="w-4 h-4" />
              ) : state === 'thinking' ? (
                <Waves className="w-4 h-4 animate-pulse" />
              ) : (
                <Radio className="w-4 h-4 animate-pulse" />
              )}
            </span>
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                {mode === 'websocket' ? 'Mido Live Voice' : 'Mido Hands-Free'}
              </span>
              <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${meta.badgeClass}`}>
                {statusLabel}
              </span>
            </div>
            {/* GPU-accelerated mic waveform bars */}
            <div className="flex items-end gap-0.5 h-3.5 mt-1" aria-hidden="true">
              {barMultipliers.map((mult, idx) => (
                <span
                  key={idx}
                  className="lg-voice-bar w-1 h-3 rounded-full bg-[#c9a24b]"
                  style={
                    {
                      '--bar-scale': String(Math.max(0.22, Number((normalizedLevel * mult).toFixed(2)))),
                      opacity: muted ? 0.32 : 0.92,
                    } as React.CSSProperties
                  }
                />
              ))}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
          {speakerBlocked && onUnlockSpeaker && (
            <button
              type="button"
              onClick={onUnlockSpeaker}
              className="h-8 px-2.5 rounded-full border border-[#c9a24b] bg-[#f9f3e3] dark:bg-[#2a2417] text-[#8f6c1e] dark:text-[#e8cf8b] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>تفعيل السماعة</span>
            </button>
          )}
          {state === 'listening' && mode === 'turn_based' && !muted && onCommitTurn && (
            <button
              type="button"
              onClick={onCommitTurn}
              className="h-8 px-2.5 rounded-full border border-emerald-400/70 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <Check className="w-3 h-3" />
              <span>إرسال الصوت</span>
            </button>
          )}
          {state === 'speaking' && (
            <button
              type="button"
              onClick={onInterrupt}
              className="h-8 px-2.5 rounded-full border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-200 text-[11px] font-bold cursor-pointer"
            >
              مقاطعة
            </button>
          )}
          {(state === 'error' || state === 'reconnecting') && (
            <button
              type="button"
              onClick={onReconnect}
              aria-label="إعادة الاتصال"
              className="w-8 h-8 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-slate-700 dark:text-slate-200 grid place-items-center cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? 'إلغاء كتم الميكروفون' : 'كتم الميكروفون'}
            title={muted ? 'إلغاء الكتم' : 'كتم الصوت'}
            className={`w-8 h-8 rounded-full border grid place-items-center cursor-pointer ${
              muted
                ? 'border-amber-400 bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-slate-700 dark:text-slate-200'
            }`}
          >
            {muted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={onEndCall}
            aria-label="إنهاء المكالمة الصوتية"
            title="إنهاء المكالمة"
            className="h-8 px-2.5 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
          >
            <PhoneOff className="w-3.5 h-3.5" />
            <span>إنهاء</span>
          </button>
        </div>
      </div>

      {errorMessage && (
        <p className="text-[11px] font-semibold text-rose-700 dark:text-rose-300 bg-rose-50/85 dark:bg-rose-950/45 border border-rose-200/70 dark:border-rose-800/60 rounded-xl px-2.5 py-1.5">
          {errorMessage}
        </p>
      )}

      {(liveInputText || liveOutputText || recentTurns.length > 0) && (
        <div className="max-h-28 overflow-y-auto space-y-1.5 rounded-xl border border-slate-200/80 dark:border-slate-700/70 bg-white/80 dark:bg-[#0d1722]/80 p-2 text-xs">
          {recentTurns.slice(-3).map((turn) => (
            <div key={turn.id} className="leading-snug" dir="auto">
              <span className="font-extrabold text-[#8f6c1e] dark:text-[#e8cf8b] me-1">
                {turn.role === 'user' ? 'أنت:' : turn.role === 'assistant' ? 'Ai:' : '•'}
              </span>
              <span className="text-slate-700 dark:text-slate-200">{turn.text}</span>
            </div>
          ))}
          {liveInputText && (
            <div className="leading-snug text-slate-600 dark:text-slate-300" dir="auto">
              <span className="font-bold text-emerald-700 dark:text-emerald-400 me-1">أنت الآن:</span>
              {liveInputText}
            </div>
          )}
          {liveOutputText && (
            <div className="leading-snug text-slate-900 dark:text-slate-100" dir="auto">
              <span className="font-bold text-[#8f6c1e] dark:text-[#e8cf8b] me-1">Ai يرد:</span>
              {liveOutputText}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
