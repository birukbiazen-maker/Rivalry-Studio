import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { cleanVoice } from '../src/modules/media/voice-intake';

const dir = mkdtempSync(path.join(os.tmpdir(), 'intake-'));
const record = (name: string, source: string) => {
  const f = path.join(dir, `${name}.webm`);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', source, '-c:a', 'libopus', f]);
  return readFileSync(f);
};

/**
 * Someone who talks the moment they press record, or sits in a noisy room, leaves no
 * silence at the ends. Trimming and levelling such a recording of 3 s or more in one
 * FFmpeg run never finished: it was refused after 30 s as unreadable.
 */
it('cleans up recordings with no silence at their ends, quickly, at any length', async () => {
  const cases: [string, number, string][] = [2.9, 3, 5, 14].flatMap((d) => [
    [`straight away, ${d} s`, d, `sine=f=220:d=${d}`],
    [`noisy room, ${d} s`, d, `aevalsrc='(0.03+0.4*abs(sin(2*t)))*sin(2*PI*180*t)+0.02*(random(0)-0.5)':d=${d}`],
  ]);
  for (const [name, secs, source] of cases) {
    const started = Date.now();
    const { durationMs } = await cleanVoice(record(name.replace(/\W+/g, '-'), source));
    expect(Math.abs(durationMs - secs * 1000), name).toBeLessThan(400);
    expect(Date.now() - started, `${name}: time taken`).toBeLessThan(5_000);
  }
}, 60_000);
