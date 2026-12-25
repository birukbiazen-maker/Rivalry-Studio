import { type AspectRatio, ASPECT_RATIOS, CAPTION_FONTS, type CaptionFont, containsEthiopic, type VideoSettings } from '@sceneai/shared';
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
export function VideoCaption({ text, s, matchday }: { text: string; s: VideoSettings; matchday?: boolean }) {
  if (!s.captionsEnabled || !text.trim()) return null;
  const { width: W, height: H } = ASPECT_RATIOS[s.aspectRatio as AspectRatio];
  const am = containsEthiopic(text);
  const font: CaptionFont = am ? 'noto_ethiopic' : s.captionFont === 'noto_ethiopic' ? 'anton' : (s.captionFont as CaptionFont);
  // In hundredths of the frame's width, which is what cqw counts.
  const size = matchday ? (s.captionSize * 1.2 * (am ? 0.84 : 1) * Math.min(W, H)) / W / 10.8 : (s.captionSize * (am ? 0.92 : 1)) / 10.8;
  const edge = `${matchday ? (17 * H) / W : (H > W ? 300 : 90) / 10.8}cqw`;
  const words = (am || s.captionFont !== 'anton' ? text : text.toUpperCase()).trim().split(/\s+/);
  const last = words.pop();
  return (
    <div className={cn('pointer-events-none absolute inset-x-[6%] text-balance text-center', s.captionPosition === 'middle' && 'top-1/2 -translate-y-1/2')} style={s.captionPosition === 'middle' ? undefined : { [s.captionPosition]: edge }}>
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
