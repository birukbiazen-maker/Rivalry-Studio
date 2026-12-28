import { describe, expect, it } from 'vitest';
import { CHANT_SCENES, chantScene, chantTrack, crestSvg, DEFAULT_MEME_SPEC, MEME_TEMPLATES, renderMemeSvg, shootoutScene, simFrameSvg, TALK_SCENES, talkScene, talkTrack } from './index';

/**
 * What fans type is drawn into SVG that pages show as it is. Whatever they type, it has to
 * stay words: no element, no attribute, no way out of one.
 */
const EVIL = '"><script>x()</script><img src=x onerror=x()>\'&';
const brand = { home: '#1E6B3A', away: '#7A1F1F', homeLabel: EVIL, awayLabel: EVIL, language: 'en' as const };

/** Every tag and attribute of a drawing, with the words between them left out. */
const markup = (svg: string) => (svg.match(/<[^>]*>/g) ?? []).join('');
const harmless = (svg: string, name: string) => {
  expect(svg, name).toMatch(/<svg|<g|<path/);
  expect(svg, name).not.toMatch(/<\s*(script|img|iframe|foreignObject)/i);
  // Handlers count only inside a tag; as words on a banner they are only words.
  expect(markup(svg.replace(/"[^"]*"/g, '""')), name).not.toMatch(/\son\w+\s*=/i);
  // Closed quotes: an odd number would mean something typed ended an attribute.
  for (const tag of svg.match(/<[^>]*>/g) ?? []) expect((tag.match(/"/g) ?? []).length % 2, `${name}: ${tag}`).toBe(0);
};

describe('text typed to break out of a drawing', () => {
  it('stays text in every meme', () => {
    for (const template of MEME_TEMPLATES) harmless(renderMemeSvg({ ...DEFAULT_MEME_SPEC, template, topText: EVIL, bottomText: EVIL, homeLabel: EVIL.slice(0, 24), awayLabel: EVIL.slice(0, 24) }, { backgroundHref: `/api/media/x?a=1&b=${EVIL}` }), template);
  });

  it('stays text in speech bubbles, chants, name tags, banners and crests', () => {
    const talk = talkTrack({ lines: [{ speaker: 'hero', text: EVIL }, { speaker: 'villain', text: EVIL }], durationMs: 6000 });
    for (const place of TALK_SCENES) for (const T of [0.5, 2, 4]) harmless(simFrameSvg(talkScene(place, talk, 6), T, 1080, 1920, brand, EVIL, { banner: { href: EVIL, aspect: 2 } }), `${place} ${T}`);
    const chant = chantTrack({ chant: { lines: [{ by: 'leader', text: EVIL }, { by: 'crowd', text: EVIL }], pace: 'steady', times: 1 } });
    for (const place of CHANT_SCENES) for (const T of [0.5, 2, 4]) harmless(simFrameSvg(chantScene(place, chant, 8), T, 1080, 1920, brand, EVIL, { banner: EVIL }), `${place} ${T}`);
    const kick = shootoutScene({ kind: 'kick', by: 'hero', shot: 'low_left', dive: 'middle', hero: [], villain: [] });
    const end = shootoutScene({ kind: 'end', winner: 'villain', hero: [], villain: [true] });
    for (const scene of [kick, end]) for (const T of [0.5, 2.4]) harmless(simFrameSvg(scene, T, 1080, 1920, brand, EVIL, { names: { hero: EVIL, villain: EVIL } }), `shootout ${T}`);
    harmless(crestSvg({ shortName: EVIL, primaryColor: '#112233', secondaryColor: '#ffffff' }), 'crest');
  });
});
