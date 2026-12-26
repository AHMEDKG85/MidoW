/**
 * Browser Web Audio helper for Gemini Live API:
 * - Captures microphone at 16kHz PCM16 base64
 * - Plays back incoming PCM16 base64 chunks cleanly via scheduled BufferSource queue
 * - Supports instant barge-in queue clearing on interruption and speaker unlock recovery
 */

import { computeScheduledStartTime, parsePcmSampleRate } from './speechPipeline';
import { shouldDropTrailingAudioPacket } from './voiceTurnControl';

function float32ToPcm16Base64(float32: Float32Array): { base64: string; rms: number } {
  const pcm16 = new Int16Array(float32.length);
  let sumSq = 0;
  for (let i = 0; i < float32.length; i++) {
    const sample = Math.max(-1, Math.min(1, float32[i]));
    sumSq += sample * sample;
    pcm16[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
  }
  const bytes = new Uint8Array(pcm16.buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return {
    base64: btoa(binary),
    rms: Math.sqrt(sumSq / Math.max(1, float32.length)),
  };
}

function createAudioCtxSafe(
  AudioCtx: typeof AudioContext,
  preferredSampleRate: number,
): AudioContext {
  try {
    return new AudioCtx({ sampleRate: preferredSampleRate });
  } catch {
    return new AudioCtx();
  }
}

function resampleFloat32To16k(input: Float32Array, sourceRate: number): Float32Array {
  if (!sourceRate || Math.abs(sourceRate - 16000) < 100) {
    return input;
  }
  const ratio = sourceRate / 16000;
  const targetLen = Math.max(1, Math.round(input.length / ratio));
  const out = new Float32Array(targetLen);
  for (let i = 0; i < targetLen; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const a = input[idx] ?? 0;
    const b = input[Math.min(idx + 1, input.length - 1)] ?? a;
    out[i] = a + (b - a) * frac;
  }
  return out;
}

export class LiveVoiceAudioSession {
  private inputCtx: AudioContext | null = null;
  private outputCtx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private processorNode: ScriptProcessorNode | null = null;
  private silentGainNode: GainNode | null = null;
  private activePlaybackNodes = new Set<AudioBufferSourceNode>();
  private nextPlaybackTime = 0;
  private muted = false;
  private disposed = false;
  private notifiedPlaybackBlock = false;
  private pendingPcmByte: number | null = null;
  private suppressOutputUntilMs = 0;

  public onAudioChunk?: (base64Pcm16: string, rmsLevel: number) => void;
  public onPlaybackStateChange?: (isPlaying: boolean) => void;
  public onPlaybackError?: (err: Error) => void;

  /**
   * Call synchronously inside click handler before network/mic awaits so speaker output stays unlocked.
   */
  public warmupOutput(): void {
    if (this.disposed || typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!this.outputCtx || this.outputCtx.state === 'closed') {
      this.outputCtx = createAudioCtxSafe(AudioCtx, 24000);
    }
    if (this.outputCtx.state === 'suspended') {
      void this.outputCtx.resume().catch(() => {});
    }
    try {
      const silent = this.outputCtx.createBuffer(1, 1, this.outputCtx.sampleRate || 24000);
      const src = this.outputCtx.createBufferSource();
      src.buffer = silent;
      src.connect(this.outputCtx.destination);
      src.start(0);
    } catch {
      // ignore
    }
  }

  public async startCapture(): Promise<void> {
    if (this.disposed) return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      throw new Error('المتصفح لا يدعم Web Audio API');
    }

    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });

    this.inputCtx = createAudioCtxSafe(AudioCtx, 16000);
    if (!this.outputCtx || this.outputCtx.state === 'closed') {
      this.outputCtx = createAudioCtxSafe(AudioCtx, 24000);
    }
    if (this.inputCtx.state === 'suspended') await this.inputCtx.resume().catch(() => {});
    if (this.outputCtx.state === 'suspended') await this.outputCtx.resume().catch(() => {});

    const captureSampleRate = this.inputCtx.sampleRate || 16000;
    const captureBufferSize = captureSampleRate >= 32000 ? 2048 : 1024;
    this.sourceNode = this.inputCtx.createMediaStreamSource(this.stream);
    this.processorNode = this.inputCtx.createScriptProcessor(captureBufferSize, 1, 1);
    // Route through zero-gain node so ScriptProcessor runs without local speaker feedback
    this.silentGainNode = this.inputCtx.createGain();
    this.silentGainNode.gain.value = 0;

    this.processorNode.onaudioprocess = (event) => {
      if (this.disposed || this.muted) return;
      if (this.inputCtx && this.inputCtx.state === 'suspended') {
        void this.inputCtx.resume().catch(() => {});
      }
      const rawData = event.inputBuffer.getChannelData(0);
      const pcmData = resampleFloat32To16k(rawData, captureSampleRate);
      const { base64, rms } = float32ToPcm16Base64(pcmData);
      this.onAudioChunk?.(base64, rms);
    };

    this.sourceNode.connect(this.processorNode);
    this.processorNode.connect(this.silentGainNode);
    this.silentGainNode.connect(this.inputCtx.destination);
  }

  public setMuted(mute: boolean): void {
    this.muted = mute;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public getOutputState(): AudioContextState | 'none' {
    return this.outputCtx ? this.outputCtx.state : 'none';
  }

  public async resumeOutput(): Promise<boolean> {
    if (this.disposed || !this.outputCtx) return false;
    try {
      await this.outputCtx.resume();
    } catch {
      return false;
    }
    const unlocked = this.outputCtx.state === 'running';
    if (unlocked) {
      this.notifiedPlaybackBlock = false;
    }
    return unlocked;
  }

  public suppressOutputFor(durationMs = 350): void {
    this.suppressOutputUntilMs = Math.max(this.suppressOutputUntilMs, Date.now() + Math.max(0, durationMs));
  }

  public clearOutputSuppression(): void {
    this.suppressOutputUntilMs = 0;
  }

  public isPlayingOutput(): boolean {
    return this.activePlaybackNodes.size > 0;
  }

  public enqueueOutputPcm24k(base64Pcm: string, mimeType?: string): void {
    if (this.disposed || !base64Pcm) return;
    if (shouldDropTrailingAudioPacket(Date.now(), this.suppressOutputUntilMs)) return;
    if (!this.outputCtx || this.outputCtx.state === 'closed') {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.outputCtx = createAudioCtxSafe(AudioCtx, 24000);
    }
    if (this.outputCtx.state === 'suspended') {
      void this.outputCtx
        .resume()
        .then(() => {
          if (this.outputCtx?.state === 'running') {
            this.notifiedPlaybackBlock = false;
          } else if (!this.notifiedPlaybackBlock && !this.disposed) {
            this.notifiedPlaybackBlock = true;
            this.onPlaybackError?.(new Error('المتصفح حظر الصوت التلقائي — اضغط لتفعيل السماعة.'));
          }
        })
        .catch(() => {
          if (!this.notifiedPlaybackBlock && !this.disposed) {
            this.notifiedPlaybackBlock = true;
            this.onPlaybackError?.(new Error('المتصفح حظر الصوت التلقائي — اضغط لتفعيل السماعة.'));
          }
        });
    }

    const rawBinary = atob(base64Pcm);
    const extra = this.pendingPcmByte !== null ? 1 : 0;
    const rawBytes = new Uint8Array(rawBinary.length + extra);
    if (this.pendingPcmByte !== null) {
      rawBytes[0] = this.pendingPcmByte;
      this.pendingPcmByte = null;
    }
    for (let i = 0; i < rawBinary.length; i++) {
      rawBytes[i + extra] = rawBinary.charCodeAt(i);
    }
    let alignedBytes = rawBytes;
    if (alignedBytes.byteLength % 2 === 1) {
      this.pendingPcmByte = alignedBytes[alignedBytes.byteLength - 1];
      alignedBytes = alignedBytes.subarray(0, alignedBytes.byteLength - 1);
    }
    const sampleCount = Math.floor(alignedBytes.byteLength / 2);
    if (sampleCount === 0) return;
    const view = new DataView(alignedBytes.buffer, alignedBytes.byteOffset, sampleCount * 2);
    const samples = new Float32Array(sampleCount);
    for (let i = 0; i < sampleCount; i++) {
      samples[i] = view.getInt16(i * 2, true) / 32768;
    }

    const sampleRate = parsePcmSampleRate(mimeType);
    const buffer = this.outputCtx.createBuffer(1, samples.length, sampleRate);
    buffer.getChannelData(0).set(samples);

    const src = this.outputCtx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.outputCtx.destination);

    const now = this.outputCtx.currentTime;
    const startAt = computeScheduledStartTime(now, this.nextPlaybackTime);
    this.nextPlaybackTime = startAt + buffer.duration;

    this.activePlaybackNodes.add(src);
    if (this.activePlaybackNodes.size === 1) {
      this.onPlaybackStateChange?.(true);
    }

    src.onended = () => {
      this.activePlaybackNodes.delete(src);
      if (this.activePlaybackNodes.size === 0) {
        this.onPlaybackStateChange?.(false);
      }
    };

    src.start(startAt);
  }

  public interruptPlayback(): void {
    this.pendingPcmByte = null;
    for (const node of Array.from(this.activePlaybackNodes)) {
      try {
        node.stop();
      } catch {
        // ignore
      }
      this.activePlaybackNodes.delete(node);
    }
    if (this.outputCtx) {
      this.nextPlaybackTime = this.outputCtx.currentTime;
    } else {
      this.nextPlaybackTime = 0;
    }
    this.onPlaybackStateChange?.(false);
  }

  public stop(): void {
    this.disposed = true;
    this.onAudioChunk = undefined;
    this.onPlaybackStateChange = undefined;
    this.onPlaybackError = undefined;
    this.interruptPlayback();
    try {
      this.processorNode?.disconnect();
      this.sourceNode?.disconnect();
      this.silentGainNode?.disconnect();
    } catch {
      // ignore
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
    }
    void this.inputCtx?.close().catch(() => {});
    void this.outputCtx?.close().catch(() => {});
    this.processorNode = null;
    this.sourceNode = null;
    this.silentGainNode = null;
    this.stream = null;
    this.inputCtx = null;
    this.outputCtx = null;
  }
}
