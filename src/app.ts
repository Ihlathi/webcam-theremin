import { ThereminAudio } from './audio/theremin-audio';
import { mapHands, resolveRoles } from './control/mapping';
import {
  DEFAULT_SETTINGS,
  cloneSettings,
  fieldForKey,
  loadSettings,
  saveSettings,
  type Settings,
} from './settings/settings';
import {
  noteNameForPitchClass,
  scaleDefinition,
} from './settings/scales';
import type { AppPhase, ControlFrame, HandFrame, SourceKind } from './types';
import { TrackerError, HandTracker } from './vision/hand-tracker';
import { createDemoFrame } from './ui/demo-hands';
import { requireElement, setText } from './ui/dom';
import { Hud } from './ui/hud';
import { SettingsPanel, type CalibrationAction } from './ui/settings-panel';

const HUD_SMOOTHING_SECONDS = 0.05;
const SAVE_DEBOUNCE_MS = 150;
const TOAST_MS = 3200;
const DEFAULT_HINT = 'Camera access needs HTTPS or localhost. Frames stay in your browser.';

export interface DebugState {
  phase: AppPhase;
  settings: Settings;
  control: ControlFrame;
  handCount: number;
  source: SourceKind;
  muted: boolean;
}

function smooth(previous: number, target: number, amount: number): number {
  return previous + (target - previous) * amount;
}

function smoothControl(
  previous: ControlFrame,
  target: ControlFrame,
  deltaSeconds: number,
): ControlFrame {
  const amount = 1 - Math.exp(-deltaSeconds / HUD_SMOOTHING_SECONDS);
  return {
    volume: smooth(previous.volume, target.volume, amount),
    pitchHz: smooth(previous.pitchHz, target.pitchHz, amount),
    cutoffHz: smooth(previous.cutoffHz, target.cutoffHz, amount),
    vibratoDepthCents: smooth(
      previous.vibratoDepthCents,
      target.vibratoDepthCents,
      amount,
    ),
    vibratoRateHz: smooth(previous.vibratoRateHz, target.vibratoRateHz, amount),
    noteLabel: target.noteLabel,
    centsOffset: smooth(previous.centsOffset, target.centsOffset, amount),
    pitchProximity: smooth(previous.pitchProximity, target.pitchProximity, amount),
    roles: target.roles,
  };
}

export class ThereminApp {
  private readonly app: HTMLDivElement;
  private readonly stage: HTMLElement;
  private readonly video: HTMLVideoElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly modeContinuous: HTMLButtonElement;
  private readonly modeScale: HTMLButtonElement;
  private readonly muteButton: HTMLButtonElement;
  private readonly settingsButton: HTMLButtonElement;
  private readonly startButton: HTMLButtonElement;
  private readonly demoButton: HTMLButtonElement;
  private readonly startHint: HTMLParagraphElement;
  private readonly errorCard: HTMLElement;
  private readonly errorMessage: HTMLParagraphElement;
  private readonly retryButton: HTMLButtonElement;
  private readonly errorDemoButton: HTMLButtonElement;
  private readonly leftStatus: HTMLElement;
  private readonly rightStatus: HTMLElement;
  private readonly modeStatus: HTMLElement;
  private readonly sourceStatus: HTMLElement;
  private readonly useCameraButton: HTMLButtonElement;
  private readonly toast: HTMLDivElement;
  private readonly panel: SettingsPanel;
  private readonly tracker: HandTracker;
  private readonly hud: Hud;
  private readonly resizeObserver: ResizeObserver;

  private settings: Settings = cloneSettings({ ...DEFAULT_SETTINGS });
  private phase: AppPhase = 'idle';
  private muted = false;
  private audio: ThereminAudio | null = null;
  private frame: HandFrame = { hands: [], source: 'camera' };
  private control: ControlFrame;
  private smoothed: ControlFrame;
  private raf = 0;
  private lastTick = 0;
  private runId = 0;
  private saveTimer = 0;
  private toastTimer = 0;

