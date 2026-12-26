/**
 * Pure voice-activity detection (VAD), barge-in gating, and turn-lifecycle helpers
 * shared by both WebSocket Gemini Live and Hands-Free turn-based voice modes.
 */

export interface VadStepInput {
  rms: number;
  nowMs: number;
  noiseFloor: number;
  calibrationFrames: number;
  speechStartedAtMs: number;
  lastSpeechAtMs: number;
  hasSpokenInTurn: boolean;
  turnStartedAtMs: number;
  silenceCommitMs?: number;
  speechConfirmMs?: number;
  maxTurnMs?: number;
  idleRotateMs?: number;
  minThreshold?: number;
  maxThreshold?: number;
  noiseMultiplier?: number;
}

export interface VadStepResult {
  noiseFloor: number;
  calibrationFrames: number;
  speechStartedAtMs: number;
  lastSpeechAtMs: number;
  hasSpokenInTurn: boolean;
  speechThreshold: number;
  speechJustStarted: boolean;
  shouldCommitTurn: boolean;
  shouldRotateIdle: boolean;
}

export function computeSpeechThreshold(
  noiseFloor: number,
  minThreshold = 0.011,
  maxThreshold = 0.04,
  noiseMultiplier = 2.2,
): number {
  const safeFloor = Number.isFinite(noiseFloor) ? Math.max(0, noiseFloor) : 0.008;
  return Math.max(minThreshold, Math.min(maxThreshold, safeFloor * noiseMultiplier));
}

export function computeBargeInThreshold(
  noiseFloor: number,
  minThreshold = 0.036,
  maxThreshold = 0.11,
  noiseMultiplier = 4.2,
): number {
  const safeFloor = Number.isFinite(noiseFloor) ? Math.max(0, noiseFloor) : 0.008;
  return Math.max(minThreshold, Math.min(maxThreshold, safeFloor * noiseMultiplier));
}

export function stepListeningVad(input: VadStepInput): VadStepResult {
  const minThreshold = input.minThreshold ?? 0.011;
  const maxThreshold = input.maxThreshold ?? 0.04;
  const noiseMultiplier = input.noiseMultiplier ?? 2.2;
  const speechConfirmMs = input.speechConfirmMs ?? 110;
  const silenceCommitMs = input.silenceCommitMs ?? 1000;
  const maxTurnMs = input.maxTurnMs ?? 25_000;
  const idleRotateMs = input.idleRotateMs ?? 15_000;

  let noiseFloor = Number.isFinite(input.noiseFloor) ? Math.max(0.002, input.noiseFloor) : 0.008;
  let calibrationFrames = Math.max(0, input.calibrationFrames);
  let speechStartedAtMs = input.speechStartedAtMs;
  let lastSpeechAtMs = input.lastSpeechAtMs;
  let hasSpokenInTurn = input.hasSpokenInTurn;
  let speechJustStarted = false;

  const speechThreshold = computeSpeechThreshold(
    noiseFloor,
    minThreshold,
    maxThreshold,
    noiseMultiplier,
  );

  if (input.rms >= speechThreshold) {
    if (!speechStartedAtMs) {
      speechStartedAtMs = input.nowMs;
    }
    if (!hasSpokenInTurn && input.nowMs - speechStartedAtMs >= speechConfirmMs) {
      hasSpokenInTurn = true;
      speechJustStarted = true;
    }
    lastSpeechAtMs = input.nowMs;
  } else {
    speechStartedAtMs = 0;
    const alpha = calibrationFrames < 15 ? 0.2 : 0.08;
    noiseFloor = noiseFloor * (1 - alpha) + Math.min(0.025, Math.max(0, input.rms)) * alpha;
    calibrationFrames += 1;
  }

  const silenceMs = hasSpokenInTurn && lastSpeechAtMs > 0 ? input.nowMs - lastSpeechAtMs : 0;
  const turnElapsedMs = input.turnStartedAtMs > 0 ? input.nowMs - input.turnStartedAtMs : 0;

  const shouldCommitTurn =
    hasSpokenInTurn && (silenceMs >= silenceCommitMs || turnElapsedMs >= maxTurnMs);
  const shouldRotateIdle = !hasSpokenInTurn && turnElapsedMs >= idleRotateMs;

  return {
    noiseFloor,
    calibrationFrames,
    speechStartedAtMs,
    lastSpeechAtMs,
    hasSpokenInTurn,
    speechThreshold,
    speechJustStarted,
    shouldCommitTurn,
    shouldRotateIdle,
  };
}

export interface BargeInStepInput {
  rms: number;
  nowMs: number;
  noiseFloor: number;
  bargeInStartedAtMs: number;
  lastBargeInAtMs: number;
  sustainMs?: number;
  cooldownMs?: number;
  minThreshold?: number;
  maxThreshold?: number;
  noiseMultiplier?: number;
}

export interface BargeInStepResult {
  bargeInStartedAtMs: number;
  lastBargeInAtMs: number;
  triggered: boolean;
  threshold: number;
}

export function stepBargeInDetector(input: BargeInStepInput): BargeInStepResult {
  const sustainMs = input.sustainMs ?? 190;
  const cooldownMs = input.cooldownMs ?? 450;
  const threshold = computeBargeInThreshold(
    input.noiseFloor,
    input.minThreshold ?? 0.036,
    input.maxThreshold ?? 0.11,
    input.noiseMultiplier ?? 4.2,
  );

  if (input.lastBargeInAtMs > 0 && input.nowMs - input.lastBargeInAtMs < cooldownMs) {
    return {
      bargeInStartedAtMs: 0,
      lastBargeInAtMs: input.lastBargeInAtMs,
      triggered: false,
      threshold,
    };
  }

  if (input.rms >= threshold) {
    const started = input.bargeInStartedAtMs || input.nowMs;
    if (input.nowMs - started >= sustainMs) {
      return {
        bargeInStartedAtMs: 0,
        lastBargeInAtMs: input.nowMs,
        triggered: true,
        threshold,
      };
    }
    return {
      bargeInStartedAtMs: started,
      lastBargeInAtMs: input.lastBargeInAtMs,
      triggered: false,
      threshold,
    };
  }

  return {
    bargeInStartedAtMs: 0,
    lastBargeInAtMs: input.lastBargeInAtMs,
    triggered: false,
    threshold,
  };
}

/**
 * After a local barge-in, suppress stale trailing audio packets from the interrupted turn
 * for a short window until the new turn begins or the window elapses.
 */
export function shouldDropTrailingAudioPacket(
  nowMs: number,
  suppressOutputUntilMs: number,
): boolean {
  return suppressOutputUntilMs > 0 && nowMs < suppressOutputUntilMs;
}
