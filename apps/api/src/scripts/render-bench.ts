/**
 * Render capacity benchmark. Renders real videos through the production
 * FFmpeg pipeline (procedural scene art, espeak-ng voice, music bed, ASS
 * captions, Ken Burns motion, crossfades) at several concurrency levels and
 * reports wall time, throughput, CPU and FFmpeg memory. Needs no database.
 *
 *   node dist/scripts/render-bench.js [--seconds 60] [--res 1080] [--aspect 9:16]
 *                                     [--levels 1,2,4] [--lang am] [--json out.json]
 *
 * Run it on the machine type you intend to deploy the worker on; numbers from
 * one machine don't transfer to another.
 */
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

// The renderer only needs FFmpeg, fonts and the music cache; satisfy the
// rest of env validation with placeholders scoped to this process.
for (const k of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET', 'MEDIA_SIGNING_SECRET']) process.env[k] ??= 'render-bench-placeholder-0123456789abcdef';
process.env.DATABASE_URL ??= 'postgresql://unused@localhost/unused';

const arg = (name: string, fallback: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1]! : fallback;
};

const NARRATION_AM = [
  'እንኳን ወደ ደርቢው በደህና መጡ። ዛሬ ሜዳው ይናገራል።',
  'ደጋፊዎቹ ከጠዋት ጀምሮ እየዘመሩ ነው።',
  'የመጀመሪያው አጋማሽ በጥንቃቄ ተጀመረ።',
  'ኳሱ ወደ ግራ ክንፍ ተላከ፤ ፍጥነቱ አስደናቂ ነው።',
  'ግብ ጠባቂው በድፍረት ወጣ።',
  'ተቀናቃኞቹ ደጋፊዎች ዝምታ ውስጥ ገብተዋል።',
  'የመጨረሻዎቹ ደቂቃዎች ልብ የሚያንጠለጥሉ ናቸው።',
  'ይህ ጨዋታ ለረጅም ጊዜ ይታወሳል።',
];
const NARRATION_EN = [
  'Welcome to derby day. The pitch does the talking.',
  'The fans have been singing since sunrise.',
  'A cautious start to the first half.',
  'Out to the left wing, and the pace is frightening.',
  'The keeper comes off his line without fear.',
  'The away end has gone very quiet.',
  'These final minutes are pure nerves.',
  'People will talk about this one for years.',
];

/** Linux reports process CPU in clock ticks of 1/100 s. */
const USER_HZ = 100;

interface Sample {
  cpuBusy: number;
  cpuTotal: number;
}

async function cpuSample(): Promise<Sample> {
  const line = (await readFile('/proc/stat', 'utf8')).split('\n')[0]!.trim().split(/\s+/).slice(1).map(Number);
  const idle = line[3]! + (line[4] ?? 0);
  const total = line.reduce((a, b) => a + b, 0);
  return { cpuBusy: total - idle, cpuTotal: total };
}

/** Sums CPU seconds and resident memory of this process's FFmpeg children. */
async function ffmpegStats(seenCpu: Map<number, number>) {
  let rssMb = 0;
  for (const name of await readdir('/proc')) {
    const pid = Number(name);
    if (!pid) continue;
    try {
      const stat = await readFile(`/proc/${pid}/stat`, 'utf8');
      const comm = /\((.*)\)/.exec(stat)?.[1];
      const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
      if (comm !== 'ffmpeg' || Number(fields[1]) !== process.pid) continue;
      seenCpu.set(pid, (Number(fields[11]) + Number(fields[12])) / USER_HZ);
      const status = await readFile(`/proc/${pid}/status`, 'utf8');
      rssMb += Number(/VmRSS:\s+(\d+)/.exec(status)?.[1] ?? 0) / 1024;
    } catch {
      // process exited between readdir and read
    }
  }
  return rssMb;
}

