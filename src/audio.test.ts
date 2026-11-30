// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectMicrophone } from './audio';
import type { MicrophoneResult } from './microphone-worker';

let raf: FrameRequestCallback;
let clock = 0;
const track = { stop: vi.fn(), addEventListener:vi.fn() };
const source = { connect:vi.fn(), disconnect:vi.fn() };
const constraints=vi.fn(async()=>({getTracks:()=>[track],getAudioTracks:()=>[track]}));
class AudioContextFake {
  state='running'; sampleRate=48000;
  get currentTime(){return clock;}
  resume=vi.fn(async()=>{}); close=vi.fn(async()=>{});
  addEventListener=vi.fn(); removeEventListener=vi.fn();
  createMediaStreamSource=()=>source;
  createAnalyser=()=>({fftSize:8192,smoothingTimeConstant:0,getFloatTimeDomainData:(wave:Float32Array)=>wave.fill(0)});
}
class WorkerFake {
  static instance:WorkerFake;
  onmessage:((event:{data:MicrophoneResult})=>void)|undefined;
  onerror:((event:Event)=>void)|undefined;
  postMessage=vi.fn(); terminate=vi.fn();
  constructor(){WorkerFake.instance=this;}
}
function reply(generation=0) {
  WorkerFake.instance.onmessage?.({data:{generation,wave:new Float32Array(8192),notes:[60],level:.02,state:{phase:'listening',threshold:.001,noise:.0001}}});
}
beforeEach(()=>{
  clock=0; vi.clearAllMocks();
  vi.stubGlobal('AudioContext',AudioContextFake); vi.stubGlobal('Worker',WorkerFake);
  vi.stubGlobal('requestAnimationFrame',(callback:FrameRequestCallback)=>{raf=callback;return 1;});
  vi.stubGlobal('cancelAnimationFrame',vi.fn());
  Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:constraints}});
});
afterEach(()=>vi.unstubAllGlobals());
describe('mobile microphone adapter',()=>{
  it('requests unprocessed mono audio, bounds the worker queue and stops the mic and worker',async()=>{
    const notes=vi.fn();
    const connection=await connectMicrophone(notes,vi.fn(),()=>1,vi.fn());
    expect(constraints).toHaveBeenCalledWith(expect.objectContaining({audio:expect.objectContaining({echoCancellation:false,noiseSuppression:false,autoGainControl:false,channelCount:{ideal:1}})}));
    raf(0); clock=.032; raf(32);
    expect(WorkerFake.instance.postMessage).toHaveBeenCalledTimes(1);
    reply(); expect(notes).toHaveBeenCalledWith([60]);
    connection.stop(); reply();
    expect(notes).toHaveBeenCalledTimes(1); expect(track.stop).toHaveBeenCalled();
    expect(WorkerFake.instance.terminate).toHaveBeenCalled(); expect(source.disconnect).toHaveBeenCalled();
  });
  it('ignores a frame from before recalibration without resetting score position',async()=>{
    const notes=vi.fn();
    const connection=await connectMicrophone(notes,vi.fn(),()=>1,vi.fn());
    raf(0); connection.calibrate?.(); reply(0); expect(notes).not.toHaveBeenCalled();
    clock=.032; raf(32); reply(1); expect(notes).toHaveBeenCalledTimes(1); connection.stop();
  });
});
