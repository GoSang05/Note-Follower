// @vitest-environment jsdom
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import { captureAudio,wavBlob } from './capture';
const track={stop:vi.fn(),addEventListener:vi.fn()};
const closed=vi.fn(async()=>{}),connect=vi.fn(),disconnect=vi.fn();
const script={onaudioprocess:null as ((event:{inputBuffer:{getChannelData:(channel:number)=>Float32Array}})=>void)|null,connect:vi.fn((destination:unknown)=>destination),disconnect};
const addModule=vi.fn(async()=>{throw new Error('worklet unavailable');});
const permission=vi.fn(async()=>({getTracks:()=>[track],getAudioTracks:()=>[track]}));
class ContextFake {
  state='running';sampleRate=48000;currentTime=.512;audioWorklet={addModule};
  resume=async()=>{};close=closed;
  createMediaStreamSource=()=>({connect,disconnect});
  createScriptProcessor=()=>script;
  createGain=()=>({gain:{value:1},connect:vi.fn()});
}
beforeEach(()=>{
  vi.clearAllMocks();vi.stubGlobal('AudioContext',ContextFake);vi.stubGlobal('AudioWorkletNode',class{});
  Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:permission}});
});
afterEach(()=>vi.unstubAllGlobals());
describe('local microphone capture and cleanup',()=>{
  it('falls back when a mobile worklet fails, then releases the microphone',async()=>{
    const chunk=vi.fn();const capture=await captureAudio(chunk,vi.fn());
    expect(addModule).toHaveBeenCalled();expect(capture.sampleRate).toBe(48000);
    script.onaudioprocess?.({inputBuffer:{getChannelData:()=>new Float32Array([.1,.2])}});
    expect(chunk).toHaveBeenCalledTimes(1);expect(chunk.mock.calls[0][1]).toEqual({endTime:.512});expect(capture.currentTime).toBe(.512);await capture.stop();
    expect(track.stop).toHaveBeenCalled();expect(closed).toHaveBeenCalled();expect(script.onaudioprocess).toBeNull();
  });
  it('closes the audio context if permission is rejected',async()=>{
    permission.mockRejectedValueOnce(new DOMException('denied','NotAllowedError'));
    await expect(captureAudio(vi.fn(),vi.fn())).rejects.toHaveProperty('name','NotAllowedError');
    expect(closed).toHaveBeenCalled();
  });
  it('exports a local PCM WAV without changing duration',async()=>{
    const blob=wavBlob(new Float32Array(22050),22050);
    expect(blob.type).toBe('audio/wav');expect(blob.size).toBe(44+22050*2);
  });
});
