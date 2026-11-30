import { describe,it,expect } from 'vitest';
import { spectralPitches, OnsetGate } from './audio';
function spectrum(pitches: number[]) {
  const data = new Float32Array(4096).fill(-100);
  for (const pitch of pitches) {
    const hz = 440 * 2 ** ((pitch - 69) / 12);
    for (let harmonic = 1; harmonic <= 6; harmonic++) {
      const bin = Math.round(hz * harmonic * 8192 / 48000);
      if (bin < data.length) data[bin] = Math.max(data[bin], -20 - 20 * Math.log10(harmonic));
    }
  }
  return data;
}
describe('experimental spectrum analysis', () => {
  it('ignores silence and low level noise', () => expect(spectralPitches(new Float32Array(4096).fill(-90),48000,8192)).toEqual([]));
  it('finds a clean A4 fundamental without treating harmonics as new notes', () => expect(spectralPitches(spectrum([69]),48000,8192)).toEqual([69]));
  it('finds the notes of a synthetic C-major chord', () => expect(spectralPitches(spectrum([60,64,67]),48000,8192)).toEqual([60,64,67]));
});
describe('microphone attack gating', () => {
  it('emits a held note only once', () => {
    const gate = new OnsetGate(), output: number[][] = [];
    for (let at = 0; at < 2000; at += 32) { const notes = gate.process([64], .05, at, .004); if (notes.length) output.push(notes); }
    expect(output).toEqual([[64]]);
  });
  it('ignores fading notes and emits only new pitches over sustained bass', () => {
    const gate = new OnsetGate(); gate.process([48,64],.1,0,.004);
    expect(gate.process([48,64],.1,32,.004)).toEqual([48,64]);
    gate.process([48],.06,220,.004); expect(gate.process([48],.06,252,.004)).toEqual([]);
    gate.process([48,65],.08,420,.004); expect(gate.process([48,65],.08,452,.004)).toEqual([65]);
  });
  it('recognizes a repeated pitch after silence or a fresh attack', () => {
    const gate = new OnsetGate(); gate.process([64],.05,0,.004); gate.process([64],.05,32,.004);
    expect(gate.process([64],.1,250,.004)).toEqual([64]);
    gate.process([],.001,400,.004); gate.process([],.001,500,.004);
    gate.process([64],.05,650,.004); expect(gate.process([64],.05,682,.004)).toEqual([64]);
  });
});