  constructor() {
    this.app = requireElement('app', HTMLDivElement);
    this.stage = requireElement('stage', HTMLElement);
    this.video = requireElement('camera', HTMLVideoElement);
    this.canvas = requireElement('overlay', HTMLCanvasElement);
    this.modeContinuous = requireElement('mode-continuous', HTMLButtonElement);
    this.modeScale = requireElement('mode-scale', HTMLButtonElement);
    this.muteButton = requireElement('mute-button', HTMLButtonElement);
    this.settingsButton = requireElement('settings-button', HTMLButtonElement);
    this.startButton = requireElement('start-button', HTMLButtonElement);
    this.demoButton = requireElement('demo-button', HTMLButtonElement);
    this.startHint = requireElement('start-hint', HTMLParagraphElement);
    this.errorCard = requireElement('error-card', HTMLElement);
    this.errorMessage = requireElement('error-message', HTMLParagraphElement);
    this.retryButton = requireElement('retry-button', HTMLButtonElement);
    this.errorDemoButton = requireElement('error-demo-button', HTMLButtonElement);
    this.leftStatus = requireElement('left-status', HTMLSpanElement);
    this.rightStatus = requireElement('right-status', HTMLSpanElement);
    this.modeStatus = requireElement('mode-status', HTMLSpanElement);
    this.sourceStatus = requireElement('source-status', HTMLSpanElement);
    this.useCameraButton = requireElement('use-camera-button', HTMLButtonElement);
    this.toast = requireElement('toast', HTMLDivElement);

    const panelElement = requireElement('settings-panel', HTMLElement);
    const scrim = requireElement('settings-scrim', HTMLDivElement);
    const body = requireElement('settings-body', HTMLDivElement);
    const closeButton = requireElement('settings-close', HTMLButtonElement);
    const resetButton = requireElement('settings-reset', HTMLButtonElement);

    this.tracker = new HandTracker(this.video);
    this.hud = new Hud(this.canvas, this.video);
    this.control = mapHands([], this.settings);
    this.smoothed = { ...this.control, roles: { ...this.control.roles } };
    this.panel = new SettingsPanel(
      panelElement,
      scrim,
      body,
      closeButton,
      this.settingsButton,
      resetButton,
      {
        onChange: (field, raw) => {
          if (field.apply(this.settings, raw)) {
            this.commitSettings(field.key === 'mode');
          }
        },
        onAction: (action) => this.calibrate(action),
        onReset: () => this.resetSettings(),
        onOpenChange: (open) => {
          this.stage.inert = open;
          if (!open) {
            this.flushSave();
          }
        },
      },
    );
    this.resizeObserver = new ResizeObserver(() => this.hud.resize());
  }

  init(): void {
    this.settings = loadSettings();
    this.control = mapHands([], this.settings);
    this.smoothed = { ...this.control, roles: { ...this.control.roles } };
    this.syncAll();
    this.setPhase('idle');
    this.wireEvents();
    this.resizeObserver.observe(this.stage);
    this.hud.resize();
  }

  startDemo(): void {
    const run = this.beginSession();
    this.setLoading(false);
    this.setPhase('demo');
    try {
      const audio = new ThereminAudio(this.settings);
      this.audio = audio;
      audio.setMuted(this.muted);
      void audio.resume().catch(() => {
        if (run === this.runId) {
          this.showToast('Sound is waiting for a tap on the stage.');
        }
      });
      this.startLoop();
    } catch {
      if (run === this.runId) {
        this.disposeAudio();
        this.showError(
          new TrackerError(
            'unknown',
            'The sound engine could not start. Check your browser sound permissions, then try again.',
          ),
        );
      }
    }
  }

  getDebugState(): DebugState {
    return {
      phase: this.phase,
      settings: cloneSettings(this.settings),
      control: { ...this.control, roles: { ...this.control.roles } },
      handCount: this.frame.hands.length,
      source: this.phase === 'demo' ? 'demo' : this.frame.source,
      muted: this.muted,
    };
  }

