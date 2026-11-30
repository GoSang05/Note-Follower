import type { DetectedNote, ExpectedNote, Scores, Thresholds } from './types';
export const SAMPLE_RATE=22050;
export const WINDOW_SAMPLES=43844;
export const FRAME_SECONDS=256/SAMPLE_RATE;
export const EDGE_FRAMES=15;

/** Independent onset peaks must have matching sustained-note evidence. Never
 * filter against the target score: wrong and extra played notes remain visible. */
export function decodeNotes(frames:Float32Array,onsets:Float32Array,count:number,thresholds:Thresholds):DetectedNote[] {
  const notes:DetectedNote[]=[];
  for(let pitch=0;pitch<88;pitch++) {
    let previous=-100;
    for(let at=1;at<count-1;at++) {
      const onset=onsets[at*88+pitch];
      if(onset<thresholds.onset||onset<onsets[(at-1)*88+pitch]||onset<=onsets[(at+1)*88+pitch])continue;
      let sustained=0;
      for(let j=at;j<Math.min(count,at+7);j++)sustained=Math.max(sustained,frames[j*88+pitch]);
      if(sustained<thresholds.frame)continue;
      if(at-previous<9) {
        const prior=notes.slice().reverse().find(n=>n.midi===pitch+21);
        if(prior&&onset>prior.confidence){prior.start=at*FRAME_SECONDS;prior.confidence=onset;}
        continue;
      }
      let end=at+3;
      while(end<count&&frames[end*88+pitch]>thresholds.frame*.7)end++;
      notes.push({midi:pitch+21,start:at*FRAME_SECONDS,end:end*FRAME_SECONDS,confidence:onset});previous=at;
    }
  }
  return notes.sort((a,b)=>a.start-b.start||a.midi-b.midi);
}
export function deduplicate(notes:DetectedNote[],tolerance=.075):DetectedNote[] {
  const output:DetectedNote[]=[];
  for(const note of [...notes].sort((a,b)=>a.start-b.start||a.midi-b.midi)) {
    const duplicate=output.slice().reverse().find(n=>n.midi===note.midi&&Math.abs(n.start-note.start)<tolerance);
    if(duplicate){if(note.confidence>duplicate.confidence)Object.assign(duplicate,note);}
    else output.push({...note});
  }
  return output;
}
export function scoreNotes(actual:DetectedNote[],expected:ExpectedNote[],tolerance=.1):Scores {
  const edges:{a:number;e:number;distance:number}[]=[];
  actual.forEach((note,a)=>expected.forEach((target,e)=>{const distance=Math.abs(note.start-target.start);if(note.midi===target.midi&&distance<=tolerance)edges.push({a,e,distance});}));
  // Maximum one-to-one matching: duplicate predictions cannot inflate recall.
  const byActual=actual.map((_,a)=>edges.filter(e=>e.a===a).sort((x,y)=>x.distance-y.distance));
  const matchedExpected=new Map<number,number>();
  function match(a:number,visited:Set<number>):boolean {
    for(const edge of byActual[a]) {
      if(visited.has(edge.e))continue;visited.add(edge.e);
      const previous=matchedExpected.get(edge.e);
      if(previous===undefined||match(previous,visited)){matchedExpected.set(edge.e,a);return true;}
    }
    return false;
  }
  actual.forEach((_,a)=>match(a,new Set()));
  const matched=matchedExpected.size,extra=actual.length-matched,missed=expected.length-matched;
  const precision=actual.length?matched/actual.length:expected.length?0:1;
  const recall=expected.length?matched/expected.length:actual.length?0:1;
  return {matched,extra,missed,precision,recall,f1:precision+recall?2*precision*recall/(precision+recall):0};
}
export function resample(input:Float32Array,sourceRate:number,targetRate=SAMPLE_RATE):Float32Array<ArrayBuffer> {
  if(sourceRate===targetRate)return new Float32Array(input);
  const ratio=sourceRate/targetRate,output=new Float32Array(Math.round(input.length/ratio));
  // Area averaging before decimation limits aliasing and keeps elapsed time.
  for(let i=0;i<output.length;i++) {
    const from=i*ratio,to=Math.min(input.length,(i+1)*ratio);
    let value=0,weight=0;
    for(let j=Math.floor(from);j<Math.ceil(to);j++){const w=Math.min(to,j+1)-Math.max(from,j);value+=(input[j]||0)*w;weight+=w;}
    output[i]=weight?value/weight:0;
  }
  return output;
}
