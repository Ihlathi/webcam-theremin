export type ScaleId =
  | 'minorPentatonic'
  | 'majorPentatonic'
  | 'naturalMinor'
  | 'major'
  | 'dorian'
  | 'hirajoshi'
  | 'chromatic';

export interface ScaleDefinition {
  id: ScaleId;
  label: string;
  intervals: readonly number[];
}

export const SCALES: readonly ScaleDefinition[] = [
  { id: 'minorPentatonic', label: 'Minor pentatonic', intervals: [0, 3, 5, 7, 10] },
  { id: 'majorPentatonic', label: 'Major pentatonic', intervals: [0, 2, 4, 7, 9] },
  { id: 'naturalMinor', label: 'Natural minor', intervals: [0, 2, 3, 5, 7, 8, 10] },
  { id: 'major', label: 'Major', intervals: [0, 2, 4, 5, 7, 9, 11] },
  { id: 'dorian', label: 'Dorian', intervals: [0, 2, 3, 5, 7, 9, 10] },
  { id: 'hirajoshi', label: 'Hirajoshi', intervals: [0, 2, 3, 7, 8] },
  { id: 'chromatic', label: 'Chromatic', intervals: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
] as const;

export const NOTE_NAMES = [
  'C',
  'C#',
  'D',
  'D#',
  'E',
  'F',
  'F#',
  'G',
  'G#',
  'A',
  'A#',
  'B',
] as const;

export function scaleDefinition(id: ScaleId): ScaleDefinition {
  const match = SCALES.find((scale) => scale.id === id);
  const fallback = SCALES[0];
  if (!match || !fallback) {
    throw new Error('Scale table is empty');
  }
  return match;
}

export function scaleLabel(id: ScaleId): string {
  return scaleDefinition(id).label;
}

export function noteNameForPitchClass(root: number): string {
  const normalized = ((Math.round(root) % 12) + 12) % 12;
  return NOTE_NAMES[normalized] ?? 'C';
}

export function hzToMidi(hz: number): number {
  return 69 + 12 * Math.log2(Math.max(hz, 0.0001) / 440);
}

export function midiToHz(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}

export function noteName(midi: number): string {
  const rounded = Math.round(midi);
  const pitchClass = ((rounded % 12) + 12) % 12;
  const octave = Math.floor(rounded / 12) - 1;
  return `${NOTE_NAMES[pitchClass] ?? 'C'}${octave}`;
}

export function centsFromNearest(midi: number): number {
  return Math.round((midi - Math.round(midi)) * 100);
}

export function nearestScaleMidi(midi: number, scale: ScaleId, root: number): number {
  const rootClass = ((Math.round(root) % 12) + 12) % 12;
  const allowed = new Set(
    scaleDefinition(scale).intervals.map((interval) => (rootClass + interval) % 12),
  );

  const center = Math.round(midi);
  let nearest = center;
  let nearestDistance = Number.POSITIVE_INFINITY;

  // Scanning both neighboring octaves covers sparse scales and octave wraps.
  for (let candidate = center - 12; candidate <= center + 12; candidate += 1) {
    if (!allowed.has(((candidate % 12) + 12) % 12)) {
      continue;
    }
    const distance = Math.abs(candidate - midi);
    if (distance < nearestDistance - 1e-9) {
      nearest = candidate;
      nearestDistance = distance;
    }
  }

  return nearest;
}
