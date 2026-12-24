import { AI_VOICE_LABEL, CAPTION_FONTS, type CaptionFont, containsEthiopic, type VideoSettings } from '@sceneai/shared';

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
}

/** Builds an ASS subtitle script. Ethiopic captions get their own style so libass shapes them with Noto Sans Ethiopic. */
export function buildAss(cues: CaptionCue[], s: VideoSettings, width: number, height: number, watermark: boolean, aiVoice: 'en' | 'am' | null = null): string {
  const scale = width / 1080;
  const size = Math.round(s.captionSize * scale);
  const align = s.captionPosition === 'top' ? 8 : s.captionPosition === 'middle' ? 5 : 2;
  const marginV = Math.round((s.captionPosition === 'middle' ? 0 : height > width ? 300 : 90) * scale);
  const latinFont = CAPTION_FONTS[(s.captionFont === 'noto_ethiopic' ? 'anton' : s.captionFont) as CaptionFont].family;
  const outline = Math.max(2, Math.round(size * 0.08));
  const style = (name: string, font: string, fs: number, bold: number) =>
    `Style: ${name},${font},${fs},${assColor(s.captionColor)},${assColor(s.captionColor)},${assColor('#14161A')},${assColor('#000000', 0x80)},${bold},0,0,0,100,100,1,0,1,${outline},${Math.round(outline / 2)},${align},${Math.round(70 * scale)},${Math.round(70 * scale)},${marginV},1`;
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
    style('Caption', latinFont, size, 0),
    style('CaptionAm', 'Noto Sans Ethiopic', Math.round(size * 0.92), 1),
    `Style: Watermark,Archivo Black,${Math.round(26 * scale)},${assColor('#FFFFFF', 0x50)},${assColor('#FFFFFF')},${assColor('#14161A', 0x60)},${assColor('#000000', 0xff)},0,0,0,0,100,100,3,0,1,2,0,9,${Math.round(40 * scale)},${Math.round(40 * scale)},${Math.round(50 * scale)},1`,
    `Style: AiVoice,${aiVoice === 'am' ? 'Noto Sans Ethiopic' : 'Archivo Black'},${Math.round(26 * scale)},${assColor('#FFFFFF')},${assColor('#FFFFFF')},${assColor('#14161A', 0x30)},${assColor('#000000', 0xff)},1,0,0,0,100,100,1,0,1,2,0,9,${Math.round(40 * scale)},${Math.round(40 * scale)},${Math.round(50 * scale)},1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];
  for (const c of cues) {
    if (!c.text.trim()) continue;
    const am = containsEthiopic(c.text);
    const raw = am || s.captionFont !== 'anton' ? c.text : c.text.toUpperCase();
    const words = raw.trim().split(/\s+/);
    const last = words.pop()!;
    const body = words.length ? `${escapeAss(words.join(' '))} {\\c${highlight}}${escapeAss(last)}` : `{\\c${highlight}}${escapeAss(last)}`;
    const pop = '{\\fad(120,160)\\fscx86\\fscy86\\t(0,180,\\fscx106\\fscy106)\\t(180,320,\\fscx100\\fscy100)}';
    lines.push(`Dialogue: 1,${assTime(c.startMs)},${assTime(c.endMs)},${am ? 'CaptionAm' : 'Caption'},,0,0,0,,${pop}${body}`);
  }
  const end = Math.max(0, ...cues.map((c) => c.endMs));
  if (watermark) lines.push(`Dialogue: 2,${assTime(0)},${assTime(end + 1000)},Watermark,,0,0,0,,MADE WITH SceneAi`);
  // Second line under the watermark (or in its place): the voice-over is an AI copy of the creator's own voice.
  if (aiVoice) lines.push(`Dialogue: 2,${assTime(0)},${assTime(end + 1000)},AiVoice,,0,0,${Math.round((watermark ? 92 : 48) * scale)},,${AI_VOICE_LABEL[aiVoice]}`);
  return `${lines.join('\n')}\n`;
}
