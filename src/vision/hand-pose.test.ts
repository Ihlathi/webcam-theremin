import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../types';
import { deriveHandPose, mirrorLandmarks } from './hand-pose';

// Physical coordinates are the aspect-corrected width units the pose uses.
// Display normalized x = center.x + x / aspect, y = center.y + y.
const OPEN_HAND: readonly (readonly [number, number])[] = [
  [0, 0],
  [0.04, -0.03],
  [0.09, -0.06],
  [0.12, -0.05],
  [0.14, -0.03],
  [-0.06, -0.1],
  [-0.075, -0.18],
  [-0.085, -0.25],
  [-0.08, -0.3],
  [0, -0.11],
  [0, -0.2],
  [0, -0.28],
  [0, -0.33],
  [0.06, -0.1],
  [0.075, -0.18],
  [0.08, -0.25],
  [0.08, -0.3],
  [0.12, -0.09],
  [0.13, -0.16],
  [0.14, -0.22],
  [0.14, -0.26],
] as const;

interface Point2 {
  x: number;
  y: number;
}

function makeLandmarks(
  aspect = 2,
  center: Point2 = { x: 0.5, y: 0.5 },
  physical: readonly (readonly [number, number])[] = OPEN_HAND,
): Vec3[] {
  return physical.map(([x, y]) => ({
    x: center.x + x / aspect,
    y: center.y + y,
    z: 0,
  }));
}

function replacePoint(
  physical: readonly (readonly [number, number])[],
  index: number,
  x: number,
  y: number,
): readonly (readonly [number, number])[] {
  return physical.map((point, current) => (current === index ? [x, y] : point));
}

describe('hand pose', () => {
  it('reports an open hand as un-pinched and extended', () => {
    const pose = deriveHandPose(makeLandmarks(), 'left', 2);

    expect(pose.side).toBe('left');
    expect(pose.pinch).toBe(0);
    expect(pose.reach).toBeGreaterThan(2);
    expect(pose.span).toBeCloseTo(0.2073, 3);
    expect(pose.center.x).toBeGreaterThan(0.4);
    expect(pose.center.y).toBeCloseTo(0.42, 2);
  });

  it('reports a pinched thumb and index as full pinch', () => {
    const pinched = makeLandmarks(2, { x: 0.5, y: 0.5 }, replacePoint(OPEN_HAND, 4, -0.075, -0.285));
    const pose = deriveHandPose(pinched, 'left', 2);

    expect(pose.pinch).toBe(1);
    expect(pose.pinch).toBeGreaterThan(deriveHandPose(makeLandmarks(), 'left', 2).pinch);
  });

  it('keeps span stable when the fingers curl', () => {
    let curled = OPEN_HAND;
    for (const tip of [4, 8, 12, 16, 20]) {
      curled = replacePoint(curled, tip, 0.02 * (tip - 10), -0.06);
    }

    const open = deriveHandPose(makeLandmarks(), 'left', 2);
    const closed = deriveHandPose(makeLandmarks(2, { x: 0.5, y: 0.5 }, curled), 'left', 2);

    expect(closed.span).toBeCloseTo(open.span, 6);
    expect(closed.reach).toBeLessThan(open.reach);
  });

  it('uses screen-right as the positive tilt direction', () => {
    const rightTilt = deriveHandPose(
      makeLandmarks(2, { x: 0.5, y: 0.5 }, replacePoint(OPEN_HAND, 9, 0.08, -0.1)),
      'right',
      2,
    );
    const leftTilt = deriveHandPose(
      makeLandmarks(2, { x: 0.5, y: 0.5 }, replacePoint(OPEN_HAND, 9, -0.08, -0.1)),
      'right',
      2,
    );

    expect(rightTilt.angle).toBeCloseTo(Math.atan2(0.08, 0.1), 5);
    expect(leftTilt.angle).toBeLessThan(0);
  });

  it('corrects distances for the camera aspect ratio', () => {
    const landmarks = makeLandmarks(1);
    const square = deriveHandPose(landmarks, 'left', 1);
    const wide = deriveHandPose(landmarks, 'left', 2);

    expect(wide.span / square.span).toBeCloseTo(2, 2);
    expect(wide.center).toEqual(square.center);
  });

  it('mirrors landmarks and pose centers together', () => {
    const landmarks = makeLandmarks();
    const pose = deriveHandPose(landmarks, 'left', 2);
    const mirrored = mirrorLandmarks(landmarks);
    const mirroredPose = deriveHandPose(mirrored, 'left', 2);

    expect(mirrored).toHaveLength(21);
    expect(mirrored[0]?.x).toBeCloseTo(0.5, 6);
    expect(mirroredPose.center.x).toBeCloseTo(1 - pose.center.x, 6);
    expect(mirroredPose.angle).toBeCloseTo(-pose.angle, 6);
  });

  it('returns a neutral pose instead of throwing on a short landmark list', () => {
    const pose = deriveHandPose(makeLandmarks().slice(0, 12), 'right', 2);

    expect(pose.center).toEqual({ x: 0.5, y: 0.5 });
    expect(pose.span).toBe(0);
    expect(pose.reach).toBe(1.8);
  });
});