  private wireEvents(): void {
    this.modeContinuous.addEventListener('click', () => this.setMode('continuous'));
    this.modeScale.addEventListener('click', () => this.setMode('scale'));
    this.muteButton.addEventListener('click', () => this.toggleMute());
    this.settingsButton.addEventListener('click', () => this.panel.toggle());
    this.startButton.addEventListener('click', () => {
      void this.startCamera();
    });
    this.demoButton.addEventListener('click', () => this.startDemo());
    this.retryButton.addEventListener('click', () => {
      void this.startCamera();
    });
    this.errorDemoButton.addEventListener('click', () => this.startDemo());
    this.useCameraButton.addEventListener('click', () => {
      void this.startCamera();
    });

    this.video.addEventListener('loadedmetadata', () => this.hud.resize());
    window.addEventListener('pagehide', () => this.flushSave());
    document.addEventListener('visibilitychange', () => {
      this.audio?.setHidden(document.hidden);
    });
    document.addEventListener(
      'pointerdown',
      () => {
        if (this.audio) {
          void this.audio.resume().catch(() => undefined);
        }
      },
      { passive: true },
    );
    window.addEventListener('keydown', (event) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.matches('input, select, textarea, button') || target.isContentEditable)
      ) {
        return;
      }
      if (event.key.toLowerCase() === 'm') {
        event.preventDefault();
        this.toggleMute();
      }
    });
  }

  private async startCamera(): Promise<void> {
    if (this.phase === 'loading') {
      return;
    }
    const run = this.beginSession();
    this.setPhase('loading');
    this.setLoading(true);

    try {
      const audio = new ThereminAudio(this.settings);
      this.audio = audio;
      audio.setMuted(this.muted);
      await Promise.all([this.tracker.start(), audio.resume()]);
      if (run !== this.runId) {
        return;
      }
      this.setLoading(false);
      this.setPhase('live');
      this.startLoop();
    } catch (error) {
      if (run !== this.runId) {
        return;
      }
      this.disposeAudio();
      this.tracker.stop();
      this.setLoading(false);
      this.showError(error);
    }
  }

  private beginSession(): number {
    this.runId += 1;
    this.stopLoop();
    this.tracker.stop();
    this.disposeAudio();
    this.hud.clear();
    this.frame = { hands: [], source: 'camera' };
    this.control = mapHands([], this.settings);
    this.smoothed = { ...this.control, roles: { ...this.control.roles } };
    this.lastTick = 0;
    this.updateHandStatus(this.frame, this.control);
    return this.runId;
  }

  private startLoop(): void {
    this.stopLoop();
    this.lastTick = 0;
    this.raf = requestAnimationFrame(this.tick);
  }

  private stopLoop(): void {
    if (this.raf) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    }
  }

  private readonly tick = (now: number): void => {
    const phase = this.phase;
    if (phase !== 'live' && phase !== 'demo') {
      return;
    }

    const aspect =
      this.stage.clientHeight > 0 ? this.stage.clientWidth / this.stage.clientHeight : 1;
    const frame =
      phase === 'live' ? this.tracker.detect() : createDemoFrame(now, aspect);
    this.frame = frame;
    const control = mapHands(frame.hands, this.settings);
    this.control = control;
    this.audio?.update(control);

    const delta = this.lastTick > 0 ? Math.min(0.1, (now - this.lastTick) / 1000) : 1 / 60;
    this.lastTick = now;
    this.smoothed = smoothControl(this.smoothed, control, delta);

    this.hud.draw({
      frame,
      control: this.smoothed,
      settings: this.settings,
      phase,
    });
    this.updateHandStatus(frame, control);
    this.raf = requestAnimationFrame(this.tick);
  };

  private setMode(mode: Settings['mode']): void {
    if (this.settings.mode === mode) {
      return;
    }
    this.settings.mode = mode;
    this.commitSettings(true);
  }

  private commitSettings(immediate = false): void {
    this.audio?.setSettings(this.settings);
    this.updateModeUI();
    if (immediate) {
      this.saveNow();
    } else {
      this.queueSave();
    }
  }

  private syncAll(): void {
    this.updateModeUI();
    this.updateMuteUI();
    this.updateHandStatus(this.frame, this.control);
    this.updateSourceStatus();
  }

  private updateModeUI(): void {
    const continuous = this.settings.mode === 'continuous';
    this.modeContinuous.setAttribute('aria-pressed', String(continuous));
    this.modeScale.setAttribute('aria-pressed', String(!continuous));
    this.modeContinuous.classList.toggle('is-active', continuous);
    this.modeScale.classList.toggle('is-active', !continuous);

    const scale = scaleDefinition(this.settings.scale);
    const root = noteNameForPitchClass(this.settings.root);
    setText(
      this.modeStatus,
      continuous
        ? 'Continuous · free pitch'
        : `Scale · ${root} ${scale.label.toLowerCase()}`,
    );
    this.panel.sync(this.settings);
  }

  private setPhase(phase: AppPhase): void {
    this.phase = phase;
    this.app.dataset.phase = phase;
    this.updateSourceStatus();
    this.errorCard.hidden = phase !== 'error';
    this.useCameraButton.hidden = phase !== 'demo';
  }

  private setLoading(loading: boolean): void {
    this.startButton.disabled = loading;
    this.demoButton.disabled = loading;
    this.startButton.setAttribute('aria-busy', String(loading));
    this.startButton.classList.toggle('is-loading', loading);
    this.startButton.textContent = loading
      ? 'Loading camera and hand tracking...'
      : 'Enable camera and sound';
    setText(this.startHint, loading ? 'Connecting to your camera and the hand model.' : DEFAULT_HINT);
  }

  private updateSourceStatus(): void {
    const label =
      this.phase === 'live'
        ? 'Live'
        : this.phase === 'demo'
          ? 'Demo'
          : this.phase === 'loading'
            ? 'Connecting'
            : this.phase === 'error'
              ? 'Offline'
              : 'Ready';
    setText(this.sourceStatus, label);
    this.sourceStatus.dataset.state =
      this.phase === 'live' ? 'live' : this.phase === 'demo' ? 'demo' : 'idle';
  }

  private updateHandStatus(frame: HandFrame, control: ControlFrame): void {
    const update = (element: HTMLElement, side: 'left' | 'right', label: string): void => {
      const present = frame.hands.some((hand) => hand.side === side);
      const role =
        control.roles.expression === side
          ? 'Expression'
          : control.roles.pitch === side
            ? 'Pitch'
            : null;
      element.dataset.present = String(present);
      setText(element, present ? `${label} · ${role ?? 'Tracking'}` : `${label} · waiting`);
    };
    update(this.leftStatus, 'left', 'Left hand');
    update(this.rightStatus, 'right', 'Right hand');
  }

  private toggleMute(): void {
    this.muted = !this.muted;
    this.audio?.setMuted(this.muted);
    this.updateMuteUI();
  }

  private updateMuteUI(): void {
    this.muteButton.setAttribute('aria-pressed', String(this.muted));
    this.muteButton.setAttribute('aria-label', this.muted ? 'Unmute sound' : 'Mute sound');
    this.muteButton.title = this.muted ? 'Unmute sound' : 'Mute sound';
  }

  private calibrate(action: CalibrationAction): void {
    const pitchSide = resolveRoles(this.settings).pitch;
    const hand = this.frame.hands.find((candidate) => candidate.side === pitchSide);
    if (!hand) {
      this.showToast('Raise your pitch hand first, then set the span.');
      return;
    }
    const key = action === 'calibrate-near' ? 'nearSpan' : 'farSpan';
    const field = fieldForKey(key);
    const measured = Math.round(hand.pose.span * 1000) / 1000;
    const span =
      action === 'calibrate-near'
        ? Math.max(measured, this.settings.farSpan + 0.02)
        : Math.min(measured, this.settings.nearSpan - 0.02);
    if (field.kind !== 'number' || !field.apply(this.settings, span)) {
      return;
    }
    this.commitSettings();
    this.showToast(
      `${action === 'calibrate-near' ? 'Near' : 'Far'} span set to ${span.toFixed(2)}.`,
    );
  }

  private resetSettings(): void {
    this.settings = cloneSettings({ ...DEFAULT_SETTINGS });
    this.commitSettings(true);
    this.showToast('Settings reset to defaults.');
  }

  private showError(error: unknown): void {
    setText(
      this.errorMessage,
      error instanceof TrackerError
        ? error.message
        : 'The instrument could not start. Check camera and sound permissions, then try again.',
    );
    if (this.panel.opened) {
      this.panel.close();
    }
    this.setPhase('error');
    this.errorCard.hidden = false;
    this.retryButton.focus({ preventScroll: true });
  }

  private showToast(message: string): void {
    setText(this.toast, message);
    this.toast.classList.add('is-visible');
    if (this.toastTimer) {
      window.clearTimeout(this.toastTimer);
    }
    this.toastTimer = window.setTimeout(() => {
      this.toast.classList.remove('is-visible');
      this.toastTimer = 0;
    }, TOAST_MS);
  }

  private queueSave(): void {
    if (this.saveTimer) {
      window.clearTimeout(this.saveTimer);
    }
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = 0;
      saveSettings(this.settings);
    }, SAVE_DEBOUNCE_MS);
  }

  private saveNow(): void {
    if (this.saveTimer) {
      window.clearTimeout(this.saveTimer);
      this.saveTimer = 0;
    }
    saveSettings(this.settings);
  }

  private flushSave(): void {
    if (this.saveTimer) {
      window.clearTimeout(this.saveTimer);
      this.saveTimer = 0;
    }
    saveSettings(this.settings);
  }

  private disposeAudio(): void {
    if (this.audio) {
      this.audio.dispose();
      this.audio = null;
    }
  }
}
