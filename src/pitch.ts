export interface PitchEstimate { midi: number; frequency: number; confidence: number; strength: number }
export interface AudioAnalysis {
  notes: PitchEstimate[];
  rms: number;
  level: number;
  flux: number;
}
export interface PitchOptions { polyphonic: boolean; minMidi: number; maxMidi: number }
export const defaultPitchOptions: PitchOptions = { polyphonic: false, minMidi: 21, maxMidi: 108 };

/** Reused radix-2 FFT buffers. No dependencies, network model or per-sample allocations. */
class FFT {
  readonly real: Float64Array;
  readonly imag: Float64Array;
  private reversed: Uint32Array;
  constructor(readonly size: number) {
    this.real = new Float64Array(size); this.imag = new Float64Array(size);
    this.reversed = new Uint32Array(size);
    const bits = Math.log2(size);
    for (let i = 0; i < size; i++) {
      let x = i, result = 0;
      for (let b = 0; b < bits; b++) { result = result * 2 + (x & 1); x >>>= 1; }
      this.reversed[i] = result;
    }
  }
  transform(inverse = false) {
    const { real: re, imag: im, size } = this;
    for (let i = 0; i < size; i++) { const j = this.reversed[i]; if (j > i) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
    for (let span = 2; span <= size; span *= 2) {
      const angle = (inverse ? 2 : -2) * Math.PI / span, stepRe = Math.cos(angle), stepIm = Math.sin(angle);
      for (let base = 0; base < size; base += span) {
        let wr = 1, wi = 0;
        for (let j = 0; j < span / 2; j++) {
          const a = base + j, b = a + span / 2;
          const tr = wr * re[b] - wi * im[b], ti = wr * im[b] + wi * re[b];
          re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
          const next = wr * stepRe - wi * stepIm; wi = wr * stepIm + wi * stepRe; wr = next;
        }
      }
    }
    if (inverse) for (let i = 0; i < size; i++) { re[i] /= size; im[i] /= size; }
  }
}

interface Peak { frequency: number; amplitude: number }
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
const cents = (a: number, b: number) => 1200 * Math.log2(a / b);

export class PianoPitchDetector {
  private fft: FFT;
  private window: Float64Array;
  private energy: Float64Array;
  private nsdf: Float64Array;
  private previousSpectrum: Float64Array;
  constructor(readonly frameSize = 8192) {
    this.fft = new FFT(frameSize * 2); // zero padding also gives linear autocorrelation
    this.window = Float64Array.from({ length: frameSize }, (_, i) => .42 - .5 * Math.cos(2 * Math.PI * i / (frameSize - 1)) + .08 * Math.cos(4 * Math.PI * i / (frameSize - 1)));
    this.energy = new Float64Array(frameSize + 1); this.nsdf = new Float64Array(frameSize);
    this.previousSpectrum = new Float64Array(frameSize);
  }
  reset() { this.previousSpectrum.fill(0); }
  analyze(wave: Float32Array, sampleRate: number, options: PitchOptions = defaultPitchOptions): AudioAnalysis {
    if (wave.length !== this.frameSize) throw new Error('Unexpected microphone frame size');
    let mean = 0, recentEnergy = 0;
    for (const value of wave) mean += value;
    mean /= wave.length;
    this.fft.real.fill(0); this.fft.imag.fill(0); this.energy[0] = 0;
    for (let i = 0; i < wave.length; i++) {
      const value = wave[i] - mean;
      this.energy[i + 1] = this.energy[i] + value * value;
      if (i >= wave.length - 1024) recentEnergy += value * value;
      this.fft.real[i] = value;
    }
    const rms = Math.sqrt(recentEnergy / 1024), level = Math.sqrt(this.energy[wave.length] / wave.length);
    // McLeod normalized square difference via FFT autocorrelation. Unlike selecting
    // the loudest FFT bin this measures a period, including a weak fundamental.
    this.fft.transform();
    for (let i = 0; i < this.fft.size; i++) { this.fft.real[i] = this.fft.real[i] ** 2 + this.fft.imag[i] ** 2; this.fft.imag[i] = 0; }
    this.fft.transform(true);
    const minLag = Math.max(2, Math.floor(sampleRate / hz(options.maxMidi + .45)));
    const maxLag = Math.min(wave.length / 2, Math.ceil(sampleRate / hz(options.minMidi - .45)));
    let maxCorrelation = 0;
    for (let lag = minLag - 1; lag <= maxLag + 1; lag++) {
      const divisor = this.energy[wave.length - lag] + this.energy[wave.length] - this.energy[lag];
      this.nsdf[lag] = divisor > 1e-15 ? 2 * this.fft.real[lag] / divisor : 0;
      if (lag >= minLag && lag <= maxLag) maxCorrelation = Math.max(maxCorrelation, this.nsdf[lag]);
    }
    let mono: PitchEstimate | undefined;
    for (let lag = minLag + 1; lag < maxLag; lag++) {
      if (this.nsdf[lag] < .84 || this.nsdf[lag] < maxCorrelation * .97 || this.nsdf[lag] <= this.nsdf[lag - 1] || this.nsdf[lag] < this.nsdf[lag + 1]) continue;
      const a = this.nsdf[lag-1], b = this.nsdf[lag], c = this.nsdf[lag+1];
      const shift = (a - c) / (2 * (a - 2 * b + c)) || 0;
      const frequency = sampleRate / (lag + Math.max(-.5, Math.min(.5, shift)));
      const midi = Math.round(69 + 12 * Math.log2(frequency / 440));
      if (midi < options.minMidi || midi > options.maxMidi || Math.abs(cents(frequency, hz(midi))) > 45) continue;
      mono = { midi, frequency, confidence: b, strength: level }; break;
    }
    this.fft.real.fill(0); this.fft.imag.fill(0);
    for (let i = 0; i < wave.length; i++) this.fft.real[i] = (wave[i] - mean) * this.window[i];
    this.fft.transform();
    const amplitudes = new Float64Array(this.frameSize);
    let total = 0, positive = 0, largest = 0, powerSum = 0, logSum = 0, bins = 0;
    for (let i = 1; i < amplitudes.length; i++) {
      const amplitude = Math.hypot(this.fft.real[i], this.fft.imag[i]) / wave.length;
      amplitudes[i] = amplitude;
      if (i * sampleRate / this.fft.size >= 90) {
        const compressed = Math.sqrt(amplitude);
        total += compressed;
      }
      largest = Math.max(largest, amplitude);
      const frequency = i * sampleRate / this.fft.size;
      if (frequency >= 100 && frequency <= 5000) { const power = amplitude * amplitude + 1e-20; powerSum += power; logSum += Math.log(power); bins++; }
    }
    for (let i = Math.ceil(90 * this.fft.size / sampleRate); i < amplitudes.length; i++) {
      const normalized = total ? Math.sqrt(amplitudes[i]) / total : 0;
      positive += Math.max(0, normalized - this.previousSpectrum[i]);
      this.previousSpectrum[i] = normalized;
    }
    // Shape novelty, independent of a uniform microphone gain change.
    const flux = positive;
    const peaks: Peak[] = [];
    for (let i = 2; i < amplitudes.length - 1; i++) {
      if (amplitudes[i] < largest * .012 || amplitudes[i] <= amplitudes[i-1] || amplitudes[i] < amplitudes[i+1]) continue;
      const a = Math.log(amplitudes[i-1] + 1e-15), b = Math.log(amplitudes[i] + 1e-15), c = Math.log(amplitudes[i+1] + 1e-15);
      const shift = Math.max(-.5, Math.min(.5, (a - c) / (2 * (a - 2*b + c)) || 0));
      const frequency = (i + shift) * sampleRate / this.fft.size;
      if (frequency > 25 && frequency < 12000) peaks.push({ frequency, amplitude: Math.exp(b - .25 * (a - c) * shift) });
    }
    const flatness = bins && powerSum ? Math.exp(logSum / bins) / (powerSum / bins) : 1;
    if (flatness > .18) return { notes: [], rms, level, flux };
    let poly = this.polyphonic(peaks, options, largest);
    let notes = poly;
    if (mono && mono.frequency < 100 && mono.confidence > .92 && poly.length && mono.midi < poly[0].midi &&
      poly.every(p => Math.abs(p.frequency / mono!.frequency - Math.round(p.frequency / mono!.frequency)) < .04)) {
      notes = poly = [{ ...mono, strength: poly[0].strength }];
    }
    if (!options.polyphonic) {
      // An independent harmonic family is useful during legato overlap, when no
      // single waveform period explains the old and new notes together.
      const supported = mono && (poly.some(p => p.midi === mono!.midi) || (mono.confidence > .96 && poly.every(p => Math.abs(p.frequency / mono!.frequency - Math.round(p.frequency / mono!.frequency)) < .04)));
      notes = mono && supported ? [{ ...mono, strength: poly.find(p => p.midi === mono!.midi)?.strength || level * .1 }, ...poly.filter(p => p.midi !== mono!.midi)] : poly.slice(0, 2);
    }
    return { notes, rms, level, flux };
  }

