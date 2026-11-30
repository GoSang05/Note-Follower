import type { AiReply,AiRequest,Backend,EngineInfo,InferenceResult,ModelVariant,Thresholds } from './types';
export class AiClient {
  private worker:Worker;
  private sequence=0;
  private pending=new Map<number,{resolve:(reply:AiReply)=>void;reject:(error:Error)=>void;timer:ReturnType<typeof setTimeout>;progress?:(value:number)=>void}>();
  constructor(){
    this.worker=new Worker(new URL('./ai-worker.ts',import.meta.url),{type:'module'});
    this.worker.onmessage=({data}:MessageEvent<AiReply>)=>{
      const task=this.pending.get(data.id);if(!task)return;
      if(data.type==='progress'){task.progress?.(data.value);return;}
      clearTimeout(task.timer);this.pending.delete(data.id);
      if(data.type==='error')task.reject(new Error(data.message));else task.resolve(data);
    };
    this.worker.onerror=()=>this.close('AI 실행을 시작하지 못했어요. 최신 브라우저에서 다시 시도해 주세요.');
  }
  private call(message:Omit<Extract<AiRequest,{type:'load'}>,'id'>|Omit<Extract<AiRequest,{type:'infer'}>,'id'>,progress?:(value:number)=>void):Promise<AiReply>{
    const id=++this.sequence;
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{this.close('처리 시간이 너무 길어 중단했어요. 다른 실행 방식을 선택해 주세요.');},120000);
      this.pending.set(id,{resolve,reject,timer,progress});
      try{const request={...message,id} as AiRequest;this.worker.postMessage(request,message.type==='infer'?[message.samples.buffer]:[]);}
      catch(error){clearTimeout(timer);this.pending.delete(id);reject(error);}
    });
  }
  async load(variant:ModelVariant,backend:Backend,base:string):Promise<EngineInfo>{
    const reply=await this.call({type:'load',variant,backend,base});if(reply.type!=='loaded')throw new Error('모델 응답 형식 오류');return reply.info;
  }
  async infer(samples:Float32Array<ArrayBuffer>,thresholds:Thresholds,live=false,progress?:(value:number)=>void):Promise<InferenceResult>{
    const reply=await this.call({type:'infer',samples,thresholds,live},progress);if(reply.type!=='result')throw new Error('분석 응답 형식 오류');return reply.result;
  }
  close(message='사용자가 테스트를 중단했어요.'){
    this.worker.terminate();this.pending.forEach(task=>{clearTimeout(task.timer);task.reject(new Error(message));});this.pending.clear();
  }
}
