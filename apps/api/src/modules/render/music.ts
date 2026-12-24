import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import type { MusicTrack } from '@sceneai/shared';
import { env, paths } from '../../config/env';

/**
 * Original music beds synthesised with FFmpeg's expression evaluator — no
 * samples, no licensing exposure. 32-second loops at 120 BPM (0.5 s per beat).
 */
const TRACKS: Record<Exclude<MusicTrack, 'none'>, string> = {
  // Kick on every beat, hand-clap noise on the off-beat, low "chant" drone.
  terrace_drums:
    "0.9*sin(2*PI*55*t)*exp(-18*mod(t,0.5)) + 0.35*(random(0)*2-1)*exp(-35*mod(t+0.25,0.5))*lt(mod(t,2),1.5) + 0.12*sin(2*PI*110*t)*(0.6+0.4*sin(2*PI*0.25*t))",
  // Kick + offbeat hat + stepping bass arpeggio (A, C#, E, F#).
  matchday_pulse:
    "0.8*sin(2*PI*50*t)*exp(-20*mod(t,0.5)) + 0.12*(random(0)*2-1)*exp(-80*mod(t+0.25,0.5)) + 0.22*sin(2*PI*(110*if(lt(mod(t,2),0.5),1,if(lt(mod(t,2),1),1.26,if(lt(mod(t,2),1.5),1.5,1.68))))*t)*exp(-3*mod(t,0.25))",
  // Low pulsing drone with a heartbeat and a rising shimmer.
  tension:
    "0.25*sin(2*PI*55*t)*(0.5+0.5*sin(2*PI*2*t)) + 0.6*sin(2*PI*45*t)*(exp(-25*mod(t,1))+exp(-25*mod(t-0.22,1))*gte(mod(t,1),0.22)) + 0.06*sin(2*PI*(880+20*mod(t,8))*t)*mod(t,8)/8",
  // Bouncy plucked major-scale melody over an oom-pah bass.
  comedy_bounce:
    "0.3*sin(2*PI*(262*if(lt(mod(t,2),0.25),1,if(lt(mod(t,2),0.5),1.25,if(lt(mod(t,2),0.75),1.5,if(lt(mod(t,2),1),1.33,if(lt(mod(t,2),1.25),1.5,if(lt(mod(t,2),1.5),1.25,if(lt(mod(t,2),1.75),1.12,1))))))))*t)*exp(-6*mod(t,0.25)) + 0.35*sin(2*PI*(65+33*lt(mod(t,1),0.5))*t)*exp(-10*mod(t,0.5))",
};

function run(args: string[]) {
  return new Promise<void>((resolve, reject) => {
    const p = spawn(env.FFMPEG_PATH, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d: Buffer) => (err = (err + d.toString()).slice(-2000)));
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg music exit ${code}: ${err}`))));
  });
}

/** Returns a cached WAV path for the track, synthesising it on first use. */
export async function musicFile(track: MusicTrack): Promise<string | null> {
  if (track === 'none') return null;
  const dir = path.join(paths.storage, 'cache', 'music');
  const file = path.join(dir, `${track}.wav`);
  if (existsSync(file)) return file;
  await mkdir(dir, { recursive: true });
  const tmp = `${file}.${process.pid}.tmp.wav`;
  await run([
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', `aevalsrc='${TRACKS[track]}':s=44100:d=32`,
    '-af', 'highpass=f=30,lowpass=f=9000,acompressor=threshold=0.3:ratio=3,volume=0.8,afade=t=in:d=0.02',
    '-ac', '2', tmp,
  ]);
  const { rename } = await import('node:fs/promises');
  await rename(tmp, file);
  return file;
}
