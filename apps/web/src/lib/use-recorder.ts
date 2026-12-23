'use client';

import { useEffect, useRef, useState } from 'react';

/** What the browser can record, best first: WebM/Opus (Chrome, Firefox), MP4 (Safari). */
const TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
const EXT: Record<string, string> = { 'audio/webm': 'webm', 'audio/mp4': 'm4a', 'audio/ogg': 'ogg' };

export type RecorderState =
  | { kind: 'idle' }
  | { kind: 'asking' }
  | { kind: 'recording'; started: number }
  | { kind: 'review'; blob: Blob; url: string; name: string }
  | { kind: 'error'; reason: 'denied' | 'no-mic' | 'unsupported' };

/** Records one take from the microphone, with a level meter; stops by itself at `maxSeconds`. */
export function useRecorder(maxSeconds: number) {
  const [state, setState] = useState<RecorderState>({ kind: 'idle' });
  const [elapsed, setElapsed] = useState(0);
  const [level, setLevel] = useState(0);
  const live = useRef<{ stream: MediaStream; recorder: MediaRecorder; ctx: AudioContext; timer: number; frame: number } | null>(null);

  const release = () => {
    const l = live.current;
    if (!l) return;
    window.clearInterval(l.timer);
    cancelAnimationFrame(l.frame);
    l.stream.getTracks().forEach((tr) => tr.stop());
    void l.ctx.close();
    live.current = null;
    setLevel(0);
  };
  const reset = () => {
    // A take still being recorded is dropped, not kept for review.
    if (live.current) live.current.recorder.onstop = null;
    release();
    setState((s) => {
      if (s.kind === 'review') URL.revokeObjectURL(s.url);
      return { kind: 'idle' };
    });
    setElapsed(0);
  };
  useEffect(() => release, []);

  const start = async () => {
    if (typeof window === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setState({ kind: 'error', reason: 'unsupported' });
      return;
    }
    setState({ kind: 'asking' });
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (e) {
      const name = (e as DOMException)?.name;
      setState({ kind: 'error', reason: name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : name === 'NotFoundError' ? 'no-mic' : 'unsupported' });
      return;
    }
    const type = TYPES.find((m) => MediaRecorder.isTypeSupported(m)) ?? '';
    const recorder = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    recorder.onstop = () => {
      const mime = (recorder.mimeType || type || 'audio/webm').split(';')[0]!;
      const blob = new Blob(chunks, { type: mime });
      release();
      setState({ kind: 'review', blob, url: URL.createObjectURL(blob), name: `take.${EXT[mime] ?? 'webm'}` });
    };
    // A level meter, so the fan can see the microphone hears them.
    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const buf = new Float32Array(analyser.fftSize);
    const meter = () => {
      analyser.getFloatTimeDomainData(buf);
      const rms = Math.sqrt(buf.reduce((s, v) => s + v * v, 0) / buf.length);
      setLevel(Math.min(1, rms * 4));
      if (live.current) live.current.frame = requestAnimationFrame(meter);
    };
    const started = performance.now();
    const timer = window.setInterval(() => {
      const s = (performance.now() - started) / 1000;
      setElapsed(s);
      if (s >= maxSeconds && recorder.state === 'recording') recorder.stop();
    }, 100);
    live.current = { stream, recorder, ctx, timer, frame: requestAnimationFrame(meter) };
    recorder.start(250);
    setElapsed(0);
    setState({ kind: 'recording', started });
  };
  const stop = () => {
    const r = live.current?.recorder;
    if (r && r.state === 'recording') r.stop();
  };
  return { state, elapsed, level, start, stop, reset };
}
