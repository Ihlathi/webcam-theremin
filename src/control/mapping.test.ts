import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, type Settings } from '../settings/settings';
import { midiToHz, nearestScaleMidi } from '../settings/scales';
import type { HandPose, HandSide, TrackedHand } from '../types';
import { clamp01, mapHands, resolveRoles } from './mapping';

function settings(overrides: Partial<Settings> = {}): Settings {
  return { ...DEFAULT_SETTINGS, ...overrides };
}

function makeHand(
  side: HandSide,
  overrides: Partial<Omit<HandPose, 'side'>> = {},
): TrackedHand {
  const pose: HandPose = {
    side,
    center: { x: 0.5, y: 0.5 },
    span: 0.12,
    angle: 0,
    pinch: 0,
    reach: 1.8,
    ...overrides,
  };
  return {
    side,
    pose,
    landmarks: Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5, z: 0 })),
  };
}

function bothHands(
  expression: Partial<Omit<HandPose, 'side'>> = {},
  pitch: Partial<Omit<HandPose, 'side'>> = {},
): readonly TrackedHand[] {
  return [makeHand('left', expression), makeHand('right', pitch)];
}

describe('volume mapping', () => {
  it('applies the floor as a deadzone', () => {
    const config = settings({ volumeFloor: 0.5 });
    const low = mapHands(bothHands({ center: { x: 0.5, y: 0.95 } }), config);
    const middle = mapHands(bothHands({ center: { x: 0.5, y: 0.55 } }), config);
    const high = mapHands(bothHands({ center: { x: 0.5, y: 0.15 } }), config);

    expect(low.volume).toBe(0);
    expect(middle.volume).toBe(0);
    expect(high.volume).toBeCloseTo(1, 6);
  });

  it('inverts height when asked', () => {
    const normal = mapHands(
      bothHands({ center: { x: 0.5, y: 0.15 } }),
      settings({ volumeFloor: 0, invertVolume: false }),
    );
    const inverted = mapHands(
      bothHands({ center: { x: 0.5, y: 0.15 } }),
      settings({ volumeFloor: 0, invertVolume: true }),
    );

    expect(normal.volume).toBeCloseTo(1, 6);
    expect(inverted.volume).toBeCloseTo(0.125, 6);
  });

  it('mutes unless both role hands are present', () => {
    const onlyExpression = mapHands([makeHand('left')], settings());
    const onlyPitch = mapHands([makeHand('right')], settings());
    const both = mapHands(bothHands(), settings());

    expect(onlyExpression.volume).toBe(0);
    expect(onlyPitch.volume).toBe(0);
    expect(both.volume).toBeGreaterThan(0);
    expect(onlyExpression.roles).toEqual({ expression: 'left', pitch: 'right' });
  });
});

