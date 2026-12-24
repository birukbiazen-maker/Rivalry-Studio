import { describe, expect, it } from 'vitest';
import { runRules } from '../src/modules/moderation/rules';

const blocked = (t: string) => runRules(t).some((h) => h.severity === 'block');

describe('moderation rules', () => {
  it('allows football banter in both languages', () => {
    for (const t of [
      "Spurs' trophy cabinet has a spider living in it.",
      'Your defence is a minibus: get in, there is space!',
      'የቡና የዋንጫ ካቢኔ ውስጥ ሸረሪት ቤት ሠርቷል።',
      'We will destroy you 4-0 on Saturday',
      'That goal killed the game',
      'Shoot from there, keeper!',
    ])
      expect(blocked(t)).toBe(false);
  });
  it('blocks threats in English and Amharic, including obfuscation', () => {
    for (const t of ['I will kill you after the match', 'i w1ll k1ll you', 'እገድልሃለሁ', 'burn your house down', 'Kill the referee', 'kill their players!']) expect(blocked(t)).toBe(true);
  });
  it('blocks slurs and ethnic hate', () => {
    for (const t of ['shanqilla fans', 'go back to africa', 'all oromos are']) expect(blocked(t)).toBe(true);
  });
  it('blocks doxxing', () => {
    for (const t of ['his number is +251 911 234 567', 'she lives at Bole road apartment 4', 'email him at fan@example.com']) expect(blocked(t)).toBe(true);
  });
  it('flags allegations for review rather than blocking', () => {
    const hits = runRules('It is a fact that the referee took bribes');
    expect(hits.some((h) => h.category === 'allegation' && h.severity === 'review')).toBe(true);
  });
});

describe('moderation false positives', () => {
  it('does not treat plain long numbers as phone numbers', () => {
    for (const t of ['Season 2025 2026 was wild', 'Ticket 1766340000000', 'Final score 3-1 after 120 minutes']) expect(blocked(t)).toBe(false);
  });
});