async function main() {
  const seconds = Number(arg('seconds', '60'));
  const res = Number(arg('res', '1080')) === 720 ? 720 : 1080;
  const aspect = arg('aspect', '9:16') as '9:16' | '1:1' | '16:9';
  const levels = arg('levels', '1,2,4').split(',').map(Number).filter((n) => n > 0);
  const lang = arg('lang', 'am') === 'en' ? 'en' : 'am';
  const jsonOut = arg('json', '');
  const look: 'matchday' | 'classic' = arg('look', 'matchday') === 'classic' ? 'classic' : 'matchday';
  const simCount = Math.max(0, Math.min(8, Number(arg('sims', '3'))));

  const { defaultVideoSettings, dimensionsFor, lookBrand, MOMENT_BEAT_MS } = await import('@rivalry/shared');
  const { render } = await import('../modules/render/renderer');
  const { prepareScenes } = await import('../modules/render/prepare');
  const { musicFile } = await import('../modules/render/music');
  const { DevIllustratorProvider } = await import('../modules/ai/image/dev.provider');
  const { EspeakSpeechProvider } = await import('../modules/ai/speech/espeak.provider');

  const settings = { ...defaultVideoSettings(lang, aspect), look };
  const brand = lookBrand({ shortName: 'SGE', primaryColor: '#C8102E', secondaryColor: '#FFFFFF' }, { shortName: 'BUN', primaryColor: '#FFD100', secondaryColor: '#0B3D91' }, lang);
  const { width, height } = dimensionsFor(aspect, res);
  const sceneCount = 8;
  const sceneMs = Math.round((seconds * 1000 + (sceneCount - 1) * 400) / sceneCount);
  const base = await mkdtemp(path.join(os.tmpdir(), 'rivalry-bench-'));
  const assets = path.join(base, 'assets');
  await mkdir(assets, { recursive: true });

  console.log(`Preparing ${sceneCount} scenes (${width}x${height}, ${lang}, ${seconds}s, ${look} look, ${simCount} animated)…`);
  const images = new DevIllustratorProvider();
  const voice = new EspeakSpeechProvider();
  const narration = lang === 'am' ? NARRATION_AM : NARRATION_EN;
  const motions = ['zoom_in', 'pan_left', 'zoom_out', 'pan_right'];
  const transitions = ['fade', 'slide', 'zoom', 'wipe'];
  const scenes: import('../modules/render/renderer').RenderScene[] = [];
  for (let i = 0; i < sceneCount; i++) {
    const img = await images.generate({ prompt: 'derby stadium crowd', style: 'poster', width, height, palette: { primary: '#0E5C3A', secondary: '#C6F432' }, labels: {}, seed: `bench-${i}` });
    const imagePath = path.join(assets, `scene${i}.png`);
    await writeFile(imagePath, img.png);
    const v = await voice.synthesize({ text: narration[i]!, language: lang, voiceId: settings.voiceId });
    const voicePath = path.join(assets, `voice${i}.wav`);
    await writeFile(voicePath, v.audio);
    scenes.push({ imagePath, voicePath, voiceDurationMs: v.durationMs, durationMs: sceneMs, motion: motions[i % 4]!, transition: transitions[i % 4]!, caption: narration[i]! });
  }
  // The first `sims` scenes are a pitch moment's beats (a penalty miss, repeated if more than three).
  const sims = scenes.map((_, i) => (i < simCount ? { moment: 'penalty_miss' as const, beat: (i % 3) as 0 | 1 | 2, camera: 'match' as const } : null));
  sims.forEach((sim, i) => sim && (scenes[i]!.durationMs = Math.max(scenes[i]!.durationMs, MOMENT_BEAT_MS[sim.beat])));
  const musicPath = await musicFile(settings.musicTrack as never);

  const cpus = os.cpus().length;
  const results = [];
  for (const level of levels) {
    const seenCpu = new Map<number, number>();
    const durations: number[] = [];
    const prepSecs: number[] = [];
    let peakRss = 0;
    const before = await cpuSample();
    const nodeBefore = process.cpuUsage();
    const started = Date.now();
    let sampling = true;
    const sampler = (async () => {
      while (sampling) {
        peakRss = Math.max(peakRss, await ffmpegStats(seenCpu));
        await new Promise((r) => setTimeout(r, 250));
      }
    })();
    const walls = await Promise.all(
      Array.from({ length: level }, async (_, n) => {
        const workDir = path.join(base, `run-${level}-${n}`);
        await mkdir(workDir, { recursive: true });
        const t0 = Date.now();
        // Each run prepares its own copy, as the render job does: animating and stickers count.
        const own = scenes.map((sc) => ({ ...sc }));
        const { soundTrack } = await prepareScenes({ scenes: own, sims, matchday: look === 'matchday', brand, width, height, dir: workDir, seed: 'bench', soundEffects: true });
        prepSecs.push((Date.now() - t0) / 1000);
        const handle = await render({ scenes: own, settings, width, height, musicPath, soundTrack, workDir, outPath: path.join(workDir, 'out.mp4'), watermark: true, brand: look === 'matchday' ? brand : undefined }, () => undefined);
        await handle.done;
        const wallSec = (Date.now() - t0) / 1000;
        const probed = execFileSync(process.env.FFPROBE_PATH ?? 'ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path.join(workDir, 'out.mp4')]).toString().trim();
        durations.push(Number(probed));
        return wallSec;
      }),
    );
    const wall = (Date.now() - started) / 1000;
    sampling = false;
    await sampler;
    const after = await cpuSample();
    const nodeCpu = process.cpuUsage(nodeBefore);
    const util = (after.cpuBusy - before.cpuBusy) / Math.max(1, after.cpuTotal - before.cpuTotal);
    const ffmpegCpuSec = [...seenCpu.values()].reduce((a, b) => a + b, 0);
    const row = {
      concurrency: level,
      wallSec: +wall.toFixed(1),
      perVideoSec: +(walls.reduce((a, b) => a + b, 0) / walls.length).toFixed(1),
      prepareSec: +(prepSecs.reduce((a, b) => a + b, 0) / prepSecs.length).toFixed(1),
      videoSecondsPerWallSecond: +((level * seconds) / wall).toFixed(2),
      videosPerHour: Math.round((level * 3600) / wall),
      machineCpuPct: Math.round(util * 100),
      ffmpegCpuSecPerVideo: +(ffmpegCpuSec / level).toFixed(1),
      // Frames of animated scenes are drawn in this (Node) process.
      drawCpuSecPerVideo: +((nodeCpu.user + nodeCpu.system) / 1e6 / level).toFixed(1),
      peakFfmpegRssMb: Math.round(peakRss),
      outputSec: +Math.min(...durations).toFixed(1),
    };
    results.push(row);
    console.log(row);
  }

  const report = { machine: { cpus, model: os.cpus()[0]?.model, memGb: +(os.totalmem() / 2 ** 30).toFixed(1) }, video: { seconds, width, height, aspect, lang, look, scenes: sceneCount, animatedScenes: simCount }, results };
  console.table(results);
  if (jsonOut) await writeFile(jsonOut, JSON.stringify(report, null, 2));
  await rm(base, { recursive: true, force: true });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
