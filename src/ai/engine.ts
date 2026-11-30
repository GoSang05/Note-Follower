import * as tf from '@tensorflow/tfjs';
import { setWasmPaths, setThreadsCount } from '@tensorflow/tfjs-backend-wasm';
import { decodeNotes,deduplicate,EDGE_FRAMES,FRAME_SECONDS,SAMPLE_RATE,WINDOW_SAMPLES } from './notes';
import type { Backend,EngineInfo,InferenceResult,Thresholds } from './types';

export class BasicPitchEngine {
  private model:tf.GraphModel|undefined;
  async load(url:string,backend:Backend,wasmPath:string):Promise<EngineInfo> {
    this.dispose();
    if(backend==='wasm'){setWasmPaths(wasmPath);setThreadsCount(1);}
    const start=performance.now();
    if(!await tf.setBackend(backend))throw new Error(`${backend} 실행을 지원하지 않는 기기입니다. 다른 실행 방식을 선택해 주세요.`);
    await tf.ready();
    this.model=await tf.loadGraphModel(url);
    const loadMs=performance.now()-start;
    const weightsBytes=Object.values(this.model.weights).flat().reduce((sum,t)=>sum+t.size*4,0);
    const warm=performance.now();
    // Includes first-run kernel/WASM preparation; not hidden in measured timing.
    await this.window(new Float32Array(WINDOW_SAMPLES),{onset:.5,frame:.4});
    return {backend:tf.getBackend(),loadMs,warmupMs:performance.now()-warm,weightsBytes,modelBytes:0};
  }
  async loadMemory(artifacts:tf.io.ModelArtifacts,wasmPath:string) {
    this.dispose();setWasmPaths(wasmPath);setThreadsCount(1);await tf.setBackend('wasm');await tf.ready();
    this.model=await tf.loadGraphModel(tf.io.fromMemory(artifacts));
  }
  private async window(samples:Float32Array,thresholds:Thresholds) {
    if(!this.model)throw new Error('먼저 모델을 불러와 주세요.');
    const input=tf.tensor3d(samples,[1,WINDOW_SAMPLES,1]);
    let outputs:tf.Tensor[]=[];
    try {
      outputs=this.model.execute(input,['Identity_1','Identity_2']) as tf.Tensor[];
      const [frames,onsets]=await Promise.all(outputs.map(t=>t.data()));
      const count=outputs[0].shape[1];if(!count||outputs[0].shape[2]!==88)throw new Error('지원하지 않는 모델 출력 형태입니다.');
      return decodeNotes(frames as Float32Array,onsets as Float32Array,count,thresholds);
    } finally {input.dispose();outputs.forEach(t=>t.dispose());}
  }
  async infer(samples:Float32Array,thresholds:Thresholds,live=false,onProgress?:(value:number)=>void):Promise<InferenceResult> {
    const started=performance.now(),notes=[];
    const padding=EDGE_FRAMES*256,hop=WINDOW_SAMPLES-2*padding;
    const count=live?1:Math.max(1,Math.ceil(samples.length/hop));
    for(let i=0;i<count;i++) {
      const window=new Float32Array(WINDOW_SAMPLES),offset=live?0:i*hop-padding;
      for(let j=Math.max(0,-offset);j<WINDOW_SAMPLES&&j+offset<samples.length;j++)window[j]=samples[j+offset];
      const output=await this.window(window,thresholds);
      for(const note of output) {
        const start=note.start+offset/SAMPLE_RATE,end=note.end+offset/SAMPLE_RATE;
        if(start>=0&&start<samples.length/SAMPLE_RATE&&note.start>=EDGE_FRAMES*FRAME_SECONDS&&note.start<(172-EDGE_FRAMES)*FRAME_SECONDS)notes.push({...note,start,end});
      }
      onProgress?.((i+1)/count);
    }
    return {notes:deduplicate(notes),inferenceMs:performance.now()-started,audioSeconds:samples.length/SAMPLE_RATE,windows:count};
  }
  dispose(){this.model?.dispose();this.model=undefined;}
}
