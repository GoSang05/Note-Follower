import { readFileSync,writeFileSync,mkdirSync } from 'node:fs';
import { MPEGDecoder } from 'mpg123-decoder';
const rate=22050,length=6,output=new Float32Array(rate*length),expected=[];
const pattern=[['C4',60,.35],['C4',60,1.05],['Ds4',63,1.75],['Fs4',66,2.45],['A4',69,3.15],['C4',60,4.3],['Ds4',63,4.3],['Fs4',66,4.3]];
const decoded=new Map();
for(const [name,midi,start] of pattern){
  if(!decoded.has(name)){
    const decoder=new MPEGDecoder();await decoder.ready;
    const data=decoder.decode(readFileSync(`tests/fixtures/piano/${name}.mp3`));decoder.free();
    const mono=new Float32Array(rate*1.2);
    for(let i=0;i<mono.length;i++){
      const position=i*data.sampleRate/rate,left=Math.floor(position),mix=position-left;
      mono[i]=data.channelData.reduce((sum,c)=>sum+(c[left]||0)*(1-mix)+(c[left+1]||0)*mix,0)/data.channelData.length;
    }
    const rms=Math.sqrt(mono.subarray(0,rate*.4).reduce((sum,x)=>sum+x*x,0)/(rate*.4));
    for(let i=0;i<mono.length;i++)mono[i]*=.035/rms*Math.min(1,(mono.length-i)/(rate*.08));
    decoded.set(name,mono);
  }
  const samples=decoded.get(name),offset=Math.round(start*rate);
  for(let i=0;i<samples.length&&offset+i<output.length;i++)output[offset+i]+=samples[i];
  expected.push({midi,start});
}
const bytes=Buffer.alloc(44+output.length*2);bytes.write('RIFF');bytes.writeUInt32LE(bytes.length-8,4);bytes.write('WAVE',8);bytes.write('fmt ',12);bytes.writeUInt32LE(16,16);bytes.writeUInt16LE(1,20);bytes.writeUInt16LE(1,22);bytes.writeUInt32LE(rate,24);bytes.writeUInt32LE(rate*2,28);bytes.writeUInt16LE(2,32);bytes.writeUInt16LE(16,34);bytes.write('data',36);bytes.writeUInt32LE(output.length*2,40);
output.forEach((x,i)=>bytes.writeInt16LE(Math.max(-32768,Math.min(32767,Math.round(x*32767))),44+i*2));
mkdirSync('public/lab',{recursive:true});writeFileSync('public/lab/piano-test.wav',bytes);writeFileSync('public/lab/piano-test.json',JSON.stringify({name:'실제 피아노 · 반복음·선율·화음',seconds:length,sampleRate:rate,expected},null,2));
