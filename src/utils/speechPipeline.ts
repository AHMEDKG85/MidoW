/**
 * Pure speech text cleaning, sentence/clause chunking, incremental streaming prefix extraction,
 * and low-latency Web Audio PCM16 streaming playback for Mido AI TTS.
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
 * - First chunk is kept compact (`firstChunkMaxChars`) so TTS starts playing in <500ms.
 * - Subsequent chunks balance natural phrasing with minimal round-trips.
 */
export function splitSpeechChunks(
  raw: string,
  opts: { firstChunkMaxChars?: number; nextChunkMaxChars?: number } = {},
): string[] {
  const clean = cleanTextForSpeech(raw);
  if (!clean) return [];

  const firstMax = Math.max(40, opts.firstChunkMaxChars ?? 125);
  const nextMax = Math.max(80, opts.nextChunkMaxChars ?? 260);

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
  minChunkChars = 24,
  maxChunkChars = 140,
): { chunk: string; nextOffset: number } | null {
  if (!buffer || emittedUpTo >= buffer.length) return null;
  const slice = buffer.slice(emittedUpTo);
  if (slice.length < minChunkChars) return null;

  // Prefer natural sentence/clause endings once we have enough words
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

  // If the AI is producing a very long clause without punctuation, flush at word boundary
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

export interface StreamingSpeechPlayCallbacks {
  getAuthHeaders: () => Promise<Record<string, string>>;
  voiceName: string;
  onAudioStart?: () => void;
  onError?: (err: Error) => void;
}

/**
 * Progressive streaming speech synthesizer & Web Audio queue.
 * Plays 24kHz raw PCM chunks as they arrive over NDJSON streaming TTS,
 * supports pre-queuing multiple sentences while chat text is still streaming,
 * and falls back cleanly to browser SpeechSynthesis when needed.
 */
export class StreamingSpeechController {
  private audioCtx: AudioContext | null = null;
  private activeNodes = new Set<AudioBufferSourceNode>();
  private activeAudioEl: HTMLAudioElement | null = null;
  private nextPlaybackTime = 0;
  private abortController: AbortController | null = null;
  private disposed = false;
  private startedPlayback = false;
  private queue: Array<() => Promise<void>> = [];
  private processing = false;
  private idleResolvers: Array<() => void> = [];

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
    const startAt = Math.max(now + 0.012, this.nextPlaybackTime);
    this.nextPlaybackTime = startAt + buffer.duration;

    this.activeNodes.add(src);
    if (!this.startedPlayback) {
      this.startedPlayback = true;
      onStart?.();
    }

    src.onended = () => {
      this.activeNodes.delete(src);
    };

    src.start(startAt);
  }

  private async waitForScheduledAudioDrain(): Promise<void> {
    if (this.disposed) return;
    const ctx = this.audioCtx;
    if (!ctx || this.activeNodes.size === 0) return;
    const remainingMs = Math.max(0, (this.nextPlaybackTime - ctx.currentTime) * 1000);
    if (remainingMs <= 10) return;
    await new Promise<void>((resolve) => {
      const timer = window.setTimeout(resolve, remainingMs + 40);
      const check = window.setInterval(() => {
        if (this.disposed || this.activeNodes.size === 0) {
          window.clearTimeout(timer);
          window.clearInterval(check);
          resolve();
        }
      }, 60);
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

  private async runTtsChunk(
    text: string,
    opts: StreamingSpeechPlayCallbacks & { allowBrowserFallback?: boolean },
  ): Promise<void> {
    const clean = cleanTextForSpeech(text);
    if (!clean || this.disposed) return;

    const controller = new AbortController();
    this.abortController = controller;

    try {
      const headers = await opts.getAuthHeaders();
      if (this.disposed) return;

      const res = await fetch('/api/assistant/tts', {
        method: 'POST',
        headers: {
          ...headers,
          Accept: 'application/x-ndjson, application/json',
        },
        signal: controller.signal,
        body: JSON.stringify({
          text: clean,
          voiceName: opts.voiceName,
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
        let receivedAudio = false;
        let streamError = '';

        const handleLine = async (line: string) => {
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
              receivedAudio = true;
              this.enqueuePcmChunk(evt.data, opts.onAudioStart);
            } else if (evt.type === 'wav' && evt.data) {
              receivedAudio = true;
              await this.playWavAudio(evt.data, evt.mimeType || 'audio/wav', opts.onAudioStart);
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
            return;
          }
          if (value) {
            lineBuf += decoder.decode(value, { stream: !done });
            let nlIdx = lineBuf.indexOf('\n');
            while (nlIdx !== -1) {
              const line = lineBuf.slice(0, nlIdx);
              lineBuf = lineBuf.slice(nlIdx + 1);
              await handleLine(line);
              nlIdx = lineBuf.indexOf('\n');
            }
          }
          if (done) {
            lineBuf += decoder.decode();
            if (lineBuf.trim()) await handleLine(lineBuf);
            break;
          }
        }

        if (!receivedAudio) {
          throw new Error(streamError || 'تعذر توليد الصوت حالياً.');
        }
        await this.waitForScheduledAudioDrain();
        return;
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
      await this.playWavAudio(data.audioBase64, data.mimeType || 'audio/wav', opts.onAudioStart);
    } catch (err) {
      if ((err as Error).name === 'AbortError' || this.disposed) return;
      if (opts.allowBrowserFallback) {
        await this.playBrowserFallback(clean, opts.onAudioStart);
      } else {
        throw err;
      }
    } finally {
      if (this.abortController === controller) {
        this.abortController = null;
      }
    }
  }

  public enqueueSegment(
    text: string,
    opts: StreamingSpeechPlayCallbacks & { allowBrowserFallback?: boolean },
  ): void {
    const clean = cleanTextForSpeech(text);
    if (!clean || this.disposed) return;
    this.queue.push(() => this.runTtsChunk(clean, opts));
    if (!this.processing) {
      void this.drainQueue(opts.onError);
    }
  }

  private async drainQueue(onError?: (err: Error) => void): Promise<void> {
    if (this.processing) return;
    this.processing = true;
    try {
      while (this.queue.length > 0 && !this.disposed) {
        const task = this.queue.shift()!;
        try {
          await task();
        } catch (err) {
          onError?.(err instanceof Error ? err : new Error(String(err)));
        }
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
    this.abortController?.abort();
    this.abortController = null;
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
