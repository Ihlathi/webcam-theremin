import {
  SETTINGS_FIELDS,
  SETTINGS_GROUPS,
  type SettingField,
  type Settings,
} from '../settings/settings';
import { setText } from './dom';

export type CalibrationAction = 'calibrate-near' | 'calibrate-far';

export interface SettingsPanelHandlers {
  onChange: (field: SettingField, raw: string | number | boolean) => void;
  onAction: (action: CalibrationAction) => void;
  onReset: () => void;
  onOpenChange: (open: boolean) => void;
}

const CALIBRATION: Partial<Record<string, { action: CalibrationAction; label: string }>> = {
  nearSpan: { action: 'calibrate-near', label: 'Set near' },
  farSpan: { action: 'calibrate-far', label: 'Set far' },
};

function assertNever(value: never): never {
  throw new Error(`Unhandled field kind: ${String(value)}`);
}

export class SettingsPanel {
  private readonly panel: HTMLElement;
  private readonly scrim: HTMLElement;
  private readonly body: HTMLElement;
  private readonly closeButton: HTMLButtonElement;
  private readonly settingsButton: HTMLButtonElement;
  private readonly resetButton: HTMLButtonElement;
  private readonly handlers: SettingsPanelHandlers;
  private readonly rangeInputs = new Map<string, HTMLInputElement>();
  private readonly toggleInputs = new Map<string, HTMLInputElement>();
  private readonly selectInputs = new Map<string, HTMLSelectElement>();
  private readonly outputs = new Map<string, HTMLOutputElement>();
  private readonly notes = new Map<string, HTMLElement>();
  private isOpen = false;
  private resetArmed = false;
  private resetTimer = 0;

