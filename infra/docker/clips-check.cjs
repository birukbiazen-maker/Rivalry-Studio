/**
 * Clip mashups with the FFmpeg inside the image, which is another version than the one the tests run on:
 *   docker compose exec -T worker node - < infra/docker/clips-check.cjs
 * Makes a video of each kind creators add, prepares them, cuts and joins them the way a mashup is made
 * (every effect, a mark, a replay, a line spoken over them), and looks at the colours and the sound that come out.
 * Then it writes a few Arabic letters, which take a font, joining and a direction that Latin ones don't.
 */
const { execFileSync } = require('node:child_process');
const { mkdtempSync, writeFileSync } = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const api = (file) => require(path.join(process.cwd(), 'dist/modules', file));
const { prepareVideo } = api('mashup/analysis/prepare.js');
const { composeMashup } = api('mashup/compose.js');
const { layout, render } = api('render/renderer.js');
const { buildAss } = api('render/ass.js');
const { paths } = require(path.join(process.cwd(), 'dist/config/env.js'));
const { CLIP_EFFECTS, defaultVideoSettings, mashupCaptionSize, timelineClipSchema, videoSettingsSchema } = require('@sceneai/shared');

const dir = mkdtempSync(path.join(os.tmpdir(), 'clips-check-'));
const at = (name) => path.join(dir, name);
const ffmpeg = (...args) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', ...args], { maxBuffer: 1 << 26 });
const PAINT = { green: [47, 138, 58], red: [208, 32, 32], blue: [32, 48, 208], skin: [176, 120, 80] };
const hex = (name) => `0x${PAINT[name].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
// Stored the way HD video is, then as an HDR phone does it (ordinary white at 203 nits).
const HD = 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=tv';
const HDR = `${HD},zscale=t=linear:npl=203,format=gbrpf32le,zscale=p=bt2020:t=arib-std-b67:m=bt2020nc:r=tv:npl=203,format=yuv420p10le`;
const FILES = [
  { name: 'phone.mp4', paint: 'green', size: '1280x720', video: ['-vf', HD, '-c:v', 'libx264', '-preset', 'ultrafast'], audio: 'aac' },
  { name: 'hdr.mov', paint: 'red', size: '1280x720', video: ['-vf', HDR, '-c:v', 'libx265', '-preset', 'ultrafast', '-x265-params', 'log-level=error', '-color_primaries', 'bt2020', '-color_trc', 'arib-std-b67', '-colorspace', 'bt2020nc', '-tag:v', 'hvc1'], audio: 'aac' },
  { name: 'camera.webm', paint: 'skin', size: '480x640', video: ['-pix_fmt', 'yuv420p', '-c:v', 'libvpx', '-deadline', 'realtime', '-cpu-used', '8', '-b:v', '1M'], audio: 'libopus' },
  { name: 'old.avi', paint: 'blue', size: '640x360', video: ['-pix_fmt', 'yuv420p', '-c:v', 'mpeg4', '-q:v', '3'], audio: 'libmp3lame' },
];
// The first clip of each video, then what else can be done to one. SAID is spoken over.
const SAID = 5;
const LOOKS = [
  { effect: 'zoom', fit: 'fill', speed: 1 },
  { effect: 'freeze', fit: 'fill', speed: 0.5 },
  { effect: 'none', fit: 'fit', speed: 1, transition: 'fade' },
  { effect: 'zoom', fit: 'fit', speed: 1.5 },
  { effect: 'slowmo', fit: 'fill', speed: 1, mark: 'circle', look: 'meme' },
  { effect: 'punch', fit: 'fill', speed: 1.5, mark: 'arrow', look: 'shout', say: 'Look at this.' },
  { effect: 'shake', fit: 'fit', speed: 1, replay: true, spot: { x: 0.5, y: 0.5 } },
];

(async () => {
  console.log(execFileSync('ffmpeg', ['-version']).toString().split('\n')[0]);
  const sources = new Map();
  for (const f of FILES) {
    ffmpeg('-f', 'lavfi', '-i', `color=c=${hex(f.paint)}:s=${f.size}:r=25:d=4`, '-f', 'lavfi', '-i', 'sine=f=300:r=48000:d=4', ...f.video, '-c:a', f.audio, '-shortest', at(f.name));
    const work = mkdtempSync(at('prepare-'));
    const p = await prepareVideo(at(f.name), work, { maxMs: 60_000, tooLong: 'too long' });
    if (!p.hasSound || Math.abs(p.durationMs - 4000) > 150) throw new Error(`${f.name}: ${p.durationMs} ms, sound ${p.hasSound}`);
    sources.set(f.name, { file: p.file, width: p.width, height: p.height, hasSound: p.hasSound });
  }
  const untried = CLIP_EFFECTS.filter((e) => !LOOKS.some((l) => l.effect === e));
  if (untried.length) throw new Error(`this check doesn't try ${untried}`);
  // Read the way the app reads a timeline: a field this file doesn't know yet gets its own default.
  const clips = LOOKS.map((look, i) => {
    const file = FILES[i % FILES.length].name;
    return { ...timelineClipSchema.parse({ sourceId: file, momentId: null, fromMs: 300, durationMs: 1800, caption: i % 2 ? 'እንደገና?!' : 'Again?!', transition: 'cut', sound: i ? 'boing' : 'none', volume: 1, role: null, ...look }), id: `clip${i}` };
  });
  ffmpeg('-f', 'lavfi', '-i', 'sine=f=2500:r=24000:d=1.2', '-af', 'volume=6dB', at('line.wav'));
  const lines = clips.map((c) => (c.say ? { file: at('line.wav'), durationMs: 1200 } : null));
  const cut = await composeMashup({ clips, sources, lines, language: 'am', W: 720, H: 1280, dir, soundEffects: true });
  const settings = videoSettingsSchema.parse({ ...defaultVideoSettings('am'), look: 'classic', voiceEnabled: false, captionSize: mashupCaptionSize('9:16', 'am') });
  const done = await render({ scenes: cut.scenes, settings, width: 720, height: 1280, musicPath: null, soundTrack: cut.effectsTrack, clipTrack: cut.clipTrack, sayTrack: cut.sayTrack, said: cut.said, workDir: dir, outPath: at('out.mp4'), watermark: true }, () => undefined);
  await done.done;
  const { entries, totalMs } = layout(cut.scenes);
  const seconds = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', at('out.mp4')]).toString());
  if (Math.abs(seconds * 1000 - totalMs) > 200) throw new Error(`the video is ${seconds} s instead of ${totalMs / 1000} s`);
  // Late enough for the marks, and before the fade into the next clip.
  const pixels = (i, crop) => ffmpeg('-ss', String((entries[i].startMs + 1200) / 1000), '-i', at('out.mp4'), '-frames:v', '1', '-vf', `${crop},format=rgb24`, '-f', 'rawvideo', 'pipe:1');
  for (const [i, c] of clips.entries()) {
    const { name, paint } = FILES[i % FILES.length];
    // The middle, which every mark leaves free.
    const px = pixels(i, 'crop=40:40:(iw-40)/2:(ih-40)/2,scale=1:1:flags=area');
    const off = Math.max(...PAINT[paint].map((want, k) => Math.abs(px[k] - want)));
    console.log(`${c.effect}, ${name}: painted ${PAINT[paint]}, in the video ${[...px]}`);
    if (off > 12) throw new Error(`${name} comes out in other colours`);
    const around = pixels(i, 'crop=480:480:(iw-480)/2:(ih-480)/2');
    let lime = 0;
    for (let k = 0; k < around.length; k += 3) if (around[k] > 160 && around[k + 1] > 210 && around[k + 2] < 110) lime++;
    if (lime > 1000 !== (c.mark !== 'none')) throw new Error(`clip ${i}: the ${c.mark} covers ${lime} pixels`);
  }
  // How loud the line's tone is over each clip: only where it is said.
  const loud = clips.map((_, i) => {
    const pcm = ffmpeg('-ss', String((entries[i].startMs + 500) / 1000), '-t', '0.6', '-i', at('out.mp4'), '-vn', '-af', 'bandpass=f=2500:width_type=h:w=60,bandpass=f=2500:width_type=h:w=60', '-ar', '16000', '-ac', '1', '-f', 's16le', 'pipe:1');
    let sum = 0;
    for (let k = 0; k + 1 < pcm.length; k += 2) sum += pcm.readInt16LE(k) ** 2;
    return Math.sqrt(sum / (pcm.length / 2));
  });
  console.log(`the line's tone over each clip: ${loud.map(Math.round)}`);
  if (loud.some((x, i) => i !== SAID && x * 5 > loud[SAID])) throw new Error('the line is not where it is said');
  /** The left and right edge of each piece of a caption in Arabic script. */
  const pieces = (text) => {
    const [W, H] = [1080, 400];
    writeFileSync(at('ar.ass'), buildAss([{ startMs: 0, endMs: 4000, text }], { ...defaultVideoSettings('ar'), captionPosition: 'middle', captionHighlight: '#FFFFFF' }, W, H, false));
    const px = ffmpeg('-f', 'lavfi', '-i', `color=c=black:s=${W}x${H}:d=2:r=2`, '-ss', '1', '-vf', `subtitles=filename='${at('ar.ass')}':fontsdir='${paths.fonts}',format=gray`, '-frames:v', '1', '-f', 'rawvideo', 'pipe:1');
    const out = [];
    for (let x = 0; x < W; x++) {
      const lit = Array.from({ length: H }, (_, y) => px[y * W + x]).some((v) => v > 150);
      if (lit && out.at(-1)?.[1] === x - 1) out.at(-1)[1] = x;
      else if (lit) out.push([x, x]);
    }
    return out.map(([from, to]) => to - from + 1);
  };
  // "bbb a!": the exclamation mark ends it on the left, the joined letters begin it on the right.
  const arabic = pieces('ببب ا!');
  // Lam and alif become one sign; with some fonts libass puts an empty box beside it.
  const pair = pieces('لا');
  console.log(`Arabic, from the left: pieces ${arabic} pixels wide, lam-alif ${pair}`);
  if (arabic.length !== 3 || pair.length !== 1 || arabic[2] < arabic[1] * 3) throw new Error('Arabic captions are not joined, or not from right to left');
  console.log(`clip mashups work with this FFmpeg (${FILES.length} kinds of video, ${seconds.toFixed(1)} s made)`);
  process.exit(0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