describe('pitch mapping', () => {
  const range = {
    minHz: 100,
    maxHz: 1600,
    nearSpan: 0.2,
    farSpan: 0.05,
    microSemitones: 0,
  } satisfies Partial<Settings>;

  it('maps far and near spans to the exponential endpoints', () => {
    const far = mapHands(bothHands({}, { span: 0.05 }), settings(range));
    const middle = mapHands(bothHands({}, { span: 0.125 }), settings(range));
    const near = mapHands(bothHands({}, { span: 0.2 }), settings(range));

    expect(far.pitchHz).toBeCloseTo(100, 5);
    expect(middle.pitchHz).toBeCloseTo(400, 5);
    expect(near.pitchHz).toBeCloseTo(1600, 5);
    expect(far.pitchProximity).toBe(0);
    expect(near.pitchProximity).toBe(1);
  });

  it('inverts pitch direction', () => {
    const inverted = mapHands(
      bothHands({}, { span: 0.05 }),
      settings({ ...range, invertPitch: true }),
    );

    expect(inverted.pitchHz).toBeCloseTo(1600, 5);
    expect(inverted.pitchProximity).toBe(1);
  });

  it('swaps hand roles and their control', () => {
    const hands = [makeHand('left', { span: 0.2 }), makeHand('right', { span: 0.05 })];
    const normal = mapHands(hands, settings(range));
    const swapped = mapHands(hands, settings({ ...range, swapHands: true }));

    expect(normal.pitchHz).toBeCloseTo(100, 5);
    expect(swapped.pitchHz).toBeCloseTo(1600, 5);
    expect(resolveRoles(settings({ swapHands: true }))).toEqual({
      expression: 'right',
      pitch: 'left',
    });
  });

  it('bends pitch up when the hand reaches past neutral', () => {
    const neutral = mapHands(bothHands({}, { span: 0.125 }), settings(range));
    const extended = mapHands(
      bothHands({}, { span: 0.125, reach: 2.3 }),
      settings({ ...range, microSemitones: 1.2 }),
    );
    const curled = mapHands(
      bothHands({}, { span: 0.125, reach: 1.3 }),
      settings({ ...range, microSemitones: 1.2 }),
    );

    expect(extended.pitchHz).toBeCloseTo(neutral.pitchHz * 2 ** (1.2 / 12), 4);
    expect(curled.pitchHz).toBeLessThan(neutral.pitchHz);
  });

  it('quantizes to A minor pentatonic and blends with snap', () => {
    const targetMidi = 61;
    const targetHz = midiToHz(targetMidi);
    const proximity =
      Math.log(targetHz / range.minHz) / Math.log(range.maxHz / range.minHz);
    const span = range.farSpan + proximity * (range.nearSpan - range.farSpan);

    const snapped = mapHands(
      bothHands({}, { span }),
      settings({ ...range, mode: 'scale', scale: 'minorPentatonic', root: 9, snap: 1 }),
    );
    const free = mapHands(
      bothHands({}, { span }),
      settings({ ...range, mode: 'scale', scale: 'minorPentatonic', root: 9, snap: 0 }),
    );

    expect(nearestScaleMidi(targetMidi, 'minorPentatonic', 9)).toBe(60);
    expect(nearestScaleMidi(71, 'minorPentatonic', 9)).toBe(72);
    expect(snapped.pitchHz).toBeCloseTo(midiToHz(60), 4);
    expect(snapped.noteLabel).toBe('C4');
    expect(snapped.centsOffset).toBe(0);
    expect(free.pitchHz).toBeCloseTo(targetHz, 4);
    expect(free.noteLabel).toBe('C#4');
  });

  it('keeps a safe fallback and reports observed roles when hands are missing', () => {
    const frame = mapHands([], settings());

    expect(frame.pitchHz).toBe(440);
    expect(frame.noteLabel).toBe('A4');
    expect(frame.volume).toBe(0);
    expect(frame.roles).toEqual({ expression: 'left', pitch: 'right' });
  });
});

describe('tone and vibrato mapping', () => {
  it('maps tilt through the filter range and inverts it', () => {
    const straight = mapHands(bothHands({ angle: 0 }), settings());
    const right = mapHands(bothHands({ angle: Math.PI / 2 }), settings());
    const left = mapHands(bothHands({ angle: -Math.PI / 2 }), settings());
    const inverted = mapHands(
      bothHands({ angle: Math.PI / 2 }),
      settings({ invertFilter: true }),
    );
    const absent = mapHands([makeHand('right')], settings());

    expect(straight.cutoffHz).toBeCloseTo(Math.sqrt(200 * 8000), 4);
    expect(right.cutoffHz).toBeCloseTo(8000, 4);
    expect(left.cutoffHz).toBeCloseTo(200, 4);
    expect(inverted.cutoffHz).toBeCloseTo(200, 4);
    expect(absent.cutoffHz).toBeCloseTo(Math.sqrt(200 * 8000), 4);
  });

  it('drives vibrato depth and rate from pinch', () => {
    const open = mapHands(bothHands({ pinch: 0 }), settings());
    const closed = mapHands(bothHands({ pinch: 1 }), settings());
    const inverted = mapHands(
      bothHands({ pinch: 0.2 }),
      settings({ invertPinch: true }),
    );

    expect(open.vibratoDepthCents).toBe(0);
    expect(open.vibratoRateHz).toBeCloseTo(5.6 * 0.7, 6);
    expect(closed.vibratoDepthCents).toBe(35);
    expect(closed.vibratoRateHz).toBeCloseTo(5.6 * 1.3, 6);
    expect(inverted.vibratoDepthCents).toBeCloseTo(0.8 ** 1.4 * 35, 6);
    expect(inverted.vibratoRateHz).toBeCloseTo(5.6 * (0.7 + 0.6 * 0.8), 6);
  });
});

describe('helpers', () => {
  it('clamps into the unit interval', () => {
    expect(clamp01(-2)).toBe(0);
    expect(clamp01(0.4)).toBe(0.4);
    expect(clamp01(3)).toBe(1);
  });
});
