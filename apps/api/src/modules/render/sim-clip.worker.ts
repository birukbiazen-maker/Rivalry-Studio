import { parentPort, workerData } from 'node:worker_threads';
import { encodeSimClip, type SimClipJob } from './sim-clip';

/** Worker thread: draws one simulation clip (see renderSimClip). */
encodeSimClip(workerData as SimClipJob).then(
  () => parentPort!.postMessage({ ok: true }),
  (err: unknown) => parentPort!.postMessage({ ok: false, error: err instanceof Error ? err.message : String(err) }),
);
