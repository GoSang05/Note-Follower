import { MicrophoneProcessor, type MicrophoneState } from './microphone';
import { defaultPitchOptions, type PitchOptions } from './pitch';
import type { MicrophoneRequest, MicrophoneResult } from './microphone-worker';

export type NoteCallback = (notes: number[]) => void;
export interface InputConnection { stop(): void; calibrate?(): void }

export async function connectMicrophone(
  onNotes: NoteCallback, onLevel: (level: number) => void,
  sensitivityScale: () => number, onEnded: () => void,
  options: () => PitchOptions = () => defaultPitchOptions,
  onState: (state: MicrophoneState) => void = () => {},
): Promise<InputConnection> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('마이크를 사용하려면 HTTPS 주소 또는 localhost로 접속해 주세요.');
  const AudioContextClass = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const context = new AudioContextClass({ latencyHint: 'interactive' });
  let stream: MediaStream;
  try {
    await context.resume();
    stream = await navigator.mediaDevices.getUserMedia({ audio: {
      echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 1 },
    }, video: false });
  } catch (error) { await context.close(); throw error; }
  if (context.state !== 'running') { stream.getTracks().forEach(t => t.stop()); await context.close(); throw new Error('오디오가 일시 중지되었습니다. 시작 버튼을 다시 눌러 주세요.'); }
  const source = context.createMediaStreamSource(stream);
  const analyser = context.createAnalyser();
  analyser.fftSize = 8192; analyser.smoothingTimeConstant = 0;
  source.connect(analyser); // No destination connection: no microphone feedback.
  let wave = new Float32Array(analyser.fftSize);
  const processor = new MicrophoneProcessor();
  let frame = 0, stopped = false, lastPoll = -Infinity, busy = false, generation = 0;
  let worker: Worker | undefined;
  const deliver = (result: Pick<MicrophoneResult,'notes'|'level'|'state'>) => {
    if(stopped) return;
    onLevel(Math.min(1, result.level * 12)); onState(result.state);
    if(result.notes.length) onNotes(result.notes);
  };
  try {
    worker = new Worker(new URL('./microphone-worker.ts', import.meta.url), { type:'module' });
    worker.onmessage = ({data}:MessageEvent<MicrophoneResult>) => {
      if(stopped) return;
      wave = data.wave; busy = false;
      if(data.generation === generation) deliver(data);
    };
    worker.onerror = event => {
      if(stopped) return;
      event.preventDefault(); worker?.terminate(); worker = undefined;
      wave = new Float32Array(analyser.fftSize); busy = false; processor.reset(); onState(processor.tracker.state);
    };
  } catch { worker = undefined; }
  function poll() {
    if (stopped) return;
    frame = requestAnimationFrame(poll);
    const at = context.currentTime * 1000;
    if (at - lastPoll < 28 || busy) return;
    lastPoll = at;
    analyser.getFloatTimeDomainData(wave);
    if(worker) {
      const message:MicrophoneRequest = { type:'frame',generation,wave,sampleRate:context.sampleRate,at,sensitivity:sensitivityScale(),options:options() };
      busy = true; worker.postMessage(message,[wave.buffer]);
    } else {
      const result = processor.process(wave,context.sampleRate,at,sensitivityScale(),options());
      deliver({notes:result.notes,level:result.analysis.rms,state:result.state});
    }
  }
  stream.getAudioTracks().forEach(track => track.addEventListener('ended', () => { if (!stopped) { stop(); onEnded(); } }));
  const stateChanged = () => { if (!stopped && context.state === 'suspended') { stop(); onEnded(); } };
  context.addEventListener('statechange', stateChanged);
  onState(processor.tracker.state);
  frame = requestAnimationFrame(poll);
  function stop() {
    if (stopped) return;
    stopped = true; cancelAnimationFrame(frame); worker?.terminate(); context.removeEventListener('statechange', stateChanged);
    source.disconnect(); stream.getTracks().forEach(t => t.stop()); void context.close(); onLevel(0);
  }
  return { stop, calibrate() { generation++; processor.reset(); worker?.postMessage({type:'reset'} satisfies MicrophoneRequest); onState(processor.tracker.state); } };
}

interface MidiPort extends EventTarget { name: string; state: string; onmidimessage: ((event: { data: Uint8Array }) => void) | null }
interface MidiAccess { inputs: Map<string, MidiPort>; onstatechange: (() => void) | null }
export async function connectMidi(onNotes: NoteCallback, onDevices: (names: string[]) => void): Promise<InputConnection> {
  const request = (navigator as unknown as { requestMIDIAccess?: (options: { sysex: boolean }) => Promise<MidiAccess> }).requestMIDIAccess;
  if (!request) throw new Error('이 브라우저는 MIDI 입력을 지원하지 않습니다. 마이크를 사용하거나 Android·PC의 지원 브라우저에서 연결해 주세요.');
  const access = await request.call(navigator, { sysex: false });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const batch = new Set<number>(), ports = new Set<MidiPort>();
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
