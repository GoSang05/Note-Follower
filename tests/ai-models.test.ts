import { describe,it,expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve,sep } from 'node:path';
import * as tf from '@tensorflow/tfjs';
import { BasicPitchEngine } from '../src/ai/engine';
import { scoreNotes } from '../src/ai/notes';

describe('real pretrained AI model inference (no network)',()=>{
  it('compares original and uint8 weights on the same labeled acoustic recording and releases tensors',async()=>{
    const wav=readFileSync('public/lab/piano-test.wav');
    const samples=Float32Array.from({length:(wav.length-44)/2},(_,i)=>wav.readInt16LE(44+i*2)/32768);
    const expected=JSON.parse(readFileSync('public/lab/piano-test.json','utf8')).expected;
    const summary=[];
    for(const variant of ['basic-pitch','basic-pitch-int8']){
      const json=JSON.parse(readFileSync(`public/models/${variant}/model.json`,'utf8'));
      const raw=readFileSync(`public/models/${variant}/${json.weightsManifest[0].paths[0]}`);
      const engine=new BasicPitchEngine();
      await engine.loadMemory({modelTopology:json.modelTopology,weightSpecs:json.weightsManifest[0].weights,weightData:raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength)},resolve('node_modules/@tensorflow/tfjs-backend-wasm/dist')+sep);
      const baseline=tf.memory().numTensors;
      await engine.infer(new Float32Array(22050),{onset:.5,frame:.4});
      const result=await engine.infer(samples,{onset:.5,frame:.4});
      const scores=scoreNotes(result.notes,expected);
      expect(result.notes.length).toBeGreaterThan(0);expect(Number.isFinite(result.inferenceMs)).toBe(true);
      expect(tf.memory().numTensors).toBe(baseline);
      if(variant==='basic-pitch')expect(scores.f1).toBeGreaterThanOrEqual(.8);
      summary.push({variant,scores,ms:Math.round(result.inferenceMs),notes:result.notes.map(n=>[n.midi,+n.start.toFixed(3)])});
      engine.dispose();expect(tf.memory().numTensors).toBeLessThan(baseline);
    }
    console.log('AI comparison on the bundled 6 s fixture:',JSON.stringify(summary));
  },60000);
});
