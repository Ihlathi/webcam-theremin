import type { Settings } from '../settings/settings';
import {
  centsFromNearest,
  hzToMidi,
  midiToHz,
  nearestScaleMidi,
  noteName,
} from '../settings/scales';
import type { ControlFrame, HandPose, HandSide, TrackedHand } from '../types';

export { hzToMidi, midiToHz, nearestScaleMidi, noteName } from '../settings/scales';

export const FALLBACK_PITCH_HZ = 440;

export function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

export interface HandRoles {
  expression: HandSide;
  pitch: HandSide;
}

export function resolveRoles(settings: Settings): HandRoles {
  return settings.swapHands
    ? { expression: 'right', pitch: 'left' }
    : { expression: 'left', pitch: 'right' };
}

function findHand(hands: readonly TrackedHand[], side: HandSide): TrackedHand | undefined {
  return hands.find((hand) => hand.side === side);
}

function sortedPair(a: number, b: number, minimumGap: number): [number, number] {
  const low = Math.min(a, b);
  const high = Math.max(a, b);
  return [low, high < low + minimumGap ? low + minimumGap : high];
}

function sortedHz(a: number, b: number): [number, number] {
  const low = Math.max(1, Math.min(a, b));
  const high = Math.max(b, a);
  return [low, high <= low ? low * 1.01 : high];
}

function volumeFromPose(pose: HandPose, settings: Settings): number {
  const y = settings.invertVolume ? 1 - pose.center.y : pose.center.y;
  const raw = clamp01((0.95 - y) / 0.8);
  const floor = clamp01(settings.volumeFloor);
  return clamp01((raw - floor) / Math.max(0.0001, 1 - floor));
}

function proximityFromSpan(span: number, settings: Settings): number {
  const [far, near] = sortedPair(settings.farSpan, settings.nearSpan, 0.01);
  const raw = clamp01((span - far) / (near - far));
  return settings.invertPitch ? 1 - raw : raw;
}

function pitchFromHand(pose: HandPose, settings: Settings): {
  pitchHz: number;
  noteLabel: string;
  centsOffset: number;
  proximity: number;
} {
  const [lowHz, highHz] = sortedHz(settings.minHz, settings.maxHz);
  const proximity = proximityFromSpan(pose.span, settings);
  const baseHz = lowHz * (highHz / lowHz) ** proximity;

  const reachDelta = Math.min(1, Math.max(-1, (pose.reach - settings.reachNeutral) / 0.5));
  const midi = hzToMidi(baseHz) + reachDelta * settings.microSemitones;

  const nearest = nearestScaleMidi(midi, settings.scale, settings.root);
  const snap = clamp01(settings.snap);
  const audibleMidi =
    settings.mode === 'scale' ? midi + (nearest - midi) * snap : midi;

  return {
    pitchHz: midiToHz(audibleMidi),
    noteLabel: noteName(audibleMidi),
    centsOffset: centsFromNearest(audibleMidi),
    proximity,
  };
}

function cutoffFromPose(pose: HandPose | undefined, settings: Settings): number {
  let tilt = 0.5;
  if (pose) {
    const degrees = Math.min(70, Math.max(-70, (pose.angle * 180) / Math.PI));
    tilt = (degrees + 70) / 140;
    if (settings.invertFilter) {
      tilt = 1 - tilt;
    }
  }
  const [lowHz, highHz] = sortedHz(settings.filterMinHz, settings.filterMaxHz);
  return lowHz * (highHz / lowHz) ** tilt;
}

function vibratoFromPose(
  pose: HandPose | undefined,
  settings: Settings,
): { depth: number; rate: number } {
  if (!pose) {
    return { depth: 0, rate: settings.vibratoRateHz * 0.7 };
  }
  const pinch = settings.invertPinch ? 1 - pose.pinch : pose.pinch;
  return {
    depth: pinch ** 1.4 * settings.vibratoDepthCents,
    rate: settings.vibratoRateHz * (0.7 + 0.6 * pinch),
  };
}

export function mapHands(hands: readonly TrackedHand[], settings: Settings): ControlFrame {
  const roles = resolveRoles(settings);
  const expressionHand = findHand(hands, roles.expression);
  const pitchHand = findHand(hands, roles.pitch);
  const hasBoth = expressionHand !== undefined && pitchHand !== undefined;

  const volume = hasBoth && expressionHand ? volumeFromPose(expressionHand.pose, settings) : 0;
  const pitch = pitchHand
    ? pitchFromHand(pitchHand.pose, settings)
    : { pitchHz: FALLBACK_PITCH_HZ, noteLabel: noteName(hzToMidi(FALLBACK_PITCH_HZ)), centsOffset: 0, proximity: 0 };
  const cutoffHz = cutoffFromPose(expressionHand?.pose, settings);
  const vibrato = vibratoFromPose(expressionHand?.pose, settings);

  return {
    volume,
    pitchHz: pitch.pitchHz,
    cutoffHz,
    vibratoDepthCents: vibrato.depth,
    vibratoRateHz: vibrato.rate,
    noteLabel: pitch.noteLabel,
    centsOffset: pitch.centsOffset,
    pitchProximity: pitch.proximity,
    roles: { expression: roles.expression, pitch: roles.pitch },
  };
}
