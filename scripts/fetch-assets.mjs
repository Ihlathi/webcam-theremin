import { cp, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const wasmSource = join(root, 'node_modules/@mediapipe/tasks-vision/wasm');
const wasmTarget = join(root, 'public/mediapipe/wasm');
const wasmVersionFile = join(wasmTarget, '.version');
const wasmLock = join(root, 'public/mediapipe/.wasm-lock');
const packageFile = join(root, 'node_modules/@mediapipe/tasks-vision/package.json');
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

async function packageVersion() {
  try {
    const raw = JSON.parse(await readFile(packageFile, 'utf8'));
    return typeof raw.version === 'string' ? raw.version : 'unknown';
  } catch {
    return 'unknown';
  }
}

async function wasmReady(version) {
  try {
    const stamp = await readFile(wasmVersionFile, 'utf8');
    return stamp.trim() === version && (await exists(join(wasmTarget, 'vision_wasm_internal.wasm')));
  } catch {
    return false;
  }
}

async function acquireWasmLock(timeoutMs = 60_000) {
  const started = Date.now();
  while (true) {
    try {
      await mkdir(wasmLock);
      return async () => {
        await rm(wasmLock, { recursive: true, force: true });
      };
    } catch (error) {
      if (error?.code !== 'EEXIST') {
        throw error;
      }
      if (Date.now() - started > timeoutMs) {
        throw new Error('Timed out waiting for another asset fetch to finish.');
      }
      await new Promise((resolve) => setTimeout(resolve, 75));
    }
  }
}

async function copyWasm() {
  if (!(await exists(wasmSource))) {
    throw new Error(
      'MediaPipe wasm folder missing. Run npm install before fetching assets.',
    );
  }

  const version = await packageVersion();
  if (await wasmReady(version)) {
    console.log(`MediaPipe wasm ${version} ready.`);
    return;
  }

  await mkdir(dirname(wasmLock), { recursive: true });
  const release = await acquireWasmLock();
  try {
    if (await wasmReady(version)) {
      console.log(`MediaPipe wasm ${version} ready.`);
      return;
    }

    const staging = `${wasmTarget}.${process.pid}.tmp`;
    await rm(staging, { recursive: true, force: true });
    await cp(wasmSource, staging, { recursive: true });
    await writeFile(join(staging, '.version'), version);
    await rm(wasmTarget, { recursive: true, force: true });
    await rename(staging, wasmTarget);
    console.log(`MediaPipe wasm ${version} ready.`);
  } finally {
    await release();
  }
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

  const temporary = `${modelTarget}.${process.pid}.tmp`;
  await writeFile(temporary, bytes);
  await rename(temporary, modelTarget);
  console.log(`Hand landmarker model ready (${(bytes.byteLength / 1_000_000).toFixed(1)} MB).`);
}

await Promise.all([copyWasm(), downloadModel()]);
