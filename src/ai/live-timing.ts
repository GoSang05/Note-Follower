import { EDGE_FRAMES,FRAME_SECONDS } from './notes';
import type { DetectedNote } from './types';

/** Audio sample-frame timestamps and AudioContext.currentTime share one clock.
 * Counting received samples loses time during dropouts; wall time never enters
 * this mapping. Also discard delayed callbacks instead of replaying their audio. */
export class LiveChunkClock {
  endTime:number|undefined;
  origin:number|undefined;
  accept(length:number,sampleRate:number,endTime:number,audioNow:number){
    if(!Number.isFinite(endTime)||endTime<0||audioNow-endTime>.35||this.endTime!==undefined&&endTime<=this.endTime)return{accepted:false,reset:false};
    const duration=length/sampleRate;
    const reset=this.endTime!==undefined&&Math.abs(endTime-this.endTime-duration)>.02;
    this.origin??=endTime-duration;
    this.endTime=endTime;
    return{accepted:true,reset};
  }
}

export class LiveNoteLedger {
  private seen:DetectedNote[]=[];
  private processedUntil=-Infinity;
  accept(notes:DetectedNote[],offset:number,windowEnd:number,origin:number){
    const fresh:DetectedNote[]=[];
    const cutoff=Math.max(origin,this.processedUntil-.08);
    for(const note of notes){
      const candidate={...note,start:note.start+offset,end:note.end+offset};
      if(candidate.start<cutoff||this.seen.some(n=>n.midi===candidate.midi&&Math.abs(n.start-candidate.start)<.1))continue;
      this.seen.push(candidate);fresh.push(candidate);
    }
    this.processedUntil=Math.max(this.processedUntil,windowEnd-EDGE_FRAMES*FRAME_SECONDS);
    this.seen=this.seen.filter(n=>n.start>windowEnd-3);
    return fresh;
  }
  get retainedCount(){return this.seen.length;}
}
export function displayDelayMs(audioNow:number,onsetTime:number){return Math.max(0,(audioNow-onsetTime)*1000);}
