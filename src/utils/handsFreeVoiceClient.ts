/**
 * Browser Hands-Free Voice Call client for environments without WebSocket relay (e.g. Vercel Serverless).
 * Uses Web Audio AnalyserNode for real-time mic levels, adaptive VAD silence detection,
 * and continuous barge-in monitoring so the user can interrupt AI replies by speaking naturally.
 */

import { stepBargeInDetector, stepListeningVad } from './voiceTurnControl';

export interface HandsFreeVoiceClientCallbacks {
  onMicLevel?: (rms: number) => void;
  onSpeechDetectedChange?: (speaking: boolean) => void;
  onBargeIn?: () => void;
  onTurnAudio: (blob: Blob, mimeType: string) => void;
  onError?: (message: string) => void;
  silenceCommitMs?: number;
}

const MIME_CANDIDATES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/ogg;codecs=opus',
];

const MIN_TURN_BLOB_BYTES = 400;

export class HandsFreeLiveVoiceClient {
  private stream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private analyser: AnalyserNode | null = null;
  private freqBuffer: Float32Array<ArrayBuffer> | null = null;
  private meterTimer: number | null = null;

  private recorder: MediaRecorder | null = null;
  private recorderSeq = 0;
  private chunks: Blob[] = [];
  private chosenMime = '';
  private turnStartedAtMs = 0;
  private speechStartedAtMs = 0;
  private lastSpeechAtMs = 0;
  private hasSpokenInTurn = false;
  private noiseFloor = 0.008;
  private calibrationFrames = 0;

  private bargeInStartedAtMs = 0;
  private lastBargeInAtMs = 0;
  private monitorBargeIn = false;

  private muted = false;
  private paused = false;
  private disposed = false;

  private readonly silenceCommitMs: number;
  private readonly callbacks: HandsFreeVoiceClientCallbacks;

  constructor(callbacks: HandsFreeVoiceClientCallbacks) {
    this.callbacks = callbacks;
    this.silenceCommitMs = callbacks.silenceCommitMs ?? 1000;
  }

  public async start(): Promise<void> {
    if (this.disposed) return;
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      throw new Error('المتصفح لا يدعم التسجيل الصوتي المباشر.');
    }

    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    if (this.disposed) {
      this.stopStreamTracks();
      return;
    }

