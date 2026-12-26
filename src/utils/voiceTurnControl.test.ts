import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeBargeInThreshold,
  computeSpeechThreshold,
  shouldDropTrailingAudioPacket,
  stepBargeInDetector,
  stepListeningVad,
} from './voiceTurnControl.js';

test('stepListeningVad confirms speech then commits automatically after silence', () => {
  let state = {
    noiseFloor: 0.008,
    calibrationFrames: 10,
    speechStartedAtMs: 0,
    lastSpeechAtMs: 0,
    hasSpokenInTurn: false,
    turnStartedAtMs: 1000,
  };

  // Brief noise spike does not confirm speech
  let r = stepListeningVad({ ...state, rms: 0.05, nowMs: 1100 });
  assert.equal(r.hasSpokenInTurn, false);
  assert.equal(r.speechJustStarted, false);
  state = { ...state, ...r };

  // Sustained speech past 110ms confirms speech
  r = stepListeningVad({ ...state, rms: 0.05, nowMs: 1220 });
  assert.equal(r.hasSpokenInTurn, true);
  assert.equal(r.speechJustStarted, true);
  assert.equal(r.shouldCommitTurn, false);
  state = { ...state, ...r };

  // Short pause inside a sentence does NOT commit yet
  r = stepListeningVad({ ...state, rms: 0.002, nowMs: 1700 });
  assert.equal(r.shouldCommitTurn, false);
  state = { ...state, ...r };

  // Silence reaching silenceCommitMs (1000ms) commits automatically
  r = stepListeningVad({ ...state, rms: 0.002, nowMs: 2225 });
  assert.equal(r.shouldCommitTurn, true);
});

test('stepListeningVad supports consecutive turns cleanly and rotates idle silence', () => {
  const idle = stepListeningVad({
    rms: 0.002,
    nowMs: 16_500,
    noiseFloor: 0.008,
    calibrationFrames: 20,
    speechStartedAtMs: 0,
    lastSpeechAtMs: 0,
    hasSpokenInTurn: false,
    turnStartedAtMs: 1000,
  });
  assert.equal(idle.shouldRotateIdle, true);
  assert.equal(idle.shouldCommitTurn, false);

  // Forced max turn duration commits if user spoke continuously
  const maxTurn = stepListeningVad({
    rms: 0.04,
    nowMs: 26_500,
    noiseFloor: 0.008,
    calibrationFrames: 20,
    speechStartedAtMs: 1200,
    lastSpeechAtMs: 26_400,
    hasSpokenInTurn: true,
    turnStartedAtMs: 1000,
  });
  assert.equal(maxTurn.shouldCommitTurn, true);
});

test('stepBargeInDetector ignores brief speaker bleed and triggers on sustained user speech', () => {
  const threshold = computeBargeInThreshold(0.008);
  assert.ok(threshold >= 0.036);
  assert.ok(threshold > computeSpeechThreshold(0.008));

  // Low echo below threshold does nothing
  let b = stepBargeInDetector({
    rms: 0.018,
    nowMs: 1000,
    noiseFloor: 0.008,
    bargeInStartedAtMs: 0,
    lastBargeInAtMs: 0,
  });
  assert.equal(b.triggered, false);
  assert.equal(b.bargeInStartedAtMs, 0);

  // Brief click above threshold does not trigger immediately
  b = stepBargeInDetector({
    rms: 0.08,
    nowMs: 1100,
    noiseFloor: 0.008,
    bargeInStartedAtMs: 0,
    lastBargeInAtMs: 0,
  });
  assert.equal(b.triggered, false);
  assert.equal(b.bargeInStartedAtMs, 1100);

  // Drop before sustain completes resets timer
  b = stepBargeInDetector({
    rms: 0.005,
    nowMs: 1150,
    noiseFloor: 0.008,
    bargeInStartedAtMs: b.bargeInStartedAtMs,
    lastBargeInAtMs: 0,
  });
  assert.equal(b.triggered, false);
  assert.equal(b.bargeInStartedAtMs, 0);

  // Sustained speech past 190ms triggers barge-in
  b = stepBargeInDetector({
    rms: 0.08,
    nowMs: 1300,
    noiseFloor: 0.008,
    bargeInStartedAtMs: 0,
    lastBargeInAtMs: 0,
  });
  assert.equal(b.triggered, false);
  b = stepBargeInDetector({
    rms: 0.08,
    nowMs: 1500,
    noiseFloor: 0.008,
    bargeInStartedAtMs: b.bargeInStartedAtMs,
    lastBargeInAtMs: 0,
  });
  assert.equal(b.triggered, true);

  // Cooldown suppresses duplicate triggers right after barge-in
  const cooled = stepBargeInDetector({
    rms: 0.09,
    nowMs: 1700,
    noiseFloor: 0.008,
    bargeInStartedAtMs: 0,
    lastBargeInAtMs: b.lastBargeInAtMs,
  });
  assert.equal(cooled.triggered, false);
});

test('shouldDropTrailingAudioPacket drops stale audio during suppression window only', () => {
  assert.equal(shouldDropTrailingAudioPacket(1000, 0), false);
  assert.equal(shouldDropTrailingAudioPacket(1000, 1250), true);
  assert.equal(shouldDropTrailingAudioPacket(1250, 1250), false);
  assert.equal(shouldDropTrailingAudioPacket(1500, 1250), false);
});
