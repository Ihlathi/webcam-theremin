import type { HandPose, HandSide, Vec3 } from '../types';

export const HAND_CONNECTIONS: readonly (readonly [number, number])[] = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 4],
  [0, 5],
  [5, 6],
  [6, 7],
  [7, 8],
  [5, 9],
  [9, 10],
  [10, 11],
  [11, 12],
  [9, 13],
  [13, 14],
  [14, 15],
  [15, 16],
  [13, 17],
  [17, 18],
  [18, 19],
  [19, 20],
  [0, 17],
] as const;

const PALM_INDICES = [0, 5, 9, 13, 17] as const;
const FINGERTIP_INDICES = [4, 8, 12, 16, 20] as const;
const FALLBACK_POINT: Vec3 = { x: 0.5, y: 0.5, z: 0 };
const MAX_HAND_POINTS = 21;

interface WidthPoint {
  x: number;
  y: number;
}

function pointAt(landmarks: readonly Vec3[], index: number): Vec3 {
  return landmarks[index] ?? FALLBACK_POINT;
}

function widthPoint(point: Vec3, aspect: number): WidthPoint {
  return { x: point.x * aspect, y: point.y };
}

function distance(a: WidthPoint, b: WidthPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

export function neutralPose(side: HandSide): HandPose {
  return {
    side,
    center: { x: 0.5, y: 0.5 },
    span: 0,
    angle: 0,
    pinch: 0,
    reach: 1.8,
  };
}

export function isUsableLandmarkSet(landmarks: readonly Vec3[]): boolean {
  if (landmarks.length < MAX_HAND_POINTS) {
    return false;
  }
  return landmarks
    .slice(0, MAX_HAND_POINTS)
    .every(
      (point) =>
        Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.z),
    );
}

export function mirrorLandmarks(landmarks: readonly Vec3[]): Vec3[] {
  return landmarks.slice(0, MAX_HAND_POINTS).map((point) => ({
    x: 1 - point.x,
    y: point.y,
    z: point.z,
  }));
}

/**
 * Derives pose geometry from 21 landmarks that are already mirrored into
 * display coordinates. Distances are measured in width-normalized units so
 * the result does not change with the camera aspect ratio.
 */
export function deriveHandPose(
  landmarks: readonly Vec3[],
  side: HandSide,
  aspect: number,
): HandPose {
  if (!isUsableLandmarkSet(landmarks)) {
    return neutralPose(side);
  }

  const safeAspect = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
  const wrist = widthPoint(pointAt(landmarks, 0), safeAspect);
  const middleMcp = widthPoint(pointAt(landmarks, 9), safeAspect);
  const indexMcp = widthPoint(pointAt(landmarks, 5), safeAspect);
  const pinkyMcp = widthPoint(pointAt(landmarks, 17), safeAspect);

  const palmLength = distance(wrist, middleMcp);
  const palmWidth = distance(indexMcp, pinkyMcp);

  const centerSum = PALM_INDICES.reduce(
    (total, index) => {
      const point = pointAt(landmarks, index);
      return { x: total.x + point.x, y: total.y + point.y };
    },
    { x: 0, y: 0 },
  );
  const center = {
    x: centerSum.x / PALM_INDICES.length,
    y: centerSum.y / PALM_INDICES.length,
  };

  if (palmLength < 0.0001) {
    return { ...neutralPose(side), center };
  }

  const span = Math.max(palmLength, palmWidth * 1.15);
  const angle = Math.atan2(middleMcp.x - wrist.x, wrist.y - middleMcp.y);

  const pinchDistance = distance(
    widthPoint(pointAt(landmarks, 4), safeAspect),
    widthPoint(pointAt(landmarks, 8), safeAspect),
  );
  const pinchRatio = pinchDistance / palmLength;
  const pinch = clamp01((1.6 - pinchRatio) / (1.6 - 0.35));

  const reachDistance =
    FINGERTIP_INDICES.reduce(
      (total, index) => total + distance(wrist, widthPoint(pointAt(landmarks, index), safeAspect)),
      0,
    ) / FINGERTIP_INDICES.length;
  const reach = reachDistance / palmLength;

  return { side, center, span, angle, pinch, reach };
}
