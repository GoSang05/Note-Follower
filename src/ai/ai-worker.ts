import { BasicPitchEngine } from './engine';
import type { AiReply,AiRequest } from './types';
const engine=new BasicPitchEngine();
const port=self as unknown as {onmessage:(event:MessageEvent<AiRequest>)=>void;postMessage(value:AiReply):void};
port.onmessage=async({data})=>{
  const {id}=data;
  try {
    if(data.type==='load') {
      const directory=data.variant==='original'?'basic-pitch':'basic-pitch-int8';
      const info=await engine.load(new URL(`models/${directory}/model.json`,data.base).href,data.backend,new URL('ai-runtime/',data.base).href);
      port.postMessage({id,type:'loaded',info});
    } else if(data.type==='infer') {
      const result=await engine.infer(data.samples,data.thresholds,data.live,value=>port.postMessage({id,type:'progress',value}));
      port.postMessage({id,type:'result',result});
    } else {engine.dispose();port.postMessage({id,type:'disposed'});}
  } catch(error) {port.postMessage({id,type:'error',message:error instanceof Error?error.message:String(error)});}
};
