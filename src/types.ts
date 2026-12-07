export type HandSide = 'left' | 'right';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface HandPose {
  side: HandSide;
  /** Mirrored display coordinates, 0..1. */
  center: { x: number; y: number };
  /** Aspect-corrected palm span in width-normalized units. */
  span: number;
  /** Radians from vertical. Positive tilts to screen right, -PI..PI. */
  angle: number;
  /** 0 open, 1 thumb-index pinched. */
  pinch: number;
  /** Fingertip extension ratio, average wrist-to-tip divided by palm length. */
  reach: number;
}

export interface TrackedHand {
  side: HandSide;
  /** Exactly 21 points in mirrored display coordinates. */
  landmarks: readonly Vec3[];
  pose: HandPose;
}

export interface HandFrame {
  hands: readonly TrackedHand[];
  source: 'camera' | 'demo';
}

export interface ControlFrame {
  volume: number;
  pitchHz: number;
  cutoffHz: number;
  vibratoDepthCents: number;
  vibratoRateHz: number;
  /** Nearest equal-tempered note, for example A3. */
  noteLabel: string;
  /** Rounded cents from the nearest equal-tempered note. */
  centsOffset: number;
  pitchProximity: number;
  roles: { expression: HandSide | null; pitch: HandSide | null };
}

export type AppPhase = 'idle' | 'loading' | 'live' | 'demo' | 'error';

export type SourceKind = 'camera' | 'demo';
