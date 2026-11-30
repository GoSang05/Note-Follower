import { OpenSheetMusicDisplay } from 'opensheetmusicdisplay';
import type { Score, ScoreEvent } from './score';

export class Notation {
  private display: OpenSheetMusicDisplay;
  private steps: number[] = [];
  private cursorStep = 0;
  private notes = new Map<number, SVGElement[]>();
  constructor(private container: HTMLElement) {
    this.display = new OpenSheetMusicDisplay(container, {
      autoResize: false, backend: 'svg', drawTitle: false, drawSubtitle: false,
      drawComposer: false, drawPartNames: false, drawMeasureNumbers: true,
      followCursor: false, disableCursor: false,
      cursorsOptions: [{ type: 0, color: '#2d8a73', alpha: .22, follow: false }],
    });
  }
  async load(score: Score) { await this.display.load(score.xml); this.render(score.events); }
  render(events: ScoreEvent[], zoom = 1) {
    this.display.Zoom = zoom;
    this.display.render();
    const cursor = this.display.cursor;
    cursor.reset();
    this.steps = []; this.notes.clear();
    let step = 0;
    // Use OSMD's own musical timestamps so rests, voices and tied continuations
    // cannot shift the app's event index away from the engraved score.
    while (!cursor.Iterator.EndReached && step < 100000) {
      const time = cursor.Iterator.CurrentSourceTimestamp.RealValue * 4;
      const index = events.findIndex(e => Math.abs(e.time - time) < 0.0001);
      if (index >= 0 && this.steps[index] === undefined) {
        this.steps[index] = step;
        const elements = cursor.GNotesUnderCursor().flatMap(note => {
          const pitch = note.sourceNote.Pitch;
          if (!pitch || !events[index].pitches.includes(Math.round(69 + 12 * Math.log2(pitch.Frequency / 440)))) return [];
          const el = (note as typeof note & { getSVGGElement(): SVGGElement }).getSVGGElement();
          return el ? [el as unknown as SVGElement] : [];
        });
        this.notes.set(index, elements);
      }
      cursor.next(); step++;
    }
    cursor.reset(); this.cursorStep = 0; cursor.show();
  }
  update(position: number, marks: Map<number, string>, scroll = true) {
    const target = this.steps[position];
    const cursor = this.display.cursor;
    if (target !== undefined) {
      if (target < this.cursorStep) { cursor.reset(); this.cursorStep = 0; }
      while (this.cursorStep < target && !cursor.Iterator.EndReached) { cursor.next(); this.cursorStep++; }
      cursor.show();
      if (scroll) {
        const element = cursor.cursorElement;
        const sheet = this.container.closest('.sheet-scroll') as HTMLElement;
        if (sheet && element) {
          const bounds = element.getBoundingClientRect(), viewport = sheet.getBoundingClientRect();
          if (bounds.bottom > viewport.bottom - 60 || bounds.top < viewport.top + 30) sheet.scrollTo({ top: sheet.scrollTop + bounds.top - viewport.top - 90, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
        }
      }
    } else if (position >= this.steps.length) cursor.hide();
    for (const [index, elements] of this.notes) {
      const mark = marks.get(index);
      for (const el of elements) {
        el.classList.remove('note-correct', 'note-error', 'note-skipped');
        if (mark) el.classList.add(`note-${mark}`);
      }
    }
  }
}
