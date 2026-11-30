import { PianoPitchDetector, defaultPitchOptions, type AudioAnalysis, type PitchOptions } from './pitch';

export interface MicrophoneState {
  phase: 'calibrating' | 'quiet' | 'listening' | 'uncertain' | 'clipping';
  threshold: number;
  noise: number;
}
interface PendingAttack { at: number; baseline: Map<number, number>; votes: Map<number, { count: number; strength: number; lastAt: number }> }

/** Evidence of pitch and evidence of a *new* physical strike are separate.
 * Changing an unstable pitch estimate on a ringing note never opens an attack. */
export class MicrophoneTracker {
  private calibrationStart: number | undefined;
  private calibration: number[] = [];
  private noise = .0001;
  private calibrated = false;
  private previousRms = 0;
  private envelope = 0;
  private quiet = true;
  private lastAttack = -Infinity;
  private previousAt = -Infinity;
  private strengths = new Map<number, number>();
  private pending: PendingAttack | undefined;
  state: MicrophoneState = { phase: 'calibrating', threshold: .0003, noise: .0001 };

  reset() {
    this.calibrationStart = undefined; this.calibration = []; this.noise = .0001;
    this.calibrated = false; this.previousRms = 0; this.envelope = 0; this.quiet = true;
    this.lastAttack = -Infinity; this.previousAt = -Infinity; this.strengths.clear(); this.pending = undefined;
    this.state = { phase: 'calibrating', threshold: .0003, noise: .0001 };
  }
  process(analysis: AudioAnalysis, at: number, sensitivityScale = 1, polyphonic = false): number[] {
    this.calibrationStart ??= at;
    const { rms, notes, flux } = analysis;
    if (!this.calibrated) {
      this.calibration.push(rms);
      if (at - this.calibrationStart < 650) return [];
      // Lower quartile tolerates a brief accidental sound during calibration.
      const sorted = [...this.calibration].sort((a,b) => a-b);
      this.noise = Math.max(.00002, sorted[Math.floor(sorted.length * .25)] || .00002);
      this.calibrated = true; this.quiet = rms < this.noise * 3;
      this.previousRms = rms; this.envelope = rms;
      this.strengths = new Map(notes.map(n => [n.midi,n.strength]));
      this.previousAt = at;
      this.state = { phase:'quiet', threshold:this.noise*3, noise:this.noise };
      return [];
    }
    const threshold = Math.max(.00015, this.noise * 3.2) * Math.max(.3, sensitivityScale);
    const gap = at - this.previousAt;
    this.previousAt = at;
    if (gap > 250) {
      this.pending = undefined; this.previousRms = rms; this.envelope = rms;
      this.strengths = new Map(notes.map(n => [n.midi,n.strength]));
      return []; // Never turn a suspended/stalled analysis frame into a strike.
    }
    const loud = rms > threshold;
    const wasQuiet = this.quiet;
    if (rms < threshold * .65) this.quiet = true;
    else if (loud) this.quiet = false;
    if (!loud && notes.length === 0) this.noise = this.noise * .995 + Math.min(rms, this.noise * 1.2) * .005;
    const rise = rms / Math.max(this.previousRms, threshold * .3);
    const envelopeRise = rms / Math.max(this.envelope, threshold * .3);
    const onset = loud && (wasQuiet || (flux > .14 && rise > 1.1) || (envelopeRise > 1.55 && flux > .045));
    if (onset && at - this.lastAttack >= 105 && !this.pending) {
      this.lastAttack = at;
      this.pending = { at, baseline: new Map(this.strengths), votes: new Map() };
    }
    this.envelope = Math.max(rms, this.envelope * .88);
    this.previousRms = rms;
    this.state = { phase: loud ? (notes.length ? 'listening' : 'uncertain') : 'quiet', threshold, noise: this.noise };
    // The long pitch window may still contain a tap that has already ended.
    // Do not confirm its stale spectrum when the recent audio is quiet again.
    if(!loud && this.quiet) this.pending = undefined;
    let output: number[] = [];
    if (this.pending) {
      const pending = this.pending;
      for (const note of notes) {
        const baseline = pending.baseline.get(note.midi) || 0;
        if (note.confidence < .8 || note.strength < baseline * 1.28) continue;
        const vote = pending.votes.get(note.midi) || {count:0,strength:0,lastAt:at};
        if (at - vote.lastAt > 96) vote.count = 0;
        vote.count++; vote.strength = Math.max(vote.strength, note.strength);
        vote.lastAt = at;
        pending.votes.set(note.midi, vote);
      }
      // Wait for the hammer transient to settle, then confirm individual pitches
      // across frames rather than demanding an identical entire set twice.
      if (at - pending.at >= (polyphonic ? 112 : 64)) {
        const confirmed = [...pending.votes].filter(([,v]) => v.count >= 2 && at - v.lastAt <= 64).sort((a,b) => b[1].strength - a[1].strength);
        output = (polyphonic ? confirmed : confirmed.slice(0, 1)).map(([midi]) => midi).sort((a,b) => a-b);
        if (output.length) this.pending = undefined;
      }
      if (this.pending && at - pending.at > 230) this.pending = undefined;
    }
    this.strengths = new Map(notes.map(n => [n.midi,n.strength]));
    return output;
  }
}

/** Exactly the same PCM -> notes pipeline is used by live input and recording tests. */
export class MicrophoneProcessor {
  private detector = new PianoPitchDetector();
  readonly tracker = new MicrophoneTracker();
  reset() { this.detector.reset(); this.tracker.reset(); }
  process(wave: Float32Array, sampleRate: number, at: number, sensitivityScale = 1, options: PitchOptions = defaultPitchOptions) {
    const analysis = this.detector.analyze(wave, sampleRate, options);
    const notes = this.tracker.process(analysis, at, sensitivityScale, options.polyphonic);
    if (wave.some(v => Math.abs(v) > .985)) this.tracker.state.phase = 'clipping';
    return { notes, analysis, state: this.tracker.state };
  }
}
