import { readFile } from 'node:fs/promises';
import { MPEGDecoder } from 'mpg123-decoder';

export interface Recording { samples: Float32Array; sampleRate: number }
export async function recording(note: string): Promise<Recording> {
  const decoder = new MPEGDecoder(); await decoder.ready;
  try {
    const data = await readFile(new URL(`./fixtures/piano/${note}.mp3`, import.meta.url));
    const decoded = decoder.decode(data);
    if (decoded.errors.length) throw new Error(JSON.stringify(decoded.errors));
    const samples = new Float32Array(decoded.samplesDecoded);
    for (const channel of decoded.channelData) for (let i = 0; i < samples.length; i++) samples[i] += channel[i] / decoded.channelData.length;
    return { samples, sampleRate: decoded.sampleRate };
  } finally { decoder.free(); }
}
export function frame(data: Recording, at: number, length = 8192, gain = 1) {
  const end = Math.round(data.sampleRate * at), result = new Float32Array(length);
  for (let i = 0; i < length; i++) result[i] = (data.samples[end - length + i] || 0) * gain;
  return result;
}
export function performance(notes: { data: Recording; at: number; gain?: number; duration?: number }[], seconds: number, noise = 0): Recording {
  const sampleRate = notes[0]?.data.sampleRate || 44100;
  const samples = new Float32Array(Math.ceil(seconds * sampleRate));
  let seed=12345;
  for (let i=0;i<samples.length;i++) { seed=(Math.imul(seed,1664525)+1013904223)>>>0; samples[i]=((seed/4294967296)*2-1)*noise; }
  for (const note of notes) {
    const start = Math.round(note.at * sampleRate), duration = Math.min(note.data.samples.length, Math.round((note.duration || seconds) * sampleRate));
    for (let i=0;i<duration && start+i<samples.length;i++) {
      const fade = note.duration ? Math.min(1,(duration-i)/(sampleRate*.04)) : 1;
      samples[start+i] += note.data.samples[i] * (note.gain ?? .4) * fade;
    }
  }
  return { samples,sampleRate };
}
export function resample(data:Recording,sampleRate:number,speed=1):Recording {
  const factor=data.sampleRate/sampleRate*speed;
  const samples=new Float32Array(Math.floor(data.samples.length/factor));
  for(let i=0;i<samples.length;i++) {
    const index=i*factor, left=Math.floor(index), blend=index-left;
    samples[i]=(data.samples[left]||0)*(1-blend)+(data.samples[left+1]||0)*blend;
  }
  return {samples,sampleRate};
}
