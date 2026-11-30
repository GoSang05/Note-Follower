import './style.css';
import './model-lab.css';
import { registerSW } from 'virtual:pwa-register';
import { AiClient } from './ai/client';
import { captureAudio,wavBlob,type Capture } from './ai/capture';
import { resample,scoreNotes,WINDOW_SAMPLES,SAMPLE_RATE } from './ai/notes';
import { LiveChunkClock,LiveNoteLedger,displayDelayMs } from './ai/live-timing';
import { noteName } from './score';
import type { Backend,EngineInfo,ExpectedNote,InferenceResult,ModelVariant,Scores } from './ai/types';

document.querySelector('#lab')!.innerHTML=`
<header class="lab-header"><a class="lab-brand" href="./">♪ <strong>notefollower</strong></a><span>AI LAB · 0.3.1</span><a href="./">악보 연습으로 돌아가기</a></header>
<main class="lab-main"><div class="lab-intro"><span class="lab-eyebrow">FIND THE RIGHT MODEL FOR YOUR PIANO</span><h1>내 피아노로, 직접 비교해요.</h1><p>빠르기, 용량, 놓친 음까지. 같은 소리를 AI에 들려주고 내 휴대폰에서 확인하세요.</p></div>
<section class="lab-models" aria-label="비교할 AI 모델"><article><span class="lab-tag">정확도 기준 후보</span><h2>Basic Pitch · 원본</h2><strong id="size-original">0.92 MB</strong><p>Spotify의 사전학습된 다성음 인식 모델.<br>화음과 반복 타건을 독립적으로 검출해요.</p></article><article><span class="lab-tag">용량 절약 후보</span><h2>Basic Pitch · 압축본</h2><strong id="size-int8">0.35 MB</strong><p>같은 모델의 가중치를 8비트로 저장했어요.<br>다운로드가 작아지고 정확도는 달라질 수 있어요.</p></article></section>
<p class="lab-footnote">표시는 모델 파일 합계입니다. 추론 엔진은 첫 실행에 별도로 불러와요. 압축본도 실행할 때는 float32로 복원되므로 연산량·실행 메모리가 줄어드는 모델은 아닙니다.</p>
<section class="lab-card"><div class="lab-section-title"><div><span class="lab-eyebrow">SAME SOUND, FAIR COMPARISON</span><h2>같은 녹음으로 비교</h2></div><span id="clip-label" class="lab-chip">예제 또는 내 녹음</span></div>
<div class="lab-source-buttons"><button id="example" class="primary-button">실제 피아노 예제로 비교</button><button id="record" class="lab-secondary">내 피아노 8초 녹음</button><button id="file-button" class="lab-secondary">녹음 파일 열기</button><input id="audio-file" type="file" accept="audio/*" hidden></div>
<p class="lab-hint">예제는 정답이 있는 실제 피아노 녹음이에요. 직접 녹음한 소리는 정답 정보가 없어 정확도 점수 대신 검출 음을 보여줍니다. 녹음은 서버로 전송하지 않아요.</p>
<audio id="playback" controls hidden aria-label="비교할 녹음 듣기"></audio>
<div class="lab-settings"><label>실행 방식<select id="backend"><option value="wasm">WASM · 기본</option><option value="webgl">WebGL · GPU 비교</option><option value="cpu">CPU · 호환성 확인</option></select></label><label>새 타건 확신도 <output id="onset-value">0.50</output><input id="onset" type="range" min="0.25" max="0.8" step="0.05" value="0.5"></label><label>음높이 확신도 <output id="frame-value">0.40</output><input id="frame" type="range" min="0.2" max="0.75" step="0.05" value="0.4"></label></div>
<div class="lab-action-row"><button id="compare" class="primary-button" disabled>이 녹음으로 두 모델 비교</button><button id="cancel" class="lab-secondary" hidden>중단</button><span id="status" role="status" aria-live="polite">예제로 바로 시험하거나 내 피아노를 녹음하세요.</span></div><progress id="task-progress" max="1" value="0" hidden aria-label="비교 진행률"></progress>
</section>
<section id="results-section" class="lab-card" hidden><div class="lab-section-title"><h2>이 기기에서 측정한 결과</h2><button id="export" class="text-button">결과 JSON 저장</button></div><p id="recommendation" class="lab-recommendation"></p><div id="results" class="lab-results"></div><p class="lab-hint">처리 시간은 첫 준비 연산 이후의 전체 분석 시간입니다. 녹음 길이보다 빠르게 처리해도 실시간 표시 지연과 같지는 않아요. 예제 F1은 음높이와 타건 시점 ±100ms를 함께 비교한 작은 표본 점수이며, 내 피아노 정확도를 보장하지 않습니다.</p></section>
<section class="lab-card"><div class="lab-section-title"><div><span class="lab-eyebrow">TRY IT LIVE</span><h2>마이크로 바로 들려주기</h2></div><span class="lab-chip">실험 기능</span></div><div class="lab-live-controls"><label>시험할 모델<select id="live-model"><option value="original">Basic Pitch · 원본</option><option value="int8">Basic Pitch · 압축본</option></select></label><button id="live" class="primary-button">라이브 마이크 시작</button><button id="live-stop" class="lab-secondary" hidden>마이크 중지</button></div><p class="lab-hint">준비 완료가 표시되면 연주하세요. 최근 약 2초의 소리를 겹쳐 분석합니다. 입력 문맥 대기와 계산 시간 때문에 표시가 늦을 수 있어요. 현재 악보 연습 화면의 엔진은 자동으로 바뀌지 않습니다.</p><div class="lab-live-readout"><div><small>새로 검출된 음</small><strong id="live-notes">연주 대기</strong></div><div><small>최근 추론 시간</small><strong id="live-time">—</strong></div><div><small>추정 표시 지연</small><strong id="live-delay">—</strong></div></div><meter id="mic-level" min="0" max="1" value="0" aria-label="마이크 입력 크기"></meter><p id="live-status" role="status">이 기기에서 인식 속도와 누락을 확인해 보세요.</p><ol id="live-log" class="lab-live-log" aria-label="검출된 타건 기록"></ol></section>
<footer class="lab-footer"><p>모델 선택은 이 기기의 측정 결과로 결정하세요. 재학습 없이 사용할 수 있는 사전학습 모델입니다.</p><p><a href="https://github.com/spotify/basic-pitch-ts" target="_blank" rel="noreferrer">Spotify Basic Pitch</a> · <a href="./models/NOTICE.txt">모델·추론 엔진 출처</a> · <a href="./lab/NOTICE.txt">피아노 녹음 출처</a></p></footer></main>`;

