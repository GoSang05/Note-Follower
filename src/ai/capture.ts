export interface CaptureTime { endTime:number }
export interface Capture { sampleRate:number; readonly currentTime:number; stop():Promise<void> }
export async function captureAudio(onChunk:(chunk:Float32Array,time:CaptureTime)=>void,onEnded:()=>void):Promise<Capture>{
  if(!navigator.mediaDevices?.getUserMedia)throw new Error('HTTPS 주소의 최신 브라우저에서 마이크를 열어 주세요.');
  const context=new AudioContext({latencyHint:'interactive'});
  let stream:MediaStream|undefined;
  let node:AudioWorkletNode|ScriptProcessorNode|undefined;
  let source:MediaStreamAudioSourceNode|undefined;
  let stopped=false;
  async function stop(){
    if(stopped)return;stopped=true;
    if(node&&'port' in node)node.port.onmessage=null;
    else if(node)node.onaudioprocess=null;
    node?.disconnect();source?.disconnect();stream?.getTracks().forEach(t=>t.stop());await context.close().catch(()=>{});
  }
  try{
    await context.resume();
    stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false,channelCount:{ideal:1}},video:false});
    if(context.state!=='running')throw new Error('오디오가 일시 정지되었어요. 시작 버튼을 다시 눌러 주세요.');
    source=context.createMediaStreamSource(stream);
    if(context.audioWorklet&&typeof AudioWorkletNode!=='undefined'){
      try{
        await context.audioWorklet.addModule(new URL('./capture-worklet.js?no-inline',import.meta.url).href);
        const worklet=new AudioWorkletNode(context,'note-follower-capture');
        worklet.port.onmessage=({data}:MessageEvent<{samples:Float32Array;endTime:number}>)=>{if(!stopped)onChunk(data.samples,{endTime:data.endTime});};node=worklet;
      }catch{ /* Older mobile browsers can expose AudioWorklet but reject its module. */ }
    }
    if(!node){
      const fallback=context.createScriptProcessor(2048,1,1);
      fallback.onaudioprocess=event=>{if(!stopped)onChunk(new Float32Array(event.inputBuffer.getChannelData(0)),{endTime:event.playbackTime||context.currentTime});};node=fallback;
    }
    const mute=context.createGain();mute.gain.value=0;source.connect(node);node.connect(mute).connect(context.destination);
    stream.getAudioTracks().forEach(t=>t.addEventListener('ended',()=>{if(!stopped){void stop();onEnded();}}));
    return{sampleRate:context.sampleRate,get currentTime(){return context.currentTime;},stop};
  }catch(error){await stop();throw error;}
}
export function wavBlob(samples:Float32Array,sampleRate:number):Blob{
  const bytes=new ArrayBuffer(44+samples.length*2),view=new DataView(bytes);
  const text=(at:number,value:string)=>{for(let i=0;i<value.length;i++)view.setUint8(at+i,value.charCodeAt(i));};
  text(0,'RIFF');view.setUint32(4,36+samples.length*2,true);text(8,'WAVE');text(12,'fmt ');view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,sampleRate,true);view.setUint32(28,sampleRate*2,true);view.setUint16(32,2,true);view.setUint16(34,16,true);text(36,'data');view.setUint32(40,samples.length*2,true);
  samples.forEach((sample,i)=>view.setInt16(44+i*2,Math.max(-32768,Math.min(32767,Math.round(sample*32767))),true));
  return new Blob([bytes],{type:'audio/wav'});
}