    this.chosenMime = MIME_CANDIDATES.find((m) => MediaRecorder.isTypeSupported(m)) || '';

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      this.audioCtx = new AudioCtx();
      if (this.audioCtx.state === 'suspended') {
        await this.audioCtx.resume().catch(() => {});
      }
      this.sourceNode = this.audioCtx.createMediaStreamSource(this.stream);
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 1024;
      this.sourceNode.connect(this.analyser);
      this.freqBuffer = new Float32Array(new ArrayBuffer(this.analyser.fftSize * 4));
    }

    this.startMeterLoop();
    this.startTurnRecorder();
  }

  private startMeterLoop(): void {
    if (this.meterTimer !== null) {
      window.clearInterval(this.meterTimer);
    }
    this.meterTimer = window.setInterval(() => {
      if (this.disposed) return;
      if (this.muted || !this.analyser || !this.freqBuffer) {
        this.callbacks.onMicLevel?.(0);
        return;
      }
      if (this.audioCtx && this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume().catch(() => {});
      }

      // If paused and not monitoring for voice barge-in, stay quiet.
      if (this.paused && !this.monitorBargeIn) {
        this.callbacks.onMicLevel?.(0);
        return;
      }

      this.analyser.getFloatTimeDomainData(this.freqBuffer);
      let sumSq = 0;
      for (let i = 0; i < this.freqBuffer.length; i++) {
        const s = this.freqBuffer[i];
        sumSq += s * s;
      }
      const rms = Math.sqrt(sumSq / Math.max(1, this.freqBuffer.length));
      this.callbacks.onMicLevel?.(rms);

      const now = Date.now();

      // While AI is thinking/speaking, watch for sustained user speech above echo threshold.
      if (this.paused && this.monitorBargeIn) {
        const barge = stepBargeInDetector({
          rms,
          nowMs: now,
          noiseFloor: this.noiseFloor,
          bargeInStartedAtMs: this.bargeInStartedAtMs,
          lastBargeInAtMs: this.lastBargeInAtMs,
        });
        this.bargeInStartedAtMs = barge.bargeInStartedAtMs;
        this.lastBargeInAtMs = barge.lastBargeInAtMs;
        if (barge.triggered) {
          this.paused = false;
          this.monitorBargeIn = false;
          this.callbacks.onBargeIn?.();
          if (!this.disposed && !this.muted) {
            this.startTurnRecorder(true);
          }
        }
        return;
      }

      // Ensure a recorder is always running when actively listening.
      if (!this.paused && !this.muted && (!this.recorder || this.recorder.state === 'inactive')) {
        this.startTurnRecorder(false);
      }

      const vad = stepListeningVad({
        rms,
        nowMs: now,
        noiseFloor: this.noiseFloor,
        calibrationFrames: this.calibrationFrames,
        speechStartedAtMs: this.speechStartedAtMs,
        lastSpeechAtMs: this.lastSpeechAtMs,
        hasSpokenInTurn: this.hasSpokenInTurn,
        turnStartedAtMs: this.turnStartedAtMs,
        silenceCommitMs: this.silenceCommitMs,
      });

      this.noiseFloor = vad.noiseFloor;
      this.calibrationFrames = vad.calibrationFrames;
      this.speechStartedAtMs = vad.speechStartedAtMs;
      this.lastSpeechAtMs = vad.lastSpeechAtMs;
      this.hasSpokenInTurn = vad.hasSpokenInTurn;

      if (vad.speechJustStarted) {
        this.callbacks.onSpeechDetectedChange?.(true);
      }

      if (this.recorder && this.recorder.state === 'recording') {
        if (vad.shouldCommitTurn) {
          this.commitCurrentTurn();
        } else if (vad.shouldRotateIdle) {
          this.discardAndResetRecorder();
          this.startTurnRecorder(false);
        }
      }
    }, 50);
  }

  private discardAndResetRecorder(): void {
    this.recorderSeq += 1;
    const prev = this.recorder;
    this.recorder = null;
    this.chunks = [];
    this.hasSpokenInTurn = false;
    this.speechStartedAtMs = 0;
    this.lastSpeechAtMs = 0;
    if (prev && prev.state !== 'inactive') {
      try {
        prev.ondataavailable = null;
        prev.onstop = null;
        prev.onerror = null;
        prev.stop();
      } catch {
        // ignore
      }
    }
  }

  private startTurnRecorder(triggeredByBargeIn = false): void {
    if (this.disposed || this.paused || this.muted || !this.stream) return;
    if (this.recorder && this.recorder.state !== 'inactive') return;

    const now = Date.now();
    const seq = ++this.recorderSeq;
    this.chunks = [];
    this.hasSpokenInTurn = triggeredByBargeIn;
    this.speechStartedAtMs = triggeredByBargeIn ? now : 0;
    this.lastSpeechAtMs = triggeredByBargeIn ? now : 0;
    this.turnStartedAtMs = now;
    this.bargeInStartedAtMs = 0;
    this.callbacks.onSpeechDetectedChange?.(triggeredByBargeIn);

    try {
      const rec = this.chosenMime
        ? new MediaRecorder(this.stream, { mimeType: this.chosenMime })
        : new MediaRecorder(this.stream);

      rec.ondataavailable = (ev) => {
        if (seq !== this.recorderSeq || this.disposed) return;
        if (ev.data && ev.data.size > 0) {
          this.chunks.push(ev.data);
        }
      };

      rec.onerror = () => {
        if (seq !== this.recorderSeq || this.disposed) return;
        this.discardAndResetRecorder();
        if (!this.paused && !this.muted) {
          this.startTurnRecorder(false);
        }
      };

      rec.onstop = () => {
        if (seq !== this.recorderSeq || this.disposed) return;
        const hadSpeech = this.hasSpokenInTurn;
        const capturedChunks = [...this.chunks];
        const mime = rec.mimeType || this.chosenMime || 'audio/webm';

        this.recorder = null;
        this.chunks = [];
        this.hasSpokenInTurn = false;
        this.speechStartedAtMs = 0;
        this.lastSpeechAtMs = 0;
        this.callbacks.onSpeechDetectedChange?.(false);

        if (!this.paused && !this.muted && hadSpeech && capturedChunks.length > 0) {
          const blob = new Blob(capturedChunks, { type: mime });
          if (blob.size >= MIN_TURN_BLOB_BYTES) {
            this.callbacks.onTurnAudio(blob, mime);
            return;
          }
        }

        // If too tiny or silently stopped while still active, keep listening seamlessly.
        if (!this.disposed && !this.paused && !this.muted) {
          this.startTurnRecorder(false);
        }
      };

      this.recorder = rec;
      rec.start(100);
    } catch (err) {
      this.recorder = null;
      this.callbacks.onError?.(
        err instanceof Error ? err.message : 'تعذر بدء التقاط الصوت.',
      );
    }
  }

  public commitCurrentTurn(): void {
    if (this.disposed) return;
    if (this.recorder && this.recorder.state === 'recording') {
      this.hasSpokenInTurn = true;
      try {
        this.recorder.stop();
      } catch {
        this.discardAndResetRecorder();
      }
    }
  }

  /**
   * Stops capturing turn audio while the assistant is thinking/speaking,
   * optionally keeping the analyser alive to detect natural voice barge-in.
   */
  public pauseListening(opts: { monitorBargeIn?: boolean } = {}): void {
    this.paused = true;
    this.monitorBargeIn = Boolean(opts.monitorBargeIn);
    this.bargeInStartedAtMs = 0;
    this.callbacks.onSpeechDetectedChange?.(false);
    if (!this.monitorBargeIn) {
      this.callbacks.onMicLevel?.(0);
    }
    this.discardAndResetRecorder();
  }

  public resumeListening(opts: { forceFreshRecorder?: boolean } = {}): void {
    if (this.disposed) return;
    this.paused = false;
    this.monitorBargeIn = false;
    this.bargeInStartedAtMs = 0;
    this.calibrationFrames = 0;
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      void this.audioCtx.resume().catch(() => {});
    }
    if (opts.forceFreshRecorder) {
      this.discardAndResetRecorder();
    }
    if (!this.muted) {
      this.startTurnRecorder(false);
    }
  }

  public setMuted(mute: boolean): void {
    this.muted = mute;
    if (this.stream) {
      for (const track of this.stream.getAudioTracks()) {
        track.enabled = !mute;
      }
    }
    if (mute) {
      this.bargeInStartedAtMs = 0;
      this.callbacks.onMicLevel?.(0);
      this.callbacks.onSpeechDetectedChange?.(false);
      this.discardAndResetRecorder();
    } else if (!this.paused && !this.disposed) {
      if (this.audioCtx && this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume().catch(() => {});
      }
      this.startTurnRecorder(false);
    }
  }

  private stopStreamTracks(): void {
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
      this.stream = null;
    }
  }

  public stop(): void {
    this.disposed = true;
    this.paused = true;
    this.monitorBargeIn = false;
    if (this.meterTimer !== null) {
      window.clearInterval(this.meterTimer);
      this.meterTimer = null;
    }
    this.discardAndResetRecorder();
    try {
      this.sourceNode?.disconnect();
      this.analyser?.disconnect();
    } catch {
      // ignore
    }
    this.sourceNode = null;
    this.analyser = null;
    this.freqBuffer = null;
    this.stopStreamTracks();
    void this.audioCtx?.close().catch(() => {});
    this.audioCtx = null;
  }
}
