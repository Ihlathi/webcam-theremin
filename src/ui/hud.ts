import type { Settings } from '../settings/settings';
import type { ControlFrame, HandFrame, HandSide, Vec3 } from '../types';
import { HAND_CONNECTIONS } from '../vision/hand-pose';

const PAPER = '#f4f1ea';
const MUTED = '#93a3a0';
const MINT = '#73fbd3';
const CORAL = '#ffb38a';
const INK = '#080b0c';
const FONT = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';
const NARROW_BOTTOM_SAFE = 116;
const DESKTOP_BOTTOM_SAFE = 76;

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface HudView {
  frame: HandFrame;
  control: ControlFrame;
  settings: Settings;
  phase: 'live' | 'demo';
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function coverRect(stageWidth: number, stageHeight: number, media: HTMLVideoElement): Rect {
  if (media.videoWidth <= 0 || media.videoHeight <= 0) {
    return { x: 0, y: 0, width: stageWidth, height: stageHeight };
  }
  const mediaAspect = media.videoWidth / media.videoHeight;
  const stageAspect = stageWidth / stageHeight;
  if (mediaAspect > stageAspect) {
    const width = stageHeight * mediaAspect;
    return { x: (stageWidth - width) / 2, y: 0, width, height: stageHeight };
  }
  const height = stageWidth / mediaAspect;
  return { x: 0, y: (stageHeight - height) / 2, width: stageWidth, height };
}

function logPosition(value: number, low: number, high: number): number {
  const floor = Math.max(1, Math.min(low, high));
  const ceiling = Math.max(floor * 1.01, Math.max(low, high));
  return clamp(Math.log(Math.max(floor, value) / floor) / Math.log(ceiling / floor), 0, 1);
}

function roleColor(side: HandSide, control: ControlFrame): string {
  if (control.roles.expression === side) {
    return MINT;
  }
  if (control.roles.pitch === side) {
    return CORAL;
  }
  return MUTED;
}

export class Hud {
  private readonly canvas: HTMLCanvasElement;
  private readonly video: HTMLVideoElement;
  private readonly context: CanvasRenderingContext2D;
  private width = 0;
  private height = 0;

  constructor(canvas: HTMLCanvasElement, video: HTMLVideoElement) {
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Canvas 2D is unavailable');
    }
    this.canvas = canvas;
    this.video = video;
    this.context = context;
  }

  resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      return;
    }
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pixelWidth = Math.round(rect.width * dpr);
    const pixelHeight = Math.round(rect.height * dpr);
    if (this.canvas.width !== pixelWidth || this.canvas.height !== pixelHeight) {
      this.canvas.width = pixelWidth;
      this.canvas.height = pixelHeight;
    }
    this.context.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.width = rect.width;
    this.height = rect.height;
  }

  clear(): void {
    this.context.clearRect(0, 0, this.width, this.height);
  }

  draw(view: HudView): void {
    if (this.width === 0 || this.height === 0) {
      this.resize();
      if (this.width === 0 || this.height === 0) {
        return;
      }
    }
    const ctx = this.context;
    ctx.clearRect(0, 0, this.width, this.height);

    const media =
      view.frame.source === 'camera'
        ? coverRect(this.width, this.height, this.video)
        : { x: 0, y: 0, width: this.width, height: this.height };

    if (view.settings.showGuides) {
      this.drawGuides();
    }

    if (view.frame.hands.length === 0) {
      this.drawHandHint('Raise both hands');
      return;
    }
    if (view.frame.hands.length === 1) {
      const present = view.frame.hands[0]?.side;
      this.drawHandHint(present === 'left' ? 'Show your right hand' : 'Show your left hand');
    }

    if (view.settings.showSkeleton) {
      for (const hand of view.frame.hands) {
        this.drawSkeleton(hand.landmarks, roleColor(hand.side, view.control), media);
      }
    }

    for (const hand of view.frame.hands) {
      const stagePoint = {
        x: media.x + hand.pose.center.x * media.width,
        y: media.y + hand.pose.center.y * media.height,
      };
      if (hand.side === view.control.roles.expression) {
        this.drawExpression(stagePoint, view.control, view.settings);
      }
      if (hand.side === view.control.roles.pitch) {
        this.drawPitch(stagePoint, view.control, view.settings);
      }
    }
  }

  private drawGuides(): void {
    const ctx = this.context;
    const centerX = this.width / 2;
    const centerY = this.height / 2;
    ctx.save();
    ctx.strokeStyle = 'rgba(244, 241, 234, 0.07)';
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 9]);
    for (const fraction of [0.25, 0.75]) {
      ctx.beginPath();
      ctx.moveTo(this.width * fraction, 0);
      ctx.lineTo(this.width * fraction, this.height);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(0, this.height * 0.65);
    ctx.lineTo(this.width, this.height * 0.65);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(244, 241, 234, 0.16)';
    ctx.beginPath();
    ctx.moveTo(centerX - 10, centerY);
    ctx.lineTo(centerX + 10, centerY);
    ctx.moveTo(centerX, centerY - 10);
    ctx.lineTo(centerX, centerY + 10);
    ctx.stroke();
    ctx.restore();
  }

  private drawHandHint(text: string): void {
    const ctx = this.context;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `500 14px ${FONT}`;
    const width = Math.max(184, ctx.measureText(text).width + 48);
    const height = 44;
    const x = this.width / 2 - width / 2;
    const y = this.height * 0.68 - height / 2;
    ctx.fillStyle = 'rgba(8, 11, 12, 0.52)';
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, 22);
    ctx.fill();
    ctx.fillStyle = PAPER;
    ctx.fillText(text, this.width / 2, this.height * 0.68);
    ctx.restore();
  }

  private drawSkeleton(
    landmarks: readonly Vec3[],
    color: string,
    media: Rect,
  ): void {
    const ctx = this.context;
    const points = landmarks.map((landmark) => ({
      x: media.x + landmark.x * media.width,
      y: media.y + landmark.y * media.height,
    }));

    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = 16;
    ctx.lineWidth = 2;
    ctx.globalAlpha = 0.82;
    for (const [from, to] of HAND_CONNECTIONS) {
      const start = points[from];
      const end = points[to];
      if (!start || !end) {
        continue;
      }
      ctx.beginPath();
      ctx.moveTo(start.x, start.y);
      ctx.lineTo(end.x, end.y);
      ctx.stroke();
    }
    ctx.shadowBlur = 8;
    for (const [index, point] of points.entries()) {
      ctx.beginPath();
      ctx.arc(point.x, point.y, index === 0 ? 4 : 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawExpression(
    center: { x: number; y: number },
    control: ControlFrame,
    settings: Settings,
  ): void {
    const ctx = this.context;
    const base = clamp(Math.min(this.width, this.height) * 0.13, 54, 108);
    const point = this.clampCenter(center, base + 24);
    const tone = logPosition(control.cutoffHz, settings.filterMinHz, settings.filterMaxHz);
    const outerStart = -Math.PI * 0.75;
    const sweep = Math.PI * 1.5;

    ctx.save();
    this.drawGauge(point.x, point.y, base, outerStart, sweep, tone, MINT, 3);
    this.drawGauge(point.x, point.y, base - 13, outerStart, sweep, control.volume, PAPER, 3);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = MUTED;
    ctx.font = `600 9px ${FONT}`;
    ctx.fillText('TONE', point.x, point.y - base - 14);

    ctx.fillStyle = PAPER;
    ctx.font = `600 22px ${FONT}`;
    ctx.fillText(`${Math.round(control.volume * 100)}%`, point.x, point.y - 2);
    ctx.fillStyle = MUTED;
    ctx.font = `600 9px ${FONT}`;
    ctx.fillText('VOLUME', point.x, point.y + 18);

    if (control.volume < 0.02) {
      ctx.fillStyle = CORAL;
      ctx.font = `600 10px ${FONT}`;
      ctx.fillText('VOLUME CLOSED', point.x, point.y + base + 18);
    }
    ctx.restore();
  }

  private drawPitch(
    center: { x: number; y: number },
    control: ControlFrame,
    settings: Settings,
  ): void {
    const ctx = this.context;
    const base = clamp(Math.min(this.width, this.height) * 0.105, 50, 88);
    const radius = base * (0.76 + 0.36 * control.pitchProximity);
    const point = this.clampCenter(center, radius + 26);
    const pitchPosition = logPosition(control.pitchHz, settings.minHz, settings.maxHz);
    const start = -Math.PI * 0.75;
    const sweep = Math.PI * 1.5;

    ctx.save();
    this.drawGauge(point.x, point.y, radius, start, sweep, pitchPosition, CORAL, 3);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = MUTED;
    ctx.font = `600 9px ${FONT}`;
    ctx.fillText('PITCH', point.x, point.y - radius - 14);

    ctx.fillStyle = INK;
    ctx.globalAlpha = 0.24;
    ctx.beginPath();
    ctx.arc(point.x, point.y, radius - 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
    ctx.shadowBlur = 12;
    ctx.fillStyle = PAPER;
    ctx.font = `700 34px ${FONT}`;
    ctx.fillText(control.noteLabel, point.x, point.y - 5);
    ctx.shadowBlur = 0;

    const cents = Math.round(control.centsOffset);
    ctx.fillStyle = cents === 0 ? MINT : MUTED;
    ctx.font = `500 11px ${FONT}`;
    ctx.fillText(
      cents === 0 ? 'in tune' : `${cents > 0 ? '+' : ''}${cents} ct`,
      point.x,
      point.y + 23,
    );
    ctx.restore();
  }

  private clampCenter(
    center: { x: number; y: number },
    margin: number,
  ): { x: number; y: number } {
    const bottomSafe = this.width < 700 ? NARROW_BOTTOM_SAFE : DESKTOP_BOTTOM_SAFE;
    return {
      x: clamp(center.x, margin, this.width - margin),
      y: clamp(center.y, margin, Math.max(margin, this.height - margin - bottomSafe)),
    };
  }

  private drawGauge(
    x: number,
    y: number,
    radius: number,
    start: number,
    sweep: number,
    progress: number,
    color: string,
    lineWidth: number,
  ): void {
    const ctx = this.context;
    ctx.beginPath();
    ctx.arc(x, y, radius, start, start + sweep);
    ctx.strokeStyle = 'rgba(244, 241, 234, 0.14)';
    ctx.lineWidth = lineWidth;
    ctx.lineCap = 'round';
    ctx.stroke();

    if (progress <= 0) {
      return;
    }
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, radius, start, start + sweep * clamp(progress, 0, 1));
    ctx.strokeStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = 10;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.restore();
  }
}
