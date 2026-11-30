import './style.css';
import { registerSW } from 'virtual:pwa-register';
import { parseScore, readScoreFile, noteName, type Hand, type Score } from './score';
import { ScoreFollower } from './follower';
import { connectMicrophone, connectMidi, type InputConnection } from './audio';
import { Notation } from './notation';
import { demoXml } from './demo';
import type { MicrophoneState } from './microphone';
import { defaultPitchOptions, type PitchOptions } from './pitch';

const icon = (name: string, size = 20) => {
  const paths: Record<string,string> = {
    music: '<path d="M9 18V5l12-2v13M9 9l12-2"/><ellipse cx="6" cy="18" rx="3" ry="3"/><ellipse cx="18" cy="16" rx="3" ry="3"/>',
    upload: '<path d="M12 16V3m-5 5 5-5 5 5M4 16v5h16v-5"/>',
    play: '<path d="m8 5 11 7-11 7z"/>',
    pause: '<path d="M8 5v14M16 5v14"/>',
    reset: '<path d="M3 11a9 9 0 1 1 2 7M3 4v7h7"/>',
    mic: '<rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3m-4 0h8"/>',
    check: '<path d="m5 12 4 4L19 6"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 8a2.5 2.5 0 1 1 4 2c-1.5 1-1.5 1-1.5 3m0 3v.1"/>',
    expand: '<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/>',
    piano: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16m6-16v16M7 4v8m10-8v8"/>',
    leaf: '<path d="M20 4C7 1 0 11 7 17c7 7 16-2 13-13ZM6 19l9-10"/>',
  };
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.music}</svg>`;
};
document.querySelector<HTMLDivElement>('#app')!.innerHTML = `
  <header class="app-header"><a class="brand" href="./" aria-label="Note Follower 홈"><span class="brand-symbol">${icon('music',24)}</span><span>note<span class="brand-light">follower</span><span class="beta">BETA</span></span></a><div class="header-actions"><span class="local-tag">${icon('leaf',16)} 기기 안에서만 듣고 분석해요</span><button id="apply-update" class="text-button" hidden>새 버전 적용</button><button id="install" class="text-button">앱 설치</button><button id="help" class="icon-button" aria-label="사용 방법">${icon('help')}</button></div></header>
  <main class="workspace"><aside class="sidebar"><div class="sidebar-top"><div class="eyebrow">MY PRACTICE ROOM</div><h1>나의 속도로,<br>한 음씩.</h1><p>악보가 당신의 연주를 기다려요.</p></div>
    <button id="upload" class="upload-button">${icon('upload')} 악보 불러오기<span>MusicXML · MXL</span></button><input id="file" type="file" accept=".musicxml,.xml,.mxl" hidden>
    <div class="section-label">나의 악보 <span id="library-count">01</span></div><button id="demo" class="piece active"><span class="piece-art">♬</span><span><strong>Ode to Joy</strong><small>Beethoven · 연습용 악보</small></span><span class="piece-selected">${icon('check',16)}</span></button><button id="saved" class="piece" hidden><span class="piece-art custom">♫</span><span><strong id="saved-title">내 악보</strong><small>불러온 MusicXML</small></span></button>
    <div class="practice-note"><span>${icon('leaf',22)}</span><h3>빠르기보다, 나의 흐름.</h3><p>멈추면 악보도 함께 멈춰요.<br>틀린 음을 고쳐도, 그대로 이어가도<br>당신의 연주를 따라갑니다.</p></div><div class="sidebar-footer">MADE FOR YOUR OWN TEMPO</div></aside>
    <section class="practice"><div class="practice-heading"><div><div class="eyebrow">PIANO PRACTICE</div><h2 id="score-title">Ode to Joy</h2><p id="score-composer">Ludwig van Beethoven</p></div><span class="mode-badge">${icon('music',16)} 연주 따라가기</span></div>
      <div class="control-bar"><div class="input-control"><span class="control-icon">${icon('mic')}</span><label for="input">연주 입력</label><select id="input"><option value="mic">마이크 · 베타</option><option value="midi">MIDI 피아노</option><option value="screen">화면 건반 · 체험</option></select></div><div class="control-divider"></div><div class="hand-control"><label for="hand">연습할 손</label><select id="hand"><option value="right">오른손</option><option value="both">양손</option><option value="left">왼손</option></select></div><button id="start" class="primary-button">${icon('play',17)} 연습 시작</button><button id="reset" class="icon-button" aria-label="처음부터 다시 연습" title="처음부터">${icon('reset')}</button></div>
      <div id="notice" class="notice" role="status" hidden></div>
      <div class="score-card"><div class="score-toolbar"><div class="connection"><span id="connection-dot" class="connection-dot"></span><span id="connection-text">시작을 눌러 마이크를 연결하세요</span></div><div class="sheet-actions"><label class="sr-only" for="zoom">악보 확대</label><select id="zoom" aria-label="악보 확대"><option value="0.8">80%</option><option value="1" selected>100%</option><option value="1.2">120%</option><option value="1.4">140%</option></select><button id="expand" class="icon-button" aria-label="악보 크게 보기">${icon('expand',17)}</button></div></div>
        <div class="score-location"><span><strong id="measure-label">1</strong><span class="muted"> / <span id="measure-total">16</span> 마디</span></span><span class="legend"><i class="legend-dot correct"></i>맞은 음 <i class="legend-dot error"></i>틀린 음 <i class="legend-dot skipped"></i>건너뛴 음</span></div>
        <div class="sheet-scroll" tabindex="0" aria-label="피아노 악보, 연주 위치에 따라 자동으로 스크롤됩니다"><div id="notation"></div><div id="loading" class="loading">악보를 준비하고 있어요…</div></div>
        <div class="progress-track" role="progressbar" aria-label="악보 진행률" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><span id="progress"></span></div>
        <div class="score-bottom"><div class="status-symbol" id="status-symbol">${icon('music',20)}</div><div class="status-copy" aria-live="polite" aria-atomic="true"><strong id="status-title">준비되면, 첫 음을 들려주세요</strong><span id="status-description">연습 시작을 누르면 연주를 듣기 시작해요.</span></div><div class="next-note"><small>다음 음</small><strong id="expected">E4</strong></div></div>
      </div>
      <div class="under-score"><div class="jump-control"><label for="measure">마디 이동</label><select id="measure" aria-label="연습 시작 마디"></select></div><span><strong id="played-count">0</strong>음 진행 <span class="stat-divider">/</span> <strong id="mistake-count">0</strong>곳 다시 연습</span><button id="sensitivity-toggle" class="text-button">마이크 감도</button></div>
      <div id="sensitivity-panel" class="sensitivity" hidden><div class="mic-options"><label for="mic-mode">인식 방식 <select id="mic-mode"><option value="auto">악보에 맞게 자동</option><option value="single">한 음씩 · 선율</option><option value="chord">화음 · 실험</option></select></label><button id="calibrate" class="text-button">주변 소음 다시 측정</button></div><p id="mic-status" role="status">시작하면 주변 소음을 자동 측정해요.</p><label for="sensitivity">소음 문턱 <input id="sensitivity" type="range" min="1" max="20" value="4"> <span id="threshold-label">보통</span></label><meter id="level" min="0" max="1" value="0" aria-label="마이크 입력 크기"></meter><p>시작 후 약 1초는 건반을 누르지 마세요. 휴대폰을 피아노 옆의 안정된 곳에 두고 스피커·진동·건반 충격을 피하세요. 작은 타건을 놓치면 문턱을 낮추고, 주변 소리에 반응하면 높여 주세요. 화음·페달을 사용한 연주는 아직 실험 기능입니다.</p></div>
      <section class="keyboard-card"><div class="keyboard-heading"><div>${icon('piano',19)} <strong>건반 가이드</strong><span>초록 테두리가 다음 음이에요</span></div><span id="detected">입력 대기</span></div><div id="keyboard" class="keyboard" aria-label="체험용 피아노 건반"></div><p class="keyboard-caption">화면 건반은 ‘화면 건반 · 체험’을 선택하고 시작하면 연주할 수 있어요. 화음은 손가락을 함께 눌러 주세요.</p></section>
      <footer class="practice-footer"><span>정해진 속도 없이, 연주하는 만큼만.</span><span>Note Follower 0.3 · AI 테스트 추가</span></footer>
    </section></main>
  <dialog id="help-dialog"><div class="dialog-heading"><h2>나의 연주를 따라오는 악보</h2><button id="close-help" class="icon-button" aria-label="닫기">×</button></div><ol><li><strong>악보를 준비해요.</strong> 예제 곡으로 시작하거나 .musicxml, .xml, .mxl 파일을 불러오세요. 오른손·왼손은 보표 기준이며, 여러 파트 악보에서는 첫째·둘째 파트를 사용해요.</li><li><strong>입력을 선택해요.</strong> 마이크, 지원 브라우저의 MIDI 피아노, 또는 화면 건반으로 시작할 수 있어요. 마이크를 시작한 뒤 약 1초 동안은 건반을 누르지 마세요. 주변 소음을 자동 측정해요. 마이크 화음 인식은 실험 단계예요. 정확한 양손 연습에는 MIDI 입력을 사용해 주세요.</li><li><strong>나의 속도로 연주해요.</strong> 음을 누르지 않으면 악보가 기다려요. 틀린 음은 빨간색으로 표시하고, 올바른 음을 누르면 다시 진행해요. 화음은 240 ms 안에 모두 눌러 주세요.</li><li><strong>계속 연주해도 괜찮아요.</strong> 현재 위치 뒤 16개 연주 지점 안에서 두 지점이 연속으로 일치하면 새 위치로 합류해요. 한 번의 우연한 일치로 건너뛰지 않아요. 더 멀리 이동하려면 마디 이동을 사용하세요.</li></ol><p>쉼표와 붙임줄은 새로운 타건을 요구하지 않아요. 반복기호는 적힌 순서대로 연습해요. 마디 이동과 손 변경은 연습 기록을 초기화해요.</p><p>휴대기기에서 마이크는 HTTPS 연결이 필요해요. MIDI 지원 여부는 브라우저에 따라 달라요. 마이크 음성과 악보를 서버로 전송하지 않아요. 기기를 잠그거나 앱을 벗어나면 연습이 일시 정지돼요.</p><div class="install-tip"><strong>홈 화면에 설치하기</strong><p>Android: 브라우저 메뉴의 ‘앱 설치’. iPhone·iPad: Safari 공유 메뉴의 ‘홈 화면에 추가’. 처음 접속한 뒤에는 앱과 예제 악보를 오프라인에서도 사용할 수 있어요.</p></div></dialog>
  <div id="toast" class="toast" role="status" hidden></div>`;

const aiLink=document.createElement('a');
aiLink.href='./model-lab.html';aiLink.textContent='AI 테스트';aiLink.className='app-ai-link';
document.querySelector('.header-actions')!.prepend(aiLink);
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
let score: Score;
let follower: ScoreFollower;
let currentXml = demoXml();
let savedXml = '';
let connection: InputConnection | null = null;
let running = false, connecting = false, loading = true;
let generation = 0;
let wakeLock: { release(): Promise<void> } | null = null;
let lastNotes: number[] = [];
let scorePitchOptions: PitchOptions = { ...defaultPitchOptions };
let clearKeys: ReturnType<typeof setTimeout> | undefined;
let screenTimer: ReturnType<typeof setTimeout> | undefined;
const screenBatch = new Set<number>();
const notation = new Notation($('notation'));
const hand = () => $('hand') as HTMLSelectElement;
const input = () => $('input') as HTMLSelectElement;
const toast = (message: string) => { $('toast').textContent = message; $('toast').hidden = false; window.setTimeout(() => $('toast').hidden = true, 6000); };
const getZoom = () => Number(($('zoom') as HTMLSelectElement).value);
const keyButtons = new Map<number, HTMLButtonElement>();

function buildKeyboard() {
  const expected = follower && !follower.done ? follower.events[follower.position].pitches : [64];
  const lowest = Math.min(...expected, 60), highest = Math.max(...expected, 72);
  const start = Math.max(21, Math.floor(lowest / 12) * 12), end = Math.min(108, Math.max(start + 24, Math.ceil(highest / 12) * 12));
  $('keyboard').replaceChildren(); keyButtons.clear();
  let white = 0;
  const blacks: {button: HTMLButtonElement; white: number}[] = [];
  for (let midi = start; midi <= end; midi++) {
    const black = [1,3,6,8,10].includes(midi % 12);
    const button = document.createElement('button');
    button.className = `piano-key ${black ? 'black' : 'white'}`;
    button.type = 'button'; button.setAttribute('aria-label', `${noteName(midi)} 연주`);
    button.innerHTML = `<span>${noteName(midi)}</span>`;
    if (black) blacks.push({button,white}); else white++;
    button.addEventListener('pointerdown', event => { event.preventDefault(); screenNote(midi); });
    button.addEventListener('click', event => { if (event.detail === 0) screenNote(midi); });
    button.addEventListener('keydown', event => { if (event.code === 'Space' || event.code === 'Enter') { event.preventDefault(); if (!event.repeat) screenNote(midi); } });
    keyButtons.set(midi, button); $('keyboard').append(button);
  }
  $('keyboard').style.setProperty('--white-count', String(white));
  blacks.forEach(({button,white: offset}) => button.style.left = `calc(${offset} * 100% / ${white} - 100% / ${white} * .31)`);
  paintKeys();
}
let synth: AudioContext | undefined;
function screenNote(midi: number) {
  if (!running || input().value !== 'screen') { toast('화면 건반 · 체험을 선택하고 연습을 시작해 주세요.'); return; }
  try {
    synth ||= new AudioContext(); void synth.resume();
    const oscillator = synth.createOscillator(), gain = synth.createGain();
    oscillator.type = 'triangle'; oscillator.frequency.value = 440 * 2 ** ((midi - 69) / 12);
    gain.gain.setValueAtTime(.12, synth.currentTime); gain.gain.exponentialRampToValueAtTime(.001, synth.currentTime + .6);
    oscillator.connect(gain).connect(synth.destination); oscillator.start(); oscillator.stop(synth.currentTime + .65);
  } catch { /* Silent tactile input is still useful if audio output is unavailable. */ }
  screenBatch.add(midi);
  if (!screenTimer) screenTimer = setTimeout(() => { receive([...screenBatch]); screenBatch.clear(); screenTimer = undefined; }, 55);
}
function paintKeys() {
  const expected = follower && !follower.done ? follower.events[follower.position].pitches : [];
  keyButtons.forEach((button,midi) => {
    button.classList.toggle('expected-key', expected.includes(midi));
    button.classList.toggle('pressed-key', lastNotes.includes(midi));
    button.classList.toggle('wrong-key', lastNotes.includes(midi) && ['wrong','searching'].includes(follower?.status));
  });
}
function receive(notes: number[]) {
  if (!running || loading || follower.done) return;
  lastNotes = notes;
  follower.accept(notes, performance.now());
  $('detected').textContent = notes.map(noteName).join(' · ');
  update();
  clearTimeout(clearKeys); clearKeys = setTimeout(() => { lastNotes = []; paintKeys(); }, 500);
  if (follower.done) { stop(); update(); }
}

function update(scroll = true) {
  if (!score || !follower) return;
  const event = follower.events[Math.min(follower.position, follower.events.length - 1)];
  $('measure-label').textContent = event.measure;
  $('measure-total').textContent = String(score.measures);
  ($('measure') as HTMLSelectElement).value = String(event.measureIndex);
  $('expected').textContent = follower.done ? '✓' : event.pitches.map(noteName).join(' · ');
  $('played-count').textContent = String(follower.position);
  $('mistake-count').textContent = String(follower.errors.size);
  const percent = Math.round(100 * follower.position / follower.events.length);
  $('progress').style.width = `${percent}%`;
  document.querySelector('.progress-track')!.setAttribute('aria-valuenow', String(percent));
  const messages: Record<string,[string,string]> = {
    waiting: [running ? '첫 음을 기다리고 있어요' : '준비되면, 첫 음을 들려주세요', running ? '연주하는 만큼만 악보가 움직여요.' : '연습 시작을 누르면 연주를 듣기 시작해요.'],
    correct: ['좋아요, 나의 속도로 계속해요', '다음 음을 연주할 때까지 이 자리에서 기다릴게요.'],
    wrong: ['괜찮아요. 이 음을 다시 들려주세요', '다시 맞게 연주하거나, 이어지는 구절을 계속 연주해 보세요.'],
    partial: ['화음의 나머지 음을 기다려요', '표시된 음을 함께 눌러 주세요.'],
    searching: ['이어지는 연주를 확인하고 있어요', '다음 음까지 맞으면 연주 중인 위치로 합류해요.'],
    recovered: ['이어지는 연주를 찾았어요', '지금 연주하는 위치에서 계속할게요.'],
    complete: ['마지막 음까지, 잘 마쳤어요', '다시 연습하거나 다른 악보를 불러와 보세요.'],
  };
  const [title, description] = messages[follower.status];
  if ($('status-title').textContent !== title) $('status-title').textContent = title;
  if ($('status-description').textContent !== description) $('status-description').textContent = description;
  $('status-symbol').innerHTML = icon(['correct','recovered','complete'].includes(follower.status) ? 'check' : 'music');
  document.querySelector('.score-bottom')!.setAttribute('data-state', follower.status);
  notation.update(follower.position, follower.marks, scroll);
  if (!follower.done && event.pitches.some(p => !keyButtons.has(p))) buildKeyboard(); else paintKeys();
}
function setConnected(message: string, active: boolean) {
  $('connection-text').textContent = message; $('connection-dot').classList.toggle('connected', active);
}
function microphoneOptions(): PitchOptions {
  const mode = ($('mic-mode') as HTMLSelectElement).value;
  return { ...scorePitchOptions, polyphonic: mode === 'chord' || (mode === 'auto' && scorePitchOptions.polyphonic) };
}
function microphoneState(state: MicrophoneState) {
  const messages = {
    calibrating: '주변 소음 측정 중 · 약 1초 동안 건반을 누르지 마세요',
    quiet: '마이크 준비됨 · 새 타건을 기다려요',
    listening: '피아노 소리를 확인하고 있어요',
    uncertain: '소리는 들리지만 음높이가 불명확해요 · 가까이 두거나 소음 문턱을 조정해 주세요',
    clipping: '입력 소리가 너무 커요 · 휴대폰을 피아노에서 조금 멀리 두세요',
  };
  const message = messages[state.phase];
  if ($('mic-status').textContent !== message) $('mic-status').textContent = message;
  if ($('connection-text').textContent !== message) setConnected(message, state.phase !== 'calibrating');
}
function refreshControls() {
  const busy = loading || connecting;
  $('start').innerHTML = connecting ? '연결 중…' : running ? `${icon('pause',17)} 일시 정지` : `${icon('play',17)} 연습 시작`;
  for (const id of ['start','reset','hand','input','upload','demo','saved','measure','zoom']) ($<HTMLButtonElement>(id)).disabled = busy;
  input().disabled = busy || running;
  hand().disabled = busy || running;
}
function stop() {
  generation++; running = false; connecting = false;
  connection?.stop(); connection = null;
  if (screenTimer) clearTimeout(screenTimer); screenTimer = undefined; screenBatch.clear();
  follower?.clearEvidence();
  if (wakeLock) void wakeLock.release().catch(() => {}); wakeLock = null;
  setConnected('일시 정지 · 다시 시작하면 이 위치에서 이어가요', false);
  refreshControls();
}
async function start() {
  if (running) { stop(); return; }
  if (connecting || loading) return;
  if (follower.done) { follower.reset(); update(false); }
  connecting = true; const attempt = ++generation; refreshControls();
  try {
    let opened: InputConnection | null = null;
    if (input().value === 'mic') {
      opened = await connectMicrophone(receive, value => { ($('level') as HTMLMeterElement).value = value; }, () => Number(($('sensitivity') as HTMLInputElement).value) / 4,
        () => { stop(); toast('마이크가 중단되어 일시 정지했어요. 시작을 눌러 다시 연결해 주세요.'); }, microphoneOptions, microphoneState);
    } else if (input().value === 'midi') {
      opened = await connectMidi(receive, names => setConnected(names.length ? names.join(' · ') : 'MIDI 피아노를 연결해 주세요', names.length > 0));
    } else setConnected('화면 건반 체험 중 · 아래 건반을 눌러 보세요', true);
    if (generation !== attempt || document.hidden) { opened?.stop(); return; }
    connection = opened; running = true;
    const nav = navigator as unknown as { wakeLock?: { request(type: string): Promise<{ release(): Promise<void> }> } };
    void nav.wakeLock?.request('screen').then(lock => { if (running) wakeLock = lock; else void lock.release(); }).catch(() => {});
    update(false);
  } catch (error) {
    const name = (error as Error).name;
    toast(name === 'NotAllowedError' ? '마이크 또는 MIDI 권한이 허용되지 않았어요. 브라우저의 사이트 권한을 확인해 주세요.' : name === 'NotFoundError' ? '마이크를 찾지 못했어요. 기기 연결을 확인해 주세요.' : (error as Error).message);
    setConnected('입력을 연결하지 못했어요 · 다시 시도해 주세요', false);
  } finally { if (generation === attempt) { connecting = false; refreshControls(); } }
}

async function load(xml: string, isSaved = false) {
  stop(); loading = true; refreshControls(); $('loading').hidden = false;
  const previousScore = score;
  try {
    const next = parseScore(xml, hand().value as Hand);
    await notation.load(next);
    score = next; currentXml = xml; follower = new ScoreFollower(score.events);
    const pitches = score.events.flatMap(e => e.pitches);
    scorePitchOptions = {
      polyphonic: score.events.some(e => e.pitches.length > 1),
      minMidi: Math.max(21, pitches.reduce((a,b) => Math.min(a,b),108) - 12),
      maxMidi: Math.min(108, pitches.reduce((a,b) => Math.max(a,b),21) + 12),
    };
    if (getZoom() !== 1) notation.render(score.events, getZoom());
    $('score-title').textContent = score.title; $('score-composer').textContent = score.composer;
    $('notice').textContent = score.notices.join(' '); $('notice').hidden = !score.notices.length;
    $('demo').classList.toggle('active', !isSaved); $('saved').classList.toggle('active', isSaved);
    const measureSelect = $('measure') as HTMLSelectElement; measureSelect.replaceChildren();
    const unique = new Map(score.events.map(e => [e.measureIndex, e.measure]));
    unique.forEach((number,index) => { const option = document.createElement('option'); option.value = String(index); option.textContent = `${number} 마디`; measureSelect.append(option); });
    buildKeyboard(); lastNotes = []; $('detected').textContent = '입력 대기';
    document.querySelector('.sheet-scroll')!.scrollTop = 0;
    update(false); setConnected('시작을 눌러 연주 입력을 연결하세요', false);
  } catch (error) {
    if (previousScore) { await notation.load(previousScore); notation.render(previousScore.events, getZoom()); update(false); }
    throw error;
  } finally { loading = false; $('loading').hidden = true; refreshControls(); }
}

$('start').onclick = () => void start();
$('reset').onclick = () => { stop(); follower.reset(); update(); };
$('upload').onclick = () => $('file').click();
$('file').onchange = async event => {
  const fileInput = event.target as HTMLInputElement, file = fileInput.files?.[0];
  if (!file) return;
  try {
    const xml = await readScoreFile(file);
    await load(xml, true); savedXml = xml; showSaved();
    try { localStorage.setItem('nf-score', xml); } catch { toast('악보를 열었어요. 저장 공간이 부족해 이 기기에 보관하지 못했어요.'); }
  } catch (error) { toast((error as Error).message); }
  fileInput.value = '';
};
$('demo').onclick = () => void load(demoXml()).catch(error => toast(error.message));
$('saved').onclick = () => void load(savedXml, true).catch(error => toast(error.message));
let previousHand = hand().value;
hand().onchange = async () => {
  try { await load(currentXml, $('saved').classList.contains('active')); previousHand = hand().value; }
  catch (error) { hand().value = previousHand; toast((error as Error).message); }
};
$('measure').onchange = () => { stop(); const index = follower.events.findIndex(e => e.measureIndex === Number(($('measure') as HTMLSelectElement).value)); follower.reset(index); update(); };
$('zoom').onchange = () => { notation.render(score.events, getZoom()); update(false); };
$('calibrate').onclick = () => {
  if (running && input().value === 'mic') { follower.clearEvidence(); connection?.calibrate?.(); }
  else toast('마이크 입력으로 연습을 시작한 뒤 다시 측정할 수 있어요.');
};
$('mic-mode').onchange = () => {
  follower?.clearEvidence();
  if (running && input().value === 'mic') connection?.calibrate?.();
};
$('sensitivity-toggle').onclick = () => $('sensitivity-panel').hidden = !$('sensitivity-panel').hidden;
$('sensitivity').oninput = () => { const value = Number(($('sensitivity') as HTMLInputElement).value); $('threshold-label').textContent = value < 4 ? '낮음' : value > 10 ? '높음' : '보통'; };
$('help').onclick = () => ($('help-dialog') as HTMLDialogElement).showModal();
$('close-help').onclick = () => ($('help-dialog') as HTMLDialogElement).close();
$('help-dialog').onclick = event => { if (event.target === $('help-dialog')) { const rect = $('help-dialog').getBoundingClientRect(); if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) ($('help-dialog') as HTMLDialogElement).close(); } };
$('expand').onclick = () => { document.querySelector('.score-card')!.classList.toggle('expanded'); window.dispatchEvent(new Event('resize')); };
document.addEventListener('keydown', event => { if (event.key === 'Escape' && document.querySelector('.score-card.expanded')) { document.querySelector('.score-card')!.classList.remove('expanded'); window.dispatchEvent(new Event('resize')); } });
document.addEventListener('visibilitychange', () => { if (document.hidden && (running || connecting)) { stop(); toast('앱을 벗어나 연습을 일시 정지했어요.'); } });
window.addEventListener('pagehide', stop);
let resizeTimer: ReturnType<typeof setTimeout>;
let previousWidth = 0;
new ResizeObserver(entries => {
  const width = Math.round(entries[0].contentRect.width);
  if (Math.abs(width - previousWidth) < 3) return;
  previousWidth = width; clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { if (score && !loading) { notation.render(score.events, getZoom()); update(false); } }, 180);
}).observe($('notation'));
function showSaved() {
  if (!savedXml) return;
  try { const saved = parseScore(savedXml); $('saved-title').textContent = saved.title; $('saved').hidden = false; $('library-count').textContent = '02'; }
  catch { savedXml = ''; }
}
interface InstallEvent extends Event { prompt(): Promise<void> }
let installPrompt: InstallEvent | undefined;
window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); installPrompt = event as InstallEvent; });
$('install').onclick = () => { if (installPrompt) { void installPrompt.prompt(); installPrompt = undefined; } else ($('help-dialog') as HTMLDialogElement).showModal(); };
const updateSW = registerSW({
  immediate: true,
  onNeedRefresh() { $('apply-update').hidden = false; toast('인식 개선 버전이 준비됐어요. 새 버전 적용을 눌러 주세요.'); },
  onOfflineReady() { toast('오프라인 사용 준비가 끝났어요.'); },
});
$('apply-update').onclick = () => { stop(); void updateSW(true); };
try { savedXml = localStorage.getItem('nf-score') || ''; } catch { /* Storage may be disabled. */ }
showSaved();
void load(currentXml).catch(error => { toast(`악보를 준비하지 못했어요: ${error.message}`); $('loading').textContent = '악보를 불러오지 못했어요. 새로고침해 주세요.'; $('loading').hidden = false; });
