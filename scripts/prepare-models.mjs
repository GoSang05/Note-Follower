import { readFileSync, writeFileSync, mkdirSync, copyFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';

// The original model is unchanged. The second artifact only quantizes sufficiently
// large float32 tensors. This affects download encoding, not inference precision.
const base=resolve('public/models/basic-pitch');
const model=JSON.parse(readFileSync(`${base}/model.json`,'utf8'));
const original=readFileSync(`${base}/group1-shard1of1.bin`);
const quantized=structuredClone(model), parts=[];
let cursor=0;
for(const weight of quantized.weightsManifest[0].weights) {
  if(weight.quantization) throw new Error('Expected original float32 weights');
  const count=weight.shape.reduce((a,b)=>a*b,1), bytes=count*(weight.dtype==='bool'?1:4);
  const values=original.subarray(cursor,cursor+bytes); cursor+=bytes;
  if(weight.dtype!=='float32'||count<64) {parts.push(values);continue;}
  const floats=Array.from({length:count},(_,i)=>values.readFloatLE(i*4));
  let min=Infinity,max=-Infinity; for(const value of floats){min=Math.min(min,value);max=Math.max(max,value);}
  const scale=(max-min)/255||1;
  const output=Buffer.from(floats.map(value=>Math.max(0,Math.min(255,Math.round((value-min)/scale)))));
  weight.quantization={dtype:'uint8',min,scale};parts.push(output);
}
if(cursor!==original.length) throw new Error('Weight layout mismatch');
mkdirSync('public/models/basic-pitch-int8',{recursive:true});
quantized.weightsManifest[0].paths=['weights.bin'];
quantized.userDefinedMetadata={...quantized.userDefinedMetadata,modification:'Note Follower: per-tensor uint8 compression of large float32 tensors, including CQT kernels. TFJS restores float32 weights at load; compute precision and cost are unchanged. May affect accuracy.'};
writeFileSync('public/models/basic-pitch-int8/weights.bin',Buffer.concat(parts));
writeFileSync('public/models/basic-pitch-int8/model.json',JSON.stringify(quantized));
const info={source:'https://github.com/spotify/basic-pitch-ts/tree/main/model',models:{}};
for(const [id,directory] of [['original',base],['int8',resolve('public/models/basic-pitch-int8')]]) {
  const files=readdirSync(directory).filter(name=>/\.(bin|json)$/.test(name));
  info.models[id]=Object.fromEntries(files.map(name=>{const data=readFileSync(`${directory}/${name}`);return[name,{bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')}];}));
}
writeFileSync('public/models/manifest.json',JSON.stringify(info,null,2));
mkdirSync('public/ai-runtime',{recursive:true});
for(const file of readdirSync('node_modules/@tensorflow/tfjs-backend-wasm/dist')) if(file.endsWith('.wasm'))copyFileSync(`node_modules/@tensorflow/tfjs-backend-wasm/dist/${file}`,`public/ai-runtime/${file}`);
console.log('AI model assets prepared:',Object.fromEntries(Object.entries(info.models).map(([id,files])=>[id,Object.values(files).reduce((sum,f)=>sum+f.bytes,0)])));
