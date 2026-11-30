import { strFromU8, unzipSync } from 'fflate';

export type Hand = 'both' | 'right' | 'left';
export interface ScoreEvent { time: number; measure: string; measureIndex: number; pitches: number[] }
export interface Score { xml: string; title: string; composer: string; events: ScoreEvent[]; measures: number; notices: string[] }
const child = (node: Element, name: string) => Array.from(node.children).find(el => el.tagName === name);
const children = (node: Element, name: string) => Array.from(node.children).filter(el => el.tagName === name);
const value = (node: Element, name: string, fallback = '') => child(node, name)?.textContent?.trim() || fallback;
const number = (node: Element, name: string, fallback = 0) => Number(value(node, name, String(fallback)));

export function xmlDocument(xml: string): Document {
  if (xml.length > 20_000_000) throw new Error('악보가 너무 큽니다. 20 MB 이하의 악보를 선택해 주세요.');
  if (/<!ENTITY/i.test(xml)) throw new Error('외부 엔티티를 포함한 XML은 열 수 없습니다.');
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('MusicXML 형식을 읽을 수 없습니다. 파일을 확인해 주세요.');
  return doc;
}

export async function readScoreFile(file: File): Promise<string> {
  if (file.size > 20_000_000) throw new Error('20 MB 이하의 악보를 선택해 주세요.');
  if (/\.mxl$/i.test(file.name)) {
    let total = 0;
    const files = unzipSync(new Uint8Array(await file.arrayBuffer()), { filter: entry => {
      total += entry.originalSize;
      if (total > 20_000_000) throw new Error('압축을 푼 악보가 너무 큽니다.');
      return true;
    } });
    const container = files['META-INF/container.xml'];
    if (!container) throw new Error('MXL 파일에 악보 정보가 없습니다.');
    const manifest = xmlDocument(strFromU8(container));
    const path = manifest.querySelector('rootfile')?.getAttribute('full-path');
    if (!path || !files[path]) throw new Error('MXL 파일에서 MusicXML 악보를 찾지 못했습니다.');
    return strFromU8(files[path]);
  }
  return file.text();
}

export function parseScore(xml: string, hand: Hand = 'both'): Score {
  const doc = xmlDocument(xml);
  if (doc.documentElement.tagName !== 'score-partwise') throw new Error('score-partwise MusicXML이 필요합니다. 악보 편집기에서 MusicXML로 다시 내보내 주세요.');
  const parts = children(doc.documentElement, 'part');
  if (!parts.length) throw new Error('악보에 파트가 없습니다.');
  const events = new Map<number, ScoreEvent>();
  const measureStarts: number[] = [];
  let measures = 0;
  // Absolute positions are measured in quarter notes, independently of tempo.
  // Measure spans are shared by parts, including underfull pickup measures.
  const spans: number[] = [];
  for (const part of parts) {
    let divisions = 1;
    children(part, 'measure').forEach((measure, mi) => {
      let cursor = 0, lastOnset = 0, end = 0;
      for (const el of Array.from(measure.children)) {
        if (el.tagName === 'attributes') divisions = number(el, 'divisions', divisions);
        if (divisions <= 0) throw new Error('악보의 divisions 값이 올바르지 않습니다.');
        const duration = number(el, 'duration') / divisions;
        if (el.tagName === 'backup') cursor -= duration;
        if (el.tagName === 'forward') cursor += duration;
        if (el.tagName === 'note' && !child(el, 'grace')) {
          const onset = child(el, 'chord') ? lastOnset : cursor;
          end = Math.max(end, onset + duration);
          if (!child(el, 'chord')) { lastOnset = onset; cursor += duration; }
        }
        end = Math.max(end, cursor);
      }
      spans[mi] = Math.max(spans[mi] || 0, end);
    });
  }
  spans.forEach((span, i) => { measureStarts[i] = (measureStarts[i - 1] || 0) + (i ? spans[i - 1] : 0); if (span === 0) spans[i] = 4; });
  for (const [pi, part] of parts.entries()) {
    let divisions = 1;
    children(part, 'measure').forEach((measure, mi) => {
      measures = Math.max(measures, mi + 1);
      let cursor = 0, lastOnset = 0;
      for (const el of Array.from(measure.children)) {
        if (el.tagName === 'attributes') divisions = number(el, 'divisions', divisions);
        const duration = number(el, 'duration') / divisions;
        if (el.tagName === 'backup') cursor -= duration;
        if (el.tagName === 'forward') cursor += duration;
        if (el.tagName !== 'note' || child(el, 'grace')) continue;
        const onset = child(el, 'chord') ? lastOnset : cursor;
        if (!child(el, 'chord')) { lastOnset = onset; cursor += duration; }
        const pitch = child(el, 'pitch');
        const tied = children(el, 'tie').some(t => t.getAttribute('type') === 'stop');
        const staff = number(el, 'staff', 1);
        const selected = hand === 'both' || (hand === 'right' ? (parts.length > 1 ? pi === 0 : staff === 1) : (parts.length > 1 ? pi === 1 : staff === 2));
        if (!pitch || tied || !selected || el.getAttribute('print-object') === 'no') continue;
        const step = value(pitch, 'step');
        const offsets: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
        const midi = (number(pitch, 'octave') + 1) * 12 + offsets[step] + number(pitch, 'alter');
        if (!Number.isInteger(midi) || midi < 21 || midi > 108) throw new Error('피아노 범위(A0–C8)의 정수 반음 악보를 사용해 주세요.');
        const time = Math.round((measureStarts[mi] + onset) * 1e6) / 1e6;
        const event = events.get(time) || { time, measure: measure.getAttribute('number') || String(mi + 1), measureIndex: mi, pitches: [] };
        if (!event.pitches.includes(midi)) event.pitches.push(midi);
        events.set(time, event);
      }
    });
  }
  const sequence = [...events.values()].sort((a, b) => a.time - b.time);
  sequence.forEach(e => e.pitches.sort((a, b) => a - b));
  if (!sequence.length) throw new Error('선택한 손에 연주할 음이 없습니다. 양손 또는 다른 손을 선택해 주세요.');
  const notices: string[] = [];
  if (doc.querySelector('repeat, ending, segno, coda, sound[dacapo], sound[dalsegno]')) notices.push('반복·다카포는 펼치지 않고 적힌 순서대로 연습합니다.');
  return {
    xml,
    title: doc.querySelector('work-title')?.textContent?.trim() || doc.querySelector('movement-title')?.textContent?.trim() || '나의 악보',
    composer: doc.querySelector('creator[type="composer"]')?.textContent?.trim() || 'MusicXML',
    events: sequence, measures, notices,
  };
}

export function noteName(midi: number): string {
  return `${['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'][midi % 12]}${Math.floor(midi / 12) - 1}`;
}
