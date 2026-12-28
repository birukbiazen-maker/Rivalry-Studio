'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/** What the browser can record, best first: WebM (Chrome, Firefox), MP4 (Safari, newer Chrome). */
const TYPES = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];

export type CameraState =
  | { kind: 'off' }
  | { kind: 'asking' }
  /** The picture is live, nothing is kept yet. */
  | { kind: 'ready' }
  | { kind: 'recording' }
  | { kind: 'paused' }
  | { kind: 'review'; blob: Blob; url: string; name: string; seconds: number }
  | { kind: 'error'; reason: 'denied' | 'none' | 'busy' | 'unsupported' };

const SHAPES = { '9:16': [720, 1280], '1:1': [720, 720], '16:9': [1280, 720] } as const;

/**
 * Records its owner with camera and microphone: a live picture, start, pause, go on, stop,
 * look at it, and again. Nothing leaves the browser until the take is used.
 */
export function useCamera(maxSeconds: number, shape: keyof typeof SHAPES) {
  const [state, setState] = useState<CameraState>({ kind: 'off' });
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [level, setLevel] = useState(0);
  const live = useRef<{ stream: MediaStream; ctx: AudioContext | null; frame: number } | null>(null);
  const take = useRef<{ recorder: MediaRecorder; timer: number; before: number; since: number | null } | null>(null);
  const url = useRef<string | null>(null);
  /** Which asking for the camera is the latest: an answer to an earlier one is let go of. */
  const asked = useRef(0);

  const dropTake = () => {
    const at = take.current;
    if (!at) return;
    window.clearInterval(at.timer);
    // A take still being recorded is thrown away, not kept for review.
    at.recorder.onstop = null;
    if (at.recorder.state !== 'inactive') at.recorder.stop();
    take.current = null;
  };
  const dropUrl = () => {
    if (url.current) URL.revokeObjectURL(url.current);
    url.current = null;
  };
  /** Lets go of the camera: its light goes out. */
  const release = () => {
    const l = live.current;
    if (!l) return;
    cancelAnimationFrame(l.frame);
    l.stream.getTracks().forEach((tr) => tr.stop());
    void l.ctx?.close();
    live.current = null;
    setStream(null);
    setLevel(0);
  };
  const off = useCallback(() => {
    asked.current++;
    dropTake();
    release();
    dropUrl();
    setElapsed(0);
    setState({ kind: 'off' });
  }, []);
  useEffect(() => off, [off]);

  const open = async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') return setState({ kind: 'error', reason: 'unsupported' });
    const mine = ++asked.current;
    dropTake();
    release();
    dropUrl();
    setElapsed(0);
    setState({ kind: 'asking' });
    let s: MediaStream;
    try {
      const [width, height] = SHAPES[shape];
      s = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: width }, height: { ideal: height }, frameRate: { ideal: 30 } },
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    } catch (e) {
      if (mine !== asked.current) return;
      const name = (e as DOMException)?.name;
      return setState({ kind: 'error', reason: name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : name === 'NotFoundError' || name === 'OverconstrainedError' ? 'none' : name === 'NotReadableError' || name === 'AbortError' ? 'busy' : 'unsupported' });
    }
    if (mine !== asked.current) return s.getTracks().forEach((tr) => tr.stop());
    // A level meter, so it is clear that the microphone hears them.
    const l: NonNullable<typeof live.current> = { stream: s, ctx: null, frame: 0 };
    try {
      const ctx = (l.ctx = new AudioContext());
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      ctx.createMediaStreamSource(s).connect(analyser);
      const buf = new Float32Array(analyser.fftSize);
      const meter = () => {
        analyser.getFloatTimeDomainData(buf);
        setLevel(Math.min(1, Math.sqrt(buf.reduce((sum, v) => sum + v * v, 0) / buf.length) * 4));
        if (live.current === l) l.frame = requestAnimationFrame(meter);
      };
      l.frame = requestAnimationFrame(meter);
    } catch {
      // No meter then; the recording works without it.
    }
    live.current = l;
    setStream(s);
    setState({ kind: 'ready' });
  };

  const seconds = () => {
    const at = take.current;
    return at ? (at.before + (at.since === null ? 0 : performance.now() - at.since)) / 1000 : 0;
  };
  const stop = () => {
    const r = take.current?.recorder;
    if (r && r.state !== 'inactive') r.stop();
  };
  const start = () => {
    const l = live.current;
    if (!l || take.current) return;
    const type = TYPES.find((m) => MediaRecorder.isTypeSupported(m)) ?? '';
    const recorder = new MediaRecorder(l.stream, { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: 2_500_000, audioBitsPerSecond: 128_000 });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    recorder.onstop = () => {
      const length = seconds();
      window.clearInterval(take.current?.timer);
      take.current = null;
      const mime = (recorder.mimeType || type || 'video/webm').split(';')[0]!;
      const blob = new Blob(chunks, { type: mime });
      release();
      dropUrl();
      url.current = URL.createObjectURL(blob);
      setState({ kind: 'review', blob, url: url.current, name: `recording.${mime === 'video/mp4' ? 'mp4' : 'webm'}`, seconds: length });
    };
    const timer = window.setInterval(() => {
      const s = seconds();
      setElapsed(s);
      if (s >= maxSeconds) stop();
    }, 100);
    take.current = { recorder, timer, before: 0, since: performance.now() };
    recorder.start(1000);
    setElapsed(0);
    setState({ kind: 'recording' });
  };
  const pause = () => {
    const at = take.current;
    if (at?.recorder.state !== 'recording') return;
    at.recorder.pause();
    at.before += performance.now() - (at.since ?? performance.now());
    at.since = null;
    setState({ kind: 'paused' });
  };
  const goOn = () => {
    const at = take.current;
    if (at?.recorder.state !== 'paused') return;
    at.recorder.resume();
    at.since = performance.now();
    setState({ kind: 'recording' });
  };
  return { state, stream, elapsed, level, open, start, pause, goOn, stop, off };
}
