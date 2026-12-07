import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS,
  SETTINGS_STORAGE_KEY,
  loadSettings,
  normalizeSettings,
  saveSettings,
  type Settings,
  type StorageLike,
} from './settings';

class MemoryStorage implements StorageLike {
  readonly values = new Map<string, string>();

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
}

function stored(settings: Partial<Settings>, version = 1): string {
  return JSON.stringify({ version, settings });
}

describe('settings defaults', () => {
  it('returns defaults when storage is empty', () => {
    const settings = loadSettings(new MemoryStorage());

    expect(settings.minHz).toBe(80);
    expect(settings.maxHz).toBe(1200);
    expect(settings.mode).toBe('continuous');
    expect(settings.scale).toBe('minorPentatonic');
    expect(settings.root).toBe(9);
    expect(settings.waveB).toBe('triangle');
    expect(settings).toEqual(DEFAULT_SETTINGS);
  });

  it('returns defaults when storage holds malformed JSON', () => {
    const storage = new MemoryStorage();
    storage.setItem(SETTINGS_STORAGE_KEY, '{this is not json');

    expect(loadSettings(storage)).toEqual(DEFAULT_SETTINGS);
  });

  it('returns defaults when the stored version is unknown', () => {
    const storage = new MemoryStorage();
    storage.setItem(SETTINGS_STORAGE_KEY, stored({ minHz: 300 }, 2));

    expect(loadSettings(storage).minHz).toBe(80);
    expect(loadSettings(storage)).toEqual(DEFAULT_SETTINGS);
  });
});

describe('settings normalization', () => {
  it('clamps numbers to their declared ranges', () => {
    const settings = normalizeSettings({
      minHz: 5,
      maxHz: 99999,
      volumeFloor: 9,
      root: 99,
      smoothingMs: -4,
    });

    expect(settings.minHz).toBe(40);
    expect(settings.maxHz).toBe(4000);
    expect(settings.volumeFloor).toBe(0.6);
    expect(settings.root).toBe(11);
    expect(settings.smoothingMs).toBe(0);
  });

  it('rejects unknown enum values per field and keeps valid neighbors', () => {
    const settings = normalizeSettings({
      mode: 'bogus',
      scale: 'lydian',
      waveA: 'square',
      maxHz: 900,
    });

    expect(settings.mode).toBe('continuous');
    expect(settings.scale).toBe('minorPentatonic');
    expect(settings.waveA).toBe('sine');
    expect(settings.maxHz).toBe(900);
  });

  it('falls back per field for wrong primitive types', () => {
    const settings = normalizeSettings({
      minHz: 'loud',
      volumeFloor: true,
      mode: 4,
      invertPitch: 'yes',
    });

    expect(settings.minHz).toBe(80);
    expect(settings.volumeFloor).toBe(0.08);
    expect(settings.mode).toBe('continuous');
    expect(settings.invertPitch).toBe(false);
  });

  it('does not mutate defaults or the raw input', () => {
    const raw = { minHz: 120, showGuides: false };
    const first = normalizeSettings(raw);
    first.minHz = 500;
    first.showGuides = true;
    const second = normalizeSettings(raw);

    expect(raw.minHz).toBe(120);
    expect(DEFAULT_SETTINGS.minHz).toBe(80);
    expect(second.minHz).toBe(120);
    expect(second.showGuides).toBe(false);
  });
});

describe('settings persistence', () => {
  it('roundtrips through storage', () => {
    const storage = new MemoryStorage();
    const settings: Settings = {
      ...DEFAULT_SETTINGS,
      minHz: 140,
      scale: 'dorian',
      snap: 0.5,
      waveA: 'sawtooth',
      showSkeleton: false,
    };

    saveSettings(settings, storage);
    const loaded = loadSettings(storage);

    expect(loaded.minHz).toBe(140);
    expect(loaded.scale).toBe('dorian');
    expect(loaded.snap).toBe(0.5);
    expect(loaded.waveA).toBe('sawtooth');
    expect(loaded.showSkeleton).toBe(false);
  });

  it('does not share the object with the caller', () => {
    const storage = new MemoryStorage();
    const settings = { ...DEFAULT_SETTINGS };
    saveSettings(settings, storage);
    settings.minHz = 500;

    expect(loadSettings(storage).minHz).toBe(80);
  });
});