const $=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T;
const base=new URL('./',location.href).href;
const names:Record<ModelVariant,string>={original:'Basic Pitch · 원본',int8:'Basic Pitch · 압축본'};
const variants:ModelVariant[]=['original','int8'];
type Phase='idle'|'recording'|'comparing'|'loading'|'live';
let phase:Phase='idle',generation=0,client:AiClient|undefined,capture:Capture|undefined;
let clip:Float32Array<ArrayBuffer>|undefined,expected:ExpectedNote[]|undefined,clipName='';
let playerUrl='',liveTimer:ReturnType<typeof setTimeout>|undefined;
interface Row {variant:ModelVariant;info:EngineInfo;result:InferenceResult;scores?:Scores;error?:string}
let rows:Row[]=[],manifest:Record<string,Record<string,{bytes:number;sha256:string}>>={};
let testedThresholds={onset:.5,frame:.4};
const thresholds=()=>({onset:Number($<HTMLInputElement>('onset').value),frame:Number($<HTMLInputElement>('frame').value)});
const backend=()=>$<HTMLSelectElement>('backend').value as Backend;
const bytes=(variant:ModelVariant)=>Object.values(manifest[variant]||{}).reduce((sum,f)=>sum+f.bytes,0);
const ms=(value:number)=>`${Math.round(value).toLocaleString()} ms`;
function setStatus(message:string){$('status').textContent=message;}
function refresh(){
  const busy=phase!=='idle';
  for(const id of ['example','record','file-button','backend','onset','frame','live-model','live'])$<HTMLButtonElement>(id).disabled=busy;
  $<HTMLButtonElement>('compare').disabled=busy||!clip;
  $('cancel').hidden=!busy||phase==='live';$('live-stop').hidden=phase!=='live';
  $('task-progress').hidden=phase!=='comparing'&&phase!=='loading';
  $<HTMLButtonElement>('export').disabled=busy||!rows.length;
}
async function stopResources(){
  if(liveTimer)clearTimeout(liveTimer);liveTimer=undefined;
  const active=capture;capture=undefined;client?.close();client=undefined;
  await active?.stop();$<HTMLMeterElement>('mic-level').value=0;
}
async function cancel(message='테스트를 중단했어요.'){
  generation++;await stopResources();phase='idle';refresh();setStatus(message);$('live-status').textContent=message;
}
function setClip(samples:Float32Array<ArrayBuffer>,name:string,truth?:ExpectedNote[]){
  clip=samples;expected=truth;clipName=name;rows=[];
  $('clip-label').textContent=`${name} · ${(samples.length/SAMPLE_RATE).toFixed(1)}초`;
  if(playerUrl)URL.revokeObjectURL(playerUrl);playerUrl=URL.createObjectURL(wavBlob(samples,SAMPLE_RATE));
  const player=$<HTMLAudioElement>('playback');player.src=playerUrl;player.hidden=false;
  $('results-section').hidden=true;refresh();
}
async function decode(blob:Blob):Promise<Float32Array<ArrayBuffer>>{
  const context=new AudioContext();
  try{
    const audio=await context.decodeAudioData(await blob.arrayBuffer());
    if(audio.duration>12)throw new Error('12초 이하의 짧은 녹음으로 비교해 주세요.');
    const mono=new Float32Array(audio.length);
    for(let ch=0;ch<audio.numberOfChannels;ch++){const channel=audio.getChannelData(ch);for(let i=0;i<mono.length;i++)mono[i]+=channel[i]/audio.numberOfChannels;}
    return resample(mono,audio.sampleRate);
  }finally{await context.close();}
}
async function validateDuration(file:File){
  const audio=new Audio(),url=URL.createObjectURL(file);
  try{
    const duration=await new Promise<number>((resolve,reject)=>{
      const timer=setTimeout(()=>{audio.onloadedmetadata=null;audio.onerror=null;reject(new Error('파일 길이를 확인하지 못했어요. 12초 이하의 WAV 또는 MP3로 다시 저장해 주세요.'));},10000);
      audio.onloadedmetadata=()=>{clearTimeout(timer);resolve(audio.duration);};
      audio.onerror=()=>{clearTimeout(timer);reject(new Error('지원하지 않는 녹음 형식입니다. WAV 또는 MP3를 선택해 주세요.'));};
      audio.preload='metadata';audio.src=url;
    });
    if(!Number.isFinite(duration)||duration>12)throw new Error('12초 이하의 짧은 녹음으로 비교해 주세요.');
  }finally{audio.pause();audio.removeAttribute('src');audio.load();URL.revokeObjectURL(url);}
}
async function readExample(){
  const [audio,truth]=await Promise.all([fetch(new URL('lab/piano-test.wav',base)),fetch(new URL('lab/piano-test.json',base))]);
  if(!audio.ok||!truth.ok)throw new Error('예제 녹음을 불러오지 못했어요. 연결을 확인해 주세요.');
  const metadata=await truth.json();return{samples:await decode(await audio.blob()),name:metadata.name,expected:metadata.expected as ExpectedNote[]};
}
function renderResults(){
  $('results-section').hidden=false;$('results').replaceChildren();
  for(const row of rows){
    const card=document.createElement('article');card.className='lab-result';
    const heading=document.createElement('h3');heading.textContent=names[row.variant];card.append(heading);
    if(row.error){const error=document.createElement('p');error.className='lab-error';error.textContent=row.error;card.append(error);$('results').append(card);continue;}
    const values=[['모델 파일 합계',row.info.modelBytes?`${(row.info.modelBytes/1000000).toFixed(2)} MB`:'용량 정보 없음'],['전체 분석 시간',ms(row.result.inferenceMs)],['오디오 1초당 계산',ms(row.result.inferenceMs/row.result.audioSeconds)],['초기 불러오기 / 첫 준비',`${ms(row.info.loadMs)} / ${ms(row.info.warmupMs)}`],['실제 실행 방식',row.info.backend.toUpperCase()],['타건 / 음높이 기준',`${testedThresholds.onset.toFixed(2)} / ${testedThresholds.frame.toFixed(2)}`]];
    if(row.scores)values.unshift(['예제 타건 F1',`${(row.scores.f1*100).toFixed(1)}%`],['맞은 음 / 놓친 음 / 추가 검출',`${row.scores.matched} / ${row.scores.missed} / ${row.scores.extra}`]);
    else values.unshift(['정확도 점수','개인 녹음 · 정답 정보 없음']);
    const list=document.createElement('dl');for(const [label,value] of values){const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=label;dd.textContent=value;list.append(dt,dd);}card.append(list);
    const detail=document.createElement('details'),summary=document.createElement('summary');summary.textContent=`검출된 타건 ${row.result.notes.length}개 보기`;detail.append(summary);
    const text=document.createElement('p');text.className='lab-detected';text.textContent=row.result.notes.map(n=>`${n.start.toFixed(2)}초 ${noteName(n.midi)} (${Math.round(n.confidence*100)}%)`).join(' · ')||'검출된 음이 없어요.';detail.append(text);card.append(detail);$('results').append(card);
  }
  const good=rows.filter(r=>!r.error);
  if(good.length===2&&good.every(r=>r.scores)){
    const sorted=[...good].sort((a,b)=>b.scores!.f1-a.scores!.f1||a.info.modelBytes-b.info.modelBytes);
    $('recommendation').textContent=`이 예제의 후보: ${names[sorted[0].variant]}. 타건 F1을 먼저 비교하고, 같으면 파일이 작은 모델을 선택했어요. 내 피아노 녹음과 라이브 테스트도 확인해 주세요.`;
    $<HTMLSelectElement>('live-model').value=sorted[0].variant;
  }else $('recommendation').textContent='같은 녹음을 들어 보면서 검출된 음과 누락을 비교하세요. 정답 정보가 없는 녹음의 정확도를 자동으로 매기지 않습니다.';
}
async function compare(){
  if(!clip||phase!=='idle')return;
  phase='comparing';$<HTMLProgressElement>('task-progress').value=0;refresh();const attempt=++generation;rows=[];renderResults();
  const selectedBackend=backend(),settings=thresholds(),sound=new Float32Array(clip),truth=expected?.map(n=>({...n}));
  testedThresholds={...settings};
  try{
    for(const [index,variant] of variants.entries()){
      if(attempt!==generation)return;
      client?.close();client=new AiClient();setStatus(`${names[variant]} · 모델을 불러오고 첫 연산을 준비해요…`);
      try{
        const info=await client.load(variant,selectedBackend,base);info.modelBytes=bytes(variant);
        setStatus(`${names[variant]} · 같은 녹음을 분석하고 있어요…`);
        const result=await client.infer(new Float32Array(sound),settings,false,value=>{$<HTMLProgressElement>('task-progress').value=(index+value)/2;});
        if(attempt!==generation)return;
        rows.push({variant,info,result,scores:truth?scoreNotes(result.notes,truth):undefined});
      }catch(error){
        if(attempt!==generation)return;
        rows.push({variant,info:{backend:selectedBackend,loadMs:0,warmupMs:0,weightsBytes:0,modelBytes:bytes(variant)},result:{notes:[],inferenceMs:0,audioSeconds:sound.length/SAMPLE_RATE,windows:0},error:(error as Error).message});
      }
      renderResults();
    }
    setStatus('비교가 끝났어요. 검출 음을 확인하고 라이브 마이크로 시험해 보세요.');
  }catch(error){if(attempt===generation)setStatus(errorText(error));}
  finally{
    if(attempt===generation){await stopResources();phase='idle';refresh();}
  }
}
async function record(){
  if(phase!=='idle')return;
  phase='recording';refresh();const attempt=++generation;const chunks:Float32Array[]=[];let count=0,finishing=false;
  setStatus('마이크를 허용하면 바로 8초 동안 녹음해요. 피아노를 연주해 주세요.');$<HTMLAudioElement>('playback').pause();
  async function finish(){
    if(finishing||attempt!==generation)return;finishing=true;
    const rate=capture?.sampleRate||44100;await stopResources();
    if(attempt!==generation)return;
    const joined=new Float32Array(Math.min(count,Math.round(rate*8)));let at=0;
    for(const chunk of chunks){const length=Math.min(chunk.length,joined.length-at);if(length<=0)break;joined.set(chunk.subarray(0,length),at);at+=length;}
    phase='idle';setClip(resample(joined,rate),'내 피아노 녹음');setStatus('녹음했어요. 같은 소리로 두 모델을 비교해 보세요.');
  }
  try{
    const opened=await captureAudio(chunk=>{
      if(attempt!==generation||finishing)return;chunks.push(chunk);count+=chunk.length;
      const elapsed=count/(capture?.sampleRate||44100);setStatus(`녹음 중 ${Math.min(8,elapsed).toFixed(1)} / 8초 · 피아노를 연주해 주세요.`);
      if(elapsed>=8)void finish();
    },()=>void cancel('마이크 연결이 끊어져 녹음을 중단했어요.'));
    if(attempt!==generation){await opened.stop();return;}capture=opened;
  }catch(error){if(attempt===generation)await cancel(errorText(error));}
}
function errorText(error:unknown){return error instanceof Error&&error.name==='NotAllowedError'?'마이크 권한을 허용해 주세요.':error instanceof Error?error.message:String(error);}
async function live(){
  if(phase!=='idle')return;phase='live';refresh();const attempt=++generation;
  const variant=$<HTMLSelectElement>('live-model').value as ModelVariant,selectedBackend=backend(),settings=thresholds();
  let ring=new Float32Array(1),filled=0,ready=false,analyzedEnd=-Infinity;
  const clock=new LiveChunkClock(),ledger=new LiveNoteLedger();$('live-log').replaceChildren();$<HTMLAudioElement>('playback').pause();
  $('live-notes').textContent='연주 대기';$('live-time').textContent='—';$('live-delay').textContent='—';
  $('live-status').textContent='모델을 준비하고 있어요. 준비 완료가 표시되면 연주해 주세요.';
  try{
    const opened=await captureAudio((chunk,time)=>{
      if(attempt!==generation||!ready)return;
      if(!capture)return;
      const timing=clock.accept(chunk.length,capture.sampleRate,time.endTime,capture.currentTime);
      if(!timing.accepted){
        if(capture.currentTime-time.endTime>.35)$('live-status').textContent='오디오 전달이 밀려 오래된 입력을 건너뛰었어요. 반복되면 다른 실행 방식을 시험해 주세요.';
        return;
      }
      if(timing.reset){ring.fill(0);filled=0;}
      const length=Math.min(chunk.length,ring.length);ring.copyWithin(0,length);ring.set(chunk.subarray(chunk.length-length),ring.length-length);
      filled=Math.min(ring.length,filled+length);
      const rms=Math.sqrt(chunk.reduce((sum,v)=>sum+v*v,0)/chunk.length);$<HTMLMeterElement>('mic-level').value=Math.min(1,rms*12);
    },()=>void cancel('마이크 연결이 중단되었어요.'));
    if(attempt!==generation){await opened.stop();return;}capture=opened;ring=new Float32Array(Math.ceil(opened.sampleRate*2.1));
    client=new AiClient();const info=await client.load(variant,selectedBackend,base);
    if(attempt!==generation)return;ready=true;
    $('live-status').textContent=`준비 완료 · ${names[variant]} / ${info.backend.toUpperCase()} · 피아노를 연주하세요.`;setStatus('라이브 마이크 시험 중이에요.');
    async function tick(){
      if(attempt!==generation||!client||!capture)return;
      try{
        if(filled/capture.sampleRate<.3){liveTimer=setTimeout(()=>void tick(),100);return;}
        const rate=capture.sampleRate,endTime=clock.endTime;
        if(endTime===undefined){liveTimer=setTimeout(()=>void tick(),100);return;}
        if(endTime<=analyzedEnd){liveTimer=setTimeout(()=>void tick(),100);return;}
        analyzedEnd=endTime;
        const recent=resample(ring.subarray(ring.length-filled),rate),window=new Float32Array(WINDOW_SAMPLES);
        const tail=recent.subarray(Math.max(0,recent.length-WINDOW_SAMPLES));window.set(tail,WINDOW_SAMPLES-tail.length);
        const offset=endTime-WINDOW_SAMPLES/SAMPLE_RATE;
        const result=await client.infer(window,settings,true);
        if(attempt!==generation)return;
        $('live-time').textContent=ms(result.inferenceMs);
        const fresh=ledger.accept(result.notes,offset,endTime,clock.origin??0);
        for(const candidate of fresh){
          const item=document.createElement('li');item.textContent=`${(candidate.start-(clock.origin??0)).toFixed(2)}초 · ${noteName(candidate.midi)} · ${Math.round(candidate.confidence*100)}%`;$('live-log').prepend(item);
        }
        while($('live-log').children.length>24)$('live-log').lastElementChild?.remove();
        if(fresh.length){$('live-notes').textContent=fresh.map(n=>noteName(n.midi)).join(' · ');const newest=Math.max(...fresh.map(n=>n.start));$('live-delay').textContent=ms(displayDelayMs(capture.currentTime,newest));}
        liveTimer=setTimeout(()=>void tick(),180);
      }catch(error){if(attempt===generation)await cancel(errorText(error));}
    }
    void tick();
  }catch(error){if(attempt===generation)await cancel(errorText(error));}
}
$('example').onclick=async()=>{
  if(phase!=='idle')return;phase='loading';refresh();const attempt=++generation;setStatus('실제 피아노 예제를 불러오고 있어요…');
  try{const example=await readExample();if(attempt!==generation)return;phase='idle';setClip(example.samples,example.name,example.expected);await compare();}
  catch(error){if(attempt===generation){phase='idle';refresh();setStatus(errorText(error));}}
};
$('record').onclick=()=>void record();$('compare').onclick=()=>void compare();$('live').onclick=()=>void live();
$('cancel').onclick=()=>void cancel();$('live-stop').onclick=()=>void cancel('라이브 마이크를 중지했어요.');
$('file-button').onclick=()=>$('audio-file').click();
$('audio-file').onchange=async()=>{
  const input=$<HTMLInputElement>('audio-file'),file=input.files?.[0];if(!file)return;
  if(phase!=='idle'){input.value='';return;}
  if(file.size>20000000){setStatus('20MB 이하의 파일을 선택해 주세요.');return;}
  phase='loading';refresh();const attempt=++generation;
  try{await validateDuration(file);if(attempt!==generation)return;const samples=await decode(file);if(attempt!==generation)return;phase='idle';setClip(samples,file.name);setStatus('녹음을 열었어요. 두 모델을 비교해 보세요.');}
  catch(error){if(attempt===generation){phase='idle';refresh();setStatus(errorText(error));}}
  finally{input.value='';}
};
for(const id of ['onset','frame'])$(id).oninput=()=>$(id+'-value').textContent=Number($<HTMLInputElement>(id).value).toFixed(2);
$('export').onclick=()=>{
  const data={version:'0.3.1',createdAt:new Date().toISOString(),userAgent:navigator.userAgent,clip:clipName,groundTruth:expected||null,thresholds:testedThresholds,rows};
  const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
  const link=document.createElement('a');link.href=url;link.download='note-follower-model-test.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
};
document.addEventListener('visibilitychange',()=>{if(document.hidden&&phase!=='idle')void cancel('앱을 벗어나 테스트를 중단했어요.');});
window.addEventListener('pagehide',()=>{generation++;void stopResources();if(playerUrl)URL.revokeObjectURL(playerUrl);});
void fetch(new URL('models/manifest.json',base)).then(r=>{if(!r.ok)throw new Error('manifest');return r.json();}).then(data=>{manifest=data.models;for(const variant of variants)$('size-'+variant).textContent=`${(bytes(variant)/1000000).toFixed(2)} MB`;}).catch(()=>setStatus('모델 용량 정보를 불러오지 못했어요. 새로고침해 주세요.'));
registerSW({immediate:true,onNeedRefresh(){setStatus('새 버전이 준비됐어요. 테스트를 마친 뒤 앱과 브라우저 탭을 완전히 닫았다 다시 열어 주세요.');}});
refresh();
