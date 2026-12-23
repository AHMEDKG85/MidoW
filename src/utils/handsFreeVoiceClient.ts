/**
 * Browser Hands-Free Voice Call client for environments without WebSocket relay (e.g. Vercel Serverless).
 * Uses Web Audio AnalyserNode for real-time mic levels + adaptive VAD silence detection,
 * recording spoken turns via MediaRecorder without closing the microphone stream between turns.
 */

export interface HandsFreeVoiceClientCallbacks {
  onMicLevel?: (rms: number) => void;
  onSpeechDetectedChange?: (speaking: boolean) => void;
  onTurnAudio: (blob: Blob, mimeType: string) => void;
  onError?: (message: string) => void;
}

const MIME_CANDIDATES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/ogg;codecs=opus',
];

export class HandsFreeLiveVoiceClient {
  private stream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private analyser: AnalyserNode | null = null;
  private freqBuffer: Float32Array<ArrayBuffer> | null = null;
  private meterTimer: number | null = null;

  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private chosenMime = '';
  private turnStartedAtMs = 0;
  private speechStartedAtMs = 0;
  private lastSpeechAtMs = 0;
  private hasSpokenInTurn = false;
  private discardCurrentTurn = false;
  private noiseFloor = 0.008;
  private calibrationFrames = 0;

  private muted = false;
  private paused = false;
  private disposed = false;

  private readonly callbacks: HandsFreeVoiceClientCallbacks;

  constructor(callbacks: HandsFreeVoiceClientCallbacks) {
    this.callbacks = callbacks;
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
      if (this.muted || this.paused || !this.analyser || !this.freqBuffer) {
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
      const speechThreshold = Math.max(0.011, Math.min(0.04, this.noiseFloor * 2.2));
      if (rms >= speechThreshold) {
        if (!this.speechStartedAtMs) {
          this.speechStartedAtMs = now;
        }
        if (!this.hasSpokenInTurn && now - this.speechStartedAtMs >= 110) {
          this.hasSpokenInTurn = true;
          this.callbacks.onSpeechDetectedChange?.(true);
        }
        this.lastSpeechAtMs = now;
      } else {
        this.speechStartedAtMs = 0;
        const alpha = this.calibrationFrames < 15 ? 0.2 : 0.08;
        this.noiseFloor = this.noiseFloor * (1 - alpha) + Math.min(0.025, rms) * alpha;
        this.calibrationFrames += 1;
      }

      // Auto-commit turn after ~1100ms of silence following detected speech, or 25s max turn
      if (this.recorder && this.recorder.state === 'recording') {
        const silenceMs = this.hasSpokenInTurn ? now - this.lastSpeechAtMs : 0;
        const turnElapsedMs = now - this.turnStartedAtMs;
        if ((this.hasSpokenInTurn && silenceMs >= 1100) || (this.hasSpokenInTurn && turnElapsedMs >= 25_000)) {
          this.commitCurrentTurn();
        } else if (!this.hasSpokenInTurn && turnElapsedMs >= 15_000) {
          // Rotate silent buffer cleanly so audio blob doesn't accumulate long silence
          this.discardCurrentTurn = true;
          try {
            this.recorder.stop();
          } catch {
            // ignore
          }
        }
      }
    }, 50);
  }

  private startTurnRecorder(): void {
    if (this.disposed || this.paused || this.muted || !this.stream) return;
    if (this.recorder && this.recorder.state !== 'inactive') return;

    this.chunks = [];
    this.hasSpokenInTurn = false;
    this.speechStartedAtMs = 0;
    this.lastSpeechAtMs = 0;
    this.turnStartedAtMs = Date.now();
    this.discardCurrentTurn = false;
    this.callbacks.onSpeechDetectedChange?.(false);

    try {
      const rec = this.chosenMime
        ? new MediaRecorder(this.stream, { mimeType: this.chosenMime })
        : new MediaRecorder(this.stream);

      rec.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          this.chunks.push(ev.data);
        }
      };

      rec.onstop = () => {
        const shouldDiscard = this.discardCurrentTurn || this.disposed;
        const hadSpeech = this.hasSpokenInTurn;
        const capturedChunks = [...this.chunks];
        const mime = rec.mimeType || this.chosenMime || 'audio/webm';

        this.recorder = null;
        this.chunks = [];
        this.hasSpokenInTurn = false;
        this.speechStartedAtMs = 0;
        this.callbacks.onSpeechDetectedChange?.(false);

        if (!shouldDiscard && hadSpeech && capturedChunks.length > 0) {
          const blob = new Blob(capturedChunks, { type: mime });
          if (blob.size >= 1400) {
            this.callbacks.onTurnAudio(blob, mime);
            return;
          }
        }

        // If discarded or too tiny, keep listening cleanly when still active
        if (!this.disposed && !this.paused && !this.muted) {
          this.startTurnRecorder();
        }
      };

      this.recorder = rec;
      rec.start(100);
    } catch (err) {
      this.callbacks.onError?.(
        err instanceof Error ? err.message : 'تعذر بدء التقاط الصوت.',
      );
    }
  }

  public commitCurrentTurn(): void {
    if (this.disposed) return;
    if (this.recorder && this.recorder.state === 'recording') {
      this.hasSpokenInTurn = true;
      this.discardCurrentTurn = false;
      try {
        this.recorder.stop();
      } catch {
        // ignore
      }
    }
  }

  public pauseListening(): void {
    this.paused = true;
    this.discardCurrentTurn = true;
    this.callbacks.onMicLevel?.(0);
    this.callbacks.onSpeechDetectedChange?.(false);
    if (this.recorder && this.recorder.state !== 'inactive') {
      try {
        this.recorder.stop();
      } catch {
        this.recorder = null;
      }
    }
  }

  public resumeListening(): void {
    if (this.disposed) return;
    this.paused = false;
    this.calibrationFrames = 0;
    if (!this.muted) {
      this.startTurnRecorder();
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
      this.discardCurrentTurn = true;
      this.callbacks.onMicLevel?.(0);
      this.callbacks.onSpeechDetectedChange?.(false);
      if (this.recorder && this.recorder.state !== 'inactive') {
        try {
          this.recorder.stop();
        } catch {
          this.recorder = null;
        }
      }
    } else if (!this.paused && !this.disposed) {
      this.startTurnRecorder();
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
    this.discardCurrentTurn = true;
    if (this.meterTimer !== null) {
      window.clearInterval(this.meterTimer);
      this.meterTimer = null;
    }
    if (this.recorder && this.recorder.state !== 'inactive') {
      try {
        this.recorder.stop();
      } catch {
        // ignore
      }
    }
    this.recorder = null;
    this.chunks = [];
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
