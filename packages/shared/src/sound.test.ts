import { describe, expect, it } from 'vitest';
import { PITCH_MOMENTS } from './constants';
import { MOMENT_BEAT_MS, MOMENT_SCENES } from './moment-scripts';
import { mixSoundTrack, simSoundCues, SOUND_KINDS, SOUND_RATE, synthSound, wavBytes } from './sound';

const cues = (m: keyof typeof MOMENT_SCENES, b: 0 | 1 | 2) => simSoundCues(MOMENT_SCENES[m][b], MOMENT_BEAT_MS[b] / 1000);
const at = (list: ReturnType<typeof cues>, kind: string) => list.filter((c) => c.kind === kind).map((c) => +c.t.toFixed(2));

describe('sound cues follow the action', () => {
  it('kicks, headers and the net land on the frames they belong to', () => {
    expect(at(cues('corner_header', 1), 'kick')).toEqual([0.2]); // the corner is struck
    expect(at(cues('corner_header', 1), 'thud')).toEqual([1.15]); // the header
    expect(at(cues('corner_header', 1), 'net')).toEqual([1.55]);
    expect(at(cues('screamer', 1), 'kick')).toEqual([0.45]);
    expect(at(cues('screamer', 1), 'net')).toEqual([1.05]);
    expect(at(cues('keeper_save', 1), 'thud')).toEqual([0.45]); // the glove
    expect(at(cues('penalty_miss', 1), 'net')).toEqual([]); // over the bar: no net
  });

  it('stays silent where the ball only passes through the air', () => {
    // The tackle's loose ball arcs through a waypoint at 1.0 s with no one near it.
    expect(cues('tackle', 1).some((c) => (c.kind === 'thud' || c.kind === 'kick') && Math.abs(c.t - 1) < 0.01)).toBe(false);
  });

  it('whistles for the red card and VAR, boings for a “?”, and the crowd answers', () => {
    expect(at(cues('red_card', 1), 'whistle')).toEqual([1]);
    expect(at(cues('var_offside', 1), 'whistle')).toEqual([1.7]);
    expect(at(cues('own_goal', 1), 'boing')).toEqual([1.4]);
    expect(at(cues('screamer', 1), 'roar')).toEqual([1.05]);
    expect(at(cues('screamer', 1), 'groan')).toEqual([1.05]);
  });

  it('dribbling taps while the ball stays at a player’s feet', () => {
    const taps = cues('screamer', 0).filter((c) => c.kind === 'trap');
    expect(taps.length).toBeGreaterThanOrEqual(6);
    expect(taps.every((c) => c.gain < 0.5)).toBe(true);
  });

  it.each(PITCH_MOMENTS)('%s: every beat has its murmur and every cue falls inside the scene', (m) => {
    for (const b of [0, 1, 2] as const) {
      const list = cues(m, b);
      const length = MOMENT_BEAT_MS[b] / 1000;
      expect(list.find((c) => c.kind === 'murmur')).toMatchObject({ t: 0, dur: length });
      expect(list.every((c) => c.t >= 0 && c.t < length && c.gain > 0 && c.gain <= 1)).toBe(true);
      expect(list.map((c) => c.t)).toEqual([...list.map((c) => c.t)].sort((x, y) => x - y));
    }
  });
});

describe('synthesised sounds', () => {
  const peakFrequency = (s: Float32Array, from: number, to: number, step: number) => {
    let best = [0, 0];
    for (let f = from; f <= to; f += step) {
      let re = 0, im = 0;
      for (let i = 0; i < s.length; i++) {
        const a = (2 * Math.PI * f * i) / SOUND_RATE;
        re += s[i]! * Math.cos(a);
        im += s[i]! * Math.sin(a);
      }
      if (re * re + im * im > best[1]!) best = [f, re * re + im * im];
    }
    return best[0];
  };

  it.each(SOUND_KINDS)('%s is audible, in range, and the same every time', (kind) => {
    const a = synthSound(kind, SOUND_RATE, 1.5);
    const rms = Math.sqrt(a.reduce((sum, v) => sum + v * v, 0) / a.length);
    expect(rms).toBeGreaterThan(0.05);
    expect(a.every((v) => Number.isFinite(v) && v >= -1 && v <= 1)).toBe(true);
    expect(synthSound(kind, SOUND_RATE, 1.5)).toEqual(a);
  });

  it('a referee’s whistle is high; a kick is low', () => {
    expect(peakFrequency(synthSound('whistle'), 1000, 6000, 50)).toBe(2900);
    expect(peakFrequency(synthSound('kick'), 20, 1000, 10)).toBeLessThan(200);
  });
});

describe('the sound-effects track', () => {
  it('places each sound at its moment and never clips', () => {
    const track = mixSoundTrack([{ t: 1, kind: 'kick', gain: 1 }, { t: 1, kind: 'net', gain: 1 }, { t: 1, kind: 'roar', gain: 1 }], 3);
    expect(track.length).toBe(3 * SOUND_RATE);
    const energy = (from: number, to: number) => track.slice(from * SOUND_RATE, to * SOUND_RATE).reduce((s, v) => s + v * v, 0);
    expect(energy(0, 0.95)).toBe(0); // silence before the kick
    expect(energy(1, 1.1)).toBeGreaterThan(100);
    expect(track.every((v) => v > -1 && v < 1)).toBe(true);
  });

  it('writes a playable WAV (16-bit mono)', () => {
    const wav = wavBytes(new Float32Array([0, 0.5, -0.5, 1]));
    const v = new DataView(wav.buffer);
    expect(String.fromCharCode(...wav.slice(0, 4))).toBe('RIFF');
    expect(String.fromCharCode(...wav.slice(8, 12))).toBe('WAVE');
    expect([v.getUint16(22, true), v.getUint32(24, true), v.getUint16(34, true), v.getUint32(40, true)]).toEqual([1, SOUND_RATE, 16, 8]);
    expect([v.getInt16(46, true), v.getInt16(50, true)]).toEqual([16384, 32767]);
  });
});
