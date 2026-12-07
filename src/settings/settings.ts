import { SCALES, noteNameForPitchClass } from './scales';
import type { ScaleId } from './scales';

export type PitchMode = 'continuous' | 'scale';
export type OscWave = 'sine' | 'triangle' | 'sawtooth';

export type SettingsGroup = 'pitch' | 'expression' | 'feel' | 'synth' | 'space' | 'controls';

export interface Settings {
  minHz: number;
  maxHz: number;
  nearSpan: number;
  farSpan: number;
  invertPitch: boolean;
  microSemitones: number;
  reachNeutral: number;
  volumeFloor: number;
  invertVolume: boolean;
  filterMinHz: number;
  filterMaxHz: number;
  invertFilter: boolean;
  smoothingMs: number;
  portamentoMs: number;
  mode: PitchMode;
  scale: ScaleId;
  root: number;
  snap: number;
  waveA: OscWave;
  waveB: OscWave;
  waveMix: number;
  vibratoRateHz: number;
  vibratoDepthCents: number;
  delayWet: number;
  delayTime: number;
  delayFeedback: number;
  reverbWet: number;
  swapHands: boolean;
  invertPinch: boolean;
  showSkeleton: boolean;
  showGuides: boolean;
}

export type NumberSettingKey = {
  [Key in keyof Settings]: Settings[Key] extends number ? Key : never;
}[keyof Settings];

export type BooleanSettingKey = {
  [Key in keyof Settings]: Settings[Key] extends boolean ? Key : never;
}[keyof Settings];

export interface SettingsGroupInfo {
  id: SettingsGroup;
  label: string;
}

export const SETTINGS_GROUPS: readonly SettingsGroupInfo[] = [
  { id: 'pitch', label: 'Pitch and range' },
  { id: 'expression', label: 'Expression' },
  { id: 'feel', label: 'Feel' },
  { id: 'synth', label: 'Synth' },
  { id: 'space', label: 'Space' },
  { id: 'controls', label: 'Controls' },
] as const;

interface FieldBase {
  key: keyof Settings;
  label: string;
  group: SettingsGroup;
  hint?: string;
  disabledNote?: (settings: Settings) => string | null;
}

export interface NumberField extends FieldBase {
  kind: 'number';
  key: NumberSettingKey;
  min: number;
  max: number;
  step: number;
  default: number;
  format: (value: number) => string;
  read: (settings: Settings) => number;
  apply: (settings: Settings, raw: unknown) => boolean;
}

export interface BooleanField extends FieldBase {
  kind: 'boolean';
  key: BooleanSettingKey;
  default: boolean;
  read: (settings: Settings) => boolean;
  apply: (settings: Settings, raw: unknown) => boolean;
}

export interface EnumOption {
  value: string;
  label: string;
}

export interface EnumField extends FieldBase {
  kind: 'enum';
  key: 'mode' | 'scale' | 'waveA' | 'waveB';
  options: readonly EnumOption[];
  default: string;
  read: (settings: Settings) => string;
  apply: (settings: Settings, raw: unknown) => boolean;
}

export type SettingField = NumberField | BooleanField | EnumField;

interface NumberSpec {
  label: string;
  group: SettingsGroup;
  min: number;
  max: number;
  step: number;
  default: number;
  format: (value: number) => string;
  hint?: string;
  disabledNote?: (settings: Settings) => string | null;
}

interface BooleanSpec {
  label: string;
  group: SettingsGroup;
  default: boolean;
  hint?: string;
}