  constructor(
    panel: HTMLElement,
    scrim: HTMLElement,
    body: HTMLElement,
    closeButton: HTMLButtonElement,
    settingsButton: HTMLButtonElement,
    resetButton: HTMLButtonElement,
    handlers: SettingsPanelHandlers,
  ) {
    this.panel = panel;
    this.scrim = scrim;
    this.body = body;
    this.closeButton = closeButton;
    this.settingsButton = settingsButton;
    this.resetButton = resetButton;
    this.handlers = handlers;

    this.panel.inert = true;
    this.build();
    this.closeButton.addEventListener('click', () => this.close());
    this.scrim.addEventListener('click', () => this.close());
    this.resetButton.addEventListener('click', () => this.handleReset());
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && this.isOpen) {
        event.preventDefault();
        this.close();
      }
    });
  }

  get opened(): boolean {
    return this.isOpen;
  }

  open(): void {
    if (this.isOpen) {
      return;
    }
    this.isOpen = true;
    this.panel.classList.add('is-open');
    this.panel.removeAttribute('aria-hidden');
    this.panel.inert = false;
    this.scrim.classList.add('is-visible');
    this.settingsButton.setAttribute('aria-expanded', 'true');
    this.handlers.onOpenChange(true);
    this.closeButton.focus({ preventScroll: true });
  }

  close(): void {
    if (!this.isOpen) {
      return;
    }
    this.isOpen = false;
    this.panel.classList.remove('is-open');
    this.panel.setAttribute('aria-hidden', 'true');
    this.panel.inert = true;
    this.scrim.classList.remove('is-visible');
    this.settingsButton.setAttribute('aria-expanded', 'false');
    this.disarmReset();
    this.handlers.onOpenChange(false);
    this.settingsButton.focus({ preventScroll: true });
  }

  toggle(): void {
    if (this.isOpen) {
      this.close();
    } else {
      this.open();
    }
  }

  sync(settings: Settings): void {
    for (const field of SETTINGS_FIELDS) {
      const note = field.disabledNote ? field.disabledNote(settings) : null;
      const noteElement = this.notes.get(field.key);
      if (noteElement) {
        noteElement.hidden = note === null;
        setText(noteElement, note ?? '');
      }

      switch (field.kind) {
        case 'number': {
          const input = this.rangeInputs.get(field.key);
          const output = this.outputs.get(field.key);
          const value = field.read(settings);
          if (input) {
            if (document.activeElement !== input) {
              input.value = String(value);
            }
            input.disabled = note !== null;
            this.updateFill(input);
          }
          if (output) {
            setText(output, field.format(value));
          }
          break;
        }
        case 'boolean': {
          const input = this.toggleInputs.get(field.key);
          if (input) {
            if (document.activeElement !== input) {
              input.checked = field.read(settings);
            }
            input.disabled = note !== null;
          }
          break;
        }
        case 'enum': {
          const input = this.selectInputs.get(field.key);
          if (input) {
            const value = field.read(settings);
            if (document.activeElement !== input) {
              input.value = value;
            }
            input.disabled = note !== null;
          }
          break;
        }
        default:
          assertNever(field);
      }
    }
  }

  private build(): void {
    for (const group of SETTINGS_GROUPS) {
      const fields = SETTINGS_FIELDS.filter((field) => field.group === group.id);
      if (fields.length === 0) {
        continue;
      }
      const section = document.createElement('section');
      section.className = 'settings-section';
      const heading = document.createElement('h3');
      heading.className = 'settings-heading';
      heading.textContent = group.label;
      section.append(heading);
      for (const field of fields) {
        section.append(this.buildField(field));
      }
      this.body.append(section);
    }
  }

  private buildField(field: SettingField): HTMLElement {
    switch (field.kind) {
      case 'number':
        return this.buildNumber(field);
      case 'boolean':
        return this.buildBoolean(field);
      case 'enum':
        return this.buildEnum(field);
      default:
        return assertNever(field);
    }
  }

  private buildNumber(field: Extract<SettingField, { kind: 'number' }>): HTMLElement {
    const row = document.createElement('div');
    row.className = 'setting-row';
    const head = document.createElement('div');
    head.className = 'setting-head';
    const label = document.createElement('label');
    label.className = 'setting-label';
    label.htmlFor = `setting-${field.key}`;
    label.textContent = field.label;
    const output = document.createElement('output');
    output.className = 'setting-value';
    output.htmlFor = `setting-${field.key}`;
    head.append(label, output);

    const input = document.createElement('input');
    input.type = 'range';
    input.id = `setting-${field.key}`;
    input.dataset.setting = field.key;
    input.min = String(field.min);
    input.max = String(field.max);
    input.step = String(field.step);
    input.value = String(field.default);
    input.addEventListener('input', () => {
      this.updateFill(input);
      const value = Number(input.value);
      if (Number.isFinite(value)) {
        setText(output, field.format(value));
        this.handlers.onChange(field, value);
      }
    });

    row.append(head, input);
    this.rangeInputs.set(field.key, input);
    this.outputs.set(field.key, output);

    const sub = document.createElement('div');
    sub.className = 'setting-sub';
    if (field.hint) {
      const hint = document.createElement('p');
      hint.className = 'setting-hint';
      hint.textContent = field.hint;
      sub.append(hint);
    }
    const calibration = CALIBRATION[field.key];
    if (calibration) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'mini-button';
      button.dataset.action = calibration.action;
      button.textContent = calibration.label;
      button.addEventListener('click', () => this.handlers.onAction(calibration.action));
      sub.append(button);
    }
    if (sub.childElementCount > 0) {
      row.append(sub);
    }

    if (field.disabledNote) {
      const note = document.createElement('p');
      note.className = 'setting-note';
      note.hidden = true;
      row.append(note);
      this.notes.set(field.key, note);
    }
    return row;
  }

  private buildBoolean(field: Extract<SettingField, { kind: 'boolean' }>): HTMLElement {
    const row = document.createElement('div');
    row.className = 'setting-row setting-row-compact';
    const label = document.createElement('label');
    label.className = 'setting-toggle';
    const text = document.createElement('span');
    text.className = 'setting-label';
    text.textContent = field.label;

    const switchWrap = document.createElement('span');
    switchWrap.className = 'switch';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.id = `setting-${field.key}`;
    input.dataset.setting = field.key;
    input.checked = field.default;
    input.addEventListener('change', () => {
      this.handlers.onChange(field, input.checked);
    });
    const track = document.createElement('span');
    track.className = 'switch-track';
    track.setAttribute('aria-hidden', 'true');
    switchWrap.append(input, track);
    label.append(text, switchWrap);
    row.append(label);
    this.toggleInputs.set(field.key, input);

    if (field.hint) {
      const hint = document.createElement('p');
      hint.className = 'setting-hint';
      hint.textContent = field.hint;
      row.append(hint);
    }
    if (field.disabledNote) {
      const note = document.createElement('p');
      note.className = 'setting-note';
      note.hidden = true;
      row.append(note);
      this.notes.set(field.key, note);
    }
    return row;
  }

  private buildEnum(field: Extract<SettingField, { kind: 'enum' }>): HTMLElement {
    const row = document.createElement('div');
    row.className = 'setting-row';
    const label = document.createElement('label');
    label.className = 'setting-label';
    label.htmlFor = `setting-${field.key}`;
    label.textContent = field.label;

    const select = document.createElement('select');
    select.id = `setting-${field.key}`;
    select.dataset.setting = field.key;
    for (const optionInfo of field.options) {
      const option = document.createElement('option');
      option.value = optionInfo.value;
      option.textContent = optionInfo.label;
      select.append(option);
    }
    select.value = field.default;
    select.addEventListener('change', () => this.handlers.onChange(field, select.value));

    row.append(label, select);
    this.selectInputs.set(field.key, select);

    if (field.hint) {
      const hint = document.createElement('p');
      hint.className = 'setting-hint';
      hint.textContent = field.hint;
      row.append(hint);
    }
    if (field.disabledNote) {
      const note = document.createElement('p');
      note.className = 'setting-note';
      note.hidden = true;
      row.append(note);
      this.notes.set(field.key, note);
    }
    return row;
  }

  private updateFill(input: HTMLInputElement): void {
    const min = Number(input.min);
    const max = Number(input.max);
    const value = Number(input.value);
    const fraction = max > min ? (value - min) / (max - min) : 0;
    input.style.setProperty('--fill', `${Math.min(1, Math.max(0, fraction)) * 100}%`);
  }

  private handleReset(): void {
    if (this.resetArmed) {
      this.disarmReset();
      this.handlers.onReset();
      return;
    }
    this.resetArmed = true;
    this.resetButton.classList.add('is-armed');
    this.resetButton.textContent = 'Click again to reset';
    this.resetTimer = window.setTimeout(() => this.disarmReset(), 3000);
  }

  private disarmReset(): void {
    if (this.resetTimer) {
      window.clearTimeout(this.resetTimer);
      this.resetTimer = 0;
    }
    this.resetArmed = false;
    this.resetButton.classList.remove('is-armed');
    this.resetButton.textContent = 'Reset to defaults';
  }
}
