// Web Audio confirmation chime ("OK" sound) for successful actions such as saving a customer.

type AudioCtxCtor = typeof AudioContext;

let sharedAudioCtx: AudioContext | null = null;

function resolveAudioContextCtor(): AudioCtxCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: AudioCtxCtor;
    webkitAudioContext?: AudioCtxCtor;
  };
  return win.AudioContext || win.webkitAudioContext || null;
}

function getOrCreateAudioContext(): AudioContext | null {
  const Ctor = resolveAudioContextCtor();
  if (!Ctor) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new Ctor();
  }
  return sharedAudioCtx;
}

/**
 * Unlocks / resumes the shared AudioContext synchronously inside a user gesture
 * (e.g., right when the Save button / form submit is triggered) so playback
 * remains allowed even after async persistence completes.
 */
export function unlockOkSound(): AudioContext | null {
  try {
    const ctx = getOrCreateAudioContext();
    if (!ctx) return null;
    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      void ctx.resume().catch(() => {});
    }
    return ctx;
  } catch {
    return null;
  }
}

function scheduleOkChime(ctx: AudioContext): void {
  const now = ctx.currentTime;
  const notes: Array<{ freq: number; start: number; duration: number; peak: number }> = [
    { freq: 783.99, start: 0, duration: 0.13, peak: 0.16 }, // G5
    { freq: 1046.5, start: 0.085, duration: 0.24, peak: 0.2 }, // C6
  ];

  for (const note of notes) {
    const t0 = now + note.start;
    const tEnd = t0 + note.duration;

    const osc = ctx.createOscillator();
    const harm = ctx.createOscillator();
    const gain = ctx.createGain();
    const harmGain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(note.freq, t0);

    harm.type = 'triangle';
    harm.frequency.setValueAtTime(note.freq * 2, t0);

    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(note.peak, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, tEnd);

    harmGain.gain.setValueAtTime(0.0001, t0);
    harmGain.gain.exponentialRampToValueAtTime(note.peak * 0.22, t0 + 0.01);
    harmGain.gain.exponentialRampToValueAtTime(0.0001, t0 + note.duration * 0.72);

    osc.connect(gain);
    harm.connect(harmGain);
    harmGain.connect(gain);
    gain.connect(ctx.destination);

    osc.start(t0);
    harm.start(t0);
    osc.stop(tEnd + 0.01);
    harm.stop(tEnd + 0.01);
  }
}

/**
 * Plays a crisp, pleasant two-tone "OK" confirmation chime.
 * Safe no-op in non-browser or restricted environments.
 */
export function playOkSound(): boolean {
  try {
    const ctx = getOrCreateAudioContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      void ctx
        .resume()
        .then(() => {
          scheduleOkChime(ctx);
        })
        .catch(() => {});
      return true;
    }
    scheduleOkChime(ctx);
    return true;
  } catch {
    return false;
  }
}

export function __resetSoundEffectsForTests(): void {
  sharedAudioCtx = null;
}
