import { describe, expect, it } from 'vitest';
import { PianoPitchDetector, defaultPitchOptions } from '../src/pitch';
import { recording, frame, resample } from './piano-fixtures';

describe('real acoustic piano recordings', () => {
  it('reports the independently detected pitch across bass, middle and treble registers', async () => {
    const detector = new PianoPitchDetector();
    for (const [name, midi] of Object.entries({ C2: 36, A2: 45, C3: 48, A3: 57, C4: 60, Ds4: 63, Fs4: 66, A4: 69, C5: 72, A5: 81 })) {
      const data = await recording(name);
      const detected = [.18,.25,.4,.6].map(at => detector.analyze(frame(data, at),data.sampleRate).notes.map(p => p.midi));
      expect(detected.every(notes => notes.length === 1 && notes[0] === midi)).toBe(true);
    }
  });
  it('does not invent extra keys in polyphonic mode on an isolated recorded key', async () => {
    const detector = new PianoPitchDetector();
    const rows = [];
    for (const [name,midi] of Object.entries({ C2:36, A2:45, C3:48, A3:57, C4:60, Ds4:63, Fs4:66, A4:69, C5:72, A5:81 })) {
      const data = await recording(name);
      for (const at of [.18,.25,.4,.6]) {
        const result = detector.analyze(frame(data,at), data.sampleRate, { ...defaultPitchOptions, polyphonic: true });
        rows.push({ name,at,next:result.notes.map(p=>p.midi),expected:midi });
      }
    }
    expect(rows.every(r=>r.next.length===1&&r.next[0]===r.expected)).toBe(true);
  });
  it('reports the notes of mixed recorded triads', async () => {
    const names = ['C4','Ds4','Fs4'], samples = await Promise.all(names.map(recording));
    const detector = new PianoPitchDetector();
    for (const at of [.2,.35,.5]) {
      const frames = samples.map(s => frame(s,at));
      const mixed = Float32Array.from(frames[0], (_,i) => frames.reduce((sum,f) => sum + f[i], 0) / 3);
      const result = detector.analyze(mixed, samples[0].sampleRate, { ...defaultPitchOptions, polyphonic:true });
      expect(result.notes.map(p => p.midi).sort((a,b) => a-b)).toEqual([60,63,66]);
    }
  });
  it('retains a balanced real octave during the attack instead of suppressing every upper octave', async () => {
    const [low,high] = await Promise.all(['C4','C5'].map(recording));
    const detector = new PianoPitchDetector();
    for (const at of [.2]) {
      const a = frame(low,at), b=frame(high,at);
      const energy = (f:Float32Array) => Math.sqrt(f.reduce((sum,v) => sum+v*v,0)/f.length);
      const ratio = energy(a) / energy(b);
      const result = detector.analyze(Float32Array.from(a,(v,i)=>(v+b[i]*ratio)*.5),low.sampleRate,{...defaultPitchOptions,polyphonic:true});
      expect(result.notes.map(p=>p.midi).sort((a,b)=>a-b)).toEqual([60,72]);
    }
  });
  it('tolerates modest detuning at phone sample rates and preserves real semitone errors', async () => {
    const data=await recording('A4');
    for(const sampleRate of [44100,48000]) for(const detuning of [-30,25,100]) {
      const changed=resample(data,sampleRate,2**(detuning/1200));
      const result=new PianoPitchDetector().analyze(frame(changed,.3),sampleRate);
      expect(result.notes[0].midi).toBe(detuning===100?70:69);
    }
  });
});
