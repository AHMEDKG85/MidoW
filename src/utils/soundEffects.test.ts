import assert from 'node:assert/strict';
import test from 'node:test';
import {
  __resetSoundEffectsForTests,
  playOkSound,
  unlockOkSound,
} from './soundEffects';

test('soundEffects safely no-ops when window/AudioContext is unavailable', () => {
  __resetSoundEffectsForTests();
  assert.equal(unlockOkSound(), null);
  assert.equal(playOkSound(), false);
});

test('playOkSound schedules two chime notes using AudioContext when available', () => {
  __resetSoundEffectsForTests();
  const createdOscs: Array<{ freq: number; type: string; startedAt: number }> = [];
  let resumed = false;

  const fakeCtx = {
    state: 'suspended',
    currentTime: 1.5,
    destination: {},
    resume: () => {
      resumed = true;
      fakeCtx.state = 'running';
      return Promise.resolve();
    },
    createOscillator: () => {
      const record = { freq: 0, type: 'sine', startedAt: 0 };
      createdOscs.push(record);
      return {
        get type() {
          return record.type;
        },
        set type(v: string) {
          record.type = v;
        },
        frequency: {
          setValueAtTime: (f: number) => {
            record.freq = f;
          },
        },
        connect: () => {},
        start: (t: number) => {
          record.startedAt = t;
        },
        stop: () => {},
      };
    },
    createGain: () => ({
      gain: {
        setValueAtTime: () => {},
        exponentialRampToValueAtTime: () => {},
      },
      connect: () => {},
    }),
  };

  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    AudioContext: function MockAudioContext() {
      return fakeCtx;
    },
  };

  try {
    const unlocked = unlockOkSound();
    assert.ok(unlocked);
    assert.equal(resumed, true);
    assert.equal(playOkSound(), true);
    assert.equal(createdOscs.length, 4);
    assert.equal(createdOscs[0].freq, 783.99);
    assert.equal(createdOscs[2].freq, 1046.5);
  } finally {
    __resetSoundEffectsForTests();
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
});
