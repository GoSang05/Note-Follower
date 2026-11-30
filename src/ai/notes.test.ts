import { describe,it,expect } from 'vitest';
import { decodeNotes,deduplicate,resample,scoreNotes,FRAME_SECONDS } from './notes';
describe('AI note decoding and independent scoring',()=>{
  it('requires both an onset peak and matching frame evidence',()=>{
    const frames=new Float32Array(25*88),onsets=new Float32Array(25*88);
    onsets[10*88+39]=.9;onsets[10*88+51]=.8;
    frames[11*88+39]=.8;
    const notes=decodeNotes(frames,onsets,25,{onset:.5,frame:.4});
    expect(notes.map(n=>n.midi)).toEqual([60]);expect(notes[0].start).toBeCloseTo(10*FRAME_SECONDS);
  });
  it('does not reward repeated predictions for a single true key',()=>{
    const notes=[{midi:60,start:1,end:2,confidence:.9},{midi:60,start:1.02,end:2,confidence:.8}];
    const score=scoreNotes(notes,[{midi:60,start:1}]);expect(score.matched).toBe(1);expect(score.extra).toBe(1);expect(score.precision).toBe(.5);
    expect(deduplicate(notes)).toHaveLength(1);
  });
  it('counts wrong notes and timing errors instead of substituting the expected score',()=>{
    const score=scoreNotes([{midi:61,start:1,end:2,confidence:.9},{midi:64,start:3,end:4,confidence:.9}],[{midi:60,start:1},{midi:64,start:2}]);
    expect(score).toMatchObject({matched:0,extra:2,missed:2,f1:0});
  });
  it('resamples phone rates without changing audio duration or inventing a pitch',()=>{
    for(const rate of [44100,48000]){
      const samples=Float32Array.from({length:rate},(_,i)=>Math.sin(i*2*Math.PI*440/rate));
      const output=resample(samples,rate);expect(output.length).toBe(22050);
      let crossings=0;for(let i=1;i<output.length;i++)if(output[i-1]<=0&&output[i]>0)crossings++;
      expect(crossings).toBeGreaterThanOrEqual(439);expect(crossings).toBeLessThanOrEqual(441);
    }
  });
});
