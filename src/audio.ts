export type NoteCallback = (notes: number[]) => void;
export interface InputConnection { stop(): void }

/** Turns sustained spectral detections into new attacks. A decaying chord must
 * not consume more score events merely because one of its notes fades away. */
export class OnsetGate {
  private previousRms = 0;
  private stableKey = '';
  private stableCount = 0;
  private sounding: number[] = [];
  private attackAt = -Infinity;
  private emittedAt = -Infinity;
  private silentSince: number | undefined;
  process(notes: number[], rms: number, at: number, threshold: number): number[] {
    if (rms < threshold) {
      this.silentSince ??= at;
      if (at - this.silentSince > 85) { this.sounding = []; this.stableKey = ''; this.stableCount = 0; }
      this.previousRms = rms; return [];
    }
    this.silentSince = undefined;
    const key = notes.join(',');
    this.stableCount = key === this.stableKey ? this.stableCount + 1 : 1;
    this.stableKey = key;
    if (rms > this.previousRms * 1.45 && at - this.emittedAt > 160) this.attackAt = at;
    this.previousRms = rms;
    if (!notes.length || this.stableCount < 2 || at - this.emittedAt <= 115) return [];
    const added = notes.filter(p => !this.sounding.includes(p));
    this.sounding = notes;
    if (!added.length && at - this.attackAt >= 100) return [];
    this.emittedAt = at; this.attackAt = -Infinity;
    return added.length ? added : notes;
  }
}

/** Harmonic matching pursuit on a linear magnitude spectrum. Experimental for
 * acoustic polyphony; MIDI remains the exact input for dense piano chords. */
export function spectralPitches(db: Float32Array, sampleRate: number, fftSize: number, floor = -62): number[] {
  const residual = Float32Array.from(db, v => Number.isFinite(v) && v > floor ? Math.pow(10, v / 20) : 0);
  const binHz = sampleRate / fftSize;
  const magnitude = (hz: number) => {
    const bin = Math.round(hz / binHz);
    return Math.max(residual[bin-1] || 0, residual[bin] || 0, residual[bin+1] || 0);
  };
  const found: number[] = [];
  let first = 0;
  for (let pass = 0; pass < 6; pass++) {
    let best = -1, bestScore = 0, amplitude = 0;
    for (let midi = 21; midi <= 108; midi++) {
      if (found.includes(midi)) continue;
      const hz = 440 * 2 ** ((midi - 69) / 12);
      const fundamental = magnitude(hz);
      if (fundamental < 10 ** (floor / 20)) continue;
      let score = fundamental;
      for (let h = 2; h <= 5; h++) score += Math.min(fundamental * 2, magnitude(hz * h)) / h;
      // Penalize peaks sitting between two semitones (especially in low bass).
      if (score > bestScore) { bestScore = score; best = midi; amplitude = fundamental; }
    }
    if (best < 0 || (pass && bestScore < first * .26)) break;
    if (!pass) first = bestScore;
    found.push(best);
    const hz = 440 * 2 ** ((best - 69) / 12);
    for (let h = 1; h <= 8; h++) {
      const bin = Math.round(hz * h / binHz);
      const subtract = h === 1 ? amplitude : Math.min(amplitude * 1.5 / h, magnitude(hz * h));
      for (let d = -1; d <= 1; d++) if (bin + d >= 0 && bin + d < residual.length) residual[bin+d] = Math.max(0, residual[bin+d] - subtract);
    }
  }
  return found.sort((a,b) => a-b);
}

export async function connectMicrophone(onNotes: NoteCallback, onLevel: (level: number) => void, threshold: () => number, onEnded: () => void): Promise<InputConnection> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('마이크를 사용하려면 HTTPS 주소 또는 localhost로 접속해 주세요.');
  const AudioContextClass = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const context = new AudioContextClass();
  let stream: MediaStream;
  try {
    await context.resume();
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }, video: false });
  } catch (error) { await context.close(); throw error; }
  if (context.state !== 'running') { stream.getTracks().forEach(t => t.stop()); await context.close(); throw new Error('오디오가 일시 중지되었습니다. 시작 버튼을 다시 눌러 주세요.'); }
  const source = context.createMediaStreamSource(stream);
  const analyser = context.createAnalyser();
  analyser.fftSize = 8192; analyser.smoothingTimeConstant = .15;
  source.connect(analyser); // No destination connection: no microphone feedback.
  const spectrum = new Float32Array(analyser.frequencyBinCount);
  const wave = new Float32Array(analyser.fftSize);
  let frame = 0, stopped = false, lastPoll = 0;
  const gate = new OnsetGate();
  function poll(at: number) {
    if (stopped) return;
    frame = requestAnimationFrame(poll);
    if (at - lastPoll < 32) return;
    lastPoll = at;
    analyser.getFloatTimeDomainData(wave);
    const rms = Math.sqrt(wave.reduce((sum,v) => sum + v*v, 0) / wave.length);
    onLevel(Math.min(1, rms * 12));
    let notes: number[] = [];
    if (rms >= threshold()) { analyser.getFloatFrequencyData(spectrum); notes = spectralPitches(spectrum, context.sampleRate, analyser.fftSize); }
    const attacks = gate.process(notes, rms, at, threshold());
    if (attacks.length) onNotes(attacks);
  }
  stream.getAudioTracks().forEach(track => track.addEventListener('ended', () => { if (!stopped) { stop(); onEnded(); } }));
  const stateChanged = () => { if (!stopped && context.state === 'suspended') { stop(); onEnded(); } };
  context.addEventListener('statechange', stateChanged);
  frame = requestAnimationFrame(poll);
  function stop() {
    if (stopped) return;
    stopped = true; cancelAnimationFrame(frame); context.removeEventListener('statechange', stateChanged);
    source.disconnect(); stream.getTracks().forEach(t => t.stop()); void context.close(); onLevel(0);
  }
  return { stop };
}

interface MidiPort extends EventTarget { name: string; state: string; onmidimessage: ((event: { data: Uint8Array }) => void) | null }
interface MidiAccess { inputs: Map<string, MidiPort>; onstatechange: (() => void) | null }
export async function connectMidi(onNotes: NoteCallback, onDevices: (names: string[]) => void): Promise<InputConnection> {
  const request = (navigator as unknown as { requestMIDIAccess?: (options: { sysex: boolean }) => Promise<MidiAccess> }).requestMIDIAccess;
  if (!request) throw new Error('이 브라우저는 MIDI 입력을 지원하지 않습니다. 마이크를 사용하거나 Android·PC의 지원 브라우저에서 연결해 주세요.');
  const access = await request.call(navigator, { sysex: false });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const batch = new Set<number>();
  const ports = new Set<MidiPort>();
  function bind() {
    ports.forEach(p => p.onmidimessage = null); ports.clear();
    const names: string[] = [];
    access.inputs.forEach(port => {
      if (port.state === 'disconnected') return;
      ports.add(port); names.push(port.name || 'MIDI 피아노');
      port.onmidimessage = event => {
        const [status, pitch, velocity] = event.data;
        if ((status & 0xf0) !== 0x90 || velocity === 0 || pitch < 21 || pitch > 108) return;
        batch.add(pitch);
        if (!timer) timer = setTimeout(() => { onNotes([...batch]); batch.clear(); timer = undefined; }, 55);
      };
    });
    onDevices(names);
  }
  access.onstatechange = bind; bind();
  return { stop() { if (timer) clearTimeout(timer); batch.clear(); ports.forEach(p => p.onmidimessage = null); access.onstatechange = null; } };
}
