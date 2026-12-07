import type { HandFrame, HandSide, TrackedHand, Vec3 } from '../types';
import { deriveHandPose } from '../vision/hand-pose';

interface MutablePoint {
  x: number;
  y: number;
}

interface DemoHandOptions {
  side: HandSide;
  centerX: number;
  centerY: number;
  scale: number;
  angle: number;
  curl: number;
  pinch: number;
  aspect: number;
}

// Left hand palm-to-camera, in aspect-corrected width units. The right hand
// mirrors this shape across x.
const BASE_HAND: readonly (readonly [number, number])[] = [
  [0, 0],
  [0.03, -0.03],
  [0.06, -0.055],
  [0.085, -0.065],
  [0.115, -0.055],
  [0.045, -0.1],
  [0.05, -0.17],
  [0.052, -0.235],
  [0.055, -0.29],
  [0, -0.11],
  [0, -0.19],
  [0, -0.26],
  [0, -0.32],
  [-0.045, -0.1],
  [-0.05, -0.17],
  [-0.052, -0.23],
  [-0.055, -0.285],
  [-0.085, -0.09],
  [-0.095, -0.15],
  [-0.1, -0.2],
  [-0.105, -0.25],
] as const;

const FINGER_CHAINS: readonly (readonly [number, number, number, number])[] = [
  [5, 6, 7, 8],
  [9, 10, 11, 12],
  [13, 14, 15, 16],
  [17, 18, 19, 20],
] as const;

const CURL_AMOUNT: readonly number[] = [0.35, 0.56, 0.78] as const;
const DEMO_LOOP_MS = 11_000;

function basePoints(side: HandSide): MutablePoint[] {
  const mirror = side === 'right' ? -1 : 1;
  return BASE_HAND.map(([x, y]) => ({ x: x * mirror, y }));
}

function applyCurl(points: MutablePoint[], amount: number): void {
  for (const chain of FINGER_CHAINS) {
    const mcp = points[chain[0]];
    if (!mcp) {
      continue;
    }
    for (let step = 1; step < chain.length; step += 1) {
      const point = points[chain[step] ?? 0];
      const pull = Math.min(1, amount) * (CURL_AMOUNT[step - 1] ?? 0.5);
      if (!point) {
        continue;
      }
      point.x += (mcp.x - point.x) * pull;
      point.y += (mcp.y - 0.005 - point.y) * pull;
    }
  }
}

function applyPinch(points: MutablePoint[], amount: number): void {
  const thumbTip = points[4];
  const thumbJoint = points[3];
  const indexTip = points[8];
  if (!thumbTip || !thumbJoint || !indexTip) {
    return;
  }
  const pinch = Math.min(1, Math.max(0, amount));
  thumbTip.x += (indexTip.x - thumbTip.x) * pinch * 0.98;
  thumbTip.y += (indexTip.y - thumbTip.y) * pinch * 0.98;
  thumbJoint.x += (indexTip.x - thumbJoint.x) * pinch * 0.35;
  thumbJoint.y += (indexTip.y - thumbJoint.y) * pinch * 0.35;
}

function buildHand(options: DemoHandOptions): TrackedHand {
  const points = basePoints(options.side);
  applyCurl(points, options.curl);
  applyPinch(points, options.pinch);

  const cosine = Math.cos(options.angle);
  const sine = Math.sin(options.angle);
  const aspect = Number.isFinite(options.aspect) && options.aspect > 0 ? options.aspect : 1;
  const landmarks: Vec3[] = points.map((point) => {
    const x = point.x * options.scale;
    const y = point.y * options.scale;
    const rotatedX = x * cosine - y * sine;
    const rotatedY = x * sine + y * cosine;
    return {
      x: options.centerX + rotatedX / aspect,
      y: options.centerY + rotatedY,
      z: 0,
    };
  });

  return {
    side: options.side,
    landmarks,
    pose: deriveHandPose(landmarks, options.side, aspect),
  };
}

export function createDemoFrame(nowMs: number, aspect: number): HandFrame {
  const loop = ((nowMs % DEMO_LOOP_MS) + DEMO_LOOP_MS) % DEMO_LOOP_MS;
  const phase = (loop / DEMO_LOOP_MS) * Math.PI * 2;
  const slow = Math.sin(phase);
  const drift = Math.sin(phase * 0.5);
  const spread = Math.min(0.34, Math.max(0.22, 0.34 * (aspect / 1.2)));

  const expression = buildHand({
    side: 'left',
    centerX: 0.5 - spread + 0.02 * Math.cos(phase),
    centerY: 0.54 + 0.13 * slow,
    scale: 0.92,
    angle: 0.48 * Math.sin(phase + 1.1),
    curl: 0.2 + 0.1 * (0.5 + 0.5 * Math.sin(phase * 2)),
    pinch: 0.5 + 0.5 * Math.sin(phase + 2.2),
    aspect,
  });

  const pitch = buildHand({
    side: 'right',
    centerX: 0.5 + spread + 0.04 * drift,
    centerY: 0.47 + 0.015 * Math.sin(phase * 2),
    scale: 0.74 + 0.42 * (0.5 + 0.5 * Math.sin(phase - Math.PI / 2)),
    angle: -0.12 + 0.1 * Math.cos(phase),
    curl: 0.12 + 0.07 * (0.5 + 0.5 * Math.sin(phase * 2 + 0.5)),
    pinch: 0,
    aspect,
  });

  return { hands: [expression, pitch], source: 'demo' };
}
