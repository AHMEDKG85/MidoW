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

  const firstMax = Math.max(36, opts.firstChunkMaxChars ?? 75);
  const nextMax = Math.max(80, opts.nextChunkMaxChars ?? 320);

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
  minChunkChars = 20,
  maxChunkChars = 130,
): { chunk: string; nextOffset: number } | null {
  if (!buffer || emittedUpTo >= buffer.length) return null;
  const slice = buffer.slice(emittedUpTo);
  if (slice.length < minChunkChars) return null;

  const boundaryRe = /([.!؟?\n]+|،\s+|,\s+)/g;
  let match: RegExpExecArray | null;
  while ((match = boundaryRe.exec(slice)) !== null) {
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
    let cut = slice.lastIndexOf(' ', maxChunkChars);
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

export function decodeBase64Pcm16ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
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

const PREFETCH_WINDOW = 2;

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

  private ensureAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.audioCtx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.audioCtx = new AudioCtx({ sampleRate: 24000 });
    }
    if (this.audioCtx.state === 'suspended') {
      void this.audioCtx.resume().catch(() => {});
    }
    return this.audioCtx;
  }

  /**
   * Call synchronously inside click/submit handlers so Web Audio unlocks before network requests finish.
   */
  public warmup(): void {
    if (this.disposed) return;
    this.ensureAudioContext();
  }

  private resolveDrainWaitersIfEmpty(): void {
    if (this.activeNodes.size === 0 && this.drainWaiters.length > 0) {
      const waiters = this.drainWaiters.splice(0, this.drainWaiters.length);
      for (const resolve of waiters) resolve();
    }
  }

  private enqueuePcmChunk(base64Pcm: string, onStart?: () => void): void {
    if (this.disposed || !base64Pcm) return;
    const ctx = this.ensureAudioContext();
    if (!ctx) return;

    const samples = decodeBase64Pcm16ToFloat32(base64Pcm);
    if (samples.length === 0) return;

    const buffer = ctx.createBuffer(1, samples.length, 24000);
    buffer.getChannelData(0).set(samples);

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(ctx.destination);

    const now = ctx.currentTime;
    const startAt = Math.max(now + 0.008, this.nextPlaybackTime);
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
      const safetyTimer = window.setTimeout(done, remainingMs + 100);
      this.drainWaiters.push(done);
      if (this.disposed || this.activeNodes.size === 0) {
        done();
      }
    });
  }

  private playBrowserFallback(text: string, onStart?: () => void): Promise<void> {
    return new Promise<void>((resolve) => {
      if (
        this.disposed ||
        typeof window === 'undefined' ||
        !('speechSynthesis' in window) ||
        typeof SpeechSynthesisUtterance === 'undefined'
      ) {
        resolve();
        return;
      }
      try {
        window.speechSynthesis.cancel();
        const utt = new SpeechSynthesisUtterance(cleanTextForSpeech(text, 700));
        utt.lang = /[\u0600-\u06FF]/.test(text) ? 'ar-EG' : 'en-US';
        utt.rate = 1.08;
        utt.onstart = () => {
          if (!this.startedPlayback) {
            this.startedPlayback = true;
            onStart?.();
          }
        };
        utt.onend = () => resolve();
        utt.onerror = () => resolve();
        window.speechSynthesis.speak(utt);
      } catch {
        resolve();
      }
    });
  }

  private async playWavAudio(dataBase64: string, mimeType: string, onStart?: () => void): Promise<void> {
    if (this.disposed) return;
    await new Promise<void>((resolve) => {
      const audio = new Audio(`data:${mimeType || 'audio/wav'};base64,${dataBase64}`);
      this.activeAudioEl = audio;
      const done = () => {
        if (this.activeAudioEl === audio) this.activeAudioEl = null;
        resolve();
      };
      audio.onplay = () => {
        if (!this.startedPlayback) {
          this.startedPlayback = true;
          onStart?.();
        }
      };
      audio.onended = done;
      audio.onerror = done;
      audio.onpause = () => {
        if (!audio.ended) done();
      };
      void audio.play().catch(done);
    });
  }

  private async playCachedEntry(
    entry: CachedTtsAudio,
    opts: StreamingSpeechPlayCallbacks,
    waitForDrain: boolean,
  ): Promise<void> {
    if (this.disposed) return;
    if (entry.kind === 'pcm') {
      for (const chunk of entry.chunks) {
        if (this.disposed) return;
        this.enqueuePcmChunk(chunk, opts.onAudioStart);
      }
      if (waitForDrain) {
        await this.waitForScheduledAudioDrain();
      }
      return;
    }
    await this.playWavAudio(entry.data, entry.mimeType, opts.onAudioStart);
  }

  private async fetchTtsSegment(
    seg: QueuedSpeechSegment,
    onPcmDelta?: (pcmBase64: string) => void,
  ): Promise<CachedTtsAudio | null> {
    const cached = getClientCachedTts(seg.cacheKey);
    if (cached) {
      if (onPcmDelta && cached.kind === 'pcm') {
        for (const chunk of cached.chunks) {
          if (this.disposed) return null;
          onPcmDelta(chunk);
        }
      }
      return cached;
    }
    if (this.disposed) return null;

    const controller = new AbortController();
    this.abortControllers.add(controller);

    try {
      const headers = await seg.opts.getAuthHeaders();
      if (this.disposed) return null;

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
        throw new Error(errPayload?.error || 'تعذر تشغيل الصوت حالياً.');
      }

      if (contentType.includes('application/x-ndjson') && res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let lineBuf = '';
        const pcmChunks: string[] = [];
        let wavEntry: CachedTtsAudio | null = null;
        let streamError = '';

        const handleLine = (line: string) => {
          const trimmed = line.trim();
          if (!trimmed) return;
          try {
            const evt = JSON.parse(trimmed) as {
              type?: string;
              data?: string;
              mimeType?: string;
              error?: string;
            };
            if (evt.type === 'audio' && evt.data) {
              pcmChunks.push(evt.data);
              onPcmDelta?.(evt.data);
            } else if (evt.type === 'wav' && evt.data) {
              wavEntry = {
                kind: 'wav',
                data: evt.data,
                mimeType: evt.mimeType || 'audio/wav',
              };
            } else if (evt.type === 'error' && evt.error) {
              streamError = evt.error;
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
            mimeType: 'audio/l16;rate=24000',
          };
          setClientCachedTts(seg.cacheKey, entry);
          return entry;
        }
        if (wavEntry) {
          setClientCachedTts(seg.cacheKey, wavEntry);
          return wavEntry;
        }
        throw new Error(streamError || 'تعذر توليد الصوت حالياً.');
      }

      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        audioBase64?: string;
        mimeType?: string;
        error?: string;
      } | null;

      if (!data?.ok || !data.audioBase64) {
        throw new Error(data?.error || 'تعذر تشغيل الصوت حالياً.');
      }
      const entry: CachedTtsAudio = {
        kind: 'wav',
        data: data.audioBase64,
        mimeType: data.mimeType || 'audio/wav',
      };
      setClientCachedTts(seg.cacheKey, entry);
      return entry;
    } finally {
      this.abortControllers.delete(controller);
    }
  }

  private scheduleUpcomingPrefetches(): void {
    if (this.disposed) return;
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

  private async runSegment(seg: QueuedSpeechSegment, isLastQueued: boolean): Promise<void> {
    if (this.disposed) return;
    try {
      const cached = getClientCachedTts(seg.cacheKey);
      if (cached) {
        await this.playCachedEntry(cached, seg.opts, isLastQueued);
        return;
      }

      if (seg.prefetchPromise) {
        const prefetched = await seg.prefetchPromise;
        if (!prefetched || this.disposed) return;
        await this.playCachedEntry(prefetched, seg.opts, isLastQueued);
        return;
      }

      // First un-prefetched chunk: stream PCM chunks directly into Web Audio for minimum TTFA
      let streamedPcmInline = false;
      const result = await this.fetchTtsSegment(seg, (pcmChunk) => {
        streamedPcmInline = true;
        this.enqueuePcmChunk(pcmChunk, seg.opts.onAudioStart);
      });
      if (!result || this.disposed) return;

      if (result.kind === 'wav') {
        await this.playWavAudio(result.data, result.mimeType, seg.opts.onAudioStart);
      } else if (!streamedPcmInline) {
        await this.playCachedEntry(result, seg.opts, isLastQueued);
      } else if (isLastQueued) {
        await this.waitForScheduledAudioDrain();
      }
    } catch (err) {
      if ((err as Error).name === 'AbortError' || this.disposed) return;
      if (seg.opts.allowBrowserFallback) {
        await this.playBrowserFallback(seg.text, seg.opts.onAudioStart);
      } else {
        throw err;
      }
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
    try {
      while (this.queue.length > 0 && !this.disposed) {
        const seg = this.queue.shift()!;
        // Immediately begin background prefetching for the next queued chunks in parallel
        this.scheduleUpcomingPrefetches();
        const hasMoreQueued = this.queue.length > 0;
        try {
          await this.runSegment(seg, !hasMoreQueued);
        } catch (err) {
          onError?.(err instanceof Error ? err : new Error(String(err)));
        }
      }
      if (!this.disposed) {
        await this.waitForScheduledAudioDrain();
      }
    } finally {
      this.processing = false;
      const resolvers = this.idleResolvers.splice(0, this.idleResolvers.length);
      for (const resolve of resolvers) resolve();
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

  public stop(): void {
    this.disposed = true;
    this.queue = [];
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
      void this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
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
}
