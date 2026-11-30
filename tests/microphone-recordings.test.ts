import { describe, expect, it } from 'vitest';
import { MicrophoneProcessor } from '../src/microphone';
import { defaultPitchOptions } from '../src/pitch';
import { ScoreFollower } from '../src/follower';
import { recording, performance as sequence, frame, type Recording } from './piano-fixtures';

function listen(data: Recording, polyphonic=false) {
  const processor = new MicrophoneProcessor(), events: {at:number; notes:number[]}[]=[];
  for(let at=0;at<data.samples.length/data.sampleRate;at+=.032) {
    const result=processor.process(frame(data,at),data.sampleRate,at*1000,1,{...defaultPitchOptions,polyphonic});
    if(result.notes.length) events.push({at:+at.toFixed(3),notes:result.notes});
  }
  return events;
}
describe('recorded PCM through the live microphone pipeline', () => {
  it('does not turn silence or stationary broadband noise into score events', () => {
    expect(listen(sequence([],2,.0002))).toEqual([]);
  });
  it('emits exactly one event for a sustained real piano key with a long decay', async () => {
    const data=await recording('C4');
    const events=listen(sequence([{data,at:1}],4,.0001));
    expect(events.map(e=>e.notes)).toEqual([[60]]);
  });
  it('hears a quiet recording below the previous fixed .004 RMS gate', async () => {
    const data=await recording('A4');
    const events=listen(sequence([{data,at:1,gain:.015}],2.5,.00002));
    expect(events.map(e=>e.notes)).toEqual([[69]]);
  });
  it('requires a new strike for each repeated key despite overlapping tails', async () => {
    const data=await recording('C4');
    const events=listen(sequence([1,1.65,2.3].map(at=>({data,at})),3.7,.0001));
    expect(events.map(e=>e.notes)).toEqual([[60],[60],[60]]);
  });
  it('recognizes a melody over the previous note’s decaying sound', async () => {
    const parts=await Promise.all(['C4','Ds4','Fs4','A4','C5'].map(recording));
    const events=listen(sequence(parts.map((data,i)=>({data,at:1+i*.65})),4.8,.0001));
    expect(events.map(e=>e.notes)).toEqual([[60],[63],[66],[69],[72]]);
  });
  it('collects a real recorded chord into one event', async () => {
    const parts=await Promise.all(['C4','Ds4','Fs4'].map(recording));
    const events=listen(sequence(parts.map(data=>({data,at:1,gain:.3})),2.5,.0001),true);
    expect(events.map(e=>e.notes)).toEqual([[60,63,66]]);
  });
  it('ignores an unpitched impact instead of treating it as a new piano key', () => {
    const data=sequence([],2.5,.0001);
    for(let i=44100;i<45000;i++) data.samples[i]=Math.sin(i*19.318)*Math.sin(i*.357)*Math.exp(-(i-44100)/150)*.2;
    expect(listen(data)).toEqual([]);
  });
  it('does not advance again when a phone changes microphone gain on a ringing key', async () => {
    const data=sequence([{data:await recording('C4'),at:1}],3.5,.00001);
    for(let i=Math.round(data.sampleRate*2.2);i<data.samples.length;i++) data.samples[i]*=2;
    expect(listen(data).map(e=>e.notes)).toEqual([[60]]);
  });
  it('does not consume consecutive equal score notes from one sustained recording', async () => {
    const data=sequence([{data:await recording('C4'),at:1}],3,.0001);
    const follower=new ScoreFollower([0,1,2].map(time=>({time,measure:'1',measureIndex:0,pitches:[60]})));
    for(const event of listen(data)) follower.accept(event.notes,event.at*1000);
    expect(follower.position).toBe(1);
  });
  it('waits on an acoustic wrong note, accepts a correction and recovers to a continued phrase', async () => {
    const parts=await Promise.all(['C4','Fs4','Ds4','C5','A5'].map(recording));
    const events=listen(sequence(parts.map((data,i)=>({data,at:1+i*.65})),4.8,.0001));
    const follower=new ScoreFollower([60,63,66,69,72,81].map((pitch,time)=>({time,measure:'1',measureIndex:0,pitches:[pitch]})));
    const positions=events.map(event=>{follower.accept(event.notes,event.at*1000);return follower.position;});
    expect(events.map(e=>e.notes)).toEqual([[60],[66],[63],[72],[81]]);
    expect(positions).toEqual([1,1,2,2,6]);
    expect(follower.errors.has(1)).toBe(true);
    expect(follower.done).toBe(true);
  });
});
