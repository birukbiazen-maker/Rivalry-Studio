/**
 * Clip mashups with the FFmpeg inside the image, which is another version than the one the tests run on:
 *   docker compose exec -T worker node - < infra/docker/clips-check.cjs
 * Makes a video of each kind creators add, prepares them, cuts and joins them the way a mashup is made,
 * and looks at the colours that come out.
 */
const { execFileSync } = require('node:child_process');
const { mkdtempSync } = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const api = (file) => require(path.join(process.cwd(), 'dist/modules', file));
const { prepareVideo } = api('mashup/analysis/prepare.js');
const { composeMashup } = api('mashup/compose.js');
const { layout, render } = api('render/renderer.js');
const { defaultVideoSettings, mashupCaptionSize, videoSettingsSchema } = require('@sceneai/shared');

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
const LOOKS = [{ effect: 'zoom', fit: 'fill', speed: 1 }, { effect: 'freeze', fit: 'fill', speed: 0.5 }, { effect: 'none', fit: 'fit', speed: 1 }, { effect: 'zoom', fit: 'fit', speed: 1.5 }];

(async () => {
  console.log(execFileSync('ffmpeg', ['-version']).toString().split('\n')[0]);
  const sources = new Map();
  for (const f of FILES) {
    ffmpeg('-f', 'lavfi', '-i', `color=c=${hex(f.paint)}:s=${f.size}:r=25:d=4`, '-f', 'lavfi', '-i', 'sine=f=300:r=48000:d=4', ...f.video, '-c:a', f.audio, '-shortest', at(f.name));
    const work = mkdtempSync(at('prepare-'));
    const p = await prepareVideo(at(f.name), work, { maxMs: 60_000, tooLong: 'too long' });
    if (!p.hasSound || Math.abs(p.durationMs - 4000) > 150) throw new Error(`${f.name}: ${p.durationMs} ms, sound ${p.hasSound}`);
    sources.set(f.name, { file: p.file, hasSound: p.hasSound });
  }
  const clips = FILES.map((f, i) => ({ id: f.name, sourceId: f.name, momentId: null, fromMs: 300, durationMs: 1800, caption: i % 2 ? 'እንደገና?!' : 'Again?!', transition: i === 2 ? 'fade' : 'cut', sound: i ? 'boing' : 'none', volume: 1, role: null, ...LOOKS[i] }));
  const cut = await composeMashup({ clips, sources, W: 720, H: 1280, dir, soundEffects: true });
  const settings = videoSettingsSchema.parse({ ...defaultVideoSettings('am'), look: 'classic', voiceEnabled: false, captionSize: mashupCaptionSize('9:16', 'am') });
  const done = await render({ scenes: cut.scenes, settings, width: 720, height: 1280, musicPath: null, soundTrack: cut.effectsTrack, clipTrack: cut.clipTrack, workDir: dir, outPath: at('out.mp4'), watermark: true }, () => undefined);
  await done.done;
  const { entries, totalMs } = layout(cut.scenes);
  const seconds = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', at('out.mp4')]).toString());
  if (Math.abs(seconds * 1000 - totalMs) > 200) throw new Error(`the video is ${seconds} s instead of ${totalMs / 1000} s`);
  for (const [i, f] of FILES.entries()) {
    const px = ffmpeg('-ss', String((entries[i].startMs + 900) / 1000), '-i', at('out.mp4'), '-frames:v', '1', '-vf', 'crop=40:40:(iw-40)/2:(ih-40)/2,scale=1:1:flags=area,format=rgb24', '-f', 'rawvideo', 'pipe:1');
    const off = Math.max(...PAINT[f.paint].map((want, k) => Math.abs(px[k] - want)));
    console.log(`${f.name}: painted ${PAINT[f.paint]}, in the video ${[...px]}`);
    if (off > 12) throw new Error(`${f.name} comes out in other colours`);
  }
  console.log(`clip mashups work with this FFmpeg (${FILES.length} kinds of video, ${seconds.toFixed(1)} s made)`);
  process.exit(0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
