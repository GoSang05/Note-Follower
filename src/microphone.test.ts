import { describe, expect, it } from 'vitest';
import { MicrophoneTracker } from './microphone';
import type { AudioAnalysis } from './pitch';

const analysis = (pitches: number[], rms = .02, flux = 0, strength = .02): AudioAnalysis => ({
  notes: pitches.map(midi => ({ midi, frequency: 440 * 2 ** ((midi-69)/12), confidence:.99, strength })), rms, level:rms, flux,
});
function ready(noise = .00005) {
  const tracker = new MicrophoneTracker();
  for (let at = 0; at <= 672; at += 32) tracker.process(analysis([],noise),at);
  return tracker;
}
describe('independent pitch and attack evidence', () => {
  it('calibrates without advancing and adapts the threshold to a quiet microphone', () => {
    const tracker = ready(); expect(tracker.state.phase).toBe('quiet');
    expect(tracker.state.threshold).toBeLessThan(.001);
    tracker.process(analysis([60],.001,.6,.0003),800);
    tracker.process(analysis([60],.001,0,.0003),832);
    expect(tracker.process(analysis([60],.001,0,.0003),864)).toEqual([60]);
  });
  it('does not emit for a changing pitch estimate on one ringing note', () => {
    const tracker = ready(); const emitted: number[][] = [];
    for (let at = 800; at < 2400; at += 32) {
      const pitches = at < 1000 ? [60] : at < 1400 ? [60,72] : [72];
      const result = tracker.process(analysis(pitches,.02*Math.exp(-(at-800)/2000),at===800?.7:0),at);
      if(result.length) emitted.push(result);
    }
    expect(emitted).toEqual([[60]]);
  });
  it('waits for tonal evidence after an unpitched transient', () => {
    const tracker = ready(); tracker.process(analysis([],.05,.7),800);
    tracker.process(analysis([64],.03,.02),832);
    expect(tracker.process(analysis([64],.03,0),864)).toEqual([64]);
    const noise = ready();
    for(let at=800;at<1400;at+=32) expect(noise.process(analysis([],.03,at===800?.7:0),at)).toEqual([]);
  });
  it('does not require an identical whole chord on consecutive frames', () => {
    const tracker = ready(); tracker.process(analysis([60,64],.04,.8),800,1,true);
    tracker.process(analysis([64,67],.04,.02),832,1,true);
    tracker.process(analysis([60,67],.04,0),864,1,true);
    expect(tracker.process(analysis([60,64,67],.04,0),928,1,true)).toEqual([60,64,67]);
  });
  it('permits a fresh repeat but does not replay a sustained bass underneath it', () => {
    const tracker = ready();
    for (const at of [800,832,864,928]) tracker.process(analysis([48,64],.02,at===800?.8:0,.02),at,1,true);
    tracker.process(analysis([48,64],.02,0,.02),1000,1,true);
    const repeated = analysis([48,64],.05,.3,.02); repeated.notes[1].strength=.05;
    tracker.process(repeated,1032,1,true); tracker.process({...repeated,flux:0},1064,1,true);
    tracker.process({...repeated,flux:0},1096,1,true);
    expect(tracker.process({...repeated,flux:0},1160,1,true)).toEqual([64]);
  });
  it('does not treat a long browser pause as a new attack', () => {
    const tracker = ready(); expect(tracker.process(analysis([60],.1,1),1800)).toEqual([]);
    expect(tracker.process(analysis([60],.1,0),1832)).toEqual([]);
  });
});
