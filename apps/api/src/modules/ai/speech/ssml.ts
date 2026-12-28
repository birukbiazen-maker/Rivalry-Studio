import { type Delivery, escapeXml, speechParts } from '@sceneai/shared';

const pct = (n: number) => `${n < 0 ? '' : '+'}${n}%`;

/**
 * A commentator's line as speech markup: its pauses, the words it leans on, and the pace
 * and pitch of its style. For voices that take pace and pauses only (a cloned one), leave
 * `stress` off.
 */
export function lineSsml(line: string, d: Delivery, stress = true): string {
  const inner = speechParts(line)
    .map((p) => ('pauseMs' in p ? `<break time="${p.pauseMs}ms"/>` : p.strong && stress ? `<prosody pitch="+12%" rate="-10%" volume="+25%">${escapeXml(p.text)}</prosody>` : escapeXml(p.text)))
    .join(' ');
  return `<prosody rate="${pct(d.rate)}"${stress ? ` pitch="${pct(d.pitch)}"` : ''}>${inner}</prosody>`;
}
