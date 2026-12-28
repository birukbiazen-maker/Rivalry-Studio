import { type AspectRatio, ASPECT_RATIOS, CAPTION_FONTS, captionBottom, type CaptionFont, type CaptionLook, LATIN_FONTS, type LineSpeaker, LOOKS, SAID, SCRIPT_FONT, SCRIPT_SIZE, scriptOf, type VideoSettings } from '@sceneai/shared';
import { cn } from '@/lib/cn';

/**
 * The renderer (libass) counts a font's size from the top of its tallest letter to the bottom
 * of its lowest, CSS by the em: this is each font's em for a renderer's size of 1, from the
 * font files' own measures (units per em over Windows ascent and descent).
 */
const EM: Record<CaptionFont, number> = { anton: 0.577, archivo_black: 0.742, noto_ethiopic: 0.734, dejavu: 0.859 };

/**
 * A caption over a preview: the size, the place and the line breaks the render gives it. Its
 * frame needs `container-type: inline-size`. The numbers are those of the API's `ass.ts` and `look.ts`.
 */
export function VideoCaption({ text, s, matchday, look = 'plain', lifted }: { text: string; s: VideoSettings; matchday?: boolean; look?: CaptionLook; /** Makes room for what is said under it. */ lifted?: boolean }) {
  if (!s.captionsEnabled || !text.trim()) return null;
  const { width: W, height: H } = ASPECT_RATIOS[s.aspectRatio as AspectRatio];
  const script = scriptOf(text);
  const latin = script === 'latin';
  const font: CaptionFont = latin ? (LATIN_FONTS.find((f) => f === s.captionFont) ?? 'anton') : SCRIPT_FONT[script];
  // In hundredths of the frame's width, which is what cqw counts.
  const plain = matchday ? (s.captionSize * 1.2 * (latin ? 1 : 0.84) * Math.min(W, H)) / W / 10.8 : (s.captionSize * SCRIPT_SIZE[script]) / 10.8;
  const size = plain * (look === 'plain' ? 1 : LOOKS[look].size);
  const tall = H > W;
  const position = look === 'meme' ? 'top' : s.captionPosition;
  const lift = lifted && position === 'bottom' ? s.captionSize * SAID.lift[tall ? 'tall' : 'wide'] : 0;
  const edge = `${matchday ? (17 * H) / W : (look === 'meme' ? LOOKS.meme.top[tall ? 'tall' : 'wide'] : captionBottom(tall) + lift) / 10.8}cqw`;
  const words = (!latin || (s.captionFont !== 'anton' && look === 'plain') ? text : text.toUpperCase()).trim().split(/\s+/);
  const last = words.pop();
  return (
    <div
      dir="auto"
      className={cn('pointer-events-none absolute inset-x-[6%] text-balance text-center', position === 'middle' && 'top-1/2 -translate-y-1/2')}
      style={{ ...(position === 'middle' ? {} : { [position]: edge }), ...(look === 'shout' ? { rotate: `${LOOKS.shout.tilt}deg`, transformOrigin: `50% ${position === 'top' ? 0 : position === 'middle' ? 50 : 100}%` } : {}) }}
    >
      <span
        className={cn(script === 'ethiopic' && 'am')}
        style={{
          fontFamily: `'${CAPTION_FONTS[font].family}'`,
          fontWeight: latin ? 400 : 700,
          fontSize: `${size * EM[font]}cqw`,
          lineHeight: `${size}cqw`,
          color: s.captionColor,
          WebkitTextStroke: `${size * 0.16}cqw #14161A`,
          paintOrder: 'stroke fill',
        }}
      >
        {words.join(' ')} <span style={{ color: s.captionHighlight }}>{last}</span>
      </span>
    </div>
  );
}

/** What a commentator is saying, under the picture: the one who answers in the highlight colour. */
export function VideoSubtitle({ text, by, s }: { text: string; by: LineSpeaker; s: VideoSettings }) {
  if (!s.captionsEnabled) return null;
  const { width: W, height: H } = ASPECT_RATIOS[s.aspectRatio as AspectRatio];
  const script = scriptOf(text);
  const latin = script === 'latin';
  const font: CaptionFont = latin ? 'archivo_black' : SCRIPT_FONT[script];
  const size = (s.captionSize * SAID.size * SAID.script[script]) / 10.8;
  return (
    <div data-testid="subtitle" dir="auto" className="pointer-events-none absolute inset-x-[6%] text-balance text-center" style={{ bottom: `${captionBottom(H > W) / 10.8}cqw` }}>
      <span
        className={cn(script === 'ethiopic' && 'am')}
        style={{ fontFamily: `'${CAPTION_FONTS[font].family}'`, fontWeight: latin ? 400 : 700, fontSize: `${size * EM[font]}cqw`, lineHeight: `${size}cqw`, color: by === 'b' ? s.captionHighlight : '#FFFFFF', WebkitTextStroke: `${size * 0.28}cqw #14161A`, paintOrder: 'stroke fill' }}
      >
        {text}
      </span>
    </div>
  );
}
