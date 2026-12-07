# Webcam Theremin

[![CI](https://github.com/Ihlathi/webcam-theremin/actions/workflows/ci.yml/badge.svg)](https://github.com/Ihlathi/webcam-theremin/actions/workflows/ci.yml)

[Open the live app](https://ihlathi.github.io/webcam-theremin/).

## What it is

A browser theremin played with your hands. The webcam sees two hands through MediaPipe, a Web Audio synth turns their position into sound, and a canvas HUD draws the instrument over a mirrored video feed. No install or account, and no backend.

Open the app and choose **Enable camera and sound**, or **Try without a camera** to watch the instrument perform a slow demo phrase.

## Controls

| Input | Effect |
| --- | --- |
| Left hand height | Volume, with a configurable deadzone |
| Left hand tilt | Low pass filter cutoff |
| Left thumb and index pinch | Vibrato depth and rate |
| Right hand span | Pitch, exponential between the low and high limits |
| Right hand fingertip reach | Micro pitch bend around the neutral reach |
| Both hands present | Sound is gated on. One hand alone is silent |
| M | Mute or unmute |
| Escape | Close the settings drawer |

The hand roles can be swapped in the settings drawer. In scale mode the pitch snaps toward the chosen scale and root, with adjustable snap strength.

## Local run

```sh
npm install
npm run dev
```

The dev server prepares the MediaPipe wasm files and the hand landmarker model with `npm run assets`. Both live under `public/` and are ignored by git. Vite serves them with the app.

Camera access needs HTTPS or localhost. `localhost` works for local development. A plain HTTP page on another host will not be allowed to open the camera.

## Build and test

```sh
npm run test
npm run typecheck
npm run build
```

`npm run build` runs the asset fetch, type checking, and a production Vite build into `dist/`.

## Static hosting

Deploy the contents of `dist/` to any static host that serves HTTPS. Built asset paths are relative, so the app also works from a subdirectory. Do not open `dist/index.html` directly from the filesystem, because module loading and camera permissions need a real origin.

## Browser requirements

- A current Chrome, Edge, Firefox, or Safari release
- WebAssembly and Web Audio support
- A camera for live mode, or demo mode without one
- HTTPS or localhost for camera access

MediaPipe tries the GPU delegate first and falls back to CPU. A desktop or laptop browser gives the most reliable tracking.

## Privacy

Camera frames are processed in the browser by the bundled MediaPipe model. They are not uploaded. The model and wasm files are served with the app. Settings are stored only in the browser's local storage.

## Mapping notes

Landmarks arrive in the raw, unmirrored camera frame. The app mirrors x for display and for the pose math, and keeps MediaPipe's handedness label for the left and right hands. If two detections report the same side, the higher confidence hand wins.

Pose distances are measured in aspect-corrected width units, so hand span does not change when the camera aspect ratio changes. Volume uses the expression hand's height with a floor deadzone. Pitch uses sorted near and far spans, then an exponential frequency curve. The expression hand is the left hand and the pitch hand is the right hand until you enable **Swap hand roles**.

Both hands are required for sound. If either role hand is missing, volume goes to zero and pitch rests at 440 Hz.

## Settings persistence

Settings live under the local storage key `webcam-theremin:settings:v1` as `{ version: 1, settings: { ... } }`. Values are validated and clamped when loaded, unknown enum values fall back per field, and writes are debounced by 150 ms. Writes are flushed when the settings drawer closes and when the page is unloaded.

## Source

[github.com/Ihlathi/webcam-theremin](https://github.com/Ihlathi/webcam-theremin)

## License

MIT. See `LICENSE`.
