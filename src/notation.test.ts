// @vitest-environment jsdom
import { beforeAll, describe, expect, it } from 'vitest';
import { Notation } from './notation';
import { parseScore } from './score';
import { demoXml } from './demo';

// jsdom has no layout or canvas rasterization. Stub those facilities; OSMD still
// parses the real XML and creates its real SVG score and musical cursor.
// This verifies event alignment, not visual layout or physical audio devices.
beforeAll(() => {
  HTMLCanvasElement.prototype.getContext = (function(this: HTMLCanvasElement) {
    return new Proxy({
      canvas: this, font: '10px Arial',
      measureText: (text: string) => ({ width: String(text).length * 6, actualBoundingBoxLeft: 0, actualBoundingBoxRight: String(text).length * 6, actualBoundingBoxAscent: 10, actualBoundingBoxDescent: 3 }),
      getImageData: (_x: number, _y: number, width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4), width, height }),
      createLinearGradient: () => ({ addColorStop: () => {} }),
    }, { get: (target, key) => key in target ? target[key as keyof typeof target] : () => {} });
  }) as unknown as typeof HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.toDataURL = () => 'data:image/png;base64,';
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get: () => 900 });
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 900 });
  Object.defineProperty(SVGElement.prototype, 'getBBox', { configurable: true, value: () => ({x:0,y:0,width:30,height:14}) });
  window.matchMedia = (() => ({ matches: true })) as unknown as typeof window.matchMedia;
});

describe('score rendering integration', () => {
  it('engraves MusicXML, maps every event to a cursor step, and colors played notes', async () => {
    document.body.innerHTML = '<div class="sheet-scroll"><div id="notation"></div></div>';
    const container = document.getElementById('notation')!;
    const notation = new Notation(container);
    const score = parseScore(demoXml(), 'right');
    await notation.load(score);
    expect(container.querySelectorAll('svg').length).toBeGreaterThan(0);
    const internals = notation as unknown as { steps: number[]; cursorStep: number };
    expect(internals.steps.filter(x => x !== undefined)).toHaveLength(score.events.length);
    notation.update(1, new Map([[0, 'correct']]), false);
    expect(container.querySelectorAll('.note-correct').length).toBeGreaterThan(0);
    expect(internals.cursorStep).toBe(internals.steps[1]);
    notation.update(15, new Map([[0, 'correct'], [14,'error']]), false);
    expect(internals.cursorStep).toBe(internals.steps[15]);
    notation.render(score.events, 1.2);
    notation.update(2, new Map(), false);
    expect(internals.cursorStep).toBe(internals.steps[2]);
  });
});
