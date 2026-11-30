export type ModelVariant='original'|'int8';
export type Backend='wasm'|'webgl'|'cpu';
export interface DetectedNote { midi:number; start:number; end:number; confidence:number }
export interface Thresholds { onset:number; frame:number }
export interface EngineInfo { backend:string; loadMs:number; warmupMs:number; weightsBytes:number; modelBytes:number }
export interface InferenceResult { notes:DetectedNote[]; inferenceMs:number; audioSeconds:number; windows:number }
export interface ExpectedNote { midi:number; start:number }
export interface Scores { matched:number; missed:number; extra:number; precision:number; recall:number; f1:number }
export type AiRequest=
  | {id:number;type:'load';variant:ModelVariant;backend:Backend;base:string}
  | {id:number;type:'infer';samples:Float32Array<ArrayBuffer>;thresholds:Thresholds;live?:boolean}
  | {id:number;type:'dispose'};
export type AiReply=
  | {id:number;type:'loaded';info:EngineInfo}
  | {id:number;type:'result';result:InferenceResult}
  | {id:number;type:'progress';value:number}
  | {id:number;type:'disposed'}
  | {id:number;type:'error';message:string};
