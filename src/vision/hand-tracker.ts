import {
  FilesetResolver,
  HandLandmarker,
  type HandLandmarkerResult,
} from '@mediapipe/tasks-vision';
import type { HandFrame, HandSide, TrackedHand } from '../types';
import {
  deriveHandPose,
  isUsableLandmarkSet,
  mirrorLandmarks,
} from './hand-pose';

export type TrackerErrorReason = 'permission' | 'not-found' | 'busy' | 'model' | 'unknown';

export class TrackerError extends Error {
  readonly reason: TrackerErrorReason;

  constructor(reason: TrackerErrorReason, message: string) {
    super(message);
    this.name = 'TrackerError';
    this.reason = reason;
  }
}

const SIDE_ORDER: Record<HandSide, number> = { left: 0, right: 1 };

function errorName(error: unknown): string {
  if (error instanceof DOMException) {
    return error.name;
  }
  if (typeof error === 'object' && error !== null && 'name' in error) {
    const name = error.name;
    if (typeof name === 'string') {
      return name;
    }
  }
  return '';
}

function cameraError(error: unknown): TrackerError {
  const name = errorName(error);
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
    case 'AbortError':
      return new TrackerError(
        'permission',
        'Camera access was blocked. Allow the camera in your browser, then try again.',
      );
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return new TrackerError(
        'not-found',
        'No camera was found. Connect a camera, or try the demo.',
      );
    case 'NotReadableError':
    case 'TrackStartError':
      return new TrackerError(
        'busy',
        'The camera is busy in another app. Close the other app, then try again.',
      );
    default:
      return new TrackerError(
        'unknown',
        'The camera could not start. Camera access needs HTTPS or localhost.',
      );
  }
}

function sideFromLabel(label: string): HandSide | null {
  switch (label.toLowerCase()) {
    case 'left':
      return 'left';
    case 'right':
      return 'right';
    default:
      return null;
  }
}

function handsFromResult(result: HandLandmarkerResult, aspect: number): TrackedHand[] {
  const bySide = new Map<HandSide, { hand: TrackedHand; score: number }>();

  result.landmarks.forEach((landmarks, index) => {
    const categories = result.handedness[index];
    const category = categories?.[0];
    if (!category) {
      return;
    }
    const side = sideFromLabel(category.categoryName);
    if (!side || !isUsableLandmarkSet(landmarks)) {
      return;
    }

    const mirrored = mirrorLandmarks(landmarks);
    const hand: TrackedHand = {
      side,
      landmarks: mirrored,
      pose: deriveHandPose(mirrored, side, aspect),
    };
    const existing = bySide.get(side);
    if (!existing || category.score > existing.score) {
      bySide.set(side, { hand, score: category.score });
    }
  });

  return [...bySide.values()]
    .sort((a, b) => SIDE_ORDER[a.hand.side] - SIDE_ORDER[b.hand.side])
    .map((entry) => entry.hand);
}

export class HandTracker {
  private readonly video: HTMLVideoElement;
  private stream: MediaStream | null = null;
  private landmarker: HandLandmarker | null = null;
  private lastVideoTime = -1;
  private lastTimestamp = 0;
  private lastFrame: HandFrame = { hands: [], source: 'camera' };

  constructor(video: HTMLVideoElement) {
    this.video = video;
  }

  async start(): Promise<void> {
    if (this.landmarker && this.stream) {
      return;
    }
    this.stop();

    const [cameraResult, modelResult] = await Promise.allSettled([
      this.openCamera(),
      this.loadLandmarker(),
    ]);

    if (cameraResult.status === 'rejected' || modelResult.status === 'rejected') {
      this.stop();
      if (cameraResult.status === 'rejected') {
        throw cameraResult.reason instanceof TrackerError
          ? cameraResult.reason
          : cameraError(cameraResult.reason);
      }
      throw new TrackerError(
        'model',
        'Hand tracking could not start. Reload the page, or try the demo.',
      );
    }

    this.lastVideoTime = -1;
    this.lastFrame = { hands: [], source: 'camera' };
  }

  detect(): HandFrame {
    const video = this.video;
    const landmarker = this.landmarker;
    if (
      !landmarker ||
      video.readyState < 2 ||
      video.videoWidth === 0 ||
      video.videoHeight === 0
    ) {
      return this.lastFrame;
    }
    if (video.currentTime === this.lastVideoTime) {
      return this.lastFrame;
    }

    this.lastVideoTime = video.currentTime;
    const timestamp = Math.max(performance.now(), this.lastTimestamp + 1);
    this.lastTimestamp = timestamp;

    try {
      const result = landmarker.detectForVideo(video, timestamp);
      this.lastFrame = {
        hands: handsFromResult(result, video.videoWidth / video.videoHeight),
        source: 'camera',
      };
    } catch {
      return this.lastFrame;
    }
    return this.lastFrame;
  }

  stop(): void {
    this.stopCamera();
    if (this.landmarker) {
      this.landmarker.close();
      this.landmarker = null;
    }
    this.lastVideoTime = -1;
    this.lastTimestamp = 0;
    this.lastFrame = { hands: [], source: 'camera' };
  }

  private async openCamera(): Promise<MediaStream> {
    if (
      typeof navigator.mediaDevices === 'undefined' ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      throw new TrackerError(
        'unknown',
        'This browser cannot open a camera here. Camera access needs HTTPS or localhost.',
      );
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
      this.stream = stream;
      this.video.srcObject = stream;
      await this.video.play();
      return stream;
    } catch (error) {
      this.stopCamera();
      throw cameraError(error);
    }
  }

  private async loadLandmarker(): Promise<HandLandmarker> {
    try {
      const fileset = await FilesetResolver.forVisionTasks(
        new URL('mediapipe/wasm', document.baseURI).href,
      );
      const modelAssetPath = new URL('models/hand_landmarker.task', document.baseURI).href;
      let landmarker: HandLandmarker;
      try {
        landmarker = await HandLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath, delegate: 'GPU' },
          runningMode: 'VIDEO',
          numHands: 2,
          minHandDetectionConfidence: 0.5,
          minHandPresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
      } catch {
        landmarker = await HandLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath, delegate: 'CPU' },
          runningMode: 'VIDEO',
          numHands: 2,
          minHandDetectionConfidence: 0.5,
          minHandPresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
      }
      this.landmarker = landmarker;
      return landmarker;
    } catch {
      if (this.landmarker) {
        this.landmarker.close();
        this.landmarker = null;
      }
      throw new TrackerError(
        'model',
        'Hand tracking could not start. Reload the page, or try the demo.',
      );
    }
  }

  private stopCamera(): void {
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
    this.video.pause();
    this.video.srcObject = null;
  }
}