  private polyphonic(peaks: Peak[], options: PitchOptions, largest: number): PitchEstimate[] {
    if (!peaks.length || largest < 1e-8) return [];
    const nearest = (frequency: number) => peaks.findIndex(p => Math.abs(cents(p.frequency, frequency)) < 38);
    const models: { midi: number; frequency: number; indices: number[]; harmonics: number[] }[] = [];
    for (let midi = options.minMidi; midi <= options.maxMidi; midi++) {
      const fundamental = nearest(hz(midi));
      const frequency = fundamental >= 0 ? peaks[fundamental].frequency : hz(midi);
      const indices: number[] = [], harmonics: number[] = [];
      for (let h = 1; h <= 8; h++) {
        const index = nearest(frequency * h);
        if (index >= 0) { indices.push(index); harmonics.push(h); }
      }
      if (fundamental < 0 && !(harmonics.includes(2) && harmonics.includes(3) && harmonics.length >= 4)) continue;
      if (fundamental >= 0 && peaks[fundamental].amplitude < largest * .025) continue;
      // Reject isolated narrow-band hum and transient/noise peaks; at least two
      // resolved partials must agree on one fundamental frequency.
      if (indices.length < 2) continue;
      models.push({ midi, frequency, indices, harmonics });
    }
    const residual = peaks.map(p => p.amplitude);
    const selected: PitchEstimate[] = [];
    let firstScore = 0;
    for (let pass = 0; pass < 6; pass++) {
      let winner: typeof models[number] | undefined, bestScore = 0, bestAmplitude = 0, bestProfile: number[] = [];
      for (const model of models) {
        if (selected.some(p => p.midi === model.midi)) continue;
        const direct = model.indices[model.harmonics.indexOf(1)];
        if (direct !== undefined && residual[direct] < largest * .02) continue;
        for (const fundamentalWeight of [1, .35]) {
          const profile = model.harmonics.map(h => h === 1 ? fundamentalWeight : 1 / h ** .9);
          let dot = 0, norm = 0;
          for (let j = 0; j < profile.length; j++) { dot += residual[model.indices[j]] * profile[j]; norm += profile[j] ** 2; }
          const amplitude = dot / norm;
          // Missing partials also cost energy; prevents sparse random peaks from
          // appearing more convincing than a coherent piano harmonic series.
          const coverage = Math.min(1, model.indices.length / 4);
          const score = dot * amplitude * coverage;
          if (score > bestScore) { bestScore = score; winner = model; bestAmplitude = amplitude; bestProfile = profile; }
        }
      }
      if (!winner || (pass > 0 && bestScore < firstScore * .12)) break;
      if (!pass) firstScore = bestScore;
      selected.push({ midi: winner.midi, frequency: winner.frequency, confidence: Math.min(.99, .65 + winner.indices.length * .05), strength: Math.sqrt(bestScore) });
      for (let j = 0; j < winner.indices.length; j++) residual[winner.indices[j]] = Math.max(0, residual[winner.indices[j]] - bestAmplitude * bestProfile[j]);
    }
    // Upper partials are not evidence of a separately struck octave. Require a
    // substantial independent residual before reporting harmonically related keys.
    return selected.filter(note => !selected.some(lower => lower.midi < note.midi &&
      Math.abs(12 * Math.log2(note.frequency / lower.frequency) - Math.round(12 * Math.log2(note.frequency / lower.frequency))) < .4 &&
      Math.abs(note.frequency / lower.frequency - Math.round(note.frequency / lower.frequency)) < .035 &&
      note.strength < lower.strength * .65));
  }
}
