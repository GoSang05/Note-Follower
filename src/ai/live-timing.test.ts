import {describe,it,expect} from 'vitest';
import { LiveChunkClock,LiveNoteLedger,displayDelayMs } from './live-timing';
const note=(midi:number,start:number)=>({midi,start,end:start+.2,confidence:.9});
describe('live audio clock and note freshness',()=>{
  it('does not accumulate display delay when received samples omit an audio gap',()=>{
    const clock=new LiveChunkClock();const rate=48000;
    clock.accept(2048,rate,1,1.01);
    expect(clock.accept(2048,rate,1+2048/rate,1.06).reset).toBe(false);
    const afterGap=clock.accept(2048,rate,5,5.01);
    expect(afterGap).toEqual({accepted:true,reset:true});expect(clock.endTime).toBe(5);
    expect(displayDelayMs(5.25,4.95)).toBeCloseTo(300);
    // Browser wall time or the total number of callbacks is not an input.
    expect(displayDelayMs(605.25,604.95)).toBeCloseTo(300);
  });
  it('discards queued old audio and out-of-order packets',()=>{
    const clock=new LiveChunkClock();
    expect(clock.accept(2048,48000,2,5).accepted).toBe(false);
    expect(clock.accept(2048,48000,5,5.01).accepted).toBe(true);
    expect(clock.accept(2048,48000,4.9,5.02).accepted).toBe(false);
    expect(clock.endTime).toBe(5);
  });
  it('does not present an old re-detected pitch as a newly played key',()=>{
    const ledger=new LiveNoteLedger();
    expect(ledger.accept([note(60,1)],0,2,0)).toHaveLength(1);
    // A previous onset moves 150 ms in the next overlapping model window.
    expect(ledger.accept([note(60,1.15)],0,2.3,0)).toEqual([]);
    expect(ledger.accept([note(60,2.4)],0,2.8,0)).toHaveLength(1);
  });
  it('allows simultaneous notes near a window boundary without duplicate onsets',()=>{
    const ledger=new LiveNoteLedger();
    ledger.accept([note(60,1.8)],0,2,0);
    const next=ledger.accept([note(60,1.81),note(64,1.8),note(67,2.1)],0,2.4,0);
    expect(next.map(n=>n.midi)).toEqual([64,67]);
  });
  it('keeps timing error and retained history bounded over an hour-long session',()=>{
    const ledger=new LiveNoteLedger();
    for(let i=1;i<7200;i++){
      const now=i*.5,onset=now-.3;
      const fresh=ledger.accept([note(60,onset)],0,now,0);
      expect(fresh).toHaveLength(1);expect(displayDelayMs(now,onset)).toBeCloseTo(300,5);
      expect(ledger.retainedCount).toBeLessThanOrEqual(7);
    }
  });
});
