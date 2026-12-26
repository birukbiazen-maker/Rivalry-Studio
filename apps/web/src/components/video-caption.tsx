import { type AspectRatio, ASPECT_RATIOS, CAPTION_FONTS, captionBottom, type CaptionFont, type CaptionLook, containsEthiopic, type LineSpeaker, LOOKS, SAID, type VideoSettings } from '@sceneai/shared';
import { cn } from '@/lib/cn';

/**
 * The renderer (libass) counts a font's size from the top of its tallest letter to the bottom
 * of its lowest, CSS by the em: this is each font's em for a renderer's size of 1, from the
 * font files' own measures (units per em over Windows ascent and descent).
 */
const EM: Record<CaptionFont, number> = { anton: 0.577, archivo_black: 0.742, noto_ethiopic: 0.734 };

/**
 * A caption over a preview: the size, the place and the line breaks the render gives it. Its
 * frame needs `container-type: inline-size`. The numbers are those of the API's `ass.ts` and `look.ts`.
 */
export function VideoCaption({ text, s, matchday, look = 'plain', lifted }: { text: string; s: VideoSettings; matchday?: boolean; look?: CaptionLook; /** Makes room for what is said under it. */ lifted?: boolean }) {
  if (!s.captionsEnabled || !text.trim()) return null;
  const { width: W, height: H } = ASPECT_RATIOS[s.aspectRatio as AspectRatio];
  const am = containsEthiopic(text);
  const font: CaptionFont = am ? 'noto_ethiopic' : s.captionFont === 'noto_ethiopic' ? 'anton' : (s.captionFont as CaptionFont);
  // In hundredths of the frame's width, which is what cqw counts.
  const plain = matchday ? (s.captionSize * 1.2 * (am ? 0.84 : 1) * Math.min(W, H)) / W / 10.8 : (s.captionSize * (am ? 0.92 : 1)) / 10.8;
  const size = plain * (look === 'plain' ? 1 : LOOKS[look].size);
  const tall = H > W;
  const position = look === 'meme' ? 'top' : s.captionPosition;
  const lift = lifted && position === 'bottom' ? s.captionSize * SAID.lift[tall ? 'tall' : 'wide'] : 0;
  const edge = `${matchday ? (17 * H) / W : (look === 'meme' ? LOOKS.meme.top[tall ? 'tall' : 'wide'] : captionBottom(tall) + lift) / 10.8}cqw`;
  const words = (am || (s.captionFont !== 'anton' && look === 'plain') ? text : text.toUpperCase()).trim().split(/\s+/);
  const last = words.pop();
  return (
    <div
      className={cn('pointer-events-none absolute inset-x-[6%] text-balance text-center', position === 'middle' && 'top-1/2 -translate-y-1/2')}
      style={{ ...(position === 'middle' ? {} : { [position]: edge }), ...(look === 'shout' ? { rotate: `${LOOKS.shout.tilt}deg`, transformOrigin: `50% ${position === 'top' ? 0 : position === 'middle' ? 50 : 100}%` } : {}) }}
    >
      <span
        className={cn(am && 'am')}
        style={{
          fontFamily: `'${CAPTION_FONTS[font].family}'`,
          fontWeight: am ? 700 : 400,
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
  const am = containsEthiopic(text);
  const font: CaptionFont = am ? 'noto_ethiopic' : 'archivo_black';
  const size = (s.captionSize * SAID.size) / 10.8;
  return (
    <div data-testid="subtitle" className="pointer-events-none absolute inset-x-[6%] text-balance text-center" style={{ bottom: `${captionBottom(H > W) / 10.8}cqw` }}>
      <span
        className={cn(am && 'am')}
        style={{ fontFamily: `'${CAPTION_FONTS[font].family}'`, fontWeight: am ? 700 : 400, fontSize: `${size * EM[font]}cqw`, lineHeight: `${size}cqw`, color: by === 'b' ? s.captionHighlight : '#FFFFFF', WebkitTextStroke: `${size * 0.28}cqw #14161A`, paintOrder: 'stroke fill' }}
      >
        {text}
      </span>
    </div>
  );
}