interface EnumSpec {
  label: string;
  group: SettingsGroup;
  default: string;
  options: readonly EnumOption[];
  hint?: string;
  disabledNote?: (settings: Settings) => string | null;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function percent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

function hertz(value: number): string {
  return `${Math.round(value)} Hz`;
}

function milliseconds(value: number): string {
  return `${Math.round(value)} ms`;
}

function numberField(key: NumberSettingKey, spec: NumberSpec): NumberField {
  return {
    kind: 'number',
    key,
    ...spec,
    read: (settings) => settings[key],
    apply: (settings, raw) => {
      if (typeof raw !== 'number' || !Number.isFinite(raw)) {
        return false;
      }
      settings[key] = clamp(raw, spec.min, spec.max);
      return true;
    },
  };
}

function booleanField(key: BooleanSettingKey, spec: BooleanSpec): BooleanField {
  return {
    kind: 'boolean',
    key,
    ...spec,
    read: (settings) => settings[key],
    apply: (settings, raw) => {
      if (typeof raw !== 'boolean') {
        return false;
      }
      settings[key] = raw;
      return true;
    },
  };
}

function baseEnumField(key: EnumField['key'], spec: EnumSpec): EnumField {
  return {
    kind: 'enum',
    key,
    ...spec,
    read: (settings) => settings[key],
    apply: () => false,
  };
}

function isPitchMode(value: string): value is PitchMode {
  return value === 'continuous' || value === 'scale';
}

function isScaleId(value: string): value is ScaleId {
  return SCALES.some((scale) => scale.id === value);
}

function isOscWave(value: string): value is OscWave {
  return value === 'sine' || value === 'triangle' || value === 'sawtooth';
}

function modeField(): EnumField {
  return {
    ...baseEnumField('mode', {
      label: 'Pitch mode',
      group: 'feel',
      default: 'continuous',
      options: [
        { value: 'continuous', label: 'Continuous' },
        { value: 'scale', label: 'Scale' },
      ],
    }),
    apply: (settings, raw) => {
      if (typeof raw !== 'string' || !isPitchMode(raw)) {
        return false;
      }
      settings.mode = raw;
      return true;
    },
  };
}

const SCALE_MODE_NOTE = 'Switch to Scale mode to use this control.';

function scaleField(): EnumField {
  return {
    ...baseEnumField('scale', {
      label: 'Scale',
      group: 'feel',
      default: 'minorPentatonic',
      options: SCALES.map((scale) => ({ value: scale.id, label: scale.label })),
      disabledNote: (settings) => (settings.mode === 'continuous' ? SCALE_MODE_NOTE : null),
    }),
    apply: (settings, raw) => {
      if (typeof raw !== 'string' || !isScaleId(raw)) {
        return false;
      }
      settings.scale = raw;
      return true;
    },
  };
}

function waveField(key: 'waveA' | 'waveB', label: string, fallback: OscWave): EnumField {
  return {
    ...baseEnumField(key, {
      label,
      group: 'synth',
      default: fallback,
      options: [
        { value: 'sine', label: 'Sine' },
        { value: 'triangle', label: 'Triangle' },
        { value: 'sawtooth', label: 'Sawtooth' },
      ],
    }),
    apply: (settings, raw) => {
      if (typeof raw !== 'string' || !isOscWave(raw)) {
        return false;
      }
      settings[key] = raw;
      return true;
    },
  };
}

function rootLabel(value: number): string {
  return noteNameForPitchClass(value);
}

const REGISTRY = {
  minHz: numberField('minHz', {
    label: 'Lowest pitch',
    group: 'pitch',
    min: 40,
    max: 600,
    step: 5,
    default: 80,
    format: hertz,
  }),
  maxHz: numberField('maxHz', {
    label: 'Highest pitch',
    group: 'pitch',
    min: 200,
    max: 4000,
    step: 10,
    default: 1200,
    format: hertz,
  }),
  nearSpan: numberField('nearSpan', {
    label: 'Near span',
    group: 'pitch',
    min: 0.05,
    max: 0.6,
    step: 0.005,
    default: 0.2,
    format: (value) => value.toFixed(2),
    hint: 'The hand span that plays the highest note.',
  }),
  farSpan: numberField('farSpan', {
    label: 'Far span',
    group: 'pitch',
    min: 0.02,
    max: 0.4,
    step: 0.005,
    default: 0.06,
    format: (value) => value.toFixed(2),
    hint: 'The hand span that plays the lowest note.',
  }),
  invertPitch: booleanField('invertPitch', {
    label: 'Invert pitch direction',
    group: 'pitch',
    default: false,
  }),
  microSemitones: numberField('microSemitones', {
    label: 'Micro reach bend',
    group: 'pitch',
    min: 0,
    max: 6,
    step: 0.1,
    default: 1.2,
    format: (value) => `${value.toFixed(1)} st`,
  }),
  reachNeutral: numberField('reachNeutral', {
    label: 'Reach neutral point',
    group: 'pitch',
    min: 0.8,
    max: 3,
    step: 0.05,
    default: 1.8,
    format: (value) => value.toFixed(2),
  }),
  volumeFloor: numberField('volumeFloor', {
    label: 'Volume deadzone',
    group: 'expression',
    min: 0,
    max: 0.6,
    step: 0.01,
    default: 0.08,
    format: percent,
  }),
  invertVolume: booleanField('invertVolume', {
    label: 'Invert volume height',
    group: 'expression',
    default: false,
  }),
  filterMinHz: numberField('filterMinHz', {
    label: 'Filter floor',
    group: 'expression',
    min: 80,
    max: 2000,
    step: 10,
    default: 200,
    format: hertz,
  }),
  filterMaxHz: numberField('filterMaxHz', {
    label: 'Filter ceiling',
    group: 'expression',
    min: 800,
    max: 16000,
    step: 100,
    default: 8000,
    format: hertz,
  }),
  invertFilter: booleanField('invertFilter', {
    label: 'Invert tone tilt',
    group: 'expression',
    default: false,
  }),
  invertPinch: booleanField('invertPinch', {
    label: 'Invert pinch vibrato',
    group: 'expression',
    default: false,
  }),
  smoothingMs: numberField('smoothingMs', {
    label: 'Smoothing',
    group: 'feel',
    min: 0,
    max: 200,
    step: 1,
    default: 18,
    format: milliseconds,
  }),
  portamentoMs: numberField('portamentoMs', {
    label: 'Glide',
    group: 'feel',
    min: 0,
    max: 400,
    step: 5,
    default: 60,
    format: milliseconds,
  }),
  mode: modeField(),
  scale: scaleField(),
  root: numberField('root', {
    label: 'Root note',
    group: 'feel',
    min: 0,
    max: 11,
    step: 1,
    default: 9,
    format: rootLabel,
    disabledNote: (settings) => (settings.mode === 'continuous' ? SCALE_MODE_NOTE : null),
  }),
  snap: numberField('snap', {
    label: 'Snap to scale',
    group: 'feel',
    min: 0,
    max: 1,
    step: 0.01,
    default: 0.9,
    format: percent,
    disabledNote: (settings) => (settings.mode === 'continuous' ? SCALE_MODE_NOTE : null),
  }),
  waveA: waveField('waveA', 'Oscillator A', 'sine'),
  waveB: waveField('waveB', 'Oscillator B', 'triangle'),
  waveMix: numberField('waveMix', {
    label: 'A to B blend',
    group: 'synth',
    min: 0,
    max: 1,
    step: 0.01,
    default: 0.3,
    format: percent,
  }),
  vibratoRateHz: numberField('vibratoRateHz', {
    label: 'Vibrato rate',
    group: 'synth',
    min: 0.5,
    max: 12,
    step: 0.1,
    default: 5.6,
    format: (value) => `${value.toFixed(1)} Hz`,
  }),
  vibratoDepthCents: numberField('vibratoDepthCents', {
    label: 'Vibrato depth',
    group: 'synth',
    min: 0,
    max: 100,
    step: 1,
    default: 35,
    format: (value) => `${Math.round(value)} ct`,
  }),
  delayWet: numberField('delayWet', {
    label: 'Delay mix',
    group: 'space',
    min: 0,
    max: 0.6,
    step: 0.01,
    default: 0.18,
    format: percent,
  }),
  delayTime: numberField('delayTime', {
    label: 'Delay time',
    group: 'space',
    min: 0.05,
    max: 0.8,
    step: 0.01,
    default: 0.28,
    format: (value) => `${Math.round(value * 1000)} ms`,
  }),
  delayFeedback: numberField('delayFeedback', {
    label: 'Delay feedback',
    group: 'space',
    min: 0,
    max: 0.75,
    step: 0.01,
    default: 0.35,
    format: percent,
  }),
  reverbWet: numberField('reverbWet', {
    label: 'Reverb mix',
    group: 'space',
    min: 0,
    max: 0.6,
    step: 0.01,
    default: 0.22,
    format: percent,
  }),
  swapHands: booleanField('swapHands', {
    label: 'Swap hand roles',
    group: 'controls',
    default: false,
    hint: 'Expression is normally left, pitch right.',
  }),
  showSkeleton: booleanField('showSkeleton', {
    label: 'Show hand skeleton',
    group: 'controls',
    default: true,
  }),
  showGuides: booleanField('showGuides', {
    label: 'Show stage guides',
    group: 'controls',
    default: true,
  }),
} satisfies Record<keyof Settings, SettingField>;

// The satisfies clause above proves every key is present with a matching kind,
// so this cast only converts the generic record back into Settings.
export const DEFAULT_SETTINGS: Readonly<Settings> = Object.freeze(
  Object.fromEntries(
    Object.values(REGISTRY).map((field) => [field.key, field.default]),
  ) as unknown as Settings,
);

export const SETTINGS_FIELDS: readonly SettingField[] = Object.values(REGISTRY);

export function fieldForKey(key: keyof Settings): SettingField {
  const field = SETTINGS_FIELDS.find((candidate) => candidate.key === key);
  if (!field) {
    throw new Error(`Unknown setting: ${key}`);
  }
  return field;
}

export function cloneSettings(settings: Settings): Settings {
  return { ...settings };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function normalizeSettings(raw: unknown): Settings {
  const settings = cloneSettings({ ...DEFAULT_SETTINGS });
  if (!isRecord(raw)) {
    return settings;
  }
  for (const field of SETTINGS_FIELDS) {
    const value = raw[field.key];
    if (value !== undefined) {
      field.apply(settings, value);
    }
  }
  return settings;
}

export function parseSettings(rawText: string | null): Settings {
  if (!rawText) {
    return cloneSettings({ ...DEFAULT_SETTINGS });
  }
  try {
    const parsed: unknown = JSON.parse(rawText);
    if (isRecord(parsed) && parsed.version === 1) {
      return normalizeSettings(parsed.settings);
    }
  } catch {
    return cloneSettings({ ...DEFAULT_SETTINGS });
  }
  return cloneSettings({ ...DEFAULT_SETTINGS });
}

export const SETTINGS_STORAGE_KEY = 'webcam-theremin:settings:v1';
export const SETTINGS_VERSION = 1;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function browserStorage(): StorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function loadSettings(storage: StorageLike | null = browserStorage()): Settings {
  if (!storage) {
    return cloneSettings({ ...DEFAULT_SETTINGS });
  }
  try {
    return parseSettings(storage.getItem(SETTINGS_STORAGE_KEY));
  } catch {
    return cloneSettings({ ...DEFAULT_SETTINGS });
  }
}

export function saveSettings(
  settings: Settings,
  storage: StorageLike | null = browserStorage(),
): void {
  if (!storage) {
    return;
  }
  const payload = { version: SETTINGS_VERSION, settings: cloneSettings(settings) };
  try {
    storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Storage can be unavailable in private browsing. The app still works.
  }
}
