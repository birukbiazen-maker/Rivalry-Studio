import { AI_VOICE_LABEL, CAPTION_FONTS, type CaptionFont, type CaptionLook, captionBottom, labelFont, type LineSpeaker, LOOKS, SAID, saidChunks, type Script, SCRIPT_FONT, SCRIPT_SIZE, scriptOf, type VideoLanguage, type VideoSettings } from '@sceneai/shared';

/** #RRGGBB → ASS &HAABBGGRR */
export function assColor(hex: string, alpha = 0) {
  const r = hex.slice(1, 3);
  const g = hex.slice(3, 5);
  const b = hex.slice(5, 7);
  return `&H${alpha.toString(16).padStart(2, '0').toUpperCase()}${b}${g}${r}`.toUpperCase();
}

export function assTime(ms: number) {
  const cs = Math.max(0, Math.round(ms / 10));
  const h = Math.floor(cs / 360000);
  const m = Math.floor((cs % 360000) / 6000);
  const s = Math.floor((cs % 6000) / 100);
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`;
}

function escapeAss(text: string) {
  return text.replace(/\\/g, '\\\\').replace(/\{/g, '(').replace(/\}/g, ')').replace(/\r?\n/g, '\\N');
}

export interface CaptionCue {
  startMs: number;
  endMs: number;
  text: string;
  /** How it is written (mashups): like the others, as a meme across the top, or shouted. */
  look?: CaptionLook;
}

/** Something said over a mashup, for its subtitles. */
export interface SaidCue {
  startMs: number;
  endMs: number;
  text: string;
  by: LineSpeaker;
}

/** What each script adds to a style's name. */
const SUFFIX: Record<Script, string> = { latin: '', ethiopic: 'Am', arabic: 'Ar' };
/** libass: this "encoding" lets every line find its own direction, so an Arabic one begins, and ends with its full stop, on the right sides. */
const EITHER_WAY = -1;

/** Builds an ASS subtitle script. Each script has styles of its own, in the font that has its letters. */
export function buildAss(cues: CaptionCue[], s: VideoSettings, width: number, height: number, watermark: boolean, aiVoice: VideoLanguage | null = null, said: SaidCue[] = []): string {
  const scale = width / 1080;
  const size = Math.round(s.captionSize * scale);
  const align = s.captionPosition === 'top' ? 8 : s.captionPosition === 'middle' ? 5 : 2;
  const marginV = Math.round((s.captionPosition === 'middle' ? 0 : captionBottom(height > width)) * scale);
  const latinFont = CAPTION_FONTS[(s.captionFont === 'anton' || s.captionFont === 'archivo_black' ? s.captionFont : 'anton') as CaptionFont].family;
  /** The three kinds of writing on a video: its captions, a meme's across the top, and what is said. */
  const kinds = {
    Caption: { font: latinFont, size: SCRIPT_SIZE, share: 1, align, marginV, outline: 0.08 },
    Meme: { font: latinFont, size: SCRIPT_SIZE, share: LOOKS.meme.size, align: 8, marginV: Math.round((height > width ? LOOKS.meme.top.tall : LOOKS.meme.top.wide) * scale), outline: 0.09 },
    Said: { font: 'Archivo Black', size: SAID.script, share: SAID.size, align: 2, marginV: Math.round(captionBottom(height > width) * scale), outline: 0.14 },
  };
  const sizeOf = (kind: keyof typeof kinds, script: Script) => Math.round(size * kinds[kind].share * kinds[kind].size[script]);
  /** A kind in every script. Arabic letters are joined, so nothing is put between them. */
  const styles = (name: keyof typeof kinds) => {
    const k = kinds[name];
    const line = Math.max(2, Math.round(size * k.share * k.outline));
    return (['latin', 'ethiopic', 'arabic'] as const).map((script) => {
      const ar = script === 'arabic';
      return `Style: ${name}${SUFFIX[script]},${script === 'latin' ? k.font : CAPTION_FONTS[SCRIPT_FONT[script]].family},${sizeOf(name, script)},${assColor(s.captionColor)},${assColor(s.captionColor)},${assColor('#14161A')},${assColor('#000000', 0x80)},${script === 'latin' ? 0 : 1},0,0,0,100,100,${ar ? 0 : 1},0,1,${line},${Math.round(line / 2)},${k.align},${Math.round(70 * scale)},${Math.round(70 * scale)},${k.marginV},${ar ? EITHER_WAY : 1}`;
    });
  };
  const highlight = assColor(s.captionHighlight);
  const lines = [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    'WrapStyle: 0',
    'ScaledBorderAndShadow: yes',
    'YCbCr Matrix: TV.709',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    ...styles('Caption'),
    ...(cues.some((c) => c.look === 'meme') ? styles('Meme') : []),
    ...(said.length ? styles('Said') : []),
    `Style: Watermark,Archivo Black,${Math.round(26 * scale)},${assColor('#FFFFFF', 0x50)},${assColor('#FFFFFF')},${assColor('#14161A', 0x60)},${assColor('#000000', 0xff)},0,0,0,0,100,100,3,0,1,2,0,9,${Math.round(40 * scale)},${Math.round(40 * scale)},${Math.round(50 * scale)},1`,
    `Style: AiVoice,${labelFont(aiVoice ?? 'en')},${Math.round(26 * scale * (aiVoice === 'ar' ? SAID.script.arabic : 1))},${assColor('#FFFFFF')},${assColor('#FFFFFF')},${assColor('#14161A', 0x30)},${assColor('#000000', 0xff)},1,0,0,0,100,100,${aiVoice === 'ar' ? 0 : 1},0,1,2,0,9,${Math.round(40 * scale)},${Math.round(40 * scale)},${Math.round(50 * scale)},${aiVoice === 'ar' ? EITHER_WAY : 1}`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];
  // What is said, a few words at a time; the one who answers in the highlight colour.
  const spoken = said.flatMap((l) => saidChunks(l.text, l.endMs - l.startMs).map((c) => ({ ...c, startMs: l.startMs + c.fromMs, endMs: l.startMs + c.toMs, by: l.by })));
  for (const c of spoken) {
    const script = scriptOf(c.text);
    lines.push(`Dialogue: 1,${assTime(c.startMs)},${assTime(c.endMs)},Said${SUFFIX[script]},,0,0,0,,{\\c${c.by === 'b' ? highlight : assColor('#FFFFFF')}}${escapeAss(c.text)}`);
  }
  for (const c of cues) {
    if (!c.text.trim()) continue;
    const script = scriptOf(c.text);
    const kind = c.look === 'meme' ? 'Meme' : 'Caption';
    const raw = script !== 'latin' || (s.captionFont !== 'anton' && (!c.look || c.look === 'plain')) ? c.text : c.text.toUpperCase();
    const words = raw.trim().split(/\s+/);
    const last = words.pop()!;
    const body = words.length ? `${escapeAss(words.join(' '))} {\\c${highlight}}${escapeAss(last)}` : `{\\c${highlight}}${escapeAss(last)}`;
    // A caption at the bottom makes room for the subtitles under it.
    const lifted = c.look !== 'meme' && s.captionPosition === 'bottom' && spoken.some((l) => l.startMs < c.endMs && l.endMs > c.startMs);
    const margin = lifted ? marginV + Math.round(size * (height > width ? SAID.lift.tall : SAID.lift.wide)) : 0;
    const big = c.look === 'shout' ? LOOKS.shout.size * 100 : 100;
    const to = (share: number) => `\\fscx${Math.round(big * share)}\\fscy${Math.round(big * share)}`;
    const pop = c.look === 'shout' ? `{\\fad(40,120)\\frz${-LOOKS.shout.tilt}${to(0.5)}\\t(0,110,${to(1.12)})\\t(110,220,${to(1)})}` : `{\\fad(120,160)${to(0.86)}\\t(0,180,${to(1.06)})\\t(180,320,${to(1)})}`;
    lines.push(`Dialogue: 1,${assTime(c.startMs)},${assTime(c.endMs)},${kind}${SUFFIX[script]},,0,0,${margin},,${pop}${body}`);
  }
  const end = Math.max(0, ...cues.map((c) => c.endMs));
  if (watermark) lines.push(`Dialogue: 2,${assTime(0)},${assTime(end + 1000)},Watermark,,0,0,0,,MADE WITH SceneAi`);
  // Second line under the watermark (or in its place): the voice-over is an AI copy of the creator's own voice.
  if (aiVoice) lines.push(`Dialogue: 2,${assTime(0)},${assTime(end + 1000)},AiVoice,,0,0,${Math.round((watermark ? 92 : 48) * scale)},,${AI_VOICE_LABEL[aiVoice]}`);
  return `${lines.join('\n')}\n`;
}
