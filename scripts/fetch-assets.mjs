import { cp, mkdir, rename, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const wasmSource = join(root, 'node_modules/@mediapipe/tasks-vision/wasm');
const wasmTarget = join(root, 'public/mediapipe/wasm');
const modelTarget = join(root, 'public/models/hand_landmarker.task');
const modelUrl =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

async function exists(path) {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

async function copyWasm() {
  if (!(await exists(wasmSource))) {
    throw new Error(
      'MediaPipe wasm folder missing. Run npm install before fetching assets.',
    );
  }
  await mkdir(dirname(wasmTarget), { recursive: true });
  await cp(wasmSource, wasmTarget, { recursive: true, force: true });
  console.log('MediaPipe wasm ready.');
}

async function downloadModel() {
  if ((await exists(modelTarget)) && (await stat(modelTarget)).size > 1_000_000) {
    console.log('Hand landmarker model already present.');
    return;
  }

  await mkdir(dirname(modelTarget), { recursive: true });
  console.log('Downloading hand landmarker model...');
  const response = await fetch(modelUrl);
  if (!response.ok) {
    throw new Error(`Model download failed: ${response.status} ${response.statusText}`);
  }

  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.byteLength < 1_000_000) {
    throw new Error(`Model download looks truncated: ${bytes.byteLength} bytes`);
  }

  const temporary = `${modelTarget}.tmp`;
  await writeFile(temporary, bytes);
  await rename(temporary, modelTarget);
  console.log(`Hand landmarker model ready (${(bytes.byteLength / 1_000_000).toFixed(1)} MB).`);
}

await Promise.all([copyWasm(), downloadModel()]);
