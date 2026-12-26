/**
 * Pure speech text cleaning, sentence/clause chunking, incremental streaming prefix extraction,
 * client-side LRU audio caching, concurrent prefetching, and low-latency Web Audio PCM16 playback.
 */

export const MAX_TTS_SPEECH_CHARS = 1400;

export function cleanTextForSpeech(raw: string, maxChars = MAX_TTS_SPEECH_CHARS): string {
  return String(raw || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[*_~`#>]+/g, ' ')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxChars);
}

const SENTENCE_END_REGEX = /([.!؟?\n]+|،(?=\s+)|,(?=\s+))/g;

/**
 * Splits clean spoken text into low-latency chunks:
 * - First chunk is compact (`firstChunkMaxChars`) so TTS starts playing immediately.
 * - Subsequent chunks are larger (`nextChunkMaxChars`) and prefetched concurrently to eliminate gaps.
 */
export function splitSpeechChunks(
  raw: string,
  opts: { firstChunkMaxChars?: number; nextChunkMaxChars?: number } = {},
): string[] {
  const clean = cleanTextForSpeech(raw);
  if (!clean) return [];

  const firstMax = Math.max(36, opts.firstChunkMaxChars ?? 420);
  const nextMax = Math.max(80, opts.nextChunkMaxChars ?? 900);

  if (clean.length <= firstMax) return [clean];

  const segments: string[] = [];
  let cursor = 0;
  SENTENCE_END_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = SENTENCE_END_REGEX.exec(clean)) !== null) {
    const end = match.index + match[0].length;
    const part = clean.slice(cursor, end).trim();
    if (part) segments.push(part);
    cursor = end;
  }
  const tail = clean.slice(cursor).trim();
  if (tail) segments.push(tail);

  const chunks: string[] = [];
  let current = '';

  const pushWrapped = (text: string, limit: number) => {
    let remaining = text.trim();
    while (remaining.length > limit) {
      let cut = remaining.lastIndexOf(' ', limit);
      if (cut < Math.floor(limit * 0.45)) cut = limit;
      const piece = remaining.slice(0, cut).trim();
      if (piece) chunks.push(piece);
      remaining = remaining.slice(cut).trim();
    }
    if (remaining) current = remaining;
  };

  for (const seg of segments) {
    const activeLimit = chunks.length === 0 ? firstMax : nextMax;
    if (!current) {
      if (seg.length <= activeLimit) {
        current = seg;
      } else {
        pushWrapped(seg, activeLimit);
      }
      continue;
    }

    const candidate = `${current} ${seg}`;
    if (candidate.length <= activeLimit) {
      current = candidate;
    } else {
      chunks.push(current);
      current = '';
      const nextLimit = chunks.length === 0 ? firstMax : nextMax;
      if (seg.length <= nextLimit) {
        current = seg;
      } else {
        pushWrapped(seg, nextLimit);
      }
    }
  }

  if (current) chunks.push(current);
  return chunks.filter(Boolean);
}

/**
 * Extracts completed speakable sentence(s) from a growing SSE text buffer so
 * audio synthesis can begin BEFORE the LLM finishes generating the entire reply.
 */
export function extractSpeakableSentencePrefix(
  buffer: string,
  emittedUpTo: number,
  minChunkChars = 85,
  maxChunkChars = 260,
): { chunk: string; nextOffset: number } | null {
  if (!buffer || emittedUpTo >= buffer.length) return null;
  const slice = buffer.slice(emittedUpTo);
  if (slice.length < minChunkChars) return null;

  // Prefer full sentence boundaries so TTS never slices a sentence into tiny choppy requests
  const sentenceRe = /([.!؟?\n]+)/g;
  let match: RegExpExecArray | null;
  while ((match = sentenceRe.exec(slice)) !== null) {
    const endPos = match.index + match[0].length;
    if (endPos >= minChunkChars) {
      const cleaned = cleanTextForSpeech(slice.slice(0, endPos));
      if (cleaned.length >= 6) {
        return {
          chunk: cleaned,
          nextOffset: emittedUpTo + endPos,
        };
      }
    }
  }

  if (slice.length >= maxChunkChars) {
    // Prefer cutting at a clause comma or whitespace before maxChunkChars
    const clauseWindow = slice.slice(0, maxChunkChars);
    let cut = -1;
    const commaRe = /([،,]\s+)/g;
    while ((match = commaRe.exec(clauseWindow)) !== null) {
      const endPos = match.index + match[0].length;
      if (endPos >= minChunkChars) {
        cut = endPos;
      }
    }
    if (cut < minChunkChars) {
      cut = slice.lastIndexOf(' ', maxChunkChars);
    }
    if (cut < minChunkChars) cut = maxChunkChars;
    const cleaned = cleanTextForSpeech(slice.slice(0, cut));
    if (cleaned.length >= 6) {
      return {
        chunk: cleaned,
        nextOffset: emittedUpTo + cut,
      };
    }
  }

  return null;
}

export const DEFAULT_PCM_JITTER_BUFFER_SEC = 0.1;

/**
 * Schedules PCM/WAV buffers with an initial jitter cushion on cold start or after an underrun,
 * and chains consecutive frames seamlessly at exact nextPlaybackTime when already buffered.
 */
export function computeScheduledStartTime(
  now: number,
  nextPlaybackTime: number,
  jitterBufferSec = DEFAULT_PCM_JITTER_BUFFER_SEC,
): number {
  if (nextPlaybackTime <= now + 0.005) {
    return now + jitterBufferSec;
  }
  return nextPlaybackTime;
}

export function parsePcmSampleRate(mimeType?: string): number {
  const match = /rate=(\d+)/i.exec(String(mimeType || ''));
  if (match) {
    const rate = Number(match[1]);
    if (Number.isFinite(rate) && rate >= 8000 && rate <= 96000) {
      return rate;
    }
  }
  return 24000;
}

function decodeBase64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function decodeBase64Pcm16ToFloat32(base64: string): Float32Array {
  const bytes = decodeBase64ToUint8Array(base64);
  const int16 = new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 2));
  const float32 = new Float32Array(int16.length);
  for (let i = 0; i < int16.length; i++) {
    float32[i] = int16[i] / 32768;
  }
  return float32;
}

export type CachedTtsAudio =
  | { kind: 'pcm'; chunks: string[]; mimeType: string }
  | { kind: 'wav'; data: string; mimeType: string };

const MAX_CLIENT_TTS_CACHE = 60;
const MAX_CACHED_AUDIO_CHARS = 1_600_000;
const clientTtsCache = new Map<string, CachedTtsAudio>();

export function buildTtsClientCacheKey(voiceName: string, cleanText: string): string {
  return `${voiceName.trim() || 'default'}|${cleanText}`;
}

export function getClientCachedTts(cacheKey: string): CachedTtsAudio | null {
  const hit = clientTtsCache.get(cacheKey);
  if (!hit) return null;
  clientTtsCache.delete(cacheKey);
  clientTtsCache.set(cacheKey, hit);
  return hit;
}

export function setClientCachedTts(cacheKey: string, entry: CachedTtsAudio): void {
  const size =
    entry.kind === 'wav'
      ? entry.data.length
      : entry.chunks.reduce((sum, c) => sum + c.length, 0);
  if (!size || size > MAX_CACHED_AUDIO_CHARS) return;
  if (clientTtsCache.has(cacheKey)) {
    clientTtsCache.delete(cacheKey);
  } else if (clientTtsCache.size >= MAX_CLIENT_TTS_CACHE) {
    const oldest = clientTtsCache.keys().next().value;
    if (oldest !== undefined) clientTtsCache.delete(oldest);
  }
  clientTtsCache.set(cacheKey, entry);
}

export function clearClientTtsCache(): void {
  clientTtsCache.clear();
}

export function getClientTtsCacheStats(): { size: number; keys: string[] } {
  return {
    size: clientTtsCache.size,
    keys: Array.from(clientTtsCache.keys()),
  };
}

export interface StreamingSpeechPlayCallbacks {
  getAuthHeaders: () => Promise<Record<string, string>>;
  voiceName: string;
  onAudioStart?: () => void;
  onError?: (err: Error) => void;
}

interface QueuedSpeechSegment {
  text: string;
  cacheKey: string;
  opts: StreamingSpeechPlayCallbacks & { allowBrowserFallback?: boolean };
  prefetchPromise?: Promise<CachedTtsAudio | null>;
}

const PREFETCH_WINDOW = 3;

export class AudioAutoplayBlockedError extends Error {
  constructor(message = 'المتصفح منع تشغيل الصوت تلقائياً — اضغط لتفعيل الصوت.') {
    super(message);
    this.name = 'AudioAutoplayBlockedError';
  }
}

class TtsSegmentError extends Error {
  public readonly status: number;
  constructor(message: string, status = 500) {
    super(message);
    this.name = 'TtsSegmentError';
    this.status = status;
  }
}

// Keep strong reference during playback to prevent Chromium GC from silencing mid-utterance
let activeSpeechUtterance: SpeechSynthesisUtterance | null = null;

function pickSpeechVoice(langPrefix: 'ar' | 'en'): SpeechSynthesisVoice | null {
  try {
    const voices = window.speechSynthesis.getVoices?.() ?? [];
    if (!voices.length) return null;
    if (langPrefix === 'ar') {
      return (
        voices.find((v) => v.lang.toLowerCase() === 'ar-eg') ||
        voices.find((v) => v.lang.toLowerCase().startsWith('ar')) ||
        null
      );
    }
    return (
      voices.find((v) => v.lang.toLowerCase() === 'en-us') ||
      voices.find((v) => v.lang.toLowerCase().startsWith('en')) ||
      null
    );
  } catch {
    return null;
  }
}

/**
 * Progressive streaming speech synthesizer & Web Audio queue:
 * - Warmup on user click eliminates AudioContext resume latency.
 * - Client-side LRU audio cache enables instant 0ms replays.
 * - Concurrent background prefetching downloads upcoming chunks while chunk 1 plays.
 * - Sample-accurate onended drain removes inter-chunk polling gaps.
 */
export class StreamingSpeechController {
  private audioCtx: AudioContext | null = null;
  private activeNodes = new Set<AudioBufferSourceNode>();
  private activeAudioEl: HTMLAudioElement | null = null;
  private nextPlaybackTime = 0;
  private abortControllers = new Set<AbortController>();
  private disposed = false;
  private startedPlayback = false;
  private queue: QueuedSpeechSegment[] = [];
  private processing = false;
  private idleResolvers: Array<() => void> = [];
  private drainWaiters: Array<() => void> = [];
  private skipServerTts = false;
  private browserFallbackUsed = false;
  private pendingPcmByte: number | null = null;
  private playbackGen = 0;

  private ensureAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.audioCtx || this.audioCtx.state === 'closed') {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      try {
        this.audioCtx = new AudioCtx({ sampleRate: 24000 });
      } catch {
        this.audioCtx = new AudioCtx();
      }
    }
    if (this.audioCtx.state === 'suspended' && typeof this.audioCtx.resume === 'function') {
      void this.audioCtx.resume().catch(() => {});
    }
    return this.audioCtx;
  }

  private async ensureAudioContextRunning(ctx: AudioContext | null): Promise<boolean> {
    if (!ctx || this.disposed) return false;
    if (ctx.state === 'running') return true;
    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      try {
        await Promise.race([
          ctx.resume(),
          new Promise<void>((resolve) => setTimeout(resolve, 350)),
        ]);
      } catch {
        return false;
      }
    }
    return (ctx.state as string) === 'running';
  }

  /**
   * Call synchronously inside click/submit handlers so Web Audio unlocks before network requests finish.
   */
  public warmup(): void {
    if (this.disposed) return;
    const ctx = this.ensureAudioContext();
    if (!ctx) return;
    try {
      // Play a 1-sample silent buffer synchronously to unlock Web Audio on Safari / iOS / Chrome iframes
      const silent = ctx.createBuffer(1, 1, ctx.sampleRate || 24000);
      const src = ctx.createBufferSource();
      src.buffer = silent;
      src.connect(ctx.destination);
      src.start(0);
    } catch {
      // ignore unlock hiccups in constrained/test contexts
    }
  }

  public isAudioUnlocked(): boolean {
    return !this.disposed && Boolean(this.audioCtx && this.audioCtx.state === 'running');
  }

  private resolveDrainWaitersIfEmpty(): void {
    if (this.activeNodes.size === 0 && this.drainWaiters.length > 0) {
      const waiters = this.drainWaiters.splice(0, this.drainWaiters.length);
      for (const resolve of waiters) resolve();
    }
  }

  private decodeStreamPcm16(base64Pcm: string): Float32Array {
    const rawBytes = decodeBase64ToUint8Array(base64Pcm);
    let combined = rawBytes;
    if (this.pendingPcmByte !== null) {
      combined = new Uint8Array(rawBytes.byteLength + 1);
      combined[0] = this.pendingPcmByte;
      combined.set(rawBytes, 1);
      this.pendingPcmByte = null;
    }
    if (combined.byteLength % 2 === 1) {
      this.pendingPcmByte = combined[combined.byteLength - 1];
      combined = combined.subarray(0, combined.byteLength - 1);
    }
    const sampleCount = Math.floor(combined.byteLength / 2);
    if (sampleCount === 0) return new Float32Array(0);
    const view = new DataView(combined.buffer, combined.byteOffset, sampleCount * 2);
    const float32 = new Float32Array(sampleCount);
    for (let i = 0; i < sampleCount; i++) {
      float32[i] = view.getInt16(i * 2, true) / 32768;
    }
    return float32;
  }

  private enqueuePcmChunk(base64Pcm: string, onStart?: () => void, mimeType?: string): void {
    if (this.disposed || !base64Pcm) return;
    const ctx = this.ensureAudioContext();
    if (!ctx) return;

    const samples = this.decodeStreamPcm16(base64Pcm);
    if (samples.length === 0) return;

    const sampleRate = parsePcmSampleRate(mimeType);
    const buffer = ctx.createBuffer(1, samples.length, sampleRate);
    buffer.getChannelData(0).set(samples);

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(ctx.destination);

    const now = ctx.currentTime;
    const startAt = computeScheduledStartTime(now, this.nextPlaybackTime);
    this.nextPlaybackTime = startAt + buffer.duration;

    this.activeNodes.add(src);
    if (!this.startedPlayback) {
      this.startedPlayback = true;
      onStart?.();
    }

    src.onended = () => {
      this.activeNodes.delete(src);
      this.resolveDrainWaitersIfEmpty();
    };

    src.start(startAt);
  }

  private async waitForScheduledAudioDrain(): Promise<void> {
    if (this.disposed) return;
    const ctx = this.audioCtx;
    if (!ctx || this.activeNodes.size === 0) return;
    const remainingMs = Math.max(0, (this.nextPlaybackTime - ctx.currentTime) * 1000);
    if (remainingMs <= 8) return;
    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(safetyTimer);
        resolve();
      };
      const safetyTimer = window.setTimeout(done, remainingMs + 120);
      this.drainWaiters.push(done);
      if (this.disposed || this.activeNodes.size === 0) {
        done();
      }
    });
  }

  private playBrowserFallback(text: string, onStart?: () => void): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      if (
        this.disposed ||
        typeof window === 'undefined' ||
        !('speechSynthesis' in window) ||
        typeof SpeechSynthesisUtterance === 'undefined'
      ) {
        reject(new Error('المتصفح لا يدعم تشغيل النطق الصوتي تلقائياً.'));
        return;
      }

      const clean = cleanTextForSpeech(text, 700);
      if (!clean) {
        resolve();
        return;
      }

      const synth = window.speechSynthesis;
      const shouldCancelFirst =
        !this.browserFallbackUsed && (synth.speaking || synth.pending);
      this.browserFallbackUsed = true;

      const speakNow = () => {
        if (this.disposed) {
          resolve();
          return;
        }
        try {
          if (typeof synth.resume === 'function') {
            synth.resume();
          }
          const utt = new SpeechSynthesisUtterance(clean);
          const isArabic = /[\u0600-\u06FF]/.test(clean);
          utt.lang = isArabic ? 'ar-EG' : 'en-US';
          const matchedVoice = pickSpeechVoice(isArabic ? 'ar' : 'en');
          if (matchedVoice) {
            utt.voice = matchedVoice;
          }
          utt.volume = 1;
          utt.rate = 1.05;
          activeSpeechUtterance = utt;

          let settled = false;
          let started = false;
          const finish = (err?: Error) => {
            if (settled) return;
            settled = true;
            window.clearTimeout(safetyTimer);
            if (activeSpeechUtterance === utt) {
              activeSpeechUtterance = null;
            }
            if (err) reject(err);
            else resolve();
          };

          const maxDurationMs = Math.max(5000, clean.length * 160);
          const safetyTimer = window.setTimeout(() => finish(), maxDurationMs);

          utt.onstart = () => {
            started = true;
            if (!this.startedPlayback) {
              this.startedPlayback = true;
              onStart?.();
            }
          };
          utt.onend = () => finish();
          utt.onerror = (ev) => {
            const errCode = (ev as { error?: string } | undefined)?.error;
            if (errCode === 'canceled' || errCode === 'interrupted' || started) {
              finish();
              return;
            }
            finish(new Error('تعذر تشغيل النطق الصوتي في المتصفح (تحقق من عدم كتم الصوت).'));
          };

          synth.speak(utt);
        } catch {
          reject(new Error('تعذر تشغيل النطق الصوتي في المتصفح.'));
        }
      };

      if (shouldCancelFirst) {
        try {
          synth.cancel();
        } catch {
          // ignore
        }
        window.setTimeout(speakNow, 25);
      } else {
        speakNow();
      }
    });
  }

  private async playWavAudio(
    dataBase64: string,
    mimeType: string,
    onStart?: () => void,
    waitForDrain = false,
  ): Promise<void> {
    if (this.disposed) return;

    // Prefer already-unlocked AudioContext decodeAudioData so async fetches never fail HTMLAudio autoplay checks
    const ctx = this.ensureAudioContext();
    if (ctx && typeof ctx.decodeAudioData === 'function') {
      const isRunning = await this.ensureAudioContextRunning(ctx);
      if (isRunning) {
        try {
          const bytes = decodeBase64ToUint8Array(dataBase64);
          const rawCopy = new ArrayBuffer(bytes.byteLength);
          new Uint8Array(rawCopy).set(bytes);
          const decoded = await ctx.decodeAudioData(rawCopy);
          if (this.disposed) return;

          const src = ctx.createBufferSource();
          src.buffer = decoded;
          src.connect(ctx.destination);
          const now = ctx.currentTime;
          const startAt = computeScheduledStartTime(now, this.nextPlaybackTime);
          this.nextPlaybackTime = startAt + decoded.duration;
          this.activeNodes.add(src);
          if (!this.startedPlayback) {
            this.startedPlayback = true;
            onStart?.();
          }

          let settled = false;
          let resolveDone: (() => void) | null = null;
          const finish = () => {
            if (settled) return;
            settled = true;
            window.clearTimeout(safetyTimer);
            this.activeNodes.delete(src);
            this.resolveDrainWaitersIfEmpty();
            resolveDone?.();
          };
          const safetyTimer = window.setTimeout(
            finish,
            Math.max(4500, Math.round((decoded.duration || 1) * 1000) + 900),
          );
          src.onended = finish;
          src.start(startAt);
          if (waitForDrain) {
            await new Promise<void>((resolve) => {
              resolveDone = resolve;
              if (settled) resolve();
            });
          }
          return;
        } catch {
          // Fall through to HTMLAudio element if decodeAudioData is unavailable/unsupported
        }
      }
    }

    await new Promise<void>((resolve, reject) => {
      let objectUrl = '';
      try {
        const bytes = decodeBase64ToUint8Array(dataBase64);
        const blobCopy = new Uint8Array(bytes.byteLength);
        blobCopy.set(bytes);
        const blob = new Blob([blobCopy], { type: mimeType || 'audio/wav' });
        objectUrl = URL.createObjectURL(blob);
      } catch {
        objectUrl = `data:${mimeType || 'audio/wav'};base64,${dataBase64}`;
      }

      const audio = new Audio(objectUrl);
      audio.volume = 1;
      this.activeAudioEl = audio;
      let settled = false;
      const cleanup = () => {
        if (this.activeAudioEl === audio) this.activeAudioEl = null;
        if (objectUrl.startsWith('blob:')) {
          try {
            URL.revokeObjectURL(objectUrl);
          } catch {
            // ignore
          }
        }
      };
      const done = () => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve();
      };
      audio.onplay = () => {
        if (!this.startedPlayback) {
          this.startedPlayback = true;
          onStart?.();
        }
      };
      audio.onended = done;
      audio.onerror = () => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error('تعذر تشغيل ملف الصوت.'));
      };
      audio.onpause = () => {
        if (!audio.ended) done();
      };
      void audio.play().catch((err) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (err instanceof Error && (err.name === 'NotAllowedError' || /notallowed|gesture|autoplay/i.test(err.message))) {
          reject(new AudioAutoplayBlockedError());
          return;
        }
        reject(err instanceof Error ? err : new AudioAutoplayBlockedError());
      });
    });
  }

  private async playCachedEntry(
    entry: CachedTtsAudio,
    opts: StreamingSpeechPlayCallbacks,
    waitForDrain: boolean,
  ): Promise<void> {
    if (this.disposed) return;
    if (entry.kind === 'pcm') {
      const ctx = this.ensureAudioContext();
      const running = await this.ensureAudioContextRunning(ctx);
      if (ctx && !running) {
        throw new AudioAutoplayBlockedError();
      }
      for (const chunk of entry.chunks) {
        if (this.disposed) return;
        this.enqueuePcmChunk(chunk, opts.onAudioStart, entry.mimeType);
      }
      if (waitForDrain) {
        await this.waitForScheduledAudioDrain();
      }
      return;
    }
    await this.playWavAudio(entry.data, entry.mimeType, opts.onAudioStart, waitForDrain);
  }

  private async fetchTtsSegment(
    seg: QueuedSpeechSegment,
    onPcmDelta?: (pcmBase64: string, mimeType?: string) => void,
  ): Promise<CachedTtsAudio | null> {
    const cached = getClientCachedTts(seg.cacheKey);
    if (cached) {
      if (onPcmDelta && cached.kind === 'pcm') {
        for (const chunk of cached.chunks) {
          if (this.disposed) return null;
          onPcmDelta(chunk, cached.mimeType);
        }
      }
      return cached;
    }
    if (this.disposed) return null;
    if (this.skipServerTts) {
      throw new TtsSegmentError('خدمة الصوت على الخادم غير متاحة.', 503);
    }

    const controller = new AbortController();
    this.abortControllers.add(controller);
    const timeoutId =
      typeof window !== 'undefined'
        ? window.setTimeout(() => controller.abort(), 20_000)
        : null;

    try {
      const headers = await seg.opts.getAuthHeaders();
      if (this.disposed || controller.signal.aborted) return null;

      const res = await fetch('/api/assistant/tts', {
        method: 'POST',
        headers: {
          ...headers,
          Accept: 'application/x-ndjson, application/json',
        },
        signal: controller.signal,
        body: JSON.stringify({
          text: seg.text,
          voiceName: seg.opts.voiceName,
          stream: true,
        }),
      });

      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (!res.ok) {
        const errPayload = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new TtsSegmentError(errPayload?.error || 'تعذر تشغيل الصوت حالياً.', res.status);
      }

      if (contentType.includes('application/x-ndjson') && res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let lineBuf = '';
        const pcmChunks: string[] = [];
        let pcmMimeType = 'audio/l16;rate=24000';
        let wavEntry: CachedTtsAudio | null = null;
        let streamError = '';
        let streamErrorStatus = 502;

        const handleLine = (line: string) => {
          const trimmed = line.trim();
          if (!trimmed) return;
          try {
            const evt = JSON.parse(trimmed) as {
              type?: string;
              data?: string;
              mimeType?: string;
              status?: number;
              error?: string;
            };
            if (evt.type === 'audio' && evt.data) {
              if (evt.mimeType) pcmMimeType = evt.mimeType;
              pcmChunks.push(evt.data);
              onPcmDelta?.(evt.data, pcmMimeType);
            } else if (evt.type === 'wav' && evt.data) {
              wavEntry = {
                kind: 'wav',
                data: evt.data,
                mimeType: evt.mimeType || 'audio/wav',
              };
            } else if (evt.type === 'error' && evt.error) {
              streamError = evt.error;
              if (typeof evt.status === 'number') streamErrorStatus = evt.status;
            }
          } catch {
            // ignore malformed NDJSON line
          }
        };

        while (true) {
          const { value, done } = await reader.read();
          if (this.disposed) {
            await reader.cancel().catch(() => {});
            return null;
          }
          if (value) {
            lineBuf += decoder.decode(value, { stream: !done });
            let nlIdx = lineBuf.indexOf('\n');
            while (nlIdx !== -1) {
              const line = lineBuf.slice(0, nlIdx);
              lineBuf = lineBuf.slice(nlIdx + 1);
              handleLine(line);
              nlIdx = lineBuf.indexOf('\n');
            }
          }
          if (done) {
            lineBuf += decoder.decode();
            if (lineBuf.trim()) handleLine(lineBuf);
            break;
          }
        }

        if (pcmChunks.length > 0) {
          const entry: CachedTtsAudio = {
            kind: 'pcm',
            chunks: pcmChunks,
            mimeType: pcmMimeType,
          };
          setClientCachedTts(seg.cacheKey, entry);
          return entry;
        }
        if (wavEntry) {
          setClientCachedTts(seg.cacheKey, wavEntry);
          return wavEntry;
        }
        throw new TtsSegmentError(streamError || 'تعذر توليد الصوت حالياً.', streamErrorStatus);
      }

      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        audioBase64?: string;
        mimeType?: string;
        error?: string;
      } | null;

      if (!data?.ok || !data.audioBase64) {
        throw new TtsSegmentError(data?.error || 'تعذر تشغيل الصوت حالياً.', res.status || 502);
      }
      const entry: CachedTtsAudio = {
        kind: 'wav',
        data: data.audioBase64,
        mimeType: data.mimeType || 'audio/wav',
      };
      setClientCachedTts(seg.cacheKey, entry);
      return entry;
    } finally {
      if (timeoutId !== null && typeof window !== 'undefined') {
        window.clearTimeout(timeoutId);
      }
      this.abortControllers.delete(controller);
    }
  }

  private scheduleUpcomingPrefetches(): void {
    if (this.disposed || this.skipServerTts) return;
    const limit = Math.min(PREFETCH_WINDOW, this.queue.length);
    for (let i = 0; i < limit; i++) {
      const seg = this.queue[i];
      if (!seg.prefetchPromise) {
        // Keep promise rejection handled until drainQueue awaits this segment
        seg.prefetchPromise = this.fetchTtsSegment(seg);
        void seg.prefetchPromise.catch(() => {});
      }
    }
  }

  private async runSegment(seg: QueuedSpeechSegment): Promise<void> {
    if (this.disposed) return;
    // Never carry an odd trailing PCM byte across separate TTS requests
    this.pendingPcmByte = null;
    try {
      const cached = getClientCachedTts(seg.cacheKey);
      if (cached) {
        await this.playCachedEntry(cached, seg.opts, false);
        return;
      }

      if (seg.prefetchPromise && !this.skipServerTts) {
        const prefetched = await seg.prefetchPromise;
        if (!prefetched || this.disposed) return;
        await this.playCachedEntry(prefetched, seg.opts, false);
        return;
      }

      if (this.skipServerTts) {
        throw new TtsSegmentError('خدمة الصوت على الخادم غير متاحة.', 503);
      }

      // First un-prefetched chunk: kick off AudioContext resume in parallel with fetch so chunk 1 starts immediately
      const ctx = this.ensureAudioContext();
      if (ctx && ctx.state === 'suspended') {
        void this.ensureAudioContextRunning(ctx);
      }

      let streamedPcmInline = false;
      const result = await this.fetchTtsSegment(seg, (pcmChunk, mimeType) => {
        streamedPcmInline = true;
        this.enqueuePcmChunk(pcmChunk, seg.opts.onAudioStart, mimeType);
      });
      if (!result || this.disposed) return;

      if (result.kind === 'wav') {
        await this.playWavAudio(result.data, result.mimeType, seg.opts.onAudioStart, false);
      } else if (!streamedPcmInline) {
        await this.playCachedEntry(result, seg.opts, false);
      } else if (this.audioCtx && (this.audioCtx.state as string) !== 'running') {
        const running = await this.ensureAudioContextRunning(this.audioCtx);
        if (!running) {
          for (const node of Array.from(this.activeNodes)) {
            try {
              node.stop();
            } catch {
              // ignore
            }
            this.activeNodes.delete(node);
          }
          this.nextPlaybackTime = this.audioCtx.currentTime;
          throw new AudioAutoplayBlockedError();
        }
      }
    } catch (err) {
      if ((err as Error).name === 'AbortError' || this.disposed) return;
      if (err instanceof TtsSegmentError && (err.status === 503 || err.status === 401)) {
        this.skipServerTts = true;
      }
      if (seg.opts.allowBrowserFallback) {
        await this.playBrowserFallback(seg.text, seg.opts.onAudioStart);
      } else {
        throw err;
      }
    } finally {
      this.pendingPcmByte = null;
    }
  }

  public enqueueSegment(
    text: string,
    opts: StreamingSpeechPlayCallbacks & { allowBrowserFallback?: boolean },
  ): void {
    const clean = cleanTextForSpeech(text);
    if (!clean || this.disposed) return;
    this.queue.push({
      text: clean,
      cacheKey: buildTtsClientCacheKey(opts.voiceName, clean),
      opts,
    });
    if (this.processing) {
      this.scheduleUpcomingPrefetches();
    } else {
      void this.drainQueue(opts.onError);
    }
  }

  private async drainQueue(onError?: (err: Error) => void): Promise<void> {
    if (this.processing) return;
    this.processing = true;
    const drainGen = this.playbackGen;
    try {
      while (this.queue.length > 0 && !this.disposed && drainGen === this.playbackGen) {
        const seg = this.queue.shift()!;
        const segmentPromise = this.runSegment(seg);
        // Kick off background prefetches immediately after the active segment starts fetching
        this.scheduleUpcomingPrefetches();
        try {
          await segmentPromise;
        } catch (err) {
          if (drainGen === this.playbackGen) {
            const handler = seg.opts.onError ?? onError;
            handler?.(err instanceof Error ? err : new Error(String(err)));
          }
        }
      }
      if (!this.disposed && drainGen === this.playbackGen) {
        await this.waitForScheduledAudioDrain();
      }
    } finally {
      this.processing = false;
      const resolvers = this.idleResolvers.splice(0, this.idleResolvers.length);
      for (const resolve of resolvers) resolve();
      if (!this.disposed && this.queue.length > 0) {
        void this.drainQueue(onError);
      }
    }
  }

  public waitUntilIdle(): Promise<void> {
    if (!this.processing && this.queue.length === 0) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.idleResolvers.push(resolve);
    });
  }

  /**
   * Cancels any active/queued speech turn without closing AudioContext so gesture unlock stays intact
   * across consecutive turns in a live conversation.
   */
  public clearPlayback(): void {
    if (this.disposed) return;
    this.playbackGen += 1;
    this.queue = [];
    this.startedPlayback = false;
    this.browserFallbackUsed = false;
    this.pendingPcmByte = null;
    activeSpeechUtterance = null;
    for (const ctrl of Array.from(this.abortControllers)) {
      ctrl.abort();
    }
    this.abortControllers.clear();
    if (this.activeAudioEl) {
      try {
        this.activeAudioEl.pause();
        this.activeAudioEl.src = '';
      } catch {
        // ignore
      }
      this.activeAudioEl = null;
    }
    for (const node of Array.from(this.activeNodes)) {
      try {
        node.stop();
      } catch {
        // ignore
      }
      this.activeNodes.delete(node);
    }
    const drainers = this.drainWaiters.splice(0, this.drainWaiters.length);
    for (const resolve of drainers) resolve();
    if (this.audioCtx) {
      this.nextPlaybackTime = this.audioCtx.currentTime;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    const resolvers = this.idleResolvers.splice(0, this.idleResolvers.length);
    for (const resolve of resolvers) resolve();
  }

  public stop(): void {
    this.clearPlayback();
    this.disposed = true;
    if (this.audioCtx) {
      this.nextPlaybackTime = this.audioCtx.currentTime;
      void this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
  }
}
