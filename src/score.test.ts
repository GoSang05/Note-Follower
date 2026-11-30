// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { parseScore, readScoreFile, noteName } from './score';
import { demoXml } from './demo';
const wrap = (body: string) => `<score-partwise><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1">${body}</part></score-partwise>`;
const note = (step: string, extra = '', duration = 1) => `<note>${extra}<pitch><step>${step}</step><octave>4</octave></pitch><duration>${duration}</duration></note>`;
describe('MusicXML timeline', () => {
  it('parses the bundled grand staff arrangement and selects either hand', () => {
    const right = parseScore(demoXml(), 'right'), left = parseScore(demoXml(), 'left'), both = parseScore(demoXml());
    expect(right.events[0].pitches).toEqual([64]); expect(left.events[0].pitches).toEqual([48]);
    expect(both.events[0].pitches).toEqual([48,64]); expect(right.measures).toBe(16);
    expect(right.events[4].time).toBe(4); expect(right.events.length).toBeGreaterThan(50);
  });
  it('merges chords and voices, and handles divisions, rests, backup, forward and ties', () => {
    const xml = wrap(`<measure number="1"><attributes><divisions>2</divisions></attributes>${note('C','',2)}${note('E','<chord/>',2)}<note><rest/><duration>2</duration></note><backup><duration>4</duration></backup>${note('G','',4)}</measure><measure number="2"><forward><duration>2</duration></forward>${note('G','<tie type="stop"/>',2)}${note('D','',2)}</measure>`);
    const events = parseScore(xml).events;
    expect(events.map(e => [e.time,e.pitches])).toEqual([[0,[60,64,67]],[4,[62]]]);
  });
  it('aligns multiple parts by their shared measure duration', () => {
    const xml = `<score-partwise><part id="P1"><measure number="0">${note('E')}</measure><measure number="1">${note('F')}</measure></part><part id="P2"><measure number="0">${note('C','',2)}</measure><measure number="1">${note('D')}</measure></part></score-partwise>`;
    expect(parseScore(xml).events.map(e => [e.time,e.pitches])).toEqual([[0,[60,64]],[2,[62,65]]]);
  });
  it('reports repeats without silently pretending to unfold them', () => {
    expect(parseScore(wrap(`<measure>${note('C')}<barline><repeat direction="backward"/></barline></measure>`)).notices.length).toBe(1);
  });
  it('rejects malformed, unsupported, empty and external entity scores', () => {
    for (const xml of ['<x>', '<score-timewise/>', '<score-partwise/>', '<!DOCTYPE x [<!ENTITY a SYSTEM "file:///secret">]><x/>']) expect(() => parseScore(xml)).toThrow();
    expect(() => parseScore(demoXml().replaceAll('<staff>2</staff>', '<staff>1</staff>'), 'left')).toThrow();
  });
  it('opens compressed MXL using the container manifest', async () => {
    const zipped = zipSync({ 'META-INF/container.xml': strToU8('<container><rootfiles><rootfile full-path="score.musicxml"/></rootfiles></container>'), 'score.musicxml': strToU8(demoXml()) });
    const file = { name: 'score.mxl', size: zipped.length, arrayBuffer: async () => zipped.buffer } as File;
    expect(parseScore(await readScoreFile(file)).title).toBe('Ode to Joy');
  });
  it('uses scientific pitch names', () => { expect(noteName(21)).toBe('A0'); expect(noteName(60)).toBe('C4'); expect(noteName(108)).toBe('C8'); });
});
