// ===== core: storage, audio, router, helpers =====
const LS={get(k,d){try{const v=localStorage.getItem(k);return v?JSON.parse(v):d}catch(e){return d}},set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}}};
const $=id=>document.getElementById(id);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const rnd=(a,b)=>a+Math.floor(Math.random()*(b-a+1));
const choice=a=>a[Math.floor(Math.random()*a.length)];
function el(tag,attrs={},...kids){const e=document.createElement(tag);for(const[k,v]of Object.entries(attrs)){if(k==='class')e.className=v;else if(k==='html')e.innerHTML=v;else if(k.startsWith('on'))e[k]=v;else if(v!==false&&v!=null)e.setAttribute(k,v===true?'':v)}for(const c of kids.flat()){if(c==null||c===false)continue;e.append(c.nodeType?c:document.createTextNode(c))}return e}
// seeded RNG (mulberry32) so exercise #N is always the same
function seeded(seed){let a=seed>>>0;return()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}

// ---------- audio ----------
let ctx=null,master=null,revSend=null,revOn=LS.get('mc_rev',true);
// generated stereo impulse: decaying, darkening noise (small room/hall, ~1.7s), no external file
function makeIR(c,sec=1.7){const n=Math.floor(c.sampleRate*sec),b=c.createBuffer(2,n,c.sampleRate);
  for(let ch=0;ch<2;ch++){const d=b.getChannelData(ch);let lp=0;for(let i=0;i<n;i++){const t=i/c.sampleRate,k=.25+.7*(t/sec);lp+=(Math.random()*2-1-lp)*(1-k*.85);
    d[i]=lp*Math.pow(1-t/sec,2.2)*(t<.012?t/.012:1)}}return b}
function audio(){
  if(!ctx){const AC=window.AudioContext||window.webkitAudioContext;ctx=new AC();
    const comp=ctx.createDynamicsCompressor();comp.threshold.value=-12;comp.knee.value=8;comp.ratio.value=4;comp.attack.value=.003;comp.release.value=.2;
    // level: measured offline (single note ≈ -26 dBFS RMS, 4-note chord peaks under -3 dBFS) so phone speakers are loud enough without clipping
    master=ctx.createGain();master.gain.value=1.05;master.connect(comp);comp.connect(ctx.destination);
    try{const cv=ctx.createConvolver();cv.buffer=makeIR(ctx);const pre=ctx.createDelay(.1);pre.delayTime.value=.018;
      revSend=ctx.createGain();revSend.gain.value=revOn?.28:0;master.connect(pre);pre.connect(cv);cv.connect(revSend);revSend.connect(comp)}catch(e){revSend=null}}
  if(ctx.state==='suspended')ctx.resume();return ctx;}
function setReverb(on){revOn=on;LS.set('mc_rev',on);if(revSend&&ctx)revSend.gain.setTargetAtTime(on?.28:0,ctx.currentTime,.05)}
const freq=m=>440*Math.pow(2,(m-69)/12);
const SYN_GAIN=1.6;
const PARTIALS=[[1,1],[2,.42],[3,.22],[4,.12],[5,.07],[6,.04],[8,.02]];
function synthNote(m,when,dur,vel=.8){
  const c=ctx,f=freq(m),out=c.createGain(),lp=c.createBiquadFilter();
  lp.type='lowpass';lp.frequency.setValueAtTime(Math.min(9000,f*9),when);lp.frequency.exponentialRampToValueAtTime(Math.max(400,f*2.2),when+dur);
  out.gain.setValueAtTime(0,when);out.gain.linearRampToValueAtTime(vel*.22*SYN_GAIN,when+.006);
  out.gain.exponentialRampToValueAtTime(vel*.09*SYN_GAIN,when+.35);out.gain.exponentialRampToValueAtTime(.0008,when+dur);
  lp.connect(out);out.connect(master);
  for(const[n,a]of PARTIALS){const o=c.createOscillator(),g=c.createGain();o.frequency.value=f*n;g.gain.setValueAtTime(a,when);
    g.gain.exponentialRampToValueAtTime(a*.001+.00001,when+dur*(1.1-n*.09));o.connect(g);g.connect(lp);o.start(when);o.stop(when+dur+.05);}}
// Salamander Grand Piano V3 (Alexander Holm, CC BY 3.0): one sample every minor 3rd, pitch-shifted between.
const PIANO_GAIN=1;
// loudness balance: the source samples differ up to 4x in level, so each is measured (RMS of its first second)
// and scaled to a common target, with a gentle tilt so high notes don't sound harsher than low ones.
const NORM={};function sampleNorm(b,m){const d=b.getChannelData(0),n=Math.min(d.length,b.sampleRate);let s=0;for(let i=0;i<n;i++)s+=d[i]*d[i];
  const r=Math.sqrt(s/n)||.06,tgt=.062*(1-Math.max(0,m-60)*.006);return Math.max(.5,Math.min(2.6,tgt/r))}
const SAMPLES=[42,45,48,51,54,57,60,63,66,69,72,75,78,81,84,87];const BUF={};let loading=null;
function loadPiano(){if(loading)return loading;audio();
  loading=Promise.all(SAMPLES.map(m=>fetch((window.PATHS?'/piano/':'piano/')+m+'.mp3').then(r=>{if(!r.ok)throw 0;return r.arrayBuffer()})
    .then(a=>new Promise((res,rej)=>ctx.decodeAudioData(a,res,rej))).then(b=>{BUF[m]=b;NORM[m]=sampleNorm(b,m)}).catch(()=>{})));return loading;}
function pianoNote(m,when,dur,vel){let s=SAMPLES[0];for(const x of SAMPLES)if(Math.abs(x-m)<Math.abs(s-m))s=x;const b=BUF[s];if(!b)return false;
  const src=ctx.createBufferSource(),g=ctx.createGain(),tone=ctx.createBiquadFilter();src.buffer=b;src.playbackRate.value=Math.pow(2,(m-s)/12);
  // velocity: softer = quieter and darker (real piano hammers), louder = brighter
  tone.type='lowpass';tone.Q.value=.5;tone.frequency.value=Math.min(16000,1800+vel*vel*12000+Math.max(0,m-60)*90);
  const v=(.3+.7*vel)*PIANO_GAIN*(NORM[s]||1),rel=dur>=.9?.38:.16;// natural damper: longer tail on held notes, short on fast notes
  g.gain.setValueAtTime(0,when);g.gain.linearRampToValueAtTime(v,when+.004);g.gain.setValueAtTime(v,when+dur);g.gain.setTargetAtTime(0,when+dur,rel/3);
  src.connect(tone);tone.connect(g);g.connect(master);src.start(when);src.stop(when+dur+rel*2.2+.05);activeSrc.push({src,g});return true;}
// electric piano: 2-operator FM (tine-like bell attack that mellows into a soft sustain), synthesised, no samples
const EP_GAIN=.3,GT_GAIN=1.3;
function epNote(m,when,dur,vel=.8){const c=ctx,f=freq(m),car=c.createOscillator(),mod=c.createOscillator(),mg=c.createGain(),tine=c.createOscillator(),tg=c.createGain(),out=c.createGain(),lp=c.createBiquadFilter();
  car.frequency.value=f;mod.frequency.value=f;tine.frequency.value=f*14;
  const idx=f*(1.2+vel*2.2)*Math.max(.35,1-(m-48)*.012);mg.gain.setValueAtTime(idx,when);mg.gain.setTargetAtTime(idx*.18,when,.18);
  tg.gain.setValueAtTime(f*.9*vel,when);tg.gain.setTargetAtTime(0,when,.025);
  mod.connect(mg);tine.connect(tg);mg.connect(car.frequency);tg.connect(car.frequency);
  lp.type='lowpass';lp.frequency.value=Math.min(12000,2600+vel*5200);lp.Q.value=.3;
  const v=(.16+.2*vel)*EP_GAIN*(1-Math.max(0,m-64)*.008),decay=Math.max(.9,2.6-(m-48)*.03),rel=dur>=.9?.3:.12;
  out.gain.setValueAtTime(0,when);out.gain.linearRampToValueAtTime(v,when+.003);out.gain.setTargetAtTime(v*.55,when+.003,decay*.25);
  const atEnd=v*.55+v*.45*Math.exp(-dur/(decay*.25));out.gain.setValueAtTime(atEnd,when+dur);out.gain.setTargetAtTime(0,when+dur,rel/3);
  car.connect(lp);lp.connect(out);out.connect(master);const end=when+dur+rel*2.5+.05;[car,mod,tine].forEach(o=>{o.start(when);o.stop(end)});activeSrc.push({src:car,g:out});}
// nylon-ish guitar: Karplus-Strong plucked string rendered once per pitch (cached), tuned exactly with playbackRate
const GTB={};
function gtBuffer(m){if(GTB[m])return GTB[m];const sr=ctx.sampleRate,f=freq(m),N=Math.max(2,Math.round(sr/f)),len=Math.floor(sr*3),b=ctx.createBuffer(1,len,sr),d=b.getChannelData(0);
  const line=new Float32Array(N);let lp=0;for(let i=0;i<N;i++){lp+=(Math.random()*2-1-lp)*.55;line[i]=lp}// slightly soft pluck
  const t60=Math.max(1.6,3.6-(m-40)*.045),loss=Math.pow(10,-3/(t60*f));/* same ring time at every pitch */let idx=0,prev=0;
  for(let i=0;i<len;i++){const cur=line[idx];const nx=line[(idx+1)%N];const v=loss*(.5*cur+.5*nx);line[idx]=v;d[i]=cur;idx=(idx+1)%N;}
  let peak=0;for(let i=0;i<Math.min(len,sr*.3);i++)peak=Math.max(peak,Math.abs(d[i]));const k=peak?.5/peak:1;for(let i=0;i<len;i++)d[i]*=k;
  return GTB[m]={b,rate:f*N/sr}}
function guitarNote(m,when,dur,vel=.8){while(m<40)m+=12;const{b,rate}=gtBuffer(m),src=ctx.createBufferSource(),body=ctx.createBiquadFilter(),tone=ctx.createBiquadFilter(),g=ctx.createGain();
  src.buffer=b;src.playbackRate.value=rate;body.type='peaking';body.frequency.value=180;body.Q.value=1.2;body.gain.value=4;
  tone.type='lowpass';tone.frequency.value=2200+vel*3800;const v=(.3+.55*vel)*GT_GAIN,rel=dur>=.9?.25:.1,hold=Math.min(dur,2.8);
  g.gain.setValueAtTime(v,when);g.gain.setValueAtTime(v,when+hold);g.gain.setTargetAtTime(0,when+hold,rel/3);
  src.connect(body);body.connect(tone);tone.connect(g);g.connect(master);src.start(when);src.stop(when+hold+rel*2.5+.05);activeSrc.push({src,g});}
const SOUNDS=[['piano','피아노'],['ep','일렉 피아노'],['guitar','기타'],['synth','신스']];
let soundMode=LS.get('er_sound','piano');
let activeSrc=[];
function stopAll(){const t=ctx?ctx.currentTime:0;for(const a of activeSrc){try{a.g.gain.cancelScheduledValues(t);a.g.gain.setTargetAtTime(0,t,.015);a.src.stop(t+.09)}catch(e){}}activeSrc=[]}
// ev: [{at(sec),dur,notes:[midi],vel}] ; clicks: [{at,accent}]
async function playEvents(ev,clicks=[]){audio();if(soundMode==='piano'){await Promise.race([loadPiano(),new Promise(r=>setTimeout(r,4000))])}
  stopAll();const t0=ctx.currentTime+.1;
  // chords: each note a little softer so a 4-note chord is not ~6 dB louder than one note (equal-ish loudness across questions)
  for(const e of ev){const cs=Math.pow(Math.max(1,e.notes.length),-.3);for(const m of e.notes){const v=(e.vel??.8)*cs;if(soundMode==='ep')epNote(m,t0+e.at,e.dur,v);else if(soundMode==='guitar')guitarNote(m,t0+e.at+(e.notes.length>2?e.notes.indexOf(m)*.018:0),e.dur,v);else if(!(soundMode==='piano'&&pianoNote(m,t0+e.at,e.dur,v)))synthNote(m,t0+e.at,e.dur,v)}}
  for(const c of clicks)click(t0+c.at,c.accent,c.vol);
  return t0;}
function click(when,accent=false,vol=1){const o=ctx.createOscillator(),g=ctx.createGain();o.type='square';o.frequency.value=accent?1760:1175;
  const f=ctx.createBiquadFilter();f.type='bandpass';f.frequency.value=accent?2400:1800;f.Q.value=2;
  g.gain.setValueAtTime(0,when);g.gain.linearRampToValueAtTime((accent?.5:.32)*vol,when+.001);g.gain.exponentialRampToValueAtTime(.0005,when+.05);
  o.connect(f);f.connect(g);g.connect(master);o.start(when);o.stop(when+.06);}
function wood(when,vol=1){// woodblock-like tap for rhythm playback
  const o=ctx.createOscillator(),g=ctx.createGain();o.type='sine';o.frequency.setValueAtTime(900,when);o.frequency.exponentialRampToValueAtTime(620,when+.08);
  g.gain.setValueAtTime(0,when);g.gain.linearRampToValueAtTime(.7*vol,when+.002);g.gain.exponentialRampToValueAtTime(.0005,when+.12);
  o.connect(g);g.connect(master);o.start(when);o.stop(when+.14);}

// ---------- pitch detection (autocorrelation) ----------
function detectPitch(buf,sr,thr){let rms=0;for(const v of buf)rms+=v*v;rms=Math.sqrt(rms/buf.length);if(rms<.008)return -1;
  let r1=0,r2=buf.length-1;const th=.2;for(let i=0;i<buf.length/2;i++)if(Math.abs(buf[i])<th){r1=i;break}
  for(let i=1;i<buf.length/2;i++)if(Math.abs(buf[buf.length-i])<th){r2=buf.length-i;break}
  const b=buf.slice(r1,r2),n=Math.min(b.length,Math.ceil(sr/65)+2);const L=b.length;const c=new Float32Array(n);for(let i=0;i<n;i++)for(let j=0;j<L-i;j++)c[i]+=b[j]*b[j+i];
  let d=0;while(d<n-1&&c[d]>0)d++;if(d>=n-1){d=0;while(d<n-1&&c[d]>c[d+1])d++}let mx=-1,mp=-1;for(let i=d;i<n;i++)if(c[i]>mx){mx=c[i];mp=i}
  if(mp<1||mp>=n-1||mx*L/(L-mp)<c[0]*(thr||.45))return -1;for(let i=d+1;i<mp;i++)if(c[i]>=mx*.9&&c[i]>=c[i-1]&&c[i]>=c[i+1]){mp=i;break}const x1=c[mp-1],x2=c[mp],x3=c[mp+1];const a=(x1+x3-2*x2)/2,bb=(x3-x1)/2;let T0=mp;if(a)T0=mp-bb/(2*a);
  const f=sr/T0;return f>50&&f<2000?f:-1;}
// noise-floor gate: first ~0.75s measures the room (running 20th pct RMS), floor keeps following quiet frames;
// frames near the floor need a clearer period peak, and a pitch must repeat (±80c) on two frames in a row
function pitchGate(){let n=0,floor=0,prev=-1;const cal=[];
  return(buf,sr)=>{let rms=0;for(const v of buf)rms+=v*v;rms=Math.sqrt(rms/buf.length);n++;
    if(n<=45){cal.push(rms);const q=cal.slice().sort((a,b)=>a-b);floor=Math.min(q[Math.floor(q.length*.2)],.02);if(n<4)return -1}
    else if(rms<floor*.7)floor=rms;else if(rms<floor*1.4)floor=floor*.99+rms*.01;
    const gate=Math.max(.008,floor*2.5);if(rms<gate){prev=-1;return -1}
    const f=detectPitch(buf,sr,rms<gate*2?.7:.45);if(f<0){prev=-1;return -1}
    const ok=prev>0&&Math.abs(1200*Math.log2(f/prev))<80;prev=f;return ok?f:-1}}
let mic=null;
async function startMic(onPitch){audio();if(window.__miniStop)window.__miniStop('mic');if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia)throw new Error('nomic');
  const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false}});
  const src=ctx.createMediaStreamSource(stream),an=ctx.createAnalyser();an.fftSize=2048;
  // band-limit to the singing range: two 75Hz high-passes cut hum/rumble, a 1.5kHz low-pass cuts hiss
  const fl=[['highpass',75],['highpass',75],['lowpass',1500]].map(([t,f])=>{const b=ctx.createBiquadFilter();b.type=t;b.frequency.value=f;b.Q.value=.707;return b});
  fl.reduce((a,b)=>(a.connect(b),b),src).connect(an);
  const buf=new Float32Array(an.fftSize);const pg=pitchGate();let raf=0,alive=true;
  const loop=()=>{if(!alive)return;an.getFloatTimeDomainData(buf);onPitch(pg(buf,ctx.sampleRate));raf=requestAnimationFrame(loop)};loop();
  mic={stream,stop(){alive=false;cancelAnimationFrame(raf);stream.getTracks().forEach(t=>t.stop());src.disconnect();fl.forEach(b=>b.disconnect());mic=null}};return mic;}
function stopMic(){if(mic)mic.stop()}
const MIC_MSG='마이크를 쓸 수 없어요. 브라우저 주소창의 마이크 권한을 허용해 주세요. (지금 보고 계신 미리보기 화면에서는 마이크가 막혀 있고, 공개 사이트에서는 작동합니다.)';

// ---------- names ----------
const PC_KO=['도','도♯','레','미♭','미','파','파♯','솔','라♭','라','시♭','시'];
const PC_EN=['C','C♯','D','E♭','E','F','F♯','G','A♭','A','B♭','B'];
const midiName=m=>PC_EN[((m%12)+12)%12]+(Math.floor(m/12)-1);

// ---------- router ----------
const VIEWS={};let curView=null,curCleanup=null;
function view(id,title,render){VIEWS[id]={title,render}}
const PUB=!!window.PATHS;// public multi-page build sets window.PATHS and window.PAGE
function go(id){if(PUB){location.href=PATHS[id]||'/'}else location.hash=id}
function fixLinks(root){if(!PUB)return;(root||document).querySelectorAll('a[href^="#"]').forEach(a=>{const id=a.getAttribute('href').slice(1);if(PATHS[id])a.setAttribute('href',PATHS[id])})}
function route(){const id=PUB?(window.PAGE||'home'):(location.hash||'#home').slice(1);const v=VIEWS[id]||VIEWS.home;
  if(curCleanup){try{curCleanup()}catch(e){}curCleanup=null}if(window.__miniStop){window.__miniStop();window.__miniStop=null}stopMic();stopAll();
  const main=$('main');main.innerHTML='';curView=id;
  if(!PUB)document.title=(v.title?v.title+' · ':'')+'윤주성 음악교실';
  if(typeof markNewSeen==='function')markNewSeen(id);
  const r=v.render(main,id);if(typeof r==='function')curCleanup=r;
  if((id==='sing'||id==='staff')&&typeof miniMetro==='function'){const h=main.querySelector('.page-head');if(h)h.after(miniMetro())}
  document.querySelectorAll('[data-nav]').forEach(a=>a.setAttribute('aria-current',String(a.dataset.nav===id||(id.startsWith(a.dataset.nav)&&a.dataset.nav!=='home'))));fixLinks();
  if(SHORTCUTS[id]&&!window.matchMedia('(hover:none)').matches)main.append(el('p',{class:'kbd-hint'},'키보드로도 할 수 있어요 · ',el('button',{class:'linkbtn',onclick:showKeys},el('kbd',{},'?'),' 단축키 보기')));
  closeMenu();window.scrollTo(0,0);}
// ---------- keyboard: shortcut help + keep Space/Enter native on focused controls ----------
const K_EAR=[['Space','듣기 · 다시 듣기'],['1–9','보기 고르기'],['Enter','다음 문제'],['A','다시 듣기'],['D','한 음씩 듣기']];
const K_LV=[['Space','듣기'],['1–9','보기 고르기'],['Enter','다음 문제']];
const SHORTCUTS={chordsym:[['건반 누르기','음 고르기 · 다시 누르면 빼기'],['1–4','이름 맞히기 모드에서 보기 고르기'],['Enter','확인 · 다음 문제']],rdict:[['1–9 · 0 · -','음표 넣기'],['Backspace','하나 지우기'],['Enter','확인 · 다음 문제'],['Space','듣기']],'ear-int':K_EAR,'ear-chd':K_EAR,'ear-inv':K_EAR,'ear-scl':K_EAR,'ear-prg':K_EAR,'ear-mel':K_EAR,course:K_LV,test:K_LV,daily:K_LV,review:K_LV,clap:[['Space','시작 · 화면 두드리기 모드에서 치기'],['Enter','다음 문제'],['마이크','박수를 치면 자동 채점']],singint:[['Tab → Enter','버튼 고르기'],['마이크','음을 부르면 자동 채점']],exam:[['Space','듣기(문제마다 2번)'],['← →','이전 · 다음 문제'],['1–9','보기 고르기(음정·화음·리듬)']],func:K_LV,
  kbd:[['Space','듣기'],['Enter','다음 문제'],['Tab → Enter','건반 고르기(포커스한 건반 누르기)']],
  rhythm:[['Space','재생 · 보고 치기에서는 두드리기'],['1–4','보기 고르기']],staff:[['1–7','음 이름 고르기'],['Space','다음 문제']],
  metronome:[['Space','시작 · 정지'],['T','탭 템포'],['↑ ↓','빠르기 1씩']]};
function showKeys(){const list=SHORTCUTS[curView];if(!list)return;let d=$('keys-dlg');if(d)d.remove();
  d=el('dialog',{id:'keys-dlg',class:'keys-dlg','aria-labelledby':'keys-h'},el('h2',{id:'keys-h'},'키보드 단축키'),
    el('dl',{},...list.flatMap(([k,v])=>[el('dt',{},el('kbd',{},k)),el('dd',{},v)]),el('dt',{},el('kbd',{},'?')),el('dd',{},'이 도움말'),el('dt',{},el('kbd',{},'Esc')),el('dd',{},'닫기')),
    el('form',{method:'dialog'},el('button',{class:'btn primary'},'닫기')));
  document.body.append(d);d.addEventListener('close',()=>d.remove());d.showModal()}
window.addEventListener('keydown',e=>{const t=e.target;
  if(e.key==='?'&&!(t.closest&&t.closest('input,textarea,select'))){e.preventDefault();if($('keys-dlg'))$('keys-dlg').close();else showKeys();return}
  // a focused control keeps its own Space/Enter (so page shortcuts don't fire twice); the big ▶ and tap pad still pass through
  if((e.key===' '||e.key==='Enter')&&t.closest&&t.closest('button:not(.play):not(.tap-pad),a,summary,label,input,select,textarea,dialog'))e.stopImmediatePropagation();
},true);
if(!PUB)window.addEventListener('hashchange',route);
else document.addEventListener('click',e=>{const a=e.target.closest&&e.target.closest('a[href^="#"]');if(a){const id=a.getAttribute('href').slice(1);if(PATHS[id]){e.preventDefault();location.href=PATHS[id]}}});
function closeMenu(){const s=$('sheet');if(s)s.hidden=true}

// ---------- shared UI bits ----------
function pageHead(title,lead,crumb){return el('div',{class:'page-head'},crumb?el('a',{class:'crumb',href:crumb[1]},'← '+crumb[0]):null,el('h1',{},title),lead?el('p',{class:'lead'},lead):null)}
// share a result (Web Share on phones, clipboard elsewhere): marketing by word of mouth
function shareBtn(text,shareUrl,tag){const url=shareUrl&&PUB&&location.hostname.endsWith('yoonjoosung.com')?shareUrl:(PUB?location.origin+location.pathname:'https://music.yoonjoosung.com/');const b=el('button',{class:'btn share'},'공유하기');
  b.onclick=async()=>{const msg=text+'\n'+(tag||'무료 청음 연습 · 윤주성 음악교실');try{if(navigator.share){await navigator.share({title:'윤주성 음악교실',text:msg,url});return}
    await navigator.clipboard.writeText(msg+'\n'+url);b.textContent='링크 복사됨 ✓';setTimeout(()=>b.textContent='공유하기',1800)}catch(e){if(e&&e.name==='AbortError')return;b.textContent='복사 안 됨: '+url}};return b}
// haptics: a short buzz on wrong answers, a tick on right ones (Android; iOS Safari has no vibrate). Off via mc_haptic=false.
let hapOn=LS.get('mc_haptic',true);
function haptic(ok){if(!hapOn||!navigator.vibrate||matchMedia('(prefers-reduced-motion: reduce)').matches)return;try{navigator.vibrate(ok?12:[35,40,35])}catch(e){}}
(function watchFeedback(){const seen=new WeakMap();const chk=n=>{if(!(n instanceof Element))return;const list=n.matches('.feedback')?[n]:[...n.querySelectorAll('.feedback')];
  for(const f of list){const st=f.classList.contains('good')?'g':f.classList.contains('bad')?'b':'';if(st&&seen.get(f)!==st+f.textContent){seen.set(f,st+f.textContent);haptic(st==='g')}}};
  const mo=new MutationObserver(ms=>{for(const m of ms){if(m.type==='attributes'||m.type==='characterData')chk(m.target.parentElement&&m.type==='characterData'?m.target.parentElement:m.target);else m.addedNodes.forEach(chk)}});
  const start=()=>mo.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['class']});if(document.body)start();else document.addEventListener('DOMContentLoaded',start)})();
function tog(label,on,fn){return el('button',{class:'tog','aria-pressed':String(!!on),onclick:fn},label)}
function seg(options,value,onChange){// options: [[value,label]]
  const w=el('div',{class:'seg',role:'group'});options.forEach(([v,l])=>w.append(el('button',{class:'tog','aria-pressed':String(v===value),onclick:()=>onChange(v)},l)));return w}

// ---------- PWA (public build only) ----------
let deferredInstall=null;
if(PUB&&'serviceWorker' in navigator){window.addEventListener('load',()=>navigator.serviceWorker.register('/sw.js').catch(()=>{}));
  // a newer version took over while this page was open: offer a reload instead of mixing versions silently
  const hadSW=!!navigator.serviceWorker.controller;let shown=false;
  navigator.serviceWorker.addEventListener('controllerchange',()=>{if(!hadSW||shown)return;shown=true;netBar('update')})}
// small bottom bar: offline notice / new version
function netBar(kind){let b=document.getElementById('netbar');if(b)b.remove();if(!kind)return;
  b=el('div',{id:'netbar',class:'netbar'+(kind==='offline'?' off':''),role:'status'},
    kind==='offline'?el('span',{},'인터넷이 끊겼어요. 한 번 열어 본 연습은 그대로 할 수 있어요.'):el('span',{},'새 버전이 준비됐어요.'),
    kind==='update'?el('button',{class:'btn',type:'button',onclick:()=>location.reload()},'새로고침'):null,
    el('button',{class:'netbar-x',type:'button','aria-label':'알림 닫기',onclick:()=>b.remove()},'✕'));
  document.body.append(b)}
window.addEventListener('offline',()=>netBar('offline'));
window.addEventListener('online',()=>{const b=document.getElementById('netbar');if(b&&b.classList.contains('off'))b.remove()});
if(navigator.onLine===false)window.addEventListener('load',()=>netBar('offline'));
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();deferredInstall=e;const b=document.getElementById('install-btn');if(b)b.hidden=false});
function installHint(){
  if(!PUB)return null;
  const standalone=matchMedia('(display-mode: standalone)').matches||navigator.standalone;
  if(standalone||LS.get('mc_install_hide',false))return null;
  const ios=/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
  const box=el('section',{class:'panel install'});
  const btn=el('button',{class:'btn primary',id:'install-btn',hidden:!deferredInstall,onclick:async()=>{if(!deferredInstall)return;deferredInstall.prompt();await deferredInstall.userChoice;deferredInstall=null;box.remove()}},'앱으로 설치');
  box.append(el('div',{class:'install-t'},el('b',{},'앱처럼 쓰기'),el('span',{},ios?'사파리 아래 공유 버튼 → "홈 화면에 추가"를 누르면 앱처럼 열리고, 인터넷이 없어도 연습할 수 있어요.':'홈 화면에 설치하면 앱처럼 열리고, 인터넷이 없어도 연습할 수 있어요.')),
    el('div',{class:'row'},btn,el('button',{class:'btn',onclick:()=>{LS.set('mc_install_hide',true);box.remove()}},'닫기')));
  return box}

// ---------- activity log (dashboard) ----------
const ACT_PAGES=['pitch','chordsym','clap','rdict','singint','review','daily','test','exam','course','kbd','func','rhythm','ear-int','ear-chd','ear-inv','ear-scl','ear-prg','ear-mel','sing','staff'];
const dayKey=(d=new Date())=>{const z=n=>String(n).padStart(2,'0');return d.getFullYear()+'-'+z(d.getMonth()+1)+'-'+z(d.getDate())};
function actLog(){let a=LS.get('mc_act',null);if(!a){a={};const old=LS.get('er_days',{});for(const[d,n]of Object.entries(old))a[d]={ear:n};LS.set('mc_act',a)}return a}
// rhythm accuracy across rhythm pages: src = listen | tap | clap; err = mean timing error in ms (tap/clap)
function rhyLog(src,ok,err){const r=LS.get('mc_rstats',{});const s=r[src]=r[src]||{n:0,c:0,e:0,en:0};s.n++;if(ok)s.c++;if(err!=null){s.e+=err;s.en++}LS.set('mc_rstats',r)}
function logAct(kind,n){const a=actLog(),d=dayKey();a[d]=a[d]||{};a[d][kind]=(a[d][kind]||0)+(n||1);LS.set('mc_act',a);
  if(curView&&ACT_PAGES.includes(curView))LS.set('mc_last',{id:curView,title:(VIEWS[curView]||{}).title||'',at:Date.now()})}
// kinds that are not problems (tuning) show in today's list but do not count toward the goal or streak
const ACT_NOCOUNT=['tuner'];
function dayTotal(a,d){return Object.entries(a[d]||{}).reduce((x,[k,y])=>ACT_NOCOUNT.includes(k)?x:x+y,0)}
function streakDays(a){let n=0;const d=new Date();if(!dayTotal(a,dayKey(d)))d.setDate(d.getDate()-1);while(dayTotal(a,dayKey(d))>0){n++;d.setDate(d.getDate()-1)}return n}

// ---------- shared end-of-set card (level practices): score + stars, message, wrong ones to hear again, next step ----------
// o={c,n,stars,msg,log?,miss?:[{t,ev?,clicks?}],missNote?,primary?:[label,fn],again:[label,fn],share,here}
function nextRec(here){if(typeof recommend!=='function')return null;try{const r=recommend().find(x=>x.id!==curView&&x.id!==here);
  return r?el('a',{class:'rc-next',href:'#'+r.id},el('span',{class:'rc-k'},'다음 추천'),el('b',{},r.title),el('span',{class:'rc-why'},r.why),el('i',{'aria-hidden':'true'},'→')):null}catch(e){return null}}
function resultCard(o){const pct=Math.round(o.c/Math.max(1,o.n)*100),s=o.stars||0;
  const head=el('div',{class:'result-big',tabindex:'-1'},el('b',{},pct+'%'),el('span',{class:'lv-s big','aria-label':`별 ${s}개`},'★'.repeat(s)+'☆'.repeat(3-s)),el('span',{class:'rc-cn'},`${o.n}문제 중 ${o.c}개`));
  const box=el('div',{class:'rc'},head,el('p',{class:'rc-msg'},o.msg));
  if(o.log)box.append(o.log);
  const seen=new Set(),miss=(o.miss||[]).filter(m=>m&&m.t&&!seen.has(m.t)&&seen.add(m.t)).slice(0,8);
  if(miss.length){const playable=miss.some(m=>m.ev);
    box.append(el('div',{class:'rc-miss'},el('div',{class:'rc-k'},playable?'틀린 문제 다시 듣기':'자주 틀린 것'),
      el('div',{class:'rc-chips'},...miss.map(m=>m.ev?el('button',{class:'rc-chip',type:'button','aria-label':m.t+' 다시 듣기',onclick:()=>playEvents(m.ev,m.clicks)},el('span',{'aria-hidden':'true'},'▶'),' '+m.t):el('span',{class:'rc-chip'},m.t))),
      o.missNote?el('p',{class:'note'},o.missNote):null))}
  box.append(el('div',{class:'row rc-act'},o.primary?el('button',{class:'btn primary',onclick:o.primary[1]},o.primary[0]):null,el('button',{class:o.primary?'btn':'btn primary',onclick:o.again[1]},o.again[0]),...(o.more||[]).map(([t,f])=>el('button',{class:'btn',onclick:f},t)),o.share||null));
  const nx=nextRec(o.here);if(nx){box.append(nx);fixLinks(box)}
  setTimeout(()=>{if(head.isConnected)head.focus({preventScroll:true})},0);
  return box}

// ===== notation (VexFlow 4) =====
// note: {keys:['c/4'], d:'q'|'h'|'w'|'8'|'16', dot:0|1, rest:bool}
const DUR_Q={w:4,h:2,q:1,'8':.5,'16':.25};
const beatsOf=n=>DUR_Q[n.d]*(n.dot?1.5:1)*(n.tup?2/3:1); // tup:3 = triplet (3 in the time of 2)
function splitMeasures(notes,time){const cap=time[0]*4/time[1];const out=[];let cur=[],sum=0;
  for(const n of notes){cur.push(n);sum+=beatsOf(n);if(sum>=cap-1e-6){out.push(cur);cur=[];sum=0}}if(cur.length)out.push(cur);return out}
// opts: {clef,key,time:[n,d],notes,highlight:{index:color},showTime:true}
// public site: VexFlow (~150KB gz) loads only when a page first draws a score, so pages without notation start faster
let _vexP=null;
function loadVex(){if(window.Vex)return Promise.resolve();if(!window.VEX_URL)return Promise.reject(new Error('novex'));
  if(!_vexP)_vexP=new Promise((res,rej)=>{const s=document.createElement('script');s.src=VEX_URL;s.onload=res;s.onerror=()=>{_vexP=null;rej(new Error('vexload'))};document.head.append(s)});return _vexP}
function drawScore(box,opts){
  const VF=window.Vex&&Vex.Flow;box.innerHTML='';
  if(!VF&&window.VEX_URL){box.style.minHeight=(opts.lineH||110)+'px';box.append(el('p',{class:'score-wait'},'악보를 그리는 중이에요…'));
    loadVex().then(()=>{if(box.isConnected&&box.querySelector('.score-wait')){box.style.minHeight='';drawScore(box,opts)}}).catch(()=>{if(box.isConnected){box.style.minHeight='';box.textContent='악보를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.'}});return}
  if(!VF){box.textContent='악보를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.';return}
  const clef=opts.clef||'treble',key=opts.key||'C',time=opts.time||[4,4];
  const W=Math.max(280,Math.floor(box.clientWidth||600));
  const measures=splitMeasures(opts.notes,time);
  const firstExtra=70+keyWidth(key)+(opts.showTime===false?0:28);
  const per=Math.max(1,Math.min(measures.length,Math.floor((W-firstExtra)/(opts.minMeasure||190))));
  const lines=Math.ceil(measures.length/per);const lineH=opts.lineH||110;
  const r=new VF.Renderer(box,VF.Renderer.Backends.SVG);r.resize(W,lines*lineH+10);const c=r.getContext();
  let idx=0;
  for(let L=0;L<lines;L++){const ms=measures.slice(L*per,L*per+per);let x=6;const usable=W-12;
    const extra=firstExtra-(L===0?0:(opts.showTime===false?0:28));const mw=(usable-extra)/ms.length;
    ms.forEach((m,i)=>{const w=i===0?mw+extra:mw;const st=new VF.Stave(x,L*lineH,w);
      if(i===0){st.addClef(clef);if(key!=='C'&&key!=='Am')st.addKeySignature(key);if(L===0&&opts.showTime!==false)st.addTimeSignature(time[0]+'/'+time[1])}
      if(L===lines-1&&i===ms.length-1&&opts.final!==false)st.setEndBarType(VF.Barline.type.END);
      st.setContext(c).draw();
      const vn=m.map(n=>{const sn=new VF.StaveNote({keys:n.keys,duration:n.d+(n.rest?'r':''),clef,auto_stem:!n.rest});
        if(n.dot){try{VF.Dot.buildAndAttach([sn],{all:true})}catch(e){sn.addModifier(new VF.Dot(),0)}}
        if(n.acc)sn.addModifier(new VF.Accidental(n.acc),0);
        if(n.lyric){const an=new VF.Annotation(n.lyric).setFont('Arial',11);an.setVerticalJustification(VF.Annotation.VerticalJustify.BOTTOM);sn.addModifier(an,0)}
        const col=opts.highlight&&opts.highlight[idx];if(col)sn.setStyle({fillStyle:col,strokeStyle:col});
        sn.__i=idx++;sn.__tup=!!n.tup;sn.__beats=beatsOf(n);return sn});
      // triplets: group consecutive tup notes until they fill a whole number of beats; build before the voice counts ticks
      const tgroups=[];{let g=[],sum=0;for(const sn of vn){if(!sn.__tup){g=[];sum=0;continue}g.push(sn);sum+=sn.__beats;
        if(Math.abs(sum-Math.round(sum))<1e-6){tgroups.push(g);g=[];sum=0}}}
      const tuplets=tgroups.map(g=>new VF.Tuplet(g,{num_notes:3,notes_occupied:2,bracketed:true}));
      const voice=new VF.Voice({num_beats:time[0],beat_value:time[1]}).setStrict(false);voice.addTickables(vn);
      if(opts.autoAcc!==false){try{VF.Accidental.applyAccidentals([voice],key)}catch(e){}}
      const groups=time[1]===8?[new VF.Fraction(3,8)]:[new VF.Fraction(2,8)];
      const beams=VF.Beam.generateBeams(vn.filter(n=>!n.isRest()&&!n.__tup),{groups});
      tgroups.forEach(g=>{const b=g.filter(n=>!n.isRest()&&n.getDuration()==='8');if(b.length>=2&&b.length===g.filter(n=>!n.isRest()).length){try{beams.push(new VF.Beam(b))}catch(e){}}});
      new VF.Formatter().joinVoices([voice]).format([voice],st.getNoteEndX()-st.getNoteStartX()-12);
      voice.draw(c,st);beams.forEach(b=>b.setContext(c).draw());tuplets.forEach(t=>t.setContext(c).draw());x+=w;});}
}
function keyWidth(k){const n={C:0,Am:0,G:1,Em:1,F:1,Dm:1,D:2,Bm:2,Bb:2,Gm:2,A:3,'F#m':3,Eb:3,Cm:3,E:4,Ab:4,B:5,Db:5}[k];return (n||0)*11}
// spell a MIDI note with a given letter (0=C..6=B) → vexflow key + accidental name
const LETTERS=['c','d','e','f','g','a','b'],NAT=[0,2,4,5,7,9,11];
function spell(midi,letter){let diff=((midi-NAT[letter])%12+12)%12;if(diff>6)diff-=12;const oct=Math.floor((midi-diff)/12)-1;
  const acc={'-2':'bb','-1':'b','0':'','1':'#','2':'##'}[diff];return{key:LETTERS[letter]+acc+'/'+oct,acc}}

// ===== ear training (intervals, chords, inversions, scales, progressions, melody) =====
const TABMODES=['int','chd','inv','scl','prg','mel'];
// shared music data (also used by course.js)
// Interval: semitones above the lower note.
const INTERVALS=[
 {id:'m2',s:1,ko:'단2도',en:'minor 2nd'},{id:'M2',s:2,ko:'장2도',en:'Major 2nd'},
 {id:'m3',s:3,ko:'단3도',en:'minor 3rd'},{id:'M3',s:4,ko:'장3도',en:'Major 3rd'},
 {id:'P4',s:5,ko:'완전4도',en:'Perfect 4th'},{id:'TT',s:6,ko:'증4도/감5도',en:'Tritone'},
 {id:'P5',s:7,ko:'완전5도',en:'Perfect 5th'},{id:'m6',s:8,ko:'단6도',en:'minor 6th'},
 {id:'M6',s:9,ko:'장6도',en:'Major 6th'},{id:'m7',s:10,ko:'단7도',en:'minor 7th'},
 {id:'M7',s:11,ko:'장7도',en:'Major 7th'},{id:'P8',s:12,ko:'완전8도',en:'Octave'}];
const CHORDS=[
 {id:'maj',ab:'major',t:[0,4,7],ko:'메이저',en:'Major',sym:'C'},
 {id:'min',ab:'minor',t:[0,3,7],ko:'마이너',en:'minor',sym:'Cm'},
 {id:'dim',ab:'dim',t:[0,3,6],ko:'디미니시',en:'diminished',sym:'Cdim'},
 {id:'aug',ab:'aug',t:[0,4,8],ko:'오그먼트',en:'Augmented',sym:'Caug'},
 {id:'sus2',ab:'sus2',t:[0,2,7],ko:'서스2',en:'sus2',sym:'Csus2'},
 {id:'sus4',ab:'sus4',t:[0,5,7],ko:'서스4',en:'sus4',sym:'Csus4'},
 {id:'7',ab:'dom7',t:[0,4,7,10],ko:'도미넌트7',en:'Dominant 7',sym:'C7'},
 {id:'maj7',ab:'maj7',t:[0,4,7,11],ko:'메이저7',en:'Major 7',sym:'CΔ7'},
 {id:'m7',ab:'min7',t:[0,3,7,10],ko:'마이너7',en:'minor 7',sym:'Cm7'},
 {id:'m7b5',ab:'m7♭5',t:[0,3,6,10],ko:'하프디미니시',en:'half-dim (m7♭5)',sym:'Cø7'},
 {id:'dim7',ab:'dim7',t:[0,3,6,9],ko:'디미니시7',en:'diminished 7',sym:'C°7'},
 {id:'mMaj7',ab:'minMaj7',t:[0,3,7,11],ko:'마이너메이저7',en:'minor-Major 7',sym:'C-Δ7'},
 {id:'6',ab:'6',t:[0,4,7,9],ko:'메이저6',en:'Major 6',sym:'C6'},
 {id:'m6',ab:'min6',t:[0,3,7,9],ko:'마이너6',en:'minor 6',sym:'C-6'},
 {id:'aug7',ab:'aug7',t:[0,4,8,10],ko:'오그먼트7',en:'Augmented 7',sym:'C+7'},
 {id:'augMaj7',ab:'augMaj7',t:[0,4,8,11],ko:'오그먼트메이저7',en:'Augmented Major 7',sym:'C+Δ7'}];
function mountEar(main,mode){
const H1={int:'음정 청음',chd:'화음 청음',inv:'화음 전위 청음',scl:'음계 청음',prg:'코드 진행 청음',mel:'멜로디 받아쓰기',stats:'내 청음 기록'};
main.append(pageHead(H1[mode]||'청음 연습','듣고 맞히는 연습이에요. 틀린 항목은 더 자주 나와요.',['연습문제','#practice']));
const wrap=el('div',{class:'ear',html:`<nav class="tabs" role="tablist" id="tabs"></nav>
  <section class="panel" id="drill">
    <div id="picker" class="picker" hidden></div>
    <details id="settings"><summary id="settings-sum"></summary><div id="opts" class="opts"></div></details>
    <div class="stage">
      <button class="play" id="play" aria-label="재생"><svg viewBox="0 0 24 24"><path d="M7 4.5v15l13-7.5z"/></svg></button>
      <div class="prompt"><div class="q" id="q"></div><div class="sub" id="sub"></div></div>
    </div>
    <div class="slots" id="slots" hidden></div>
    <div class="answers" id="answers"></div>
    <div class="feedback" id="fb" aria-live="polite"></div>
    <div id="result" hidden></div>
    <div class="row">
      <button class="btn primary" id="next"></button>
      <button class="btn" id="ref"></button>
      <button class="btn" id="each"></button>
      <button class="btn" id="cmp" hidden></button>
      <button class="btn" id="mine" hidden></button>
    </div>
    <div class="kbd-wrap" tabindex="0" role="region" aria-label="연주된 음 건반 그림"><svg class="kbd" id="kbd" viewBox="0 0 700 90" aria-hidden="true"></svg></div>
    <div class="prg-steps" id="prgsteps" hidden></div>
    <div class="mel-cmp" id="melcmp" hidden></div>
    <div class="score" id="score"></div>
  </section>
  <section class="panel" id="stats" hidden></section>
  <p class="note" id="foot"></p>`});
main.append(wrap);
// ---------- storage (safe) ----------

// ---------- music data ----------
const PRESETS={tri:['maj','min','dim','aug'],sus:['maj','min','dim','aug','sus2','sus4'],sev:['7','maj7','m7','m7b5','dim7'],all:CHORDS.map(c=>c.id)};
const INVS=[{id:'root',ko:'기본형',en:'Root position'},{id:'inv1',ko:'1전위',en:'1st inversion'},{id:'inv2',ko:'2전위',en:'2nd inversion'},{id:'inv3',ko:'3전위',en:'3rd inversion'}];
const SCALES=[
 {id:'ion',s:[0,2,4,5,7,9,11],ko:'장음계 (이오니안)',en:'Major (Ionian)'},
 {id:'aeo',s:[0,2,3,5,7,8,10],ko:'자연단음계 (에올리안)',en:'Natural minor (Aeolian)'},
 {id:'harm',s:[0,2,3,5,7,8,11],ko:'화성단음계',en:'Harmonic minor'},
 {id:'mel',s:[0,2,3,5,7,9,11],ko:'가락단음계 (재즈 마이너)',en:'Melodic minor (jazz)'},
 {id:'dor',s:[0,2,3,5,7,9,10],ko:'도리안',en:'Dorian'},
 {id:'phr',s:[0,1,3,5,7,8,10],ko:'프리지안',en:'Phrygian'},
 {id:'lyd',s:[0,2,4,6,7,9,11],ko:'리디안',en:'Lydian'},
 {id:'mix',s:[0,2,4,5,7,9,10],ko:'믹솔리디안',en:'Mixolydian'},
 {id:'loc',s:[0,1,3,5,6,8,10],ko:'로크리안',en:'Locrian'}];
// Diatonic chords in a major key: degree offset, triad quality, seventh quality.
const DIA=[
 {id:'I',r:0,tri:[0,4,7],sev:[0,4,7,11],t3:'I',t7:'IΔ7'},
 {id:'ii',r:2,tri:[0,3,7],sev:[0,3,7,10],t3:'ii',t7:'ii-7'},
 {id:'iii',r:4,tri:[0,3,7],sev:[0,3,7,10],t3:'iii',t7:'iii-7'},
 {id:'IV',r:5,tri:[0,4,7],sev:[0,4,7,11],t3:'IV',t7:'IVΔ7'},
 {id:'V',r:7,tri:[0,4,7],sev:[0,4,7,10],t3:'V',t7:'V7'},
 {id:'vi',r:9,tri:[0,3,7],sev:[0,3,7,10],t3:'vi',t7:'vi-7'},
 {id:'vii',r:11,tri:[0,3,6],sev:[0,3,6,10],t3:'vii°',t7:'viiø7'}];
// progression sets (16): minor (harmonic V), secondary dominants, jazz ii–V–I
const PCH=Object.fromEntries([...DIA.map(d=>[d.id,{r:d.r,tri:d.tri,sev:d.sev,t3:d.t3,t7:d.t7}]),
 ['m_i',{r:0,tri:[0,3,7],t3:'i'}],['m_ii',{r:2,tri:[0,3,6],t3:'ii°'}],['m_III',{r:3,tri:[0,4,7],t3:'♭III'}],['m_iv',{r:5,tri:[0,3,7],t3:'iv'}],
 ['m_V',{r:7,tri:[0,4,7],t3:'V'}],['m_VI',{r:8,tri:[0,4,7],t3:'♭VI'}],['m_VII',{r:10,tri:[0,4,7],t3:'♭VII'}],
 ['V/ii',{r:9,tri:[0,4,7,10],sev:[0,4,7,10],t3:'V7/ii',t7:'VI7',to:'ii'}],['V/iii',{r:11,tri:[0,4,7,10],sev:[0,4,7,10],t3:'V7/iii',t7:'VII7',to:'iii'}],
 ['V/IV',{r:0,tri:[0,4,7,10],sev:[0,4,7,10],t3:'V7/IV',t7:'I7',to:'IV'}],['V/V',{r:2,tri:[0,4,7,10],sev:[0,4,7,10],t3:'V7/V',t7:'II7',to:'V'}],
 ['V/vi',{r:4,tri:[0,4,7,10],sev:[0,4,7,10],t3:'V7/vi',t7:'III7',to:'vi'}]]);
const PSETS={
 tri:{ko:'장조 3화음',en:'Major triads',sev:false,first:'I',ids:DIA.map(d=>d.id)},
 sev:{ko:'장조 7화음',en:'Major 7ths',sev:true,first:'I',ids:DIA.map(d=>d.id)},
 min:{ko:'단조',en:'Minor',sev:false,first:'m_i',ids:['m_i','m_ii','m_III','m_iv','m_V','m_VI','m_VII']},
 sec:{ko:'세컨더리 도미넌트',en:'Secondary dominants',sev:false,first:'I',ids:['I','ii','iii','IV','V','vi','V/ii','V/IV','V/V','V/vi']},
 jazz:{ko:'ii–V–I 재즈',en:'Jazz ii–V–I',sev:true,first:'I',ids:['I','ii','iii','IV','V','vi','V/ii','V/V']}};
// jazz: functional walk (every move is a common one in standards)
const JAZZ_NEXT={I:['ii','iii','IV','vi','V/ii','V/V'],ii:['V'],iii:['vi','V/ii','IV'],IV:['V','iii','ii','I'],V:['I','vi'],vi:['ii','IV','V/V'],'V/ii':['ii'],'V/V':['V']};
const SEC_DOMS=['V/ii','V/IV','V/V','V/vi'];
const prgSet=()=>PSETS[cfg.prg.set]?cfg.prg.set:(cfg.prg.sev?'sev':'tri');
function prgLab(set,id){const c=PCH[id];return PSETS[set].sev?(c.t7||c.t3):c.t3}
function prgSeq(set){const P=PSETS[set];
  if(set==='jazz'){const seq=['I'];for(let i=0;i<3;i++){const nx=JAZZ_NEXT[seq[i]];seq.push(pick(nx,c=>'prg:'+c))}return seq}
  const dia=P.ids.filter(id=>!PCH[id].to);
  const fill=(prev,not)=>pick(dia.filter(d=>d!==prev&&d!==not),c=>'prg:'+c);
  if(set==='sec'){const pos=Math.random()<.5?1:2;const D=pick(SEC_DOMS,c=>'prg:'+c),T=PCH[D].to;const seq=['I'];
    while(seq.length<4){const i=seq.length;if(i===pos){seq.push(D,T);continue}
      // the chord before a secondary dominant should not already be its target; after the target, move on
      seq.push(fill(seq[i-1],i===pos-1?T:null))}
    return seq.slice(0,4)}
  const seq=[P.first];for(let i=0;i<3;i++)seq.push(fill(seq[i]));return seq}

// ---------- i18n ----------
const T={
 ko:{tabs:['음정','화음','전위','음계','진행','멜로디','기록'],settings:'설정 (출제 범위)',next:'다음 문제',ref:'다시 듣기',cmp:'비교 듣기: 정답 → 내 답',mine:'내 답 소리',
  qI:'두 음의 음정은?',qC:'코드 성질은?',qV:'몇 전위인가요?',qP:'첫 코드 다음 3개 코드는?',qS:'어떤 음계인가요?',qM:'멜로디를 계이름으로 받아쓰세요',subM:'장조 · 으뜸화음 다음에 멜로디 · 첫 음은 도',notesN:'음 개수',
  subStart:'▶ 버튼을 눌러 시작',subP:'장조 · 첫 코드는 I(으뜸화음)',subP_tri:'장조 · 첫 코드는 I(으뜸화음)',subP_sev:'장조 7화음 · 첫 코드는 IΔ7',subP_min:'단조(V는 화성단음계의 장3화음) · 첫 코드는 i',subP_sec:'장조 · 세컨더리 도미넌트(V7/x)는 바로 다음에 목표 화음으로 풀려요',subP_jazz:'장조 7화음 · 재즈 스탠더드에 자주 나오는 흐름(ii–V–I 중심)',prgSet:'진행 종류',input:'답하는 방법',inBtn:'계이름 버튼',inKbd:'건반으로 누르기',kbdHint:'첫 음(도)은 건반에 파랗게 표시돼요. 다음 음부터 차례로 누르세요. 옥타브는 상관없어요.',
  dir:'방향',asc:'상행',desc:'하행',harm:'동시(화성)',items:'출제 항목',
  invmix:'전위 섞기',useSev:'7th 코드',triads:'3화음',sev:'7화음',
  good:'정답!',bad:'오답. 정답:',tones:'연주된 음',acc:'정답률',cnt:'푼 문제',streak:'연속 정답',
  statsT:'내 기록',weak:'자주 틀리는 항목',none:'아직 기록이 없어요. 문제를 몇 개 풀어 보세요.',
  item:'항목',tries:'시도',days:'최근 14일 연습',reset:'기록 지우기',resetQ:'정말 지울까요? 한 번 더 누르면 지워집니다.',
  foot:'피아노 음원: Salamander Grand Piano V3, Alexander Holm (CC BY 3.0). 기록은 이 기기의 브라우저에만 저장됩니다. 틀린 항목은 더 자주 나옵니다.',
  scale:'음계',smart:'약점 위주 출제',fixed:'근음 고정 (C)',auto:'맞히면 자동 다음',each:'한 음씩',preset:'빠른 선택',pTri:'3화음',pSus:'3화음+sus',pSev:'기본 7화음',pAll:'전체 16종',sound:'음색',len:'문제 수',endless:'무한',invs:'전위',done:'연습 끝',again:'다시 시작',heard:'들은 횟수',wrong:'틀림',total:'전체 정답률',piano:'그랜드 피아노',synth:'합성음 (가벼움)',rev:'공간 울림',keys:'단축키: Space 다음/재생 · A 다시 듣기 · D 한 음씩 · 1–9 답'},
 en:{tabs:['Intervals','Chords','Inversions','Scales','Progressions','Melody','Stats'],settings:'Settings (what to drill)',next:'Next',ref:'Replay',cmp:'Compare: answer → yours',mine:'Your pick',
  qI:'Name the interval',qC:'Name the chord quality',qV:'Which inversion?',qP:'Name the 3 chords after the first',qS:'Name the scale',qM:'Write the melody in solfège',subM:'Major key · tonic chord, then the melody · starts on Do',notesN:'Notes',
  subStart:'Press ▶ to start',subP:'Major key · first chord is I (tonic)',subP_tri:'Major key · first chord is I (tonic)',subP_sev:'Major 7ths · first chord is IΔ7',subP_min:'Minor key (harmonic-minor V) · first chord is i',subP_sec:'Major key · a secondary dominant (V7/x) resolves to its target next',subP_jazz:'Major 7ths · common jazz-standard moves (ii–V–I)',prgSet:'Progression type',input:'Answer with',inBtn:'Solfège buttons',inKbd:'Piano keys',kbdHint:'The first note (Do) is marked in blue. Play the following notes in order; any octave is fine.',
  dir:'Direction',asc:'Ascending',desc:'Descending',harm:'Harmonic',items:'Items',
  invmix:'Mix inversions',useSev:'7th chords',triads:'Triads',sev:'Sevenths',
  good:'Correct!',bad:'Not quite. Answer:',tones:'Notes played',acc:'Accuracy',cnt:'Answered',streak:'Streak',
  statsT:'Your progress',weak:'Most-missed items',none:'No data yet. Answer a few questions first.',
  item:'Item',tries:'Tries',days:'Practice, last 14 days',reset:'Clear history',resetQ:'Sure? Tap again to clear.',
  foot:'Piano samples: Salamander Grand Piano V3 by Alexander Holm (CC BY 3.0). History stays in this browser only. Items you miss come up more often.',
  scale:'Scales',smart:'Focus on weak items',fixed:'Fixed root (C)',auto:'Auto-next when correct',each:'Note by note',preset:'Presets',pTri:'Triads',pSus:'Triads + sus',pSev:'Basic 7ths',pAll:'All 16',sound:'Sound',len:'Questions',endless:'Endless',invs:'Inversions',done:'Session complete',again:'Start again',heard:'Heard',wrong:'Wrong',total:'Overall',piano:'Grand piano',synth:'Synth (light)',rev:'Room reverb',keys:'Keys: Space next/play · A replay · D note by note · 1–9 answer'}};
const lang='ko';
const t=k=>T[lang][k];

// ---------- adaptive picker ----------
let stats=LS.get('er_stats',{}); // key -> {c,n,w(last wrong ts)}
let days=LS.get('er_days',{});
function rec(key,ok){const s=stats[key]||(stats[key]={c:0,n:0});s.n++;if(ok)s.c++;else s.w=Date.now();LS.set('er_stats',stats);logAct('ear');
  const d=new Date().toISOString().slice(0,10);days[d]=(days[d]||0)+1;LS.set('er_days',days);}
function weight(key){const s=stats[key];if(!s)return 1.5;const err=(s.n-s.c+1)/(s.n+2);return .6+err*4;}
function pick(arr,keyFn){if(!cfg.smart)return arr[Math.floor(Math.random()*arr.length)];
  const w=arr.map(a=>weight(keyFn(a)));let r=Math.random()*w.reduce((x,y)=>x+y,0);for(let i=0;i<arr.length;i++){r-=w[i];if(r<=0)return arr[i]}return arr[arr.length-1];}

// ---------- config ----------
const DEF={mode:'int',smart:true,
 int:{dir:['asc','desc','harm'],items:['m2','M2','m3','M3','P4','P5','P8'],fixed:false},
 chd:{items:['maj','min','dim','aug'],invs:['root'],fixed:false},
 len:20,
 auto:false,
 inv:{sev:false},
 mel:{n:4,input:'btn'},
 scl:{items:['ion','aeo','harm','mel'],dir:'asc'},
 prg:{sev:false}};
let cfg=Object.assign({},DEF,LS.get('er_cfg',{}));
for(const k of ['int','chd','inv','scl','prg','mel'])cfg[k]=Object.assign({},DEF[k],cfg[k]||{});
const saveCfg=()=>LS.set('er_cfg',cfg);
// arriving from a lesson's practice card: start with that lesson's items picked (once; the reader can change them as usual)
let presetNote=null;try{const pr=JSON.parse(sessionStorage.getItem('mc_preset')||'null');if(pr&&pr.mode===mode&&Array.isArray(pr.items)&&cfg[mode]){sessionStorage.removeItem('mc_preset');cfg[mode].items=pr.items.slice();saveCfg();presetNote=`'${pr.from}' 레슨에서 왔어요. ${pr.t}만 골라 뒀어요. 아래에서 언제든 바꿀 수 있어요.`}}catch(e){}
if(presetNote)setTimeout(()=>{const h=main.querySelector('.page-head');if(h&&main.isConnected)h.after(el('p',{class:'note preset-note',role:'status'},presetNote))},0);

// ---------- question generation ----------
let Q=null,streak=0,sess={c:0,n:0,items:{}},finished=false;
function resetSess(){sess={c:0,n:0,items:{}};finished=false;streak=0;Q=null}
function tally(key,ok){const it=sess.items[key]||(sess.items[key]={n:0,w:0});it.n++;if(!ok)it.w++;}
function gen(){
  const m=cfg.mode;
  if(m==='int'){const pool=INTERVALS.filter(i=>cfg.int.items.includes(i.id));const dirs=cfg.int.dir.length?cfg.int.dir:['asc'];
    const iv=pick(pool,i=>'int:'+i.id);const dir=dirs[rnd(0,dirs.length-1)];const lo=cfg.int.fixed?60:rnd(52,64);const hi=lo+iv.s;
    const intEv=s=>{const h=lo+s;return dir==='harm'?[{at:0,dur:1.8,notes:[lo,h]}]:dir==='asc'?[{at:0,dur:1,notes:[lo]},{at:.75,dur:1.4,notes:[h]}]:[{at:0,dur:1,notes:[h]},{at:.75,dur:1.4,notes:[lo]}]};
    const ev=intEv(iv.s);
    return {alt:id=>intEv(INTERVALS.find(i=>i.id===id).s),key:'int:'+iv.id,ans:iv.id,choices:pool.map(i=>({id:i.id,ko:i.ko,en:i.en})),ev,notes:[lo,hi],sub:t(dir)};}
  if(m==='chd'){const pool=CHORDS.filter(c=>cfg.chd.items.includes(c.id));const ch=pick(pool,c=>'chd:'+c.id);
    const root=cfg.chd.fixed?48:rnd(48,58);let notes=ch.t.map(x=>root+x);
    const okInv=INVS.map((v,i)=>i).filter(i=>i<notes.length&&cfg.chd.invs.includes(INVS[i].id));const k=okInv.length?okInv[rnd(0,okInv.length-1)]:0;for(let i=0;i<k;i++)notes.push(notes.shift()+12);
    const ev=[{at:0,dur:2.2,notes}];
    // same root and inversion, other chord quality (inversion capped by that chord's size)
    const chdAlt=id=>{const c=CHORDS.find(x=>x.id===id);const ns=c.t.map(x=>root+x);for(let i=0;i<Math.min(k,ns.length-1);i++)ns.push(ns.shift()+12);return[{at:0,dur:2.2,notes:ns}]};
    return {alt:chdAlt,key:'chd:'+ch.id,ans:ch.id,choices:pool.map(c=>({id:c.id,ko:c.ko,en:c.ab})),ev,notes,sub:lang==='ko'?'동시에 울리는 코드 · 「한 음씩」으로 분해해서 듣기':'Block chord · use “Note by note” to hear it spread'};}
  if(m==='inv'){const sev=cfg.inv.sev;const qualities=sev?['7','maj7','m7']:['maj','min'];const q=qualities[rnd(0,qualities.length-1)];
    const ch=CHORDS.find(c=>c.id===q);const invs=INVS.slice(0,sev?4:3);const iv=pick(invs,i=>'inv:'+i.id);const k=INVS.indexOf(iv);
    const root=rnd(50,58);let notes=ch.t.map(x=>root+x);for(let i=0;i<k;i++)notes.push(notes.shift()+12);
    const ev=[{at:0,dur:2.2,notes},{at:2.3,dur:1.4,notes:[notes[0]],vel:.6}];
    const invAlt=id=>{const kk=INVS.findIndex(x=>x.id===id);const ns=ch.t.map(x=>root+x);for(let i=0;i<kk;i++)ns.push(ns.shift()+12);return[{at:0,dur:2.2,notes:ns},{at:2.3,dur:1.4,notes:[ns[0]],vel:.6}]};
    return {alt:invAlt,key:'inv:'+iv.id,ans:iv.id,choices:invs.map(i=>({id:i.id,ko:i.ko,en:i.en})),ev,notes,sub:(lang==='ko'?ch.ko+' 코드 · 마지막에 베이스음':ch.en+' chord · bass note last')};}
  if(m==='scl'){const pool=SCALES.filter(x=>cfg.scl.items.includes(x.id));const sc=pick(pool,s=>'scl:'+s.id);const root=rnd(55,62);let notes=[...sc.s,12].map(x=>root+x);
    let d=cfg.scl.dir;if(d==='both')d=Math.random()<.5?'asc':'desc';
    // melodic minor descends as natural minor in classical usage; jazz melodic minor keeps the same notes — we keep the ascending form both ways and label it so
    if(d==='desc')notes=[...notes].reverse();
    const ev=notes.map((n,i)=>({at:i*.32,dur:.6,notes:[n]}));
    const sclAlt=id=>{let ns=[...SCALES.find(x=>x.id===id).s,12].map(x=>root+x);if(d==='desc')ns.reverse();return ns.map((n,i)=>({at:i*.32,dur:.6,notes:[n]}))};
    return {alt:sclAlt,key:'scl:'+sc.id,ans:sc.id,choices:pool.map(s=>({id:s.id,ko:s.ko,en:s.en})),ev,notes,sub:lang==='ko'?(d==='asc'?'상행 1옥타브':'하행 1옥타브'):(d==='asc'?'One octave ascending':'One octave descending')};}
  if(m==='mel'){const tonic=rnd(55,62);const SC=[0,2,4,5,7,9,11,12];const len=cfg.mel.n;let idx=0;const seq=[0];
    for(let i=1;i<len;i++){const r=Math.random();let step=r<.5?1:r<.8?2:r<.93?3:4;if(Math.random()<.5)step=-step;
      let nx=idx+step;if(nx<0||nx>7)nx=idx-step;nx=Math.max(0,Math.min(7,nx));if(nx===idx)nx=idx>3?idx-1:idx+1;seq.push(nx);idx=nx;}
    const notes=seq.map(d=>tonic+SC[d]);const ev=[{at:0,dur:1.1,notes:[tonic-12,tonic,tonic+4,tonic+7],vel:.6}];
    notes.forEach((n,i)=>ev.push({at:1.5+i*.6,dur:.75,notes:[n]}));
    const SOL=lang==='ko'?['도','레','미','파','솔','라','시','도↑']:['Do','Re','Mi','Fa','Sol','La','Ti','Do↑'];const NUM=['1','2','3','4','5','6','7','8'];
    // a guess id → MIDI: scale degree, or 'c'+semitones for an off-scale key (keyboard input keeps the pressed octave)
    const g2m=(g,i)=>Q&&Q.kres&&Q.kres[i]!=null?Q.kres[i]:g[0]==='c'?tonic+(+g.slice(1)):tonic+SC[+g];
    const melEv=ns=>[{at:0,dur:1.1,notes:[tonic-12,tonic,tonic+4,tonic+7],vel:.6},...ns.map((n,i)=>({at:1.5+i*.6,dur:.75,notes:[n]}))];
    return {key:'mel',tonic,g2m,alt:g=>melEv([tonic,...g.map((x,i)=>g2m(x,i))]),seq,ans:seq.slice(1).map(String),choices:SOL.map((x,i)=>({id:String(i),ko:x,en:NUM[i]})),ev,notes,
      sub:t('subM'),multi:true,pos:0,res:[],kp:'mel:',first:'0',lab:c=>c[0]==='c'?(lang==='ko'?'음계 밖 음':'Non-scale'):SOL[+c],eachNotes:p=>[notes[Math.min(p+1,notes.length-1)]]};}
  if(m==='prg'){const set=prgSet(),P=PSETS[set],sev=P.sev;const key=rnd(0,11);const tonic=48+key; // bass octave
    const seq=prgSeq(set);
    // voice leading: bass = root (oct 2-3), upper voices nearest to previous
    const build=seq=>{let upper=null;const ev=[];const allNotes=[];
    seq.forEach((id,i)=>{const d=PCH[id];const pcs=(sev&&d.sev?d.sev:d.tri).map(x=>(key+d.r+x)%12);
      let bass=tonic+d.r;if(bass>=tonic+8)bass-=12;if(bass>55)bass-=12; // keep the bass under the upper voices (G#2–G3)
      const cand=voicings(pcs,pcs.length).filter(v=>v[0]>bass);let best=cand[0];
      if(upper){let bd=1e9;for(const v of cand){const dd=v.reduce((a,n,j)=>a+Math.abs(n-(upper[j]??upper[upper.length-1])),0);if(dd<bd){bd=dd;best=v}}}
      else{best=cand.reduce((a,v)=>Math.abs(v[0]-62)<Math.abs(a[0]-62)?v:a)}
      upper=best;const notes=[bass,...best];allNotes.push(...notes);ev.push({at:i*1.25,dur:1.4,notes,vel:.75});});return{ev,allNotes}};
    const{ev,allNotes}=build(seq);
    const lab=c=>prgLab(set,c);
    return {alt:g=>build([seq[0],...g]).ev,key:'prg',tk:key,set,seq,ans:seq.slice(1),choices:P.ids.map(id=>({id,ko:lab(id),en:lab(id)})),ev,notes:allNotes,sub:t('subP_'+set),multi:true,pos:0,res:[],kp:'prg:',first:P.first,lab,eachNotes:p=>ev[Math.min(p+1,3)].notes};}
}
function voicings(pcs,n){const out=[];for(let r=0;r<n;r++){const order=pcs.slice(r).concat(pcs.slice(0,r));
  for(let base=55;base<=67;base++){if(base%12!==order[0])continue;const v=[base];for(let i=1;i<order.length;i++){let x=order[i];while(x<=v[v.length-1])x+=12;v.push(x)}
    if(v[v.length-1]<=79)out.push(v);}}return out;}

// ---------- rendering ----------
const TABS=[['int',0],['chd',1],['inv',2],['scl',3],['prg',4],['mel',5],['stats',6]];
function renderTabs(){const nav=$('tabs');nav.innerHTML='';TABS.forEach(([id,i])=>{const b=document.createElement('button');b.role='tab';b.textContent=t('tabs')[i];
  if(view==='stats')b.setAttribute('aria-selected',String(id==='stats'));else b.setAttribute('aria-selected',String(cfg.mode===id));
  b.onclick=()=>go('ear-'+id);nav.appendChild(b)});}
let view=mode==='stats'?'stats':'drill';if(mode!=='stats'&&TABMODES.includes(mode)){cfg.mode=mode;saveCfg()}
function tog(label,on,fn){const b=document.createElement('button');b.className='tog';b.textContent=label;b.setAttribute('aria-pressed',String(on));b.onclick=()=>{fn();saveCfg();resetSess();render()};return b}
function lbl(x){const s=document.createElement('span');s.className='lbl';s.textContent=x;return s}
const CGROUPS=[['3화음',['maj','min','dim','aug']],['서스(sus)',['sus2','sus4']],['7화음',['7','maj7','m7','m7b5','dim7','mMaj7','aug7','augMaj7']],['6화음',['6','m6']]];
function renderPicker(){const pk=$('picker');pk.hidden=cfg.mode!=='chd';if(pk.hidden)return;pk.innerHTML='';
  const set=()=>{saveCfg();resetSess();render()};
  pk.append(el('div',{class:'pk-head'},el('b',{},'연습할 화음 고르기'),el('span',{class:'note'},cfg.chd.items.length+'개 선택 · 2개 이상')));
  CGROUPS.forEach(([g,ids])=>{const all=ids.every(id=>cfg.chd.items.includes(id));
    const row=el('div',{class:'pk-group'},el('button',{class:'pk-all','aria-pressed':String(all),onclick:()=>{if(all){const rest=cfg.chd.items.filter(x=>!ids.includes(x));if(rest.length>=2)cfg.chd.items=rest}else cfg.chd.items=[...new Set([...cfg.chd.items,...ids])];set()}},g+(all?' · 모두 해제':' · 모두 선택')));
    const box=el('div',{class:'pk-items'});
    ids.forEach(id=>{const c=CHORDS.find(x=>x.id===id);const on=cfg.chd.items.includes(id);
      box.append(el('button',{class:'pk','aria-pressed':String(on),onclick:()=>{const i=cfg.chd.items.indexOf(id);if(i>=0){if(cfg.chd.items.length>2)cfg.chd.items.splice(i,1)}else cfg.chd.items.push(id);set()}},
        el('span',{class:'pk-box'},on?'✓':''),el('span',{class:'pk-name'},c.ko,el('small',{},c.ab))))});
    row.append(box);pk.append(row)});
  const inv=el('div',{class:'pk-group'},el('span',{class:'pk-all static'},'전위'));const ib=el('div',{class:'pk-items'});
  INVS.forEach(v=>{const on=cfg.chd.invs.includes(v.id);ib.append(el('button',{class:'pk','aria-pressed':String(on),onclick:()=>{const i=cfg.chd.invs.indexOf(v.id);if(i>=0){if(cfg.chd.invs.length>1)cfg.chd.invs.splice(i,1)}else cfg.chd.invs.push(v.id);set()}},el('span',{class:'pk-box'},on?'✓':''),el('span',{},v.ko)))});
  inv.append(ib);pk.append(inv,el('p',{class:'note'},'3전위는 7화음에만 적용돼요. 문제 수·음색 등은 아래 설정에 있어요.'));}
function renderOpts(){const o=$('opts');o.innerHTML='';const m=cfg.mode;
  const toggleIn=(arr,id,min=2)=>{const i=arr.indexOf(id);if(i>=0){if(arr.length>min)arr.splice(i,1)}else arr.push(id)};
  if(m==='int'){o.append(lbl(t('dir')));['asc','desc','harm'].forEach(d=>o.append(tog(t(d),cfg.int.dir.includes(d),()=>toggleIn(cfg.int.dir,d,1))));
    o.append(lbl(t('items')));INTERVALS.forEach(i=>o.append(tog(lang==='ko'?i.ko:i.en,cfg.int.items.includes(i.id),()=>toggleIn(cfg.int.items,i.id))));o.append(lbl(''));o.append(tog(t('fixed'),cfg.int.fixed,()=>cfg.int.fixed=!cfg.int.fixed));}
  if(m==='chd'){o.append(lbl(''));o.append(tog(t('fixed'),cfg.chd.fixed,()=>cfg.chd.fixed=!cfg.chd.fixed));}
  if(m==='mel'){o.append(lbl(t('notesN')));[3,4,5,6,8].forEach(n=>o.append(tog(String(n),cfg.mel.n===n,()=>cfg.mel.n=n)));
    o.append(lbl(t('input')));[['btn',t('inBtn')],['kbd',t('inKbd')]].forEach(([id,nm])=>o.append(tog(nm,(cfg.mel.input||'btn')===id,()=>cfg.mel.input=id)));}
  if(m==='scl'){o.append(lbl(t('dir')));[['asc','asc'],['desc','desc'],['both','both']].forEach(([id])=>o.append(tog(id==='both'?(lang==='ko'?'섞기':'Both'):t(id),cfg.scl.dir===id,()=>cfg.scl.dir=id)));
    o.append(lbl(t('items')));SCALES.forEach(x=>o.append(tog(lang==='ko'?x.ko:x.en,cfg.scl.items.includes(x.id),()=>toggleIn(cfg.scl.items,x.id))));}
  if(m==='inv'){o.append(tog(t('triads'),!cfg.inv.sev,()=>cfg.inv.sev=false));o.append(tog(t('sev'),cfg.inv.sev,()=>cfg.inv.sev=true));}
  if(m==='prg'){o.append(lbl(t('prgSet')));Object.entries(PSETS).forEach(([id,p])=>o.append(tog(lang==='ko'?p.ko:p.en,prgSet()===id,()=>{cfg.prg.set=id;cfg.prg.sev=p.sev})));}
  o.append(lbl(t('len')));[10,20,30,50,0].forEach(n=>o.append(tog(n?String(n):t('endless'),cfg.len===n,()=>cfg.len=n)));
  o.append(lbl(t('sound')));SOUNDS.forEach(([id,name])=>o.append(tog(name,soundMode===id,()=>{soundMode=id;LS.set('er_sound',soundMode)})));o.append(tog(t('rev'),revOn,()=>setReverb(!revOn)));
  o.append(lbl(''));o.append(tog(t('smart'),cfg.smart,()=>cfg.smart=!cfg.smart));o.append(tog(t('auto'),cfg.auto,()=>cfg.auto=!cfg.auto));
  const k=document.createElement('p');k.className='note';k.style.margin='4px 0 0';k.style.width='100%';k.textContent=t('keys');o.append(k);}
const qText={int:'qI',chd:'qC',inv:'qV',scl:'qS',prg:'qP',mel:'qM'};
let answered=false;
function renderQ(){
  const res=$('result');res.hidden=!finished;$('play').disabled=finished;if(finished){renderResult()}
  $('q').textContent=t(qText[cfg.mode]);$('sub').textContent=Q?Q.sub:t('subStart');
  const A=$('answers');A.innerHTML='';const sl=$('slots');
  if(Q&&Q.multi){sl.hidden=false;sl.innerHTML='';const lab=Q.lab;
    const first=document.createElement('div');first.className='slot good';first.textContent=lab(Q.first);sl.append(first);
    for(let i=0;i<Q.ans.length;i++){const s=document.createElement('div');s.className='slot'+(i===Q.pos&&!answered?' cur':'');
      if(Q.res[i]!=null){s.className='slot '+(Q.res[i].ok?'good':'bad');s.textContent=lab(Q.res[i].g)+(Q.res[i].ok?'':' → '+lab(Q.ans[i]))}else s.textContent='?';sl.append(s)}}
  else sl.hidden=true;
  const ch=Q?Q.choices:(cfg.mode==='prg'?PSETS[prgSet()].ids.map(id=>({id,ko:prgLab(prgSet(),id),en:prgLab(prgSet(),id)})):[]);
  ch.forEach(c=>{const b=document.createElement('button');b.className='ans';b.dataset.id=c.id;
    b.innerHTML=lang==='ko'&&c.ko!==c.en?`${c.ko}<span class="en">${c.en}</span>`:`${lang==='ko'?c.ko:c.en}`;
    b.disabled=!Q||answered;b.onclick=()=>answer(c.id,b);A.append(b)});
  if(cfg.mode==='mel'&&cfg.mel.input==='kbd'&&Q&&Q.notes){A.innerHTML='';const tonic=Q.notes[0];
    const kb=pianoKeys(m=>{playEvents([{at:0,dur:.6,notes:[m],vel:.8}]);if(!Q||answered)return;
      const want=Q.notes[Q.pos+1],rel=((m-tonic)%12+12)%12,SCL=[0,2,4,5,7,9,11];
      const id=rel===((want-tonic)%12+12)%12?Q.ans[Q.pos]:SCL.includes(rel)?String(SCL.indexOf(rel)):'c'+rel;(Q.kres||(Q.kres=[]))[Q.pos]=m;answer(id)},53,76);
    kb.mark(tonic,'first');
    Q.res.forEach((r,i)=>{if(!r)return;if(r.ok)kb.mark(Q.notes[i+1],'good');else if(Q.kres&&Q.kres[i]!=null)kb.mark(Q.kres[i],'bad')});
    if(answered)Q.notes.slice(1).forEach((m,i)=>{if(!Q.res[i]||!Q.res[i].ok)kb.mark(m,'show')});
    const w=el('div',{class:'pkbd-scroll',style:'grid-column:1/-1'},kb.el);A.append(w,el('p',{class:'note',style:'grid-column:1/-1;margin:0'},t('kbdHint')))}
  $('next').textContent=Q&&!answered?t('ref'):t('next');$('ref').textContent=t('ref');$('ref').hidden=!Q||!answered;$('each').textContent=t('each');$('each').hidden=!Q;
  $('next').onclick=()=>{if(finished){resetSess();render();newQ();return}if(Q&&!answered){replay()}else{newQ()}};
  const canCmp=!!(Q&&answered&&Q.mine!=null&&Q.alt);$('cmp').hidden=$('mine').hidden=!canCmp;$('cmp').textContent=t('cmp');$('mine').textContent=t('mine');
  $('cmp').onclick=playCmp;$('mine').onclick=playMine;
  if(finished){$('next').textContent=t('again');$('next').hidden=true;$('each').hidden=true}else $('next').hidden=false;
  $('melcmp').hidden=!(answered&&Q&&cfg.mode==='mel');if(answered&&Q&&cfg.mode==='mel')melCompare();
  if(answered&&Q&&cfg.mode==='prg'&&Q.ev){prgSteps()}else{$('prgsteps').hidden=true;drawKbd(answered&&Q?Q.notes:[])}
  $('score').innerHTML=`<span>${t('cnt')} <b>${sess.n}${cfg.len?' / '+cfg.len:''}</b></span><span>${t('acc')} <b>${sess.n?Math.round(sess.c/sess.n*100):0}%</b></span><span>${t('streak')} <b>${streak}</b></span>`;}
// after a progression answer: step through each chord on the keyboard (voicing + bass line)
const QSUF={'0,4,7':'','0,3,7':'m','0,3,6':'dim','0,4,7,10':'7','0,4,7,11':'maj7','0,3,7,10':'m7','0,3,6,10':'m7♭5'};
// key-aware spelling: tonic name by key (flats for F/B♭/E♭…, minor keys G♯/C♯), chord root = scale-degree letter, chord tones stack thirds
const LET='CDEFGAB',LPC=[0,2,4,5,7,9,11],ACC={0:'',1:'♯',2:'𝄪',11:'♭',10:'𝄫'},STEP={0:0,2:1,3:2,4:2,5:3,7:4,8:5,9:5,10:6,11:6};
const TONIC_MAJ=['C','D♭','D','E♭','E','F','F♯','G','A♭','A','B♭','B'],TONIC_MIN=['C','C♯','D','E♭','E','F','F♯','G','G♯','A','B♭','B'];
const spellPc=(li,pc)=>LET[li%7]+(ACC[((pc-LPC[li%7])%12+12)%12]??'?');
function prgChord(id){const d=PCH[id],P=PSETS[Q.set];const iv=(P.sev&&d.sev?d.sev:d.tri);const tn=(Q.set==='min'?TONIC_MIN:TONIC_MAJ)[Q.tk%12];
  const tl=LET.indexOf(tn[0]),rl=tl+STEP[d.r],rpc=(Q.tk+d.r)%12;return{root:spellPc(rl,rpc),rl,rpc,iv,name:spellPc(rl,rpc)+(QSUF[iv.join(',')]??'')}}
function prgAbs(id){return prgChord(id).name}
function prgNote(id,m){const c=prgChord(id);const k=c.iv.indexOf(((m-c.rpc)%12+12)%12);return(k<0?NAMES[m%12]:spellPc(c.rl+[0,2,4,6][k],m%12))+(Math.floor(m/12)-1)}
// melody dictation: after the answer, the correct melody on a staff (missed notes blue) and, if any miss, the learner's version under it (wrong notes red)
const MEL_KEYS={7:['G',4],8:['Ab',5],9:['A',5],10:['Bb',6],11:['B',6],0:['C',0],1:['Db',1],2:['D',1]};
const MEL_BLUE='#2E47C9',MEL_RED='#B5352F';
function melSpell(m,tonic){const[,tl]=MEL_KEYS[tonic%12];const rel=((m-tonic)%12+12)%12;const SC=[0,2,4,5,7,9,11];let d=SC.indexOf(rel);
  if(d<0){ // off-scale: usual ♯1 ♭3 ♯4 ♭6 ♭7, but take the other neighbour when that avoids a double or a ♭/♯ on a white key
    const pref={1:0,3:2,6:3,8:5,10:6}[rel],alt=SC.indexOf(rel-1)===pref?SC.indexOf(rel+1):SC.indexOf(rel-1);
    const score=k=>{const a=k.split('/')[0].slice(1);return a.length>1?3:/^(cb|fb|e#|b#)/.test(k)?2:0};
    const kp=spell(m,(tl+pref)%7).key,ka=spell(m,(tl+alt)%7).key;return score(ka)<score(kp)?ka:kp}
  return spell(m,(tl+d)%7).key}
function melStaff(box,notes,hl,tonic){const key=MEL_KEYS[tonic%12][0];
  requestAnimationFrame(()=>drawScore(box,{clef:'treble',key,time:[4,4],notes:notes.map(m=>({keys:[melSpell(m,tonic)],d:'q'})),highlight:hl,lineH:110,minMeasure:170}))}
function melCompare(){const box=$('melcmp'),ko=lang==='ko';box.innerHTML='';const tn=Q.tonic,ans=Q.notes;
  const mine=[tn,...Q.res.map((r,i)=>Q.g2m(r.g,i))];const miss=Q.res.map((r,i)=>r.ok?null:i+1).filter(x=>x!=null);
  const hlA={},hlM={};miss.forEach(i=>{hlA[i]=MEL_BLUE;hlM[i]=MEL_RED});
  const playN=ns=>playEvents(ns.map((n,i)=>({at:i*.6,dur:.75,notes:[n]})));
  const pa=el('div',{class:'paper mel-paper',role:'img','aria-label':(ko?'정답 악보: ':'Answer: ')+Q.ans.map(Q.lab).join(' ')});
  box.append(el('div',{class:'mc-row'},el('b',{},ko?'정답':'Answer'),el('button',{class:'btn',type:'button',onclick:()=>playN(ans)},ko?'▶ 정답 듣기':'▶ Play')),pa);melStaff(pa,ans,hlA,tn);
  if(miss.length){const pm=el('div',{class:'paper mel-paper',role:'img','aria-label':(ko?'내 답 악보: ':'Your answer: ')+Q.res.map(r=>Q.lab(r.g)).join(' ')});
    box.append(el('div',{class:'mc-row'},el('b',{},ko?'내 답':'Yours'),el('button',{class:'btn',type:'button',onclick:()=>playN(mine)},ko?'▶ 내 답 듣기':'▶ Play')),pm);melStaff(pm,mine,hlM,tn);
    box.append(el('p',{class:'note'},el('span',{class:'mc-k blue'},ko?'파랑':'Blue'),ko?' 놓친 음의 정답, ':' correct note, ',el('span',{class:'mc-k red'},ko?'빨강':'Red'),ko?` 내가 고른 음. ${miss.length}곳이 달라요.`:` your pick. ${miss.length} differ.`))}
  else box.append(el('p',{class:'note'},ko?'모두 맞혔어요. 악보로 한 번 더 읽어 보세요.':'All correct. Read it once more on the staff.'))}
let prgTimers=[];
function prgShow(i){if(!Q||!Q.ev||!Q.ev[i])return;Q.sel=i;const ns=Q.ev[i].notes;drawKbd(ns,ns[0]);
  document.querySelectorAll('#prgsteps .ps').forEach((b,j)=>{b.setAttribute('aria-pressed',j===i?'true':'false')});
  const v=$('prgvoice');if(v)v.textContent=(lang==='ko'?'건반: ':'Keys: ')+ns.map(m=>prgNote(Q.seq[i],m)).join(' ')+(lang==='ko'?' (● 베이스)':' (● bass)')}
function prgWalk(){prgTimers.forEach(clearTimeout);prgTimers=[];if(!Q||!Q.ev)return;playEvents(Q.ev);Q.ev.forEach((e,i)=>prgTimers.push(setTimeout(()=>{if(answered&&Q&&Q.ev)prgShow(i)},e.at*1000)))}
function prgSteps(){const box=$('prgsteps');box.hidden=false;const ko=lang==='ko';const ids=Q.seq;
  const bassLine=ids.map(id=>prgChord(id).root).join(' – ');
  box.innerHTML='';
  box.append(el('div',{class:'ps-head'},el('b',{},ko?'진행을 건반으로 보기':'See the progression'),el('button',{class:'btn',type:'button',onclick:prgWalk},ko?'▶ 차례로 보기':'▶ Step through')));
  const row=el('div',{class:'ps-row'});ids.forEach((id,i)=>row.append(el('button',{class:'ps',type:'button','aria-pressed':'false',onclick:()=>{prgTimers.forEach(clearTimeout);prgShow(i);playEvents([{at:0,dur:1.4,notes:Q.ev[i].notes,vel:.75}])}},
    el('span',{class:'ps-n'},String(i+1)),el('b',{},Q.lab(id)),el('span',{class:'ps-abs'},prgAbs(id)))));box.append(row);
  box.append(el('p',{class:'note',id:'prgvoice'}),el('p',{class:'note'},(ko?'베이스 라인: ':'Bass line: ')+bassLine+(ko?' · 윗성부는 앞 화음과 가장 가까운 음으로 이어져요.':' · upper voices move to the nearest notes.')));
  prgShow(Q.sel??0)}
function newQ(){if(finished)return;prgTimers.forEach(clearTimeout);Q=gen();answered=false;$('fb').textContent='';$('fb').className='feedback';renderQ();replay();}
function each(){if(!Q)return;const ns=Q.multi?Q.eachNotes(Q.pos):[...Q.notes].sort((a,b)=>a-b);playEvents(ns.map((n,i)=>({at:i*.55,dur:.9,notes:[n]})));}
function replay(){if(!Q){newQ();return}playEvents(Q.ev)}
// after a miss: the learner's pick, built on the same root/key/voicing, so the difference is the only thing that changes
function mineEv(){if(!Q||!answered||!Q.alt||Q.mine==null)return null;try{return Q.alt(Q.mine)}catch(e){return null}}
const evEnd=ev=>ev.reduce((m,e)=>Math.max(m,e.at+e.dur),0);
function playMine(){const m=mineEv();if(m)playEvents(m)}
function playCmp(){const m=mineEv();if(!m)return;const off=evEnd(Q.ev)+.9;playEvents([...Q.ev,...m.map(e=>({...e,at:e.at+off}))])}
function answer(id,btn){if(!Q||answered)return;
  if(Q.multi){const ok=id===Q.ans[Q.pos];Q.res[Q.pos]={g:id,ok};rec(Q.kp+Q.ans[Q.pos],ok);Q.pos++;
    tally(Q.kp+Q.ans[Q.pos-1],ok);
    if(Q.pos>=Q.ans.length){answered=true;const all=Q.res.every(r=>r.ok);if(!all)(sess.wq||(sess.wq=[])).push({t:Q.ans.map(Q.lab).join(' – '),ev:Q.ev});if(!all&&(cfg.mode==='prg'||cfg.mode==='mel'))Q.mine=Q.res.map(r=>r.g);sess.n++;if(all){sess.c++;streak++}else streak=0;if(cfg.len&&sess.n>=cfg.len)finished=true;
      $('fb').textContent=all?t('good'):t('bad')+' '+Q.ans.map(Q.lab).join(' – ');$('fb').className='feedback '+(all?'good':'bad');}
    renderQ();return;}
  answered=true;const ok=id===Q.ans;if(!ok){Q.mine=id;const cw=Q.choices.find(x=>x.id===Q.ans);(sess.wq||(sess.wq=[])).push({t:cw?cw.ko:labelFor(Q.key),ev:Q.ev})}rec(Q.key,ok);tally(Q.key,ok);sess.n++;if(ok){sess.c++;streak++}else streak=0;if(cfg.len&&sess.n>=cfg.len)finished=true;
  renderQ();document.querySelectorAll('.ans').forEach(b=>{if(b.dataset.id===Q.ans)b.classList.add('good');else if(b.dataset.id===id)b.classList.add('bad')});
  const c=Q.choices.find(x=>x.id===Q.ans);$('fb').textContent=ok?t('good'):`${t('bad')} ${lang==='ko'?c.ko:c.en}`;$('fb').className='feedback '+(ok?'good':'bad');
  if(ok&&cfg.auto&&!finished){const q0=Q;setTimeout(()=>{if(Q===q0&&view==='drill'&&document.body.contains(main.firstChild))newQ()},1100)}}

// keyboard C3..B5 (MIDI 48..83)
const NAMES=['C','C♯','D','E♭','E','F','F♯','G','A♭','A','B♭','B'];
function drawKbd(hl,bass){const svg=$('kbd');const lo=hl.some(m=>m<48)?36:48,hi=83;const whites=[];for(let m=lo;m<=hi;m++)if(![1,3,6,8,10].includes(m%12))whites.push(m);
  const W=700/whites.length;let s='';const H=new Set(hl);
  whites.forEach((m,i)=>{s+=`<rect x="${i*W+.5}" y="1" width="${W-1}" height="86" rx="3" fill="${H.has(m)?'var(--key-hi)':'var(--key-w)'}" stroke="var(--line)"/>`;
    if(m%12===0)s+=`<text x="${i*W+W/2}" y="80" font-size="9" text-anchor="middle" fill="${H.has(m)?'var(--accent-ink)':'#7a8090'}" font-family="IBM Plex Mono,monospace">C${Math.floor(m/12)-1}</text>`;});
  for(let m=lo;m<=hi;m++){if(![1,3,6,8,10].includes(m%12))continue;const wi=whites.filter(x=>x<m).length;
    s+=`<rect x="${wi*W-W*.32}" y="1" width="${W*.64}" height="54" rx="2" fill="${H.has(m)?'var(--key-hi)':'var(--key-b)'}"/>`;}
  if(bass!=null&&bass>=lo){const blk=[1,3,6,8,10].includes(bass%12),wi=whites.filter(x=>x<bass).length;const cx=blk?wi*W:wi*W+W/2;
    s+=`<circle cx="${cx}" cy="${blk?44:62}" r="${Math.min(5,W*.28)}" fill="${blk?'var(--key-w)':'var(--key-b)'}"/>`}
  svg.innerHTML=s;svg.setAttribute('aria-label',hl.length?t('tones')+': '+hl.map(m=>NAMES[m%12]+(Math.floor(m/12)-1)).join(' '):'');}

function renderResult(){const keys=Object.keys(sess.items).sort((a,b)=>(sess.items[b].w/sess.items[b].n)-(sess.items[a].w/sess.items[a].n));
  const pct=sess.n?Math.round(sess.c/sess.n*100):0,stars=pct>=100?3:pct>=90?2:pct>=80?1:0,nm=CN_EAR[cfg.mode]||'청음';
  let h=`<summary>${t('item')}별 정답률</summary><div style="overflow-x:auto"><table><thead><tr><th>${t('item')}</th><th>${t('heard')}</th><th>${t('wrong')}</th><th>${t('acc')}</th><th><span class="sr">막대</span></th></tr></thead><tbody>`;
  keys.forEach(k=>{const it=sess.items[k];const p=Math.round((it.n-it.w)/it.n*100);h+=`<tr><td>${labelFor(k)}</td><td>${it.n}</td><td>${it.w}</td><td>${p}%</td><td><div class="bar"><i class="${p<60?'low':''}" style="width:${p}%"></i></div></td></tr>`});
  const log=el('details',{class:'rc-log',open:keys.length<=8?'':null,html:h+'</tbody></table></div>'});
  const msg=stars===3?'전부 맞혔어요! 문제 수를 늘리거나 항목을 더 넣어 보세요.':stars?'잘했어요. 아래 틀린 소리를 한 번씩 다시 들어 보세요.':'괜찮아요. 틀린 소리를 다시 듣고, 헷갈리는 항목만 골라 한 번 더 해 보세요.';
  const again=()=>{resetSess();render();newQ()};
  const res=$('result');res.innerHTML='';
  res.append(resultCard({c:sess.c,n:sess.n,stars,here:curView,msg:t('done')+' · '+msg,log:keys.length?log:null,miss:sess.wq||[],
    missNote:'▶를 누르면 그 문제를 다시 들려줘요.',again:[t('again'),again],
    share:shareBtn(`${nm} 청음 ${sess.n}문제 ${pct}% ${'★'.repeat(stars)}${'☆'.repeat(3-stars)} 너는 몇 개?`,null,nm+' 청음 · 윤주성 음악교실')}));}
const CN_EAR={int:'음정',chd:'화음',inv:'전위',scl:'음계',prg:'코드 진행',mel:'멜로디'};
function labelFor(key){const [k,id]=key.split(':');
  if(k==='int'){const i=INTERVALS.find(x=>x.id===id);return (lang==='ko'?'음정 · ':'Interval · ')+(lang==='ko'?i.ko:i.en)}
  if(k==='chd'){const c=CHORDS.find(x=>x.id===id);return (lang==='ko'?'코드 · ':'Chord · ')+(lang==='ko'?c.ko:c.en)}
  if(k==='inv'){const v=INVS.find(x=>x.id===id);return (lang==='ko'?'전위 · ':'Inversion · ')+(lang==='ko'?v.ko:v.en)}
  if(k==='mel'){const S=lang==='ko'?['도','레','미','파','솔','라','시','도↑']:['Do','Re','Mi','Fa','Sol','La','Ti','Do↑'];return (lang==='ko'?'멜로디 · ':'Melody · ')+S[+id]}
  if(k==='prg'){const d=PCH[id];return (lang==='ko'?'진행 · ':'Progression · ')+(id.startsWith('m_')?(lang==='ko'?'단조 ':'minor ')+d.t3:d.t3)}
  if(k==='scl'){const v=SCALES.find(x=>x.id===id);return (lang==='ko'?'음계 · ':'Scale · ')+(lang==='ko'?v.ko:v.en)}
  return key}
let resetArm=false,impArm=null,impMsg='';
const CATS=[['int','음정'],['chd','화음'],['inv','전위'],['scl','음계'],['prg','코드 진행'],['mel','멜로디']];
const esc=x=>String(x).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
function safeLabel(k){try{return labelFor(k)}catch(e){return k}}
function backupKeys(){const out=[];try{for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(/^(mc_|er_)/.test(k))out.push(k)}}catch(e){}return out.sort()}
function exportData(){const data=currentData();
  const blob=new Blob([JSON.stringify({app:'music.yoonjoosung.com',v:1,at:new Date().toISOString(),data},null,1)],{type:'application/json'});
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='music-practice-backup-'+dayKey()+'.json';document.body.append(a);a.click();
  setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},1000)}
function parseBackup(txt){let o;try{o=JSON.parse(txt)}catch(e){return null}
  if(!o||typeof o!=='object'||!o.data||typeof o.data!=='object'||Array.isArray(o.data))return null;
  const d={};for(const[k,v]of Object.entries(o.data))if(/^(mc_|er_)[a-z_0-9]{1,40}$/.test(k))d[k]=v;if(!Object.keys(d).length)return null;
  const at=typeof o.at==='string'&&/^\d{4}-\d\d-\d\d/.test(o.at)?o.at.slice(0,10):'';return {d,at}}
// what a set of records holds, in learner terms (solved count, practice days, last day, levels with stars)
function bkSummary(d){const a=(d.mc_act&&typeof d.mc_act==='object')?d.mc_act:Object.fromEntries(Object.entries(d.er_days||{}).map(([k,n])=>[k,{ear:+n||0}]));
  const ds=Object.keys(a).filter(k=>/^\d{4}-\d\d-\d\d$/.test(k)&&a[k]&&typeof a[k]==='object'&&dayTotal(a,k)>0).sort();
  let st=0;for(const k of ['mc_course','mc_func','mc_kbd','mc_clap','mc_rdict','mc_chordsym']){const o=d[k];if(!o)continue;const add=x=>Object.values((x&&x.stars)||{}).forEach(v=>st+=(+v||0));if(k==='mc_course'){add(o.int);add(o.chd)}else add(o)}
  return {n:ds.reduce((x,k)=>x+dayTotal(a,k),0),days:ds.length,last:ds[ds.length-1]||'',stars:st}}
function bkLine(m){return m.n||m.days?`푼 문제 ${m.n}개 · 연습한 날 ${m.days}일${m.last?` (마지막 ${+m.last.slice(5,7)}월 ${+m.last.slice(8,10)}일)`:''}${m.stars?` · 별 ${m.stars}개`:''}`:'아직 연습 기록 없음'}
function currentData(){const out={};backupKeys().forEach(k=>{try{out[k]=JSON.parse(localStorage.getItem(k))}catch(e){}});return out}
function levelChips(){const out=[];const sum=o=>Object.values((o&&o.stars)||{}).reduce((x,y)=>x+(+y||0),0);
  const c=LS.get('mc_course',null);if(c){if(c.int)out.push(['단계별 코스 · 음정',c.int.lv||1,sum(c.int),30,'course']);if(c.chd)out.push(['단계별 코스 · 화음',c.chd.lv||1,sum(c.chd),30,'course'])}
  const f=LS.get('mc_func',null);if(f)out.push(['기능 청음',f.lv||1,sum(f),24,'func']);
  const k=LS.get('mc_kbd',null);if(k)out.push(['건반 청음',k.lv||1,sum(k),30,'kbd']);
  const cl=LS.get('mc_clap',null);if(cl&&cl.stars&&Object.keys(cl.stars).length)out.push(['박수로 리듬 치기',cl.lv||1,sum(cl),18,'clap']);
  const rd=LS.get('mc_rdict',null);if(rd&&rd.stars&&Object.keys(rd.stars).length)out.push(['리듬 받아쓰기',rd.lv||1,sum(rd),18,'rdict']);
  const cs=LS.get('mc_chordsym',null);if(cs&&cs.stars&&Object.keys(cs.stars).length)out.push(['코드 이름 읽기',cs.lv||1,sum(cs),18,'chordsym']);return out}
function renderStats(){const box=$('stats');stats=LS.get('er_stats',{});const keys=Object.keys(stats).filter(k=>stats[k]&&stats[k].n>0);
  const act=actLog();const allDays=Object.keys(act).filter(d=>dayTotal(act,d)>0);const total=allDays.reduce((x,d)=>x+dayTotal(act,d),0);
  let en=0,ec=0;keys.forEach(k=>{en+=stats[k].n;ec+=stats[k].c});
  let h=`<div class="q" style="font-family:var(--f-display);font-weight:700;font-size:1.15rem">${t('statsT')}</div>`;
  h+=`<div class="kpis"><div><b>${total}</b><span>푼 문제(전체)</span></div><div><b>${allDays.length}</b><span>연습한 날</span></div><div><b>${streakDays(act)}</b><span>연속 일수</span></div><div><b>${en?Math.round(ec/en*100)+'%':'–'}</b><span>청음 정답률</span></div></div>`;
  // 5-week calendar, Monday first, last row holds today
  const today=new Date();today.setHours(12,0,0,0);const dow=(today.getDay()+6)%7;const start=new Date(today);start.setDate(today.getDate()-dow-28);
  let cal='';['월','화','수','목','금','토','일'].forEach(w=>cal+=`<i class="wd">${w}</i>`);
  for(let i=0;i<35;i++){const d=new Date(start);d.setDate(start.getDate()+i);const k=dayKey(d);const fut=d>today;const n=fut?0:dayTotal(act,k);
    cal+=`<span class="${fut?'fut':n>=40?'l3':n>=15?'l2':n>0?'l1':''}${k===dayKey(today)?' today':''}" title="${k}: ${n}문제" aria-label="${d.getMonth()+1}월 ${d.getDate()}일 ${n}문제">${d.getDate()}</span>`}
  h+=`<div><div class="note" style="margin-bottom:6px">최근 5주 연습 <span class="cal-legend"><span></span>0 <span class="l1"></span>1+ <span class="l2"></span>15+ <span class="l3"></span>40+</span></div><div class="cal">${cal}</div></div>`;
  const lv=levelChips();if(lv.length){h+=`<div><div class="note" style="margin-bottom:6px">레벨 진행</div><div class="lvchips">`+lv.map(([n,l,s,mx,id])=>`<button class="lvchip" data-go="${id}"><b>${n}</b><span>Lv.${l} · ★${s}/${mx}</span></button>`).join('')+`</div></div>`}
  const rs=LS.get('mc_rstats',{}),RS=[['listen','리듬 듣고 고르기','rhythm'],['tap','리듬 보고 치기','rhythm'],['clap','박수로 리듬 치기','clap'],['dict','리듬 받아쓰기','rdict']].filter(([s])=>rs[s]&&rs[s].n>0);
  if(RS.length){h+=`<div><div class="note" style="margin-bottom:6px">리듬 정확도 <small>(치는 연습은 평균 타이밍 오차도 표시)</small></div><div class="catbars">`;
    RS.forEach(([s,name,id])=>{const x=rs[s],p=Math.round(x.c/x.n*100);h+=`<button class="catbar rb" data-go="${id}"><span class="cn">${name}</span><span class="bar"><i class="${p<60?'low':''}" style="width:${p}%"></i></span><span class="cp">${p}%</span><span class="cc">${x.n}문제${x.en?` · ±${Math.round(x.e/x.en)}ms`:''}</span></button>`});
    h+=`</div></div>`}
  if(!keys.length)h+=`<p class="note">${t('none')}</p>`;else{
    h+=`<div><div class="note" style="margin-bottom:6px">항목별 정답률</div><div class="catbars">`;
    CATS.forEach(([c,name])=>{const ks=keys.filter(k=>k.startsWith(c+':'));if(!ks.length)return;let n=0,cc=0;ks.forEach(k=>{n+=stats[k].n;cc+=stats[k].c});const p=Math.round(cc/n*100);
      h+=`<button class="catbar" data-go="ear-${c}"><span class="cn">${name}</span><span class="bar"><i class="${p<60?'low':''}" style="width:${p}%"></i></span><span class="cp">${p}%</span><span class="cc">${n}문제</span></button>`});
    h+=`</div></div>`;
    const weak=keys.filter(k=>stats[k].n>=3).sort((a,b)=>(stats[a].c/stats[a].n)-(stats[b].c/stats[b].n)||stats[b].n-stats[a].n).filter(k=>stats[k].c<stats[k].n).slice(0,5);
    if(weak.length){h+=`<div><div class="note" style="margin-bottom:6px">약점 TOP ${weak.length} <small>(3번 이상 푼 항목 중 정답률 낮은 순)</small></div><ol class="weak">`;
      weak.forEach(k=>{const s=stats[k],p=Math.round(s.c/s.n*100);h+=`<li><button data-go="ear-${k.split(':')[0]}"><span>${esc(safeLabel(k))}</span><span class="wp ${p<60?'low':''}">${p}%</span><span class="wn">${s.c}/${s.n}</span></button></li>`});
      h+=`</ol><p class="note">눌러서 그 연습으로 가 보세요. 약점 위주 출제가 켜져 있으면 틀린 항목이 더 자주 나와요.</p></div>`}
    keys.sort((a,b)=>(stats[a].c/stats[a].n)-(stats[b].c/stats[b].n));
    h+=`<details><summary>전체 항목 표 (${keys.length}개)</summary><div style="overflow-x:auto"><table><thead><tr><th>${t('item')}</th><th>${t('tries')}</th><th>${t('acc')}</th><th></th></tr></thead><tbody>`;
    keys.forEach(k=>{const s=stats[k];const p=Math.round(s.c/s.n*100);h+=`<tr><td>${esc(safeLabel(k))}</td><td>${s.n}</td><td>${p}%</td><td><div class="bar"><i class="${p<60?'low':''}" style="width:${p}%"></i></div></td></tr>`});
    h+=`</tbody></table></div></details>`;}
  const undo=LS.get('bk_undo',null),undoOk=undo&&undo.data&&Date.now()-undo.t<7*864e5;
  h+=`<section class="backup" id="backup" aria-labelledby="bk-h"><h2 class="bk-h" id="bk-h">기록 백업 · 다른 기기로 옮기기</h2>
    <p class="note bk-d">기록은 이 기기의 이 브라우저에만 저장돼요. 파일로 내보내 두면 휴대폰을 바꾸거나 아이패드에서 이어 할 때 그대로 가져올 수 있어요. 푼 문제, 연습한 날, 레벨과 별, 틀린 문제, 설정이 모두 들어가요.</p>
    <p class="bk-now"><b>이 기기</b> ${esc(bkLine(bkSummary(currentData())))}</p>
    <div class="row"><button class="btn" id="exp">내보내기 (파일 저장)</button><button class="btn" type="button" id="impl">파일에서 가져오기</button><input type="file" id="impf" accept="application/json,.json" hidden></div>
    ${impArm?`<div class="feedback bk-ask" role="alert"><p><b>가져올 파일</b>${impArm.at?` (${+impArm.at.slice(5,7)}월 ${+impArm.at.slice(8,10)}일 저장)`:''}: ${esc(bkLine(bkSummary(impArm.d)))}</p><p>가져오면 이 기기의 기록이 파일 내용으로 바뀌어요. 지금 기록은 7일 동안 되돌릴 수 있게 남겨 둬요.</p><div class="row"><button class="btn primary" id="impok">가져오기</button> <button class="btn" id="impno">취소</button></div></div>`:''}
    ${impMsg?`<p class="note" role="status">${esc(impMsg)}</p>`:''}
    ${undoOk&&!impArm?`<p class="note bk-undo">가져오기 전 기록(${esc(bkLine(bkSummary(undo.data)))})으로 <button class="linkbtn" id="undo">되돌리기</button></p>`:''}</section>`;
  h+=`<div><button class="btn" id="reset">${resetArm?t('resetQ'):t('reset')}</button></div>`;
  box.innerHTML=h;
  box.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>go(b.dataset.go));
  $('exp').onclick=()=>{exportData();impMsg='기록 파일을 저장했어요.';renderStats()};
  $('impf').onchange=e=>{const f=e.target.files&&e.target.files[0];if(!f)return;if(f.size>2e6){impMsg='파일이 너무 커요.';renderStats();return}
    f.text().then(txt=>{const r=parseBackup(txt);if(!r){impArm=null;impMsg='음악교실 기록 파일이 아니에요. 내보내기로 저장한 .json 파일을 골라 주세요.'}else{impArm=r;impMsg=''}e.target.value='';renderStats();const ok=$('impok');if(ok)ok.focus()})};
  $('impl').onclick=()=>$('impf').click();
  const replaceAll=d=>{backupKeys().forEach(k=>{try{localStorage.removeItem(k)}catch(e){}});Object.entries(d).forEach(([k,v])=>LS.set(k,v));stats=LS.get('er_stats',{});days=LS.get('er_days',{})};
  if(impArm){$('impok').onclick=()=>{LS.set('bk_undo',{t:Date.now(),data:currentData()});const m=bkSummary(impArm.d);replaceAll(impArm.d);impArm=null;
      impMsg=`가져왔어요. ${bkLine(m)}`;renderStats()};
    $('impno').onclick=()=>{impArm=null;impMsg='';renderStats()}}
  const ub=$('undo');if(ub)ub.onclick=()=>{const u=LS.get('bk_undo',null);if(!u||!u.data)return;replaceAll(u.data);try{localStorage.removeItem('bk_undo')}catch(e){}impMsg='가져오기 전 기록으로 되돌렸어요.';renderStats()};
  try{if(sessionStorage.getItem('mc_goto')==='backup'){sessionStorage.removeItem('mc_goto');setTimeout(()=>{const b=$('backup');if(!b)return;b.scrollIntoView({block:'start'});$('exp').focus({preventScroll:true})},0)}}catch(e){}
  $('reset').onclick=()=>{if(!resetArm){resetArm=true;renderStats();return}stats={};days={};LS.set('er_stats',stats);LS.set('er_days',days);resetArm=false;renderStats()};}

function render(){
  renderTabs();$('settings-sum').textContent=t('settings');$('foot').textContent=t('foot');
  $('drill').hidden=view==='stats';$('stats').hidden=view!=='stats';
  if(view==='stats')renderStats();else{renderPicker();renderOpts();renderQ();}}
$('play').onclick=()=>{if(finished)return;if(!Q||answered)newQ();else replay()};
$('ref').onclick=replay;$('each').onclick=each;
const onKey=e=>{if(e.target.tagName==='INPUT')return;if(e.code==='Space'){e.preventDefault();$('play').click()}
  if(e.key==='Enter'&&answered){if(finished)$('next').click();else newQ()}if(e.key==='a'||e.key==='A')replay();if(e.key==='d'||e.key==='D')each();const n=parseInt(e.key,10);if(n>=1&&n<=9){const b=document.querySelectorAll('.ans')[n-1];if(b&&!b.disabled)b.click()}};document.addEventListener('keydown',onKey);
window.__ER={BUF,gen,DIA,PCH,PSETS,prgSeq,CHORDS,INTERVALS,voicings,cfg};
render();
}

// ===== functional ear training: hear a cadence, name the scale degree of one note =====
const FDEG={0:['1','도'],1:['♭2','레♭'],2:['2','레'],3:['♭3','미♭'],4:['3','미'],5:['4','파'],6:['♯4','파♯'],7:['5','솔'],8:['♭6','라♭'],9:['6','라'],10:['♭7','시♭'],11:['7','시']};
const FMAJ=[0,2,4,5,7,9,11],FMIN=[0,2,3,5,7,8,10];
const FLV=[
  {n:1,t:'도 · 미 · 솔',d:'으뜸화음 세 음부터',set:[0,4,7],minor:false,oct:1},
  {n:2,t:'도~솔',d:'아래 다섯 음',set:[0,2,4,5,7],minor:false,oct:1},
  {n:3,t:'장음계 7음',d:'한 옥타브 안',set:FMAJ,minor:false,oct:1},
  {n:4,t:'장음계 넓게',d:'두 옥타브 범위',set:FMAJ,minor:false,oct:2},
  {n:5,t:'단조 7음',d:'자연단음계, 단조 종지',set:FMIN,minor:true,oct:1},
  {n:6,t:'장조 + 변화음',d:'♭7, ♯4 추가',set:[...FMAJ,10,6],minor:false,oct:1},
  {n:7,t:'반음 12개',d:'장조 안의 모든 반음',set:[0,1,2,3,4,5,6,7,8,9,10,11],minor:false,oct:1},
  {n:8,t:'반음 12개 · 조 바뀜',d:'문제마다 조가 바뀌어요',set:[0,1,2,3,4,5,6,7,8,9,10,11],minor:false,oct:2,keyEach:true}];
const FKEYS=['C','D♭','D','E♭','E','F','F♯','G','A♭','A','B♭','B'];
const FLEN=20;

function fCadence(T,minor){const m=minor?3:4;// T = tonic in 48..59
  const ch=[[T,T+12,T+12+m,T+19],[T+5,T+12,T+17,T+(minor?20:21)],[T-5,T+11,T+14,T+19],[T,T+12,T+12+m,T+19]];
  return ch.map((notes,i)=>({at:i*.62,dur:i===3?1.1:.66,notes,vel:.62}))}
function fResolve(n,T,minor){// stepwise path from n to the nearest tonic through the scale
  const sc=minor?FMIN:FMAJ;const tons=[T-12,T,T+12,T+24,T+36];let tgt=tons[0];for(const x of tons)if(Math.abs(x-n)<Math.abs(tgt-n)||(Math.abs(x-n)===Math.abs(tgt-n)&&x>tgt))tgt=x;
  const path=[n];if(n===tgt)return path;const dir=tgt>n?1:-1;
  for(let p=n+dir;dir>0?p<=tgt:p>=tgt;p+=dir){if(sc.includes(((p-T)%12+12)%12))path.push(p)}return path}

view('func','기능 청음',main=>{
  const st=Object.assign({lv:1,stars:{},all:false,names:'both'},LS.get('mc_func',{}));const save=()=>LS.set('mc_func',st);
  main.append(pageHead('기능 청음','먼저 조성(키)을 들려주고, 그 조 안에서 한 음이 몇 번째 음인지 맞혀요. 음 하나하나가 아니라 "조성 안에서의 역할"로 듣는 귀를 길러요.',['연습문제','#practice']));
  const lvBox=el('section',{class:'panel'});const drill=el('section',{class:'panel'});main.append(drill,lvBox);
  let S=null,timer=null;const unlocked=n=>st.all||n===1||(st.stars[n-1]||0)>0;
  function renderLevels(){lvBox.innerHTML='';
    lvBox.append(el('div',{class:'row',style:'justify-content:space-between;align-items:baseline'},el('h2',{class:'h3'},'레벨'),
      el('span',{class:'note'},`레벨당 ${FLEN}문제 · 80% 이상이면 다음 레벨이 열려요`)));
    const g=el('div',{class:'lv-grid'});
    FLV.forEach(L=>{const s=st.stars[L.n]||0,open=unlocked(L.n);
      g.append(el('button',{class:'lv'+(st.lv===L.n?' on':''),disabled:!open,'aria-pressed':String(st.lv===L.n),onclick:()=>{st.lv=L.n;save();S=null;renderLevels();renderDrill()}},
        el('span',{class:'lv-n'},open?'Lv.'+L.n:'🔒 '+L.n),el('b',{},L.t),el('span',{class:'lv-d'},L.d),el('span',{class:'lv-s','aria-label':`별 ${s}개`},'★'.repeat(s)+'☆'.repeat(3-s))))});
    lvBox.append(g);
    lvBox.append(el('div',{class:'row'},tog('모든 레벨 열기',st.all,()=>{st.all=!st.all;save();renderLevels()}),
      seg([['both','1 + 도'],['num','숫자'],['sol','계이름']],st.names,v=>{st.names=v;save();renderDrill()})));}
  const L=()=>FLV[st.lv-1];
  const label=off=>{const[a,b]=FDEG[off];return st.names==='num'?a:st.names==='sol'?b:null};
  function newSession(){const key=rnd(0,11);S={key,T:48+key,n:0,c:0,q:null,ans:null,done:false,miss:{},cadDone:false};nextQ(true)}
  function nextQ(first){const lv=L();if(lv.keyEach&&!first){S.key=rnd(0,11);S.T=48+S.key;S.cadDone=false}
    const off=choice(lv.set);let base=S.T+12;let note=base+off;
    if(lv.oct===2){const opts=[S.T+off,S.T+12+off,S.T+24+off].filter(x=>x>=55&&x<=84);note=choice(opts)}
    S.q={off,note};S.ans=null;S.done=false;renderDrill();play()}
  async function play(){if(!S||!S.q)return;clearTimeout(timer);const lv=L();let ev=[];let at=0;
    if(!S.cadDone){ev=fCadence(S.T,lv.minor);at=ev.length*.62+.75;S.cadDone=true}
    ev.push({at,dur:1.3,notes:[S.q.note],vel:.85});await playEvents(ev)}
  function cadence(){if(!S)return;S.cadDone=false;play()}
  function noteOnly(){if(!S||!S.q)return;playEvents([{at:0,dur:1.3,notes:[S.q.note],vel:.85}])}
  async function resolve(){const p=fResolve(S.q.note,S.T,L().minor);await playEvents(p.map((m,i)=>({at:i*.42,dur:i===p.length-1?1:.45,notes:[m],vel:.8})));return p.length*.42+.5}
  async function answer(off){if(!S||S.done)return;S.done=true;S.ans=off;S.n++;const ok=off===S.q.off;if(ok)S.c++;else S.miss[S.q.off]=(S.miss[S.q.off]||0)+1;
    logAct('ear');renderDrill();const dur=await resolve();
    if(ok&&S.n<FLEN)timer=setTimeout(()=>{if(S&&S.done)nextQ()},dur*1000+250)}
  function next(){if(!S)return;if(S.n>=FLEN){finish();return}nextQ()}
  function finish(){const p=S.c/S.n;const stars=p>=1?3:p>=.9?2:p>=.8?1:0;if(stars>(st.stars[st.lv]||0)){st.stars[st.lv]=stars;save()}S.result={p,stars};renderLevels();renderDrill()}
  function renderDrill(){drill.innerHTML='';const lv=L();
    drill.append(el('div',{class:'row',style:'justify-content:space-between;align-items:baseline'},el('h2',{class:'h3'},`Lv.${lv.n} ${lv.t}`),
      S?el('span',{class:'note'},`${FKEYS[S.key]}${lv.minor?' 단조':' 장조'} · ${Math.min(S.n+(S.done||S.result?0:1),FLEN)} / ${FLEN}`):null));
    if(!S){drill.append(el('p',{class:'note'},'시작을 누르면 I–IV–V–I 종지로 조성을 들려준 뒤 음 하나를 들려줘요. 답을 고르면 그 음이 으뜸음(도)으로 돌아가는 길을 들려줘요.'),
      el('div',{class:'row'},el('button',{class:'btn primary big',onclick:newSession},'▶ 시작')));return}
    if(S.result){const{p,stars}=S.result;const ms=Object.entries(S.miss).sort((a,b)=>b[1]-a[1]);
      drill.append(resultCard({c:S.c,n:S.n,stars,here:'func',msg:stars?(st.lv<8?`통과! Lv.${st.lv+1}이 열렸어요.`:'마지막 레벨까지 통과했어요!'):'80% 이상이면 통과예요. 한 번 더 해 볼까요?',
        miss:ms.slice(0,4).map(([o,k])=>({t:`${FDEG[o][0]}(${FDEG[o][1]}) ${k}번`})),missNote:ms.length?'종지를 듣고 으뜸음(도)을 먼저 떠올린 뒤 그 음까지 거리를 세어 보세요.':null,
        primary:stars&&st.lv<8?['다음 레벨 →',()=>{st.lv++;save();S=null;renderLevels();newSession()}]:null,again:['다시 하기',newSession],
        share:shareBtn(`기능 청음 Lv.${st.lv}: ${Math.round(p*100)}% ${'★'.repeat(stars)}${'☆'.repeat(3-stars)}`)}));return}
    const bar=el('div',{class:'prog'},el('i',{style:`width:${S.n/FLEN*100}%`}));drill.append(bar);
    drill.append(el('div',{class:'row'},el('button',{class:'btn primary',onclick:play},'▶ 다시 듣기'),el('button',{class:'btn',onclick:cadence},'종지 다시'),el('button',{class:'btn',onclick:noteOnly},'음만')));
    const sorted=[...lv.set].sort((a,b)=>a-b);const g=el('div',{class:'answers seven'});
    sorted.forEach((off,i)=>{const cls=S.done?(off===S.q.off?' good':off===S.ans?' bad':''):'';const l=label(off);
      g.append(el('button',{class:'ans'+cls,disabled:S.done,onclick:()=>answer(off),'aria-label':FDEG[off][0]+' '+FDEG[off][1]},
        l?l:el('span',{class:'deg'},el('b',{},FDEG[off][0]),el('small',{},FDEG[off][1]))))});
    drill.append(g);
    if(S.done){const ok=S.ans===S.q.off;drill.append(el('div',{class:'feedback '+(ok?'good':'bad')},ok?'정답! 으뜸음으로 돌아가는 소리를 들어 보세요.':`정답은 ${FDEG[S.q.off][0]} (${FDEG[S.q.off][1]})예요.`));
      if(!ok||S.n>=FLEN)drill.append(el('div',{class:'row'},el('button',{class:'btn primary',onclick:next},S.n>=FLEN?'결과 보기':'다음 문제'),el('button',{class:'btn',onclick:resolve},'해결 다시 듣기')))}
    drill.append(el('div',{class:'score'},el('span',{},'정답 ',el('b',{},`${S.c}/${S.n}`)),el('span',{},'정답률 ',el('b',{},(S.n?Math.round(S.c/S.n*100):0)+'%'))));}
  const onKey=e=>{if(!S||S.result)return;if(e.key===' '){e.preventDefault();play();return}if(e.key==='Enter'&&S.done){next();return}
    const n=parseInt(e.key,10);const set=[...L().set].sort((a,b)=>a-b);if(n>=1&&n<=Math.min(9,set.length)&&!S.done)answer(set[n-1])};
  document.addEventListener('keydown',onKey);renderLevels();renderDrill();
  return()=>{document.removeEventListener('keydown',onKey);clearTimeout(timer)}});

// ===== step-by-step course: interval & chord tracks, 10 levels each, 20 questions, pass at 80% =====
const CLEN=20;
const CTRACKS={
  int:{name:'음정 코스',items:id=>INTERVALS.find(x=>x.id===id),levels:[
    {t:'5도와 옥타브',d:'가장 넓게 다른 두 소리',set:['P5','P8'],mode:'asc'},
    {t:'3도 · 5도 · 옥타브',d:'장3도를 더해요',set:['M3','P5','P8'],mode:'asc'},
    {t:'장3도 vs 단3도',d:'밝은 3도, 어두운 3도',set:['m3','M3','P5'],mode:'asc'},
    {t:'2도와 3도',d:'가까운 음정 구분',set:['m2','M2','m3','M3'],mode:'asc'},
    {t:'완전4도',d:'4도와 5도 헷갈리지 않기',set:['M3','P4','P5','P8'],mode:'asc'},
    {t:'6도',d:'장6도·단6도',set:['P5','m6','M6','P8'],mode:'asc'},
    {t:'7도',d:'옥타브 바로 아래',set:['M6','m7','M7','P8'],mode:'asc'},
    {t:'모든 음정 · 상행',d:'12개 전부, 올라가며',set:'all',mode:'asc'},
    {t:'모든 음정 · 하행',d:'12개 전부, 내려가며',set:'all',mode:'desc'},
    {t:'모든 음정 · 동시에',d:'두 음을 한꺼번에(화성 음정)',set:'all',mode:'harm'}]},
  chd:{name:'화음 코스',items:id=>CHORDS.find(x=>x.id===id),levels:[
    {t:'메이저 vs 마이너',d:'밝음과 어두움',set:['maj','min']},
    {t:'디미니시 더하기',d:'좁고 불안한 소리',set:['maj','min','dim']},
    {t:'3화음 4종',d:'오그먼트까지',set:['maj','min','dim','aug']},
    {t:'서스 화음',d:'3음이 없는 sus2·sus4',set:['maj','min','sus2','sus4']},
    {t:'메이저7 vs 도미넌트7',d:'7화음 첫걸음',set:['maj7','7']},
    {t:'7화음 3종',d:'마이너7 더하기',set:['maj7','7','m7']},
    {t:'7화음 4종',d:'하프디미니시(m7♭5)',set:['maj7','7','m7','m7b5']},
    {t:'7화음 5종',d:'디미니시7 더하기',set:['maj7','7','m7','m7b5','dim7']},
    {t:'6화음과 mM7',d:'비슷한 색 구분하기',set:['6','m6','maj7','m7','mMaj7']},
    {t:'16종 전체',d:'모든 화음 섞어서',set:'all'}]}};
const cSet=(tr,L)=>L.set==='all'?(tr==='int'?INTERVALS:CHORDS).map(x=>x.id):L.set;
// pure question builder (tested by tcourse_unit.js): returns {id,ev}
function courseQ(tr,lvIdx,r=Math.random,prev){const L=CTRACKS[tr].levels[lvIdx],set=cSet(tr,L);
  let id=set[Math.floor(r()*set.length)];if(prev&&id===prev.id&&r()<.6)id=set[Math.floor(r()*set.length)];
  if(tr==='int'){const s=INTERVALS.find(x=>x.id===id).s,lo=52+Math.floor(r()*12),hi=lo+s;
    const ev=L.mode==='harm'?[{at:0,dur:1.5,notes:[lo,hi],vel:.75}]:L.mode==='desc'?[{at:0,dur:.8,notes:[hi],vel:.8},{at:.75,dur:1.1,notes:[lo],vel:.8}]:[{at:0,dur:.8,notes:[lo],vel:.8},{at:.75,dur:1.1,notes:[hi],vel:.8}];
    return{id,ev,root:lo}}
  const c=CHORDS.find(x=>x.id===id),root=50+Math.floor(r()*10),notes=[root-12,...c.t.map(t=>root+t)];
  return{id,ev:[{at:0,dur:1.7,notes,vel:.72}],root}}
// wrong-answer notebook (19): course, test and daily misses are kept here and replayed on /review/
const WMAX=40;
function wrongAdd(tr,lv,q){try{const w=LS.get('mc_wrong',[]);const k=tr+':'+lv+':'+q.id;const i=w.findIndex(x=>x.k===k);
  const it={k,tr,lv,id:q.id,ev:q.ev,ok:0,at:Date.now(),n:i>=0?(w[i].n||1)+1:1};if(i>=0)w.splice(i,1);w.push(it);while(w.length>WMAX)w.shift();LS.set('mc_wrong',w)}catch(e){}}
function courseArp(tr,q){const n=[...new Set(q.ev.flatMap(e=>e.notes))].sort((a,b)=>a-b);return n.map((m,i)=>({at:i*.38,dur:i===n.length-1?1.2:.5,notes:[m],vel:.8}))}

view('course','단계별 코스',main=>{
  const st=Object.assign({track:'int',all:false,int:{lv:1,stars:{}},chd:{lv:1,stars:{}}},LS.get('mc_course',{}));const save=()=>LS.set('mc_course',st);
  main.append(pageHead('단계별 코스','쉬운 것부터 한 단계씩. 레벨마다 20문제를 풀고 80% 이상 맞히면 다음 레벨이 열려요. 별 3개는 만점이에요.',['연습문제','#practice']));
  const tabBox=el('div',{class:'row'});const drill=el('section',{class:'panel'});const lvBox=el('section',{class:'panel'});main.append(tabBox,drill,lvBox);
  let S=null,timer=null;
  const T=()=>CTRACKS[st.track],P=()=>st[st.track],L=()=>T().levels[P().lv-1];
  const unlocked=n=>st.all||n===1||(P().stars[n-1]||0)>0;
  const name=id=>{const x=T().items(id);return st.track==='chd'?[x.ko,x.sym]:[x.ko,x.en]};
  function renderTabs(){tabBox.innerHTML='';tabBox.append(seg([['int','음정 코스'],['chd','화음 코스']],st.track,v=>{st.track=v;save();S=null;clearTimeout(timer);stopAll();renderTabs();renderLevels();renderDrill()}));
    const done=k=>Object.values(st[k].stars).filter(s=>s>0).length;tabBox.append(el('span',{class:'note'},`음정 ${done('int')}/10 · 화음 ${done('chd')}/10 통과`))}
  function renderLevels(){lvBox.innerHTML='';
    lvBox.append(el('div',{class:'row',style:'justify-content:space-between;align-items:baseline'},el('h2',{class:'h3'},T().name+' 레벨'),el('span',{class:'note'},`레벨당 ${CLEN}문제 · 80% 통과 · 90% 별 2개 · 100% 별 3개`)));
    const g=el('div',{class:'lv-grid'});
    T().levels.forEach((lv,i)=>{const n=i+1,s=P().stars[n]||0,open=unlocked(n);
      g.append(el('button',{class:'lv'+(P().lv===n?' on':''),disabled:!open,'aria-pressed':String(P().lv===n),onclick:()=>{P().lv=n;save();S=null;clearTimeout(timer);renderLevels();renderDrill()}},
        el('span',{class:'lv-n'},open?'Lv.'+n:'🔒 '+n),el('b',{},lv.t),el('span',{class:'lv-d'},lv.d),el('span',{class:'lv-s','aria-label':`별 ${s}개`},'★'.repeat(s)+'☆'.repeat(3-s))))});
    lvBox.append(g,el('div',{class:'row'},tog('모든 레벨 열기',st.all,()=>{st.all=!st.all;save();renderLevels()})))}
  function newSession(){S={n:0,c:0,q:null,ans:null,done:false,miss:{},wq:[],result:null};nextQ()}
  function nextQ(){S.q=courseQ(st.track,P().lv-1,Math.random,S.q);S.ans=null;S.done=false;renderDrill();play()}
  function play(){if(S&&S.q)playEvents(S.q.ev)}
  function arp(){if(S&&S.q)playEvents(courseArp(st.track,S.q))}
  function hearMine(){if(!S||S.ans==null)return;// correct answer, then the chosen answer on the same root
    const mine=st.track==='int'?(()=>{const s=INTERVALS.find(x=>x.id===S.ans).s,lo=S.q.root;const m=L().mode;return m==='harm'?[{at:0,dur:1.5,notes:[lo,lo+s],vel:.75}]:m==='desc'?[{at:0,dur:.8,notes:[lo+s],vel:.8},{at:.75,dur:1.1,notes:[lo],vel:.8}]:[{at:0,dur:.8,notes:[lo],vel:.8},{at:.75,dur:1.1,notes:[lo+s],vel:.8}]})()
      :[{at:0,dur:1.7,notes:[S.q.root-12,...CHORDS.find(x=>x.id===S.ans).t.map(t=>S.q.root+t)],vel:.72}];
    playEvents([...S.q.ev,...mine.map(e=>({...e,at:e.at+2}))])}
  function answer(id){if(!S||S.done||S.result)return;S.done=true;S.ans=id;S.n++;const ok=id===S.q.id;if(ok)S.c++;else{S.miss[S.q.id]=(S.miss[S.q.id]||0)+1;S.wq.push({t:name(S.q.id)[0],ev:S.q.ev});wrongAdd(st.track,P().lv-1,S.q)}
    logAct('ear');renderDrill();if(ok&&S.n<CLEN)timer=setTimeout(()=>{if(S&&S.done&&!S.result)nextQ()},900)}
  function next(){if(!S)return;if(S.n>=CLEN){finish();return}nextQ()}
  function finish(){const p=S.c/S.n,stars=p>=1?3:p>=.9?2:p>=.8?1:0;if(stars>(P().stars[P().lv]||0)){P().stars[P().lv]=stars;save()}S.result={p,stars};renderTabs();renderLevels();renderDrill()}
  function renderDrill(){drill.innerHTML='';const lv=L(),n=P().lv;
    drill.append(el('div',{class:'row',style:'justify-content:space-between;align-items:baseline'},el('h2',{class:'h3'},`${T().name} Lv.${n} ${lv.t}`),
      S&&!S.result?el('span',{class:'note'},`${Math.min(S.n+(S.done?0:1),CLEN)} / ${CLEN}`):null));
    if(!S){drill.append(el('p',{class:'note'},`${lv.d}. 소리를 듣고 이름을 고르세요. 틀리면 정답과 내 답을 이어서 들어 볼 수 있어요.`),
      el('div',{class:'row'},el('button',{class:'btn primary big',onclick:newSession},'▶ 시작')));return}
    if(S.result){const{p,stars}=S.result;const cnt={};S.wq.forEach(w=>cnt[w.t]=(cnt[w.t]||0)+1);
      drill.append(resultCard({c:S.c,n:S.n,stars,here:'course',msg:stars?(n<10?`통과! Lv.${n+1}이 열렸어요.`:`${T().name}를 끝까지 통과했어요!`):'80% 이상이면 통과예요. 한 번 더 해 볼까요?',
        miss:S.wq.slice().sort((a,b)=>cnt[b.t]-cnt[a.t]),
        primary:stars&&n<10?['다음 레벨 →',()=>{P().lv++;save();renderLevels();newSession()}]:null,again:['다시 하기',newSession],
        share:shareBtn(`${T().name} Lv.${n} ${lv.t}: ${Math.round(p*100)}% ${'★'.repeat(stars)}${'☆'.repeat(3-stars)}`)}));return}
    drill.append(el('div',{class:'prog'},el('i',{style:`width:${S.n/CLEN*100}%`})));
    drill.append(el('div',{class:'row'},el('button',{class:'btn primary',onclick:play},'▶ 다시 듣기'),el('button',{class:'btn',onclick:arp},st.track==='chd'?'펼쳐 듣기':'한 음씩')));
    const set=cSet(st.track,lv),g=el('div',{class:'answers'+(set.length>6?' seven':'')});
    set.forEach(id=>{const[a,b]=name(id),cls=S.done?(id===S.q.id?' good':id===S.ans?' bad':''):'';
      g.append(el('button',{class:'ans'+cls,disabled:S.done,onclick:()=>answer(id),'aria-label':a},el('span',{class:'deg'},el('b',{},a),el('small',{},b))))});
    drill.append(g);
    if(S.done){const ok=S.ans===S.q.id;drill.append(el('div',{class:'feedback '+(ok?'good':'bad'),role:'status'},ok?'정답!':`정답은 ${name(S.q.id)[0]}예요.`));
      if(!ok||S.n>=CLEN)drill.append(el('div',{class:'row'},el('button',{class:'btn primary',onclick:next},S.n>=CLEN?'결과 보기':'다음 문제'),!ok?el('button',{class:'btn',onclick:hearMine},'정답 → 내 답 비교'):null))}
    drill.append(el('div',{class:'score'},el('span',{},'정답 ',el('b',{},`${S.c}/${S.n}`)),el('span',{},'정답률 ',el('b',{},(S.n?Math.round(S.c/S.n*100):0)+'%'))))}
  const onKey=e=>{if(!S||S.result||e.target.closest&&e.target.closest('input,textarea'))return;if(e.key===' '){e.preventDefault();play();return}if(e.key==='Enter'&&S.done){next();return}
    const k=parseInt(e.key,10),set=cSet(st.track,L());if(k>=1&&k<=Math.min(9,set.length)&&!S.done)answer(set[k-1])};
  document.addEventListener('keydown',onKey);renderTabs();renderLevels();renderDrill();
  return()=>{document.removeEventListener('keydown',onKey);clearTimeout(timer)}});

// ===== ear level test: 12 questions from the course generators, easy → hard, weighted score, shareable result =====
const TPLAN=[['int',0,1],['chd',0,1],['int',2,1],['chd',2,1],['int',4,2],['chd',4,2],['int',5,2],['chd',6,2],['int',7,3],['chd',7,3],['int',9,3],['chd',9,3]];
const TMAXW=TPLAN.reduce((s,p)=>s+p[2],0),TPLAYS=3;
const TSLUG={'고급':'expert','상급':'advanced','중급':'intermediate','초급':'elementary','입문':'beginner'};
const TGRADES=[[95,'고급','16종 화음과 화성 음정까지 거의 다 들려요. 이제는 기능 청음·멜로디 받아쓰기로 실전 감각을 키울 때예요.',['func','기능 청음'],null],
  [80,'상급','7화음 대부분을 구분해요. 헷갈리는 6화음·mM7과 하행·화성 음정을 다듬으면 돼요.',['course','화음 코스 Lv.8'],['chd',8]],
  [60,'중급','3화음과 기본 음정은 탄탄해요. 7화음 4종(maj7·7·m7·m7♭5) 구분이 다음 목표예요.',['course','화음 코스 Lv.5'],['chd',5]],
  [35,'초급','넓은 음정과 메이저·마이너는 들려요. 3도·4도·6도를 확실히 구분하는 연습부터 해 보세요.',['course','음정 코스 Lv.3'],['int',3]],
  [0,'입문','이제 귀를 여는 단계예요. 차이가 큰 소리부터 하나씩 익히면 금방 늘어요.',['course','음정 코스 Lv.1'],['int',1]]];
function tGrade(score){return TGRADES.find(g=>score>=g[0])}
function tScore(res){return Math.round(res.reduce((s,r,i)=>s+(r.ok?TPLAN[i][2]:0),0)/TMAXW*100)}
function tBuild(r=Math.random){let prev=null;return TPLAN.map(([tr,lv])=>{const q=courseQ(tr,lv,r,prev&&prev.tr===tr?prev:null);q.tr=tr;q.lv=lv;prev=q;return q})}

view('test','청음 실력 테스트',main=>{
  main.append(pageHead('청음 실력 테스트','음정 6문제, 화음 6문제. 쉬운 것부터 점점 어려워져요. 문제마다 3번까지 들을 수 있고, 끝나면 내 레벨과 다음에 할 연습을 알려 드려요. 3분이면 돼요.',['연습문제','#practice']));
  const box=el('section',{class:'panel'});main.append(box);
  let S=null,timer=null;const rec=LS.get('mc_test',{});
  const nm=(tr,id)=>{const x=tr==='int'?INTERVALS.find(v=>v.id===id):CHORDS.find(v=>v.id===id);return tr==='int'?[x.ko,x.en]:[x.ko,x.sym]};
  const levelName=(tr,lv)=>CTRACKS[tr].levels[lv].t;
  function start(){clearTimeout(timer);S={qs:tBuild(),i:0,res:[],plays:0,done:false,ans:null};render();play()}
  function play(){if(!S||S.done||S.plays>=TPLAYS)return;S.plays++;playEvents(S.qs[S.i].ev);render()}
  function answer(id){if(!S||S.done)return;const q=S.qs[S.i];S.done=true;S.ans=id;S.res.push({id:q.id,ans:id,ok:id===q.id});if(id!==q.id)wrongAdd(q.tr,q.lv,q);logAct('ear');render();
    timer=setTimeout(next,id===q.id?800:1600)}
  function next(){clearTimeout(timer);if(!S)return;if(S.i>=TPLAN.length-1){finish();return}S.i++;S.plays=0;S.done=false;S.ans=null;stopAll();render();play()}
  function finish(){const score=tScore(S.res);S.score=score;const r=LS.get('mc_test',{});r.last=score;r.best=Math.max(r.best||0,score);r.at=dayKey();r.n=(r.n||0)+1;LS.set('mc_test',r);Object.assign(rec,r);render()}
  function goRec(g){const[page]=g[3],c=g[4];if(c){const st=Object.assign({track:'int',all:false,int:{lv:1,stars:{}},chd:{lv:1,stars:{}}},LS.get('mc_course',{}));st.track=c[0];st[c[0]].lv=c[1];if(c[1]>1)st.all=true;LS.set('mc_course',st)}go(page)}
  function render(){box.innerHTML='';
    const fr=(location.pathname.match(/\/ear-test\/r\/([a-z]+)/)||[])[1],frName=Object.keys(TSLUG).find(k=>TSLUG[k]===fr);
    if(!S){if(frName)box.append(el('p',{class:'friend'},`친구의 청음 레벨은 ${frName}이에요. 나는 몇 점일까요?`));
      box.append(el('div',{class:'test-intro'},
        el('ul',{class:'test-steps'},el('li',{},el('b',{},'12문제'),' 음정과 화음이 번갈아 나와요'),el('li',{},el('b',{},'점점 어렵게'),' 뒤로 갈수록 배점이 커요(1·2·3점)'),el('li',{},el('b',{},'결과'),' 100점 만점 점수, 5단계 레벨, 추천 연습')),
        rec.best!=null?el('p',{class:'note'},`내 최고 점수 ${rec.best}점 · 지난번 ${rec.last}점`):null,
        el('p',{class:'note'},'이어폰이나 조용한 곳에서 하면 더 정확해요. 정답을 알아도 너무 오래 고민하지 말고 처음 느낌대로 고르세요.'),
        el('div',{class:'row'},el('button',{class:'btn primary big',onclick:start},'▶ 테스트 시작'))));return}
    if(S.score!=null){const g=tGrade(S.score);const by=tr=>S.res.filter((r,i)=>TPLAN[i][0]===tr&&r.ok).length;
      box.append(el('div',{class:'result-big test-res'},el('b',{},S.score+'점'),el('span',{class:'grade'},g[1])),
        el('p',{class:'test-sum'},g[2]),
        el('div',{class:'test-split'},el('span',{},'음정 ',el('b',{},by('int')+'/6')),el('span',{},'화음 ',el('b',{},by('chd')+'/6'))),
        el('div',{class:'row'},el('button',{class:'btn primary',onclick:()=>goRec(g)},'추천 연습: '+g[3][1]+' →'),shareBtn(`청음 실력 테스트 ${S.score}점 · ${g[1]} (음정 ${by('int')}/6, 화음 ${by('chd')}/6) 너는 몇 점?`,'https://music.yoonjoosung.com/ear-test/r/'+TSLUG[g[1]]+'/'),el('button',{class:'btn',onclick:start},'다시 하기')));
      const ol=el('ol',{class:'test-review'});
      S.qs.forEach((q,i)=>{const r=S.res[i];ol.append(el('li',{class:r.ok?'ok':'no'},
        el('button',{class:'play sm','aria-label':`${i+1}번 다시 듣기`,html:'<svg viewBox="0 0 24 24"><path d="M7 4.5v15l13-7.5z"/></svg>',onclick:()=>playEvents(q.ev)}),
        el('span',{class:'tr'},(q.tr==='int'?'음정':'화음')+' · '+levelName(q.tr,q.lv)),
        el('span',{class:'an'},r.ok?'✓ '+nm(q.tr,q.id)[0]:`✗ 정답 ${nm(q.tr,q.id)[0]} · 내 답 ${nm(q.tr,r.ans)[0]}`),
        el('span',{class:'pt'},'+'+(r.ok?TPLAN[i][2]:0))))});
      box.append(el('details',{},el('summary',{},'문제별 결과 보기'),ol));
      box.append(el('p',{class:'note'},'이 점수는 이 사이트 연습 문제 기준의 참고용이에요. 시험·입시의 공식 기준이 아니에요.'));return}
    const q=S.qs[S.i],[tr,lv,w]=TPLAN[S.i];
    box.append(el('div',{class:'row',style:'justify-content:space-between;align-items:baseline'},el('h2',{class:'h3'},`${S.i+1}번 · ${tr==='int'?'음정':'화음'}`),el('span',{class:'note'},`${S.i+1} / ${TPLAN.length} · ${w}점`)),
      el('div',{class:'prog'},el('i',{style:`width:${S.i/TPLAN.length*100}%`})));
    const left=TPLAYS-S.plays;
    box.append(el('div',{class:'stage'},el('button',{class:'play','aria-label':'듣기',disabled:left<=0||S.done,html:'<svg viewBox="0 0 24 24"><path d="M7 4.5v15l13-7.5z"/></svg>',onclick:play}),
      el('div',{class:'prompt'},el('div',{class:'q'},tr==='int'?(CTRACKS.int.levels[lv].mode==='harm'?'동시에 울린 두 음의 음정은?':CTRACKS.int.levels[lv].mode==='desc'?'내려가는 두 음의 음정은?':'올라가는 두 음의 음정은?'):'이 화음의 종류는?'),
        el('div',{class:'sub'},S.done?' ':left>0?`남은 듣기 ${left}번`:'듣기를 다 썼어요. 느낌대로 골라 보세요.'))));
    const set=cSet(tr,CTRACKS[tr].levels[lv]),g=el('div',{class:'answers'+(set.length>6?' seven':'')});
    set.forEach(id=>{const[a,b]=nm(tr,id),cls=S.done?(id===q.id?' good':id===S.ans?' bad':''):'';
      g.append(el('button',{class:'ans'+cls,disabled:S.done,onclick:()=>answer(id),'aria-label':a},el('span',{class:'deg'},el('b',{},a),el('small',{},b))))});
    box.append(g);
    if(S.done){const ok=S.ans===q.id;box.append(el('div',{class:'feedback '+(ok?'good':'bad'),role:'status'},ok?'정답!':`정답은 ${nm(tr,q.id)[0]}예요.`))}}
  const onKey=e=>{if(!S||S.score!=null)return;if(e.key===' '){e.preventDefault();play();return}if(e.key==='Enter'&&S.done){next();return}
    const set=cSet(TPLAN[S.i][0],CTRACKS[TPLAN[S.i][0]].levels[TPLAN[S.i][1]]);const k=parseInt(e.key,10);if(k>=1&&k<=Math.min(9,set.length)&&!S.done)answer(set[k-1])};
  document.addEventListener('keydown',onKey);render();
  return()=>{document.removeEventListener('keydown',onKey);clearTimeout(timer)}});

// ===== perfect-pitch test (M35): one piano note, name it with no reference. 12 notes, ear-reset run before each =====
const PP_LEN=12,PP_LO=48,PP_HI=83,PP_PLAYS=2;
const PP_NAMES=[['도','C'],['도♯','C♯'],['레','D'],['레♯','E♭'],['미','E'],['파','F'],['파♯','F♯'],['솔','G'],['솔♯','A♭'],['라','A'],['라♯','B♭'],['시','B']];
const PP_BLACK=[1,3,6,8,10];
// grades by exact answers; wording stays a reference, never a diagnosis
const PP_GRADES=[[11,'절대음감에 가까워요','기준음 없이 들은 음 이름을 거의 다 맞혔어요. 음높이를 소리 그대로 기억하는 편이에요.'],
  [8,'음높이 기억이 좋은 편','많이 맞혔고 틀려도 가까운 음이 많아요. 피아노 소리에 익숙한 귀예요.'],
  [4,'보통','몇 개는 맞혔어요. 대부분의 음악가가 이 범위예요. 음악에서 중요한 건 음과 음 사이를 듣는 상대음감이에요.'],
  [0,'상대음감 쪽','기준음 없이 음 이름을 맞히기는 원래 어려워요. 상대음감(음정 듣기)은 연습하면 누구나 늘어요.']];
function ppGrade(c){return PP_GRADES.find(g=>c>=g[0])}
// pitch-class distance on the circle of semitones (0..6)
function ppDist(a,b){const d=Math.abs(((a-b)%12+12)%12);return Math.min(d,12-d)}
// question notes: spread over 3 octaves, no pitch class twice in a row, never within a 3rd of the last note (harder to lean on the previous one)
function ppBuild(r=Math.random){const out=[];let prev=null;
  while(out.length<PP_LEN){const m=PP_LO+Math.floor(r()*(PP_HI-PP_LO+1));if(prev!=null&&(ppDist(m,prev)<3||Math.abs(m-prev)<5))continue;out.push(m);prev=m}return out}
// short random chromatic run in a different register, then silence: wipes the last note from short-term memory
function ppReset(r=Math.random){const base=56+Math.floor(r()*12);const ev=[];for(let i=0;i<7;i++)ev.push({at:i*.07,dur:.12,notes:[base+Math.floor(r()*14)-7],vel:.45});return ev}
const ppName=m=>PP_NAMES[((m%12)+12)%12];
const ppOct=m=>Math.floor(m/12)-1;

view('pitch','절대음감 테스트',main=>{
  main.append(pageHead('절대음감 테스트','피아노 음 하나를 듣고 기준음 없이 음 이름을 맞혀 보세요. 12문제, 2분이면 돼요. 문제 사이에 짧은 소리로 앞 음의 기억을 지워서 앞 문제와 비교해 맞히기 어렵게 했어요.',['연습문제','#practice']));
  const box=el('section',{class:'panel'});main.append(box);
  const rec=LS.get('mc_pitch',{});const cfg=Object.assign({reset:true},LS.get('mc_pitch_cfg',{}));
  let S=null,timer=null;
  function start(){clearTimeout(timer);S={qs:ppBuild(),i:0,res:[],plays:0,done:false};render();setTimeout(play,250)}
  function play(){if(!S||S.done||S.plays>=PP_PLAYS||S.c!=null)return;S.plays++;const m=S.qs[S.i];
    const lead=cfg.reset&&S.plays===1?ppReset():[];const t0=lead.length?1.3:0;playEvents([...lead,{at:t0,dur:1.6,notes:[m],vel:.82}]);render()}
  function answer(pc){if(!S||S.done)return;const m=S.qs[S.i];const d=ppDist(pc,m%12);S.done=true;S.res.push({m,pc,ok:d===0,near:d===1});logAct('ear');render();
    timer=setTimeout(next,d===0?900:1700)}
  function next(){clearTimeout(timer);if(!S)return;if(S.i>=PP_LEN-1){finish();return}S.i++;S.plays=0;S.done=false;stopAll();render();setTimeout(play,200)}
  function finish(){const c=S.res.filter(x=>x.ok).length,n=S.res.filter(x=>x.near).length;S.c=c;S.near=n;
    const r=LS.get('mc_pitch',{});r.last=c;r.best=Math.max(r.best||0,c);r.at=dayKey();r.n=(r.n||0)+1;LS.set('mc_pitch',r);Object.assign(rec,r);render()}
  function keys(dis){const g=el('div',{class:'pp-keys',role:'group','aria-label':'음 이름 고르기'});
    PP_NAMES.forEach(([ko,en],pc)=>g.append(el('button',{class:'pp-k'+(PP_BLACK.includes(pc)?' blk':''),disabled:dis,'data-pc':pc,onclick:()=>answer(pc)},el('b',{},ko),el('span',{},en))));return g}
  function render(){box.innerHTML='';
    if(!S){box.append(el('div',{class:'test-intro'},
        el('ul',{class:'test-steps'},el('li',{},el('b',{},'12문제'),' 피아노 음이 하나씩 나와요(낮은 도~높은 시, 3옥타브)'),el('li',{},el('b',{},'2번까지'),' 문제마다 두 번 들을 수 있어요'),el('li',{},el('b',{},'결과'),' 맞힌 개수, 반음 차이로 아깝게 틀린 개수, 문제별 다시 듣기')),
        rec.best!=null?el('p',{class:'note'},`내 최고 ${rec.best}/12 · 지난번 ${rec.last}/12`):null,
        el('div',{class:'row'},tog('문제 사이 귀 리셋 소리',cfg.reset,()=>{cfg.reset=!cfg.reset;LS.set('mc_pitch_cfg',cfg);render()})),
        el('p',{class:'note'},'악기나 튜너 없이, 흥얼거려서 음을 찾지 말고 들은 느낌대로 고르세요. 결과는 재미로 보는 참고용이에요.'),
        el('div',{class:'row'},el('button',{class:'btn primary big',onclick:start},'▶ 테스트 시작'))));return}
    if(S.c!=null){const g=ppGrade(S.c);
      box.append(el('div',{class:'result-big test-res',tabindex:'-1'},el('b',{},`${S.c} / ${PP_LEN}`),el('span',{class:'grade'},g[1])),
        el('p',{class:'test-sum'},g[2]),
        el('div',{class:'test-split'},el('span',{},'정확히 ',el('b',{},S.c+'개')),el('span',{},'반음 차이 ',el('b',{},S.near+'개'))),
        el('div',{class:'row'},el('button',{class:'btn primary',onclick:()=>go('ear-int')},'상대음감 연습: 음정 청음 →'),el('button',{class:'btn',onclick:start},'다시 하기'),
          shareBtn(`절대음감 테스트 ${S.c}/12 · ${g[1]} (반음 차이 ${S.near}개) 너는 몇 개?`)));
      const ol=el('ol',{class:'test-review'});
      S.qs.forEach((m,i)=>{const r=S.res[i];const [ko,en]=ppName(m),[mk]=ppName(r.pc);ol.append(el('li',{class:r.ok?'ok':'no'},
        el('button',{class:'play sm','aria-label':`${i+1}번 다시 듣기`,html:'<svg viewBox="0 0 24 24"><path d="M7 4.5v15l13-7.5z"/></svg>',onclick:()=>playEvents([{at:0,dur:1.4,notes:[m],vel:.82}])}),
        el('span',{class:'tr'},`${ko}(${en}${ppOct(m)})`),
        el('span',{class:'an'},r.ok?'✓ 정답':`✗ 내 답 ${mk}${r.near?' · 반음 차이':''}`)))});
      box.append(el('h2',{class:'h3'},'문제별 다시 듣기'),ol,
        el('p',{class:'note'},'절대음감이 없어도 음악을 잘하는 데 문제없어요. 노래·연주·작곡에 필요한 건 음과 음 사이를 듣는 힘이고, 그건 연습으로 늘어요.'));
      setTimeout(()=>{const h=box.querySelector('.result-big');if(h)h.focus({preventScroll:true})},0);return}
    const r=S.done?S.res[S.res.length-1]:null;
    box.append(el('div',{class:'row',style:'justify-content:space-between;align-items:baseline'},el('h2',{class:'h3'},`${S.i+1}번 음`),el('span',{class:'note'},`${S.i+1} / ${PP_LEN}`)),
      el('div',{class:'prog'},el('i',{style:`width:${S.i/PP_LEN*100}%`})),
      el('div',{class:'row'},el('button',{class:'btn primary',onclick:play,disabled:S.plays>=PP_PLAYS||S.done},S.plays?`▶ 한 번 더 듣기 (${PP_PLAYS-S.plays}번 남음)`:'▶ 듣기')),
      keys(S.done),
      el('p',{class:'feedback'+(r?(r.ok?' good':' bad'):''),role:'status'},r?(r.ok?`정답! ${ppName(r.m)[0]}(${ppName(r.m)[1]})`:`정답은 ${ppName(r.m)[0]}(${ppName(r.m)[1]})${r.near?' · 반음 차이로 아까워요':''}`):''));
    if(r){const k=box.querySelector(`.pp-k[data-pc="${r.m%12}"]`);if(k)k.classList.add('ans');if(!r.ok){const w=box.querySelector(`.pp-k[data-pc="${r.pc}"]`);if(w)w.classList.add('wrong')}}}
  render();
  return()=>{clearTimeout(timer)}});

// ===== daily challenge (18): 5 questions a day, the same for everyone on that date, streak + emoji share =====
const DLEN=5,DPLAYS=2;
function dSeed(str){let h=1779033703^str.length;for(let i=0;i<str.length;i++){h=Math.imul(h^str.charCodeAt(i),3432918353);h=h<<13|h>>>19}
  return()=>{h=Math.imul(h^h>>>16,2246822507);h=Math.imul(h^h>>>13,3266489909);let t=(h^=h>>>16)>>>0;
    t+=0x6D2B79F5;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return((t^t>>>14)>>>0)/4294967296}}
// easy → hard: int/chd at Lv.1–3, int/chd at Lv.4–7, one of either at Lv.8–10 (0-based level index)
function dPlan(date){const r=dSeed('mc-daily-'+date),ri=(a,b)=>a+Math.floor(r()*(b-a+1));
  return[['int',ri(0,2)],['chd',ri(0,2)],['int',ri(3,6)],['chd',ri(3,6)],[r()<.5?'int':'chd',ri(7,9)]]}
function dBuild(date){const plan=dPlan(date),r=dSeed('mc-daily-q-'+date);let prev=null;
  return plan.map(([tr,lv])=>{const q=courseQ(tr,lv,r,prev&&prev.tr===tr?prev:null);q.tr=tr;q.lv=lv;prev=q;return q})}
function dStreak(hist,today){let n=0;const d=new Date(today+'T12:00:00');if(!hist[dayKey(d)])d.setDate(d.getDate()-1);while(hist[dayKey(d)]){n++;d.setDate(d.getDate()-1)}return n}
function dLabel(date){const[,m,d]=date.split('-').map(Number);return`${m}월 ${d}일`}

view('daily','오늘의 청음 5문제',main=>{
  const today=dayKey();
  main.append(pageHead('오늘의 청음 5문제','매일 새 문제 5개. 오늘 이 사이트에 들어온 사람 모두 같은 문제를 풀어요. 1분이면 끝나고, 결과를 친구와 비교해 보세요.',['연습문제','#practice']));
  const box=el('section',{class:'panel'});main.append(box);
  const st=Object.assign({hist:{}},LS.get('mc_daily',{}));const save=()=>LS.set('mc_daily',st);
  const nm=(tr,id)=>{const x=tr==='int'?INTERVALS.find(v=>v.id===id):CHORDS.find(v=>v.id===id);return tr==='int'?[x.ko,x.en]:[x.ko,x.sym]};
  let S=null,timer=null;
  const emo=res=>res.map(ok=>ok?'🟩':'🟥').join('');
  function start(practice){clearTimeout(timer);S={qs:dBuild(today),i:0,res:[],plays:0,done:false,ans:null,practice:!!practice};render();play()}
  function play(){if(!S||S.done||S.plays>=DPLAYS)return;S.plays++;playEvents(S.qs[S.i].ev);render()}
  function answer(id){if(!S||S.done)return;const q=S.qs[S.i];S.done=true;S.ans=id;S.res.push(id===q.id);if(id!==q.id)wrongAdd(q.tr,q.lv,q);logAct('ear');render();timer=setTimeout(next,id===q.id?800:1600)}
  function next(){clearTimeout(timer);if(!S)return;if(S.i>=DLEN-1){finish();return}S.i++;S.plays=0;S.done=false;S.ans=null;stopAll();render();play()}
  function finish(){if(!S.practice&&!st.hist[today]){st.hist[today]={s:S.res.filter(Boolean).length,r:S.res.map(x=>x?1:0)};
      const keys=Object.keys(st.hist).sort();while(keys.length>60)delete st.hist[keys.shift()];save()}
    S.end=true;render()}
  function untilTomorrow(){const t=new Date();t.setHours(24,0,0,0);const m=Math.max(1,Math.round((t-new Date())/60000));return m>=60?`${Math.floor(m/60)}시간 ${m%60}분`:`${m}분`}
  function resultView(res,qs,practice){const s=res.filter(Boolean).length,streak=dStreak(st.hist,today);
    box.append(el('div',{class:'result-big test-res'},el('b',{},`${s} / ${DLEN}`),el('span',{class:'grade daily-emo','aria-label':`${DLEN}문제 중 ${s}문제 정답`},emo(res))),
      el('p',{class:'test-sum'},practice?'연습으로 다시 푼 결과예요. 오늘 기록은 처음 푼 점수로 남아요.':s===DLEN?'오늘 문제 모두 맞혔어요!':s>=3?'좋아요. 틀린 문제는 아래에서 다시 들어 보세요.':'아래에서 틀린 문제를 다시 들어 보고, 내일 또 도전해요.'),
      el('div',{class:'test-split'},el('span',{},'연속 ',el('b',{},streak+'일')),el('span',{},'다음 문제까지 ',el('b',{},untilTomorrow()))),
      el('div',{class:'row'},shareBtn(`오늘의 청음 ${dLabel(today)} ${s}/${DLEN} ${emo(res)}${streak>1?` 연속 ${streak}일`:''} 너는 몇 개?`,practice?'https://music.yoonjoosung.com/daily/':`https://music.yoonjoosung.com/daily/r/${s}/`),
        el('button',{class:'btn',onclick:()=>start(true)},'연습으로 다시 풀기'),el('a',{class:'btn',href:'#course'},'단계별 코스로 더 하기')));
    const ol=el('ol',{class:'test-review'});
    qs.forEach((q,i)=>{const ok=res[i];ol.append(el('li',{class:ok?'ok':'no'},
      el('button',{class:'play sm','aria-label':`${i+1}번 다시 듣기`,html:'<svg viewBox="0 0 24 24"><path d="M7 4.5v15l13-7.5z"/></svg>',onclick:()=>playEvents(q.ev)}),
      el('span',{class:'tr'},(q.tr==='int'?'음정':'화음')+' · '+CTRACKS[q.tr].levels[q.lv].t),
      el('span',{class:'an'},(ok?'✓ ':'✗ 정답 ')+nm(q.tr,q.id)[0])))});
    box.append(el('h2',{class:'h3'},'문제 다시 듣기'),ol);const nx=nextRec('daily');if(nx)box.append(nx);fixLinks(box)}
  function recent(){const days=[];const d=new Date(today+'T12:00:00');d.setDate(d.getDate()-6);
    for(let i=0;i<7;i++){const k=dayKey(d),h=st.hist[k];days.push(el('div',{class:'dd'+(k===today?' now':''),title:k},el('span',{class:'dd-s'},h?`${h.s}/${DLEN}`:'–'),el('span',{class:'dd-d'},`${d.getMonth()+1}/${d.getDate()}`)));d.setDate(d.getDate()+1)}
    return el('div',{class:'daily-week','aria-label':'최근 7일 기록'},...days)}
  function render(){box.innerHTML='';
    if(!S||S.end){const h=st.hist[today];
      if(S&&S.end){resultView(S.res,S.qs,S.practice);box.append(recent());return}
      if(h){box.append(el('p',{class:'note'},`${dLabel(today)} 문제를 이미 풀었어요.`));resultView(h.r.map(Boolean),dBuild(today),false);box.append(recent());return}
      const fr=(location.pathname.match(/\/daily\/r\/([0-5])\/?$/)||[])[1];
      if(fr!=null)box.append(el('p',{class:'friend'},`친구는 5문제 중 ${fr}개를 맞혔어요. 나는 몇 개 맞힐까요?`));
      box.append(el('div',{class:'test-intro'},el('h2',{class:'h3'},`${dLabel(today)} 문제`),
        el('ul',{class:'test-steps'},el('li',{},el('b',{},'5문제'),' 음정과 화음, 뒤로 갈수록 어려워요'),el('li',{},el('b',{},'2번까지'),' 문제마다 들을 수 있어요'),el('li',{},el('b',{},'하루 한 번'),' 처음 푼 점수가 기록돼요. 연속 기록도 세요')),
        el('div',{class:'row'},el('button',{class:'btn primary big',onclick:()=>start(false)},'▶ 오늘 문제 풀기'))),recent());return}
    const q=S.qs[S.i],L=CTRACKS[q.tr].levels[q.lv];
    box.append(el('div',{class:'row',style:'justify-content:space-between;align-items:baseline'},el('h2',{class:'h3'},`${S.i+1}번 · ${q.tr==='int'?'음정':'화음'}`),el('span',{class:'note'},`${S.i+1} / ${DLEN}${S.practice?' · 연습':''}`)),
      el('div',{class:'prog'},el('i',{style:`width:${S.i/DLEN*100}%`})));
    const left=DPLAYS-S.plays;
    box.append(el('div',{class:'stage'},el('button',{class:'play','aria-label':'듣기',disabled:left<=0||S.done,html:'<svg viewBox="0 0 24 24"><path d="M7 4.5v15l13-7.5z"/></svg>',onclick:play}),
      el('div',{class:'prompt'},el('div',{class:'q'},q.tr==='int'?(L.mode==='harm'?'동시에 울린 두 음의 음정은?':L.mode==='desc'?'내려가는 두 음의 음정은?':'올라가는 두 음의 음정은?'):'이 화음의 종류는?'),
        el('div',{class:'sub'},S.done?' ':left>0?`남은 듣기 ${left}번`:'듣기를 다 썼어요. 느낌대로 골라 보세요.'))));
    const set=cSet(q.tr,L),g=el('div',{class:'answers'+(set.length>6?' seven':'')});
    set.forEach(id=>{const[a,b]=nm(q.tr,id),cls=S.done?(id===q.id?' good':id===S.ans?' bad':''):'';
      g.append(el('button',{class:'ans'+cls,disabled:S.done,onclick:()=>answer(id),'aria-label':a},el('span',{class:'deg'},el('b',{},a),el('small',{},b))))});
    box.append(g);
    if(S.done){const ok=S.ans===q.id;box.append(el('div',{class:'feedback '+(ok?'good':'bad'),role:'status'},ok?'정답!':`정답은 ${nm(q.tr,q.id)[0]}예요.`))}}
  const onKey=e=>{if(!S||S.end)return;if(e.key===' '){e.preventDefault();play();return}if(e.key==='Enter'&&S.done){next();return}
    const q=S.qs[S.i],set=cSet(q.tr,CTRACKS[q.tr].levels[q.lv]);const k=parseInt(e.key,10);if(k>=1&&k<=Math.min(9,set.length)&&!S.done)answer(set[k-1])};
  document.addEventListener('keydown',onKey);render();
  return()=>{document.removeEventListener('keydown',onKey);clearTimeout(timer)}});

// ===== wrong-answer review (19): replay what you missed; two right answers in a row and it graduates =====
const RV_LEN=10,RV_GRAD=2;
function rvShift(ev,k){return ev.map(e=>({...e,notes:e.notes.map(n=>n+k)}))}
view('review','틀린 문제 복습',main=>{
  main.append(pageHead('틀린 문제 복습','단계별 코스, 청음 테스트, 오늘의 5문제에서 틀린 소리를 여기 모아 둬요. 다시 들어 보고 두 번 연속 맞히면 목록에서 빠져요.',['연습문제','#practice']));
  const box=el('section',{class:'panel'});main.append(box);
  const nm=(tr,id)=>{const x=tr==='int'?INTERVALS.find(v=>v.id===id):CHORDS.find(v=>v.id===id);return x?(tr==='int'?[x.ko,x.en]:[x.ko,x.sym]):[id,'']};
  let S=null,timer=null;
  const load=()=>LS.get('mc_wrong',[]).filter(x=>x&&x.tr&&CTRACKS[x.tr]&&CTRACKS[x.tr].levels[x.lv]&&x.ev);
  function start(){const w=load();if(!w.length)return;
    // most-missed first, then oldest; each replay is shifted a little so you hear the quality, not the exact pitches
    const pick=w.slice().sort((a,b)=>(b.n||1)-(a.n||1)||a.at-b.at).slice(0,RV_LEN);
    S={items:pick.map(x=>({...x,play:rvShift(x.ev,Math.floor(Math.random()*7)-3)})),i:0,res:[],grad:0,done:false,ans:null};render();play()}
  function play(){if(!S||S.end)return;playEvents(S.items[S.i].play)}
  function answer(id){if(!S||S.done)return;const it=S.items[S.i],ok=id===it.id;S.done=true;S.ans=id;S.res.push(ok);logAct('ear');
    const w=LS.get('mc_wrong',[]);const j=w.findIndex(x=>x.k===it.k);
    if(j>=0){if(ok){w[j].ok=(w[j].ok||0)+1;if(w[j].ok>=RV_GRAD){w.splice(j,1);S.grad++;it.graduated=true}}else{w[j].ok=0;w[j].n=(w[j].n||1)+1}LS.set('mc_wrong',w)}
    render();timer=setTimeout(next,ok?900:1700)}
  function next(){clearTimeout(timer);if(!S)return;if(S.i>=S.items.length-1){S.end=true;render();return}S.i++;S.done=false;S.ans=null;stopAll();render();play()}
  function listView(w){const ol=el('ul',{class:'rv-list'});
    w.slice().sort((a,b)=>(b.n||1)-(a.n||1)||b.at-a.at).forEach(x=>{ol.append(el('li',{},
      el('button',{class:'play sm','aria-label':nm(x.tr,x.id)[0]+' 들어 보기',html:'<svg viewBox="0 0 24 24"><path d="M7 4.5v15l13-7.5z"/></svg>',onclick:()=>playEvents(x.ev)}),
      el('span',{class:'rv-n'},el('b',{},nm(x.tr,x.id)[0]),el('small',{},(x.tr==='int'?'음정':'화음')+' · '+CTRACKS[x.tr].levels[x.lv].t)),
      el('span',{class:'rv-c'},`틀린 횟수 ${x.n||1}`+((x.ok||0)?` · 연속 정답 ${x.ok}/${RV_GRAD}`:''))))});return ol}
  function render(){box.innerHTML='';const w=load();
    if(!S||S.end){
      if(S&&S.end){const c=S.res.filter(Boolean).length;
        box.append(el('div',{class:'result-big test-res'},el('b',{},`${c} / ${S.res.length}`),el('span',{class:'grade'},S.grad?`${S.grad}개 졸업`:'복습 끝')),
          el('p',{class:'test-sum'},S.grad?`두 번 연속 맞힌 ${S.grad}개는 목록에서 뺐어요.`:'한 번 맞힌 소리는 다음 복습에서 한 번 더 맞히면 졸업해요.'));const nx=nextRec('review');if(nx){box.append(nx);fixLinks(box)}}
      if(!w.length){box.append(el('p',{class:'lead'},S?'틀린 문제를 모두 졸업했어요!':'아직 모아 둔 틀린 문제가 없어요.'),
          el('p',{class:'note'},'단계별 코스, 청음 실력 테스트, 오늘의 청음 5문제에서 틀린 음정·화음이 자동으로 여기 모여요.'),
          el('div',{class:'row'},el('a',{class:'btn primary',href:'#daily'},'오늘의 청음 5문제'),el('a',{class:'btn',href:'#course'},'단계별 코스')));fixLinks(box);return}
      box.append(el('div',{class:'row',style:'justify-content:space-between;align-items:baseline'},el('h2',{class:'h3'},`모아 둔 소리 ${w.length}개`),el('span',{class:'note'},`한 번에 ${Math.min(RV_LEN,w.length)}문제`)),
        el('div',{class:'row'},el('button',{class:'btn primary big',onclick:start},S?'▶ 한 번 더 복습':'▶ 복습 시작')),listView(w),
        el('div',{class:'row'},el('button',{class:'btn',onclick:()=>{if(confirmClear.armed){LS.set('mc_wrong',[]);confirmClear.armed=false;S=null;render()}else{confirmClear.armed=true;render()}}},confirmClear.armed?'정말 지울까요? 한 번 더 누르세요':'목록 모두 지우기')));return}
    const it=S.items[S.i],L=CTRACKS[it.tr].levels[it.lv];
    box.append(el('div',{class:'row',style:'justify-content:space-between;align-items:baseline'},el('h2',{class:'h3'},`${S.i+1}번 · ${it.tr==='int'?'음정':'화음'}`),el('span',{class:'note'},`${S.i+1} / ${S.items.length}`)),
      el('div',{class:'prog'},el('i',{style:`width:${S.i/S.items.length*100}%`})));
    box.append(el('div',{class:'stage'},el('button',{class:'play','aria-label':'다시 듣기',html:'<svg viewBox="0 0 24 24"><path d="M7 4.5v15l13-7.5z"/></svg>',onclick:play}),
      el('div',{class:'prompt'},el('div',{class:'q'},it.tr==='int'?(L.mode==='harm'?'동시에 울린 두 음의 음정은?':L.mode==='desc'?'내려가는 두 음의 음정은?':'올라가는 두 음의 음정은?'):'이 화음의 종류는?'),
        el('div',{class:'sub'},`예전에 ${it.n||1}번 틀린 소리예요. 몇 번이든 다시 들을 수 있어요.`))));
    const set=cSet(it.tr,L),g=el('div',{class:'answers'+(set.length>6?' seven':'')});
    set.forEach(id=>{const[a,b]=nm(it.tr,id),cls=S.done?(id===it.id?' good':id===S.ans?' bad':''):'';
      g.append(el('button',{class:'ans'+cls,disabled:S.done,onclick:()=>answer(id),'aria-label':a},el('span',{class:'deg'},el('b',{},a),el('small',{},b))))});
    box.append(g);
    if(S.done){const ok=S.ans===it.id;box.append(el('div',{class:'feedback '+(ok?'good':'bad'),role:'status'},ok?(it.graduated?'정답! 두 번 연속 맞혀서 졸업했어요.':'정답! 한 번 더 맞히면 졸업이에요.'):`정답은 ${nm(it.tr,it.id)[0]}예요.`))}}
  const confirmClear={armed:false};
  const onKey=e=>{if(!S||S.end)return;if(e.key===' '){e.preventDefault();play();return}if(e.key==='Enter'&&S.done){next();return}
    const it=S.items[S.i],set=cSet(it.tr,CTRACKS[it.tr].levels[it.lv]);const k=parseInt(e.key,10);if(k>=1&&k<=Math.min(9,set.length)&&!S.done)answer(set[k-1])};
  document.addEventListener('keydown',onKey);render();
  return()=>{document.removeEventListener('keydown',onKey);clearTimeout(timer)}});

// ===== interval singing (20): hear a reference note, sing the named interval, the mic checks it =====
const SI_LEN=8,SI_HOLD=600,SI_TOL=40,SI_TIME=12000;
const SILV=[
  {t:'장3도·완전5도 위로',d:'도-미, 도-솔처럼 가장 익숙한 소리',set:[4,7]},
  {t:'2도·3도 위로',d:'장2도, 단3도, 장3도',set:[2,3,4]},
  {t:'4도·5도 위로',d:'완전4도, 완전5도',set:[5,7]},
  {t:'6도·7도 위로',d:'단6도, 장6도, 단7도, 장7도',set:[8,9,10,11]},
  {t:'아래로',d:'단3도, 장3도, 완전4도, 완전5도 아래',set:[-3,-4,-5,-7]},
  {t:'위·아래 모두',d:'12음정 섞어서',set:[1,2,3,4,5,7,8,9,10,11,-2,-3,-4,-5,-7]}];
// no octaves: the reference note leaking from the speaker would match its own octave
const SI_NAME=s=>{const a=Math.abs(s),iv=a===12?{ko:'옥타브'}:INTERVALS.find(x=>x.s===a);return(iv?iv.ko:a+'반음')+(s>0?' 위':' 아래')};
function siQ(lvIdx,r=Math.random){const set=SILV[lvIdx].set,s=set[Math.floor(r()*set.length)];
  // reference sits so the target stays in a comfortable middle range (any octave counts when singing)
  const ref=s>0?55+Math.floor(r()*8):60+Math.floor(r()*8);return{s,ref,target:ref+s}}
// cents from the nearest octave of the target (−600..+600]
function siCents(f,target){const m=69+12*Math.log2(f/440);return Math.round((((m-target)%12+18)%12-6)*100)}

view('singint','음정 부르기',main=>{
  const st=Object.assign({lv:1,stars:{},all:false},LS.get('mc_singint',{}));const save=()=>LS.set('mc_singint',st);
  main.append(pageHead('음정 부르기','기준음을 듣고, 말한 음정만큼 위나 아래의 음을 목소리로 불러요. 마이크가 음 높이를 확인해요. 옥타브는 상관없어서 남녀 누구나 편한 높이로 부르면 돼요.',['연습문제','#practice']));
  const drill=el('section',{class:'panel'}),lvBox=el('section',{class:'panel'});main.append(drill,lvBox);
  let S=null,micOn=false,t0=0,held=0,lastT=0,timer=null,best=null;
  const unlocked=n=>st.all||n===1||(st.stars[n-1]||0)>0;
  function renderLevels(){lvBox.innerHTML='';
    lvBox.append(el('div',{class:'row',style:'justify-content:space-between;align-items:baseline'},el('h2',{class:'h3'},'레벨'),el('span',{class:'note'},`레벨당 ${SI_LEN}문제 · 80% 이상이면 다음 레벨`)));
    const g=el('div',{class:'lv-grid'});
    SILV.forEach((lv,i)=>{const n=i+1,s=st.stars[n]||0,open=unlocked(n);
      g.append(el('button',{class:'lv'+(st.lv===n?' on':''),disabled:!open,'aria-pressed':String(st.lv===n),onclick:()=>{st.lv=n;save();stopSi();S=null;renderLevels();render()}},
        el('span',{class:'lv-n'},open?'Lv.'+n:'🔒 '+n),el('b',{},lv.t),el('span',{class:'lv-d'},lv.d),el('span',{class:'lv-s','aria-label':`별 ${s}개`},'★'.repeat(s)+'☆'.repeat(3-s))))});
    lvBox.append(g,el('div',{class:'row'},tog('모든 레벨 열기',st.all,()=>{st.all=!st.all;save();renderLevels()})))}
  function playRef(){if(S&&S.q)playEvents([{at:0,dur:1.3,notes:[S.q.ref],vel:.85}])}
  function playAns(){if(S&&S.q)playEvents([{at:0,dur:.9,notes:[S.q.ref],vel:.8},{at:.85,dur:1.3,notes:[S.q.target],vel:.85}])}
  function stopSi(){micOn=false;clearTimeout(timer);try{stopMic()}catch(e){}}
  function newSession(){S={n:0,c:0,q:null,done:false,result:null,log:[]};nextQ()}
  async function nextQ(){S.q=siQ(st.lv-1);S.done=false;S.ok=null;held=0;best=null;render();playRef();
    if(micOn){t0=performance.now()+1400;lastT=0;arm()}}
  function arm(){clearTimeout(timer);timer=setTimeout(()=>{if(S&&!S.done&&micOn)finishQ(false,'시간이 다 됐어요.')},SI_TIME+1400)}
  async function micStart(){try{micOn=true;t0=Math.max(t0,performance.now()+1400);held=0;lastT=0;render();
      await startMic(f=>{if(!micOn||!S||!S.q||S.done)return;const now=performance.now();const dt=lastT?Math.min(100,now-lastT):0;lastT=now;if(now<t0)return;
        const m=document.getElementById('si-meter'),tx=document.getElementById('si-now');if(!m||!tx)return;
        if(f<0){held=Math.max(0,held-dt*.5);tx.textContent='소리를 내 주세요';m.style.setProperty('--x','50%');m.classList.remove('in');setHold();return}
        const c=siCents(f,S.q.target);if(best==null||Math.abs(c)<Math.abs(best))best=c;
        const inside=Math.abs(c)<=SI_TOL;m.style.setProperty('--x',`${50+Math.max(-50,Math.min(50,c/4))}%`);m.classList.toggle('in',inside);
        tx.textContent=inside?`좋아요! 그대로 유지 (${c>0?'+':''}${c}센트)`:Math.abs(c)>300?'다른 음이에요. 기준음부터 다시 떠올려 보세요':c>0?`조금 높아요 (+${c}센트)`:`조금 낮아요 (${c}센트)`;
        held=inside?held+dt:Math.max(0,held-dt);setHold();if(held>=SI_HOLD)finishQ(true)});
      arm()}catch(e){micOn=false;render();const n=drill.querySelector('.si-msg');if(n)n.textContent=MIC_MSG}}
  function setHold(){const h=document.getElementById('si-hold');if(h)h.style.width=Math.min(100,held/SI_HOLD*100)+'%'}
  function finishQ(ok,why){if(!S||S.done)return;S.done=true;S.ok=ok;S.n++;if(ok)S.c++;clearTimeout(timer);logAct('sing');
    S.log.push({s:S.q.s,ok,ev:[{at:0,dur:.9,notes:[S.q.ref],vel:.8},{at:.85,dur:1.3,notes:[S.q.target],vel:.85}]});render();const fb=drill.querySelector('.feedback');
    if(fb)fb.textContent=ok?`정답! ${SI_NAME(S.q.s)}를 정확히 불렀어요.`:`${why||''} 정답 소리를 들려 드릴게요. 기준음 → ${SI_NAME(S.q.s)}${best!=null&&Math.abs(best)<=300?` (가장 가까웠던 때 ${best>0?'+':''}${best}센트)`:''}`;
    if(!ok)setTimeout(playAns,300);else if(S.n<SI_LEN)timer=setTimeout(()=>{if(S&&S.done&&!S.result)next()},1300)}
  function next(){clearTimeout(timer);if(!S)return;if(S.n>=SI_LEN){const p=S.c/S.n,stars=p>=1?3:p>=.9?2:p>=.8?1:0;if(stars>(st.stars[st.lv]||0)){st.stars[st.lv]=stars;save()}S.result={p,stars};stopSi();renderLevels();render();return}nextQ()}
  function render(){drill.innerHTML='';const lv=SILV[st.lv-1],n=st.lv;
    drill.append(el('div',{class:'row',style:'justify-content:space-between;align-items:baseline'},el('h2',{class:'h3'},`Lv.${n} ${lv.t}`),S&&!S.result?el('span',{class:'note'},`${Math.min(S.n+(S.done?0:1),SI_LEN)} / ${SI_LEN}`):null));
    if(!S){drill.append(el('p',{class:'note'},`${lv.d}. 기준음이 나오면 마음속으로 음정을 떠올린 뒤 소리 내어 불러요. 맞는 높이를 잠깐(0.6초) 유지하면 정답이에요. 이어폰을 쓰면 더 정확해요.`),
      el('div',{class:'row'},el('button',{class:'btn primary big',onclick:()=>{newSession();if(!micOn)micStart()}},'🎤 시작(마이크 켜기)')),el('p',{class:'note si-msg'}));return}
    if(S.result){const{p,stars}=S.result;
      drill.append(resultCard({c:S.c,n:S.n,stars,here:'singint',msg:stars?(n<SILV.length?`통과! Lv.${n+1}이 열렸어요.`:'마지막 레벨까지 통과했어요!'):'80% 이상이면 통과예요. 한 번 더 해 볼까요?',
        log:el('ul',{class:'si-log','aria-label':'문제별 결과'},...S.log.map(x=>el('li',{class:x.ok?'ok':'no'},(x.ok?'✓ ':'✗ ')+SI_NAME(x.s)))),
        miss:S.log.filter(x=>!x.ok).map(x=>({t:SI_NAME(x.s),ev:x.ev})),missNote:S.log.some(x=>!x.ok)?'정답 소리를 듣고 따라 불러 본 뒤 다시 해 보세요.':null,
        primary:stars&&n<SILV.length?['다음 레벨 →',()=>{st.lv++;save();renderLevels();newSession();micStart()}]:null,again:['다시 하기',()=>{newSession();micStart()}],
        share:shareBtn(`음정 부르기 Lv.${n} ${lv.t}: ${Math.round(p*100)}% ${'★'.repeat(stars)}${'☆'.repeat(3-stars)}`)}));return}
    const q=S.q;
    drill.append(el('div',{class:'prog'},el('i',{style:`width:${S.n/SI_LEN*100}%`})),
      el('div',{class:'si-stage','data-target':String(q.target)},el('div',{class:'si-ref'},el('span',{},'기준음'),el('b',{},PC_KO[q.ref%12])),el('div',{class:'si-arrow','aria-hidden':'true'},q.s>0?'↑':'↓'),
        el('div',{class:'si-goal'},el('span',{},'불러 볼 음정'),el('b',{},SI_NAME(q.s)),S.done?el('small',{},'정답 음: '+PC_KO[((q.target%12)+12)%12]):null)),
      el('div',{class:'si-meter',id:'si-meter',role:'img','aria-label':'음 높이 맞춤 표시. 가운데가 목표 음'},el('i',{})),
      el('div',{class:'si-holdbar'},el('i',{id:'si-hold'})),
      el('p',{class:'note',id:'si-now',role:'status'},micOn?'기준음을 듣고 불러 보세요':'마이크가 꺼져 있어요'),
      S.done?el('div',{class:'feedback '+(S.ok?'good':'bad'),role:'status'}):null,
      el('div',{class:'row'},el('button',{class:'btn',onclick:playRef},'▶ 기준음 다시'),
        S.done?el('button',{class:'btn primary',onclick:next},S.n>=SI_LEN?'결과 보기':'다음 문제'):el('button',{class:'btn',onclick:()=>finishQ(false,'괜찮아요.')},'모르겠어요'),
        S.done?el('button',{class:'btn',onclick:playAns},'정답 듣기'):null,
        micOn?null:el('button',{class:'btn primary',onclick:micStart},'🎤 마이크 켜기')),
      el('p',{class:'note si-msg'}));}
  renderLevels();render();
  return()=>{stopSi()}});

// ===== keyboard ear training: hear notes, play them back on an on-screen piano =====
const KB_LO=60,KB_HI=83,KB_LEN=10;
const KB_NAMES=['도','레♭','레','미♭','미','파','파♯','솔','라♭','라','시♭','시'];
const KB_SC={maj:[0,2,4,5,7,9,11],min:[0,2,3,5,7,8,10]};
const KBLV=[
  {t:'2도 위로',d:'첫 음 다음 음 찾기',kind:'int',ints:[1,2],dir:'up'},
  {t:'3도까지 위로',d:'반음~장3도',kind:'int',ints:[1,2,3,4],dir:'up'},
  {t:'5도까지 위·아래',d:'완전5도까지 양방향',kind:'int',ints:[1,2,3,4,5,7],dir:'both'},
  {t:'옥타브까지',d:'12개 음정 모두',kind:'int',ints:[1,2,3,4,5,6,7,8,9,10,11,12],dir:'both'},
  {t:'멜로디 3음',d:'도~솔, 차례로 움직임',kind:'mel',n:3,sc:'maj',leap:1,key:0,span:[0,7]},
  {t:'멜로디 4음',d:'장음계, 3도 뜀까지',kind:'mel',n:4,sc:'maj',leap:2,key:0},
  {t:'멜로디 5음',d:'장음계, 5도 뜀까지',kind:'mel',n:5,sc:'maj',leap:4,key:0},
  {t:'조 바꾸기',d:'여러 장조, 4음',kind:'mel',n:4,sc:'maj',leap:2,key:'any'},
  {t:'단조 멜로디',d:'자연단음계, 5음',kind:'mel',n:5,sc:'min',leap:2,key:'any'},
  {t:'반음 섞인 멜로디',d:'꾸밈 반음 포함, 6음',kind:'mel',n:6,sc:'maj',leap:2,key:'any',chrom:true},
  {t:'멜로디+리듬 4음',d:'음을 누른 뒤 리듬까지 고르기',kind:'rmel',n:4,sc:'maj',leap:2,key:0,cells:['q','h','e2']},
  {t:'멜로디+리듬 5음',d:'점음표까지, 음+리듬',kind:'rmel',n:5,sc:'maj',leap:2,key:0,cells:['q','h','e2','dqe','dh']}];
// rhythm stage (17): one 4/4 bar built from whole-beat cells, so every cell starts on a beat and beams stay clean
const KB_CELLS={q:[1],h:[2],e2:[.5,.5],dqe:[1.5,.5],dh:[3]};
function kbRhythms(cells,n){const out=[];const walk=(acc,beats,cnt)=>{if(beats===4){if(cnt===n)out.push(acc.flat());return}
  for(const c of cells){const d=KB_CELLS[c],b=d.reduce((x,y)=>x+y,0);if(beats+b<=4&&cnt+d.length<=n)walk([...acc,d],beats+b,cnt+d.length)}};walk([],0,0);
  const seen=new Set();return out.filter(r=>{const k=r.join(',');if(seen.has(k))return false;seen.add(k);return true})}
const KB_DUR={1:['q',0],2:['h',0],.5:['8',0],1.5:['q',1],3:['h',1]};
const KB_LET={0:'c',2:'d',4:'e',5:'f',7:'g',9:'a',11:'b'};
function kbScoreNotes(notes,rhy){return notes.map((m,i)=>{const[d,dot]=KB_DUR[rhy[i]];return{keys:[KB_LET[m%12]+'/'+(Math.floor(m/12)-1)],d,dot}})}
// pure question builder (tested by tkbd_unit.js)
function kbQ(i,r=Math.random){const L=KBLV[i];const pick=a=>a[Math.floor(r()*a.length)];
  if(L.kind==='int'){for(let t=0;t<50;t++){const s=pick(L.ints),down=L.dir==='both'&&r()<.5,a=KB_LO+Math.floor(r()*(KB_HI-KB_LO+1)),b=down?a-s:a+s;
      if(b>=KB_LO&&b<=KB_HI)return{notes:[a,b],key:null}}return{notes:[KB_LO,KB_LO+L.ints[0]],key:null}}
  const key=L.key==='any'?Math.floor(r()*12):L.key,sc=KB_SC[L.sc];
  const pool=[];for(let m=KB_LO;m<=KB_HI;m++){const pc=((m-key)%12+12)%12;if(sc.includes(pc))pool.push(m)}
  for(let t=0;t<200;t++){let idx=Math.floor(r()*pool.length);// start near tonic most of the time
    const tonics=pool.map((m,j)=>[m,j]).filter(([m])=>((m-key)%12+12)%12===0).map(x=>x[1]);if(r()<.6&&tonics.length)idx=pick(tonics);
    const seq=[idx];let ok=true;
    for(let k=1;k<L.n;k++){const step=(1+Math.floor(r()*L.leap))*(r()<.5?-1:1);const nx=seq[k-1]+step;if(nx<0||nx>=pool.length){ok=false;break}seq.push(nx)}
    if(!ok)continue;let notes=seq.map(j=>pool[j]);
    if(L.span){const rel=notes.map(m=>((m-key)%12+12)%12);if(rel.some(p=>p>L.span[1])||Math.max(...notes)-Math.min(...notes)>L.span[1])continue}
    if(L.chrom){const j=1+Math.floor(r()*(notes.length-2));const c=notes[j]+(r()<.5?1:-1);const pc=((c-key)%12+12)%12;
      if(!sc.includes(pc)&&c>=KB_LO&&c<=KB_HI&&c!==notes[j-1]&&c!==notes[j+1])notes=[...notes.slice(0,j),c,...notes.slice(j+1)];else continue}
    if(new Set(notes).size<2)continue;
    if(L.kind==='rmel'){const all=kbRhythms(L.cells,L.n);const rhy=pick(all);const opts=[rhy];
      for(const x of all.filter(x=>x!==rhy).sort(()=>r()-.5)){if(opts.length>=4)break;opts.push(x)}
      // shuffle options with the same rng so tests stay reproducible
      for(let i=opts.length-1;i>0;i--){const j=Math.floor(r()*(i+1));[opts[i],opts[j]]=[opts[j],opts[i]]}
      return{notes,key,rhy,ropts:opts}}
    return{notes,key}}
  return{notes:[KB_LO,KB_LO+2,KB_LO+4].slice(0,L.n),key}}
function kbName(m){return KB_NAMES[m%12]+(Math.floor(m/12)-1)}

function pianoKeys(onPress,LO=KB_LO,HI=KB_HI){// returns {el, mark(m,cls), clear()}
  const wrap=el('div',{class:'pkbd',role:'group','aria-label':'화면 건반'});const keys={};const whites=[];
  for(let m=LO;m<=HI;m++)if(![1,3,6,8,10].includes(m%12))whites.push(m);
  const wW=100/whites.length;
  whites.forEach((m,i)=>{const b=el('button',{class:'pk w',style:`left:${i*wW}%;width:${wW}%`,'aria-label':kbName(m),'data-m':m},m%12===0?el('span',{class:'pk-l'},'도'+(Math.floor(m/12)-1)):null);keys[m]=b;wrap.append(b)});
  for(let m=LO;m<=HI;m++)if([1,3,6,8,10].includes(m%12)){const i=whites.indexOf(m-1);const b=el('button',{class:'pk b',style:`left:${(i+1)*wW-wW*.32}%;width:${wW*.64}%`,'aria-label':kbName(m),'data-m':m});keys[m]=b;wrap.append(b)}
  wrap.addEventListener('pointerdown',e=>{const b=e.target.closest('.pk');if(!b||b.disabled)return;e.preventDefault();onPress(+b.dataset.m)});
  wrap.addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.closest('.pk')){e.preventDefault();onPress(+e.target.dataset.m)}});
  return{el:wrap,mark(m,c){keys[m]&&keys[m].classList.add(c)},unmark(m,c){keys[m]&&keys[m].classList.remove(c)},clear(){Object.values(keys).forEach(k=>k.classList.remove('first','good','bad','show','tap'))},keys}}

view('kbd','건반 청음',main=>{
  const st=Object.assign({lv:1,stars:{},all:false},LS.get('mc_kbd',{}));const save=()=>LS.set('mc_kbd',st);
  main.append(pageHead('건반 청음','들은 음을 화면 건반으로 직접 눌러 답해요. 첫 음은 건반에 표시돼요. 보기 고르기보다 한 단계 어려운, 진짜 받아쓰기 연습이에요.',['연습문제','#practice']));
  const drill=el('section',{class:'panel'}),lvBox=el('section',{class:'panel'});main.append(drill,lvBox);
  let S=null,timer=null;const L=()=>KBLV[st.lv-1];const unlocked=n=>st.all||n===1||(st.stars[n-1]||0)>0;
  function renderLevels(){lvBox.innerHTML='';
    lvBox.append(el('div',{class:'row',style:'justify-content:space-between;align-items:baseline'},el('h2',{class:'h3'},'레벨'),el('span',{class:'note'},`레벨당 ${KB_LEN}문제 · 80% 이상이면 다음 레벨`)));
    const g=el('div',{class:'lv-grid'});
    KBLV.forEach((lv,i)=>{const n=i+1,s=st.stars[n]||0,open=unlocked(n);
      g.append(el('button',{class:'lv'+(st.lv===n?' on':''),disabled:!open,'aria-pressed':String(st.lv===n),onclick:()=>{st.lv=n;save();S=null;clearTimeout(timer);renderLevels();renderDrill()}},
        el('span',{class:'lv-n'},open?'Lv.'+n:'🔒 '+n),el('b',{},lv.t),el('span',{class:'lv-d'},lv.d),el('span',{class:'lv-s','aria-label':`별 ${s}개`},'★'.repeat(s)+'☆'.repeat(3-s))))});
    lvBox.append(g,el('div',{class:'row'},tog('모든 레벨 열기',st.all,()=>{st.all=!st.all;save();renderLevels()})))}
  let kb=null,info=null,ctrl=null;
  function newSession(){S={n:0,c:0,q:null,pos:1,done:false,result:null};nextQ()}
  function nextQ(){S.q=kbQ(st.lv-1);S.pos=1;S.done=false;S.pok=null;S.rpick=null;renderDrill();play()}
  function play(){if(!S||!S.q)return;
    if(S.q.rhy){const B=.62;let t=0;const ev=S.q.notes.map((m,i)=>{const e={at:t,dur:S.q.rhy[i]*B*.92,notes:[m],vel:i===0||Number.isInteger(t/B)?.85:.72};t+=S.q.rhy[i]*B;return e});
      const clicks=[0,1,2,3].map(b=>({at:b*B,accent:b===0,vol:.45}));return playEvents(ev,clicks)}
    const sp=L().kind==='int'?.75:.6;playEvents(S.q.notes.map((m,i)=>({at:i*sp,dur:i===S.q.notes.length-1?1:sp*.95,notes:[m],vel:.8})))}
  function first(){if(S&&S.q)playEvents([{at:0,dur:1,notes:[S.q.notes[0]],vel:.8}])}
  function press(m){if(!S||!S.q||S.result)return;playEvents([{at:0,dur:.6,notes:[m],vel:.8}]);kb.mark(m,'tap');setTimeout(()=>kb.unmark(m,'tap'),180);
    if(S.done)return;const want=S.q.notes[S.pos];
    if(m===want){kb.mark(m,'good');S.pos++;updInfo();if(S.pos>=S.q.notes.length)(S.q.rhy?toRhythm(true):finishQ(true))}
    else{kb.mark(m,'bad');S.q.rhy?toRhythm(false):finishQ(false)}}
  function toRhythm(pok){S.done=true;S.pok=pok;S.q.notes.forEach((m,i)=>{if(i>0)kb.mark(m,'show')});
    info.className='feedback '+(pok?'good':'bad');info.textContent=(pok?'음 정답! ':'음 정답: '+S.q.notes.map(kbName).join(' → ')+'. ')+'이제 리듬을 골라 보세요.';
    ctrl.innerHTML='';const grid=el('div',{class:'rgrid',style:'width:100%'});
    S.q.ropts.forEach((o,i)=>{const card=el('button',{class:'rcard','aria-label':'리듬 보기 '+(i+1),onclick:()=>{if(S.rpick)return;S.rpick=o;
        grid.querySelectorAll('.rcard').forEach((c,j)=>{c.disabled=true;if(S.q.ropts[j]===S.q.rhy)c.classList.add('good');else if(j===i)c.classList.add('bad')});
        const rok=o===S.q.rhy;finishQ(pok&&rok,pok&&rok?'정답! 음과 리듬 모두 맞혔어요.':(pok?'음은 맞았고 리듬이 달라요. 초록 테두리가 정답이에요.':rok?'리듬은 맞았어요. 음을 다시 들어 보세요.':'음과 리듬 모두 다시 들어 보세요.'))}});
      const paper=el('div',{class:'paper'});card.append(el('span',{class:'rnum'},String(i+1)),paper);grid.append(card);
      requestAnimationFrame(()=>drawScore(paper,{clef:'treble',key:'C',notes:kbScoreNotes(S.q.notes,o),showTime:true,lineH:110,minMeasure:150}))});
    ctrl.append(grid,el('div',{class:'row'},el('button',{class:'btn',onclick:play},'▶ 다시 듣기')));
    setTimeout(play,pok?300:600)}
  function qEvents(q){if(q.rhy){const B=.62;let t=0;const ev=q.notes.map((m,i)=>{const e={at:t,dur:q.rhy[i]*B*.92,notes:[m],vel:i===0||Number.isInteger(t/B)?.85:.72};t+=q.rhy[i]*B;return e});return {ev,clicks:[0,1,2,3].map(b=>({at:b*B,accent:b===0,vol:.45}))}}
    const sp=L().kind==='int'?.75:.6;return {ev:q.notes.map((m,i)=>({at:i*sp,dur:i===q.notes.length-1?1:sp*.95,notes:[m],vel:.8}))}}
  function finishQ(ok,msg){S.done=true;S.n++;if(ok)S.c++;else{S.wq=S.wq||[];S.wq.push({t:S.q.notes.map(kbName).join(' '),...qEvents(S.q)})}logAct('ear');
    S.q.notes.forEach((m,i)=>{if(i>0)kb.mark(m,'show')});
    info.className='feedback '+(ok?'good':'bad');info.textContent=msg||(ok?'정답! 모두 맞혔어요.':'정답: '+S.q.notes.map(kbName).join(' → '));
    const keep=S.q.rhy?ctrl.querySelector('.rgrid'):null;ctrl.innerHTML='';if(keep)ctrl.append(keep);ctrl.append(el('button',{class:'btn primary',onclick:next},S.n>=KB_LEN?'결과 보기':'다음 문제'),el('button',{class:'btn',onclick:play},'정답 다시 듣기'));
    if(!ok&&!S.q.rhy)setTimeout(play,500);else if(ok&&S.n<KB_LEN)timer=setTimeout(()=>{if(S&&S.done&&!S.result)next()},1100);
    drill.querySelector('.score').replaceWith(scoreEl())}
  function next(){clearTimeout(timer);if(!S)return;if(S.n>=KB_LEN){const p=S.c/S.n,stars=p>=1?3:p>=.9?2:p>=.8?1:0;if(stars>(st.stars[st.lv]||0)){st.stars[st.lv]=stars;save()}S.result={p,stars};renderLevels();renderDrill();return}nextQ()}
  const scoreEl=()=>el('div',{class:'score'},el('span',{},'정답 ',el('b',{},`${S.c}/${S.n}`)),el('span',{},'정답률 ',el('b',{},(S.n?Math.round(S.c/S.n*100):0)+'%')));
  function updInfo(){if(!S.done){info.className='note';info.textContent=`${S.q.notes.length}음 중 ${S.pos}음째까지 맞혔어요. 다음 음을 눌러 보세요.`}}
  function renderDrill(){drill.innerHTML='';const lv=L(),n=st.lv;
    drill.append(el('div',{class:'row',style:'justify-content:space-between;align-items:baseline'},el('h2',{class:'h3'},`Lv.${n} ${lv.t}`),S&&!S.result?el('span',{class:'note'},`${Math.min(S.n+(S.done?0:1),KB_LEN)} / ${KB_LEN}`):null));
    if(!S){drill.append(el('p',{class:'note'},`${lv.d}. 소리를 듣고, 표시된 첫 음 다음부터 건반을 차례로 눌러요. 틀리면 정답을 건반에 보여 주고 다시 들려줘요.`),
      el('div',{class:'row'},el('button',{class:'btn primary big',onclick:newSession},'▶ 시작')));return}
    if(S.result){const{p,stars}=S.result;
      drill.append(resultCard({c:S.c,n:S.n,stars,here:'kbd',msg:stars?(n<KBLV.length?`통과! Lv.${n+1}이 열렸어요.`:'마지막 레벨까지 통과했어요!'):'80% 이상이면 통과예요. 한 번 더 해 볼까요?',
        miss:S.wq||[],primary:stars&&n<KBLV.length?['다음 레벨 →',()=>{st.lv++;save();renderLevels();newSession()}]:null,again:['다시 하기',newSession],
        share:shareBtn(`건반 청음 Lv.${n} ${lv.t}: ${S.c}/${S.n} ${'★'.repeat(stars)}${'☆'.repeat(3-stars)} 너는 몇 개?`,S.n===KB_LEN?`https://music.yoonjoosung.com/keyboard-ear/r/${S.c}/`:null,'건반 청음 · 윤주성 음악교실')}));return}
    drill.append(el('div',{class:'prog'},el('i',{style:`width:${S.n/KB_LEN*100}%`})));
    drill.append(el('div',{class:'row'},el('button',{class:'btn primary',onclick:play},'▶ 다시 듣기'),el('button',{class:'btn',onclick:first},'첫 음만')));
    kb=pianoKeys(press);kb.mark(S.q.notes[0],'first');
    info=el('p',{class:'note',role:'status'});ctrl=el('div',{class:'row'});
    drill.append(el('div',{class:'pkbd-scroll'},kb.el),info,ctrl,scoreEl());
    if(S.q.key!=null&&lv.key==='any')info.before(el('p',{class:'note'},`조: ${KB_NAMES[S.q.key]} ${lv.sc==='min'?'단조':'장조'}`));
    updInfo()}
  const onKey=e=>{if(!S||S.result)return;if(e.key===' '&&!e.target.closest('.pk')){e.preventDefault();play();return}if(e.key==='Enter'&&S.done&&!(S.q&&S.q.rhy&&!S.rpick)&&!e.target.closest('.pk'))next()};
  document.addEventListener('keydown',onKey);renderLevels();renderDrill();
  return()=>{document.removeEventListener('keydown',onKey);clearTimeout(timer)}});

// ===== chord-symbol reading (33): see a chord name, press its notes on the keyboard =====
const CS_LEN=10,CS_LO=48,CS_HI=71;
// formula: [degree, semitones above root]; degree picks the letter so spelling stays correct (C°7 = C E♭ G♭ B𝄫)
const CS_Q={
  maj:{f:[[1,0],[3,4],[5,7]],s:['']},m:{f:[[1,0],[3,3],[5,7]],s:['m','m','mi','−']},
  dim:{f:[[1,0],[3,3],[5,6]],s:['dim','°']},aug:{f:[[1,0],[3,4],[5,8]],s:['aug','+']},
  maj7:{f:[[1,0],[3,4],[5,7],[7,11]],s:['maj7','M7','Δ7']},dom7:{f:[[1,0],[3,4],[5,7],[7,10]],s:['7']},
  m7:{f:[[1,0],[3,3],[5,7],[7,10]],s:['m7','m7','−7']},m7b5:{f:[[1,0],[3,3],[5,6],[7,10]],s:['m7♭5','ø7']},
  dim7:{f:[[1,0],[3,3],[5,6],[7,9]],s:['dim7','°7']},mM7:{f:[[1,0],[3,3],[5,7],[7,11]],s:['m(maj7)','mM7']},
  six:{f:[[1,0],[3,4],[5,7],[6,9]],s:['6']},m6:{f:[[1,0],[3,3],[5,7],[6,9]],s:['m6']},
  sus4:{f:[[1,0],[4,5],[5,7]],s:['sus4']},sus2:{f:[[1,0],[2,2],[5,7]],s:['sus2']},
  sus47:{f:[[1,0],[4,5],[5,7],[7,10]],s:['7sus4']},add9:{f:[[1,0],[3,4],[5,7],[2,2]],s:['add9']},
  dom9:{f:[[1,0],[3,4],[5,7],[7,10],[2,2]],s:['9']},maj9:{f:[[1,0],[3,4],[5,7],[7,11],[2,2]],s:['maj9']}};
const CSLV=[
  {t:'장·단 3화음',d:'C, Am처럼 m만 구별',q:['maj','m'],roots:'nat'},
  {t:'3화음 네 가지',d:'dim(°)·aug(+)까지, ♯·♭ 근음',q:['maj','m','dim','aug'],roots:'all'},
  {t:'기본 7화음',d:'maj7 · 7 · m7',q:['maj7','dom7','m7'],roots:'nat'},
  {t:'7화음 전부',d:'m7♭5(ø7) · dim7(°7) · m(maj7) · 6',q:['maj7','dom7','m7','m7b5','dim7','mM7','six','m6'],roots:'all'},
  {t:'sus · add · 9',d:'sus4 · sus2 · 7sus4 · add9 · 9 · maj9',q:['sus4','sus2','sus47','add9','dom9','maj9'],roots:'all'},
  {t:'슬래시 코드',d:'C/E처럼 맨 아래 음까지',q:['maj','m','maj7','dom7','m7'],roots:'all',slash:true}];
const CS_LET='CDEFGAB',CS_NAT=[0,2,4,5,7,9,11],CS_KO=['도','레','미','파','솔','라','시'];
const CS_ROOTS={nat:[[0,0],[1,0],[2,0],[3,0],[4,0],[5,0],[6,0]],all:[[0,0],[1,0],[2,0],[3,0],[4,0],[5,0],[6,0],[6,-1],[2,-1],[5,-1],[1,-1],[3,1]]};
const CS_ACC={'-2':'𝄫','-1':'♭','0':'','1':'♯','2':'𝄪'};
// spell one chord tone: letter from the degree, accidental from the semitone target
function csSpell(root,deg,semi){const li=(root[0]+deg-1)%7,want=((CS_NAT[root[0]]+root[1]+semi)%12+12)%12;let acc=want-CS_NAT[li];if(acc>6)acc-=12;if(acc<-6)acc+=12;return{li,acc,pc:want}}
const csName=(n,ko)=>(ko?CS_KO[n.li]:CS_LET[n.li])+CS_ACC[n.acc];
// pure question builder (tested by tchordsym_unit.js)
// one chord from root + quality (+ which chord tone is the slash bass); null when the spelling would be unreadable
function csMake(root,qk,bj,suf){const Q=CS_Q[qk];if(bj&&bj>=Q.f.length)return null;const notes=Q.f.map(([d,s])=>csSpell(root,d,s));
  // keep spellings readable: no double sharps/flats except the 𝄫7 of a dim7
  if(notes.some((n,j)=>Math.abs(n.acc)>1&&!(qk==='dim7'&&j===3)))return null;
  // and no C♭/F♭/E♯/B♯: those chords are normally written from the other spelling (C♯m, not D♭m)
  if(notes.some(n=>(n.acc===-1&&(n.li===0||n.li===3))||(n.acc===1&&(n.li===2||n.li===6))))return null;
  let sym=csName(notes[0])+(suf==null?Q.s[0]:suf),bass=null;if(bj){bass=notes[bj];sym+='/'+csName(bass)}
  return{sym,qk,root,bj:bj||0,notes,pcs:[...new Set(notes.map(n=>n.pc))].sort((a,b)=>a-b),bass:bass?bass.pc:null}}
// pure question builder (tested by tchordsym_unit.js)
function csQ(i,r=Math.random){const L=CSLV[i];const pick=a=>a[Math.floor(r()*a.length)];
  for(let t=0;t<100;t++){const root=pick(CS_ROOTS[L.roots]),qk=pick(L.q),Q=CS_Q[qk];
    const q=csMake(root,qk,L.slash?1+Math.floor(r()*(Q.f.length-1)):0,i>=3&&!L.slash?pick(Q.s):Q.s[0]);if(q)return q}
  return csQ(0,r)}
const csKey=q=>q.pcs.join(',')+'/'+(q.bass==null?q.notes[0].pc:q.bass);
// reverse mode (35): 4 names for one sounding chord. Distractors share the root or the quality; none may sound identical
// (C6 and Am7/C... are the same notes, so they are filtered by pitch-class set + bass)
function csOpts(i,q,r=Math.random){const L=CSLV[i];const pick=a=>a[Math.floor(r()*a.length)];const out=[q],seen=new Set([q.sym]),keys=new Set([csKey(q)]);
  for(let t=0;t<400&&out.length<4;t++){const x=r();let c;
    if(L.slash&&x<.35)c=csMake(q.root,q.qk,1+Math.floor(r()*(CS_Q[q.qk].f.length-1)));
    else if(x<.7)c=csMake(q.root,pick(L.q),L.slash?q.bj:0);
    else c=csMake(pick(CS_ROOTS[L.roots]),q.qk,L.slash?Math.min(q.bj,CS_Q[q.qk].f.length-1):0);
    if(c&&c.bj>=CS_Q[c.qk].f.length)c=null;
    if(!c||seen.has(c.sym)||keys.has(csKey(c)))continue;seen.add(c.sym);keys.add(csKey(c));out.push(c)}
  for(let k=out.length-1;k>0;k--){const j=Math.floor(r()*(k+1));[out[k],out[j]]=[out[j],out[k]]}return out}
// grade a set of pressed midi notes: same pitch classes (any octave), and for slash chords the lowest note is the bass
function csGrade(q,sel){const pcs=[...new Set(sel.map(m=>m%12))].sort((a,b)=>a-b);
  const missing=q.pcs.filter(p=>!pcs.includes(p)),extra=pcs.filter(p=>!q.pcs.includes(p));
  const low=sel.length?Math.min(...sel)%12:null,bassOk=q.bass==null||low===q.bass;
  return{ok:!missing.length&&!extra.length&&bassOk,missing,extra,bassOk}}
// a playable voicing of the answer: bass (or root) low, the rest stacked above
function csVoice(q){const first=q.bass!=null?q.bass:q.notes[0].pc;
  return[48+first,...[...new Set(q.notes.map(n=>n.pc))].filter(p=>p!==first).map(p=>60+p).sort((a,b)=>a-b)]}

view('chordsym','코드 이름 읽기 연습',main=>{
  const st=Object.assign({lv:1,stars:{},nstars:{},mode:'play',all:false},LS.get('mc_chordsym',{}));st.nstars=st.nstars||{};const SK=()=>st.mode==='name'?st.nstars:st.stars;const save=()=>LS.set('mc_chordsym',st);
  main.append(pageHead('코드 이름 읽기 연습','코드 이름을 보고 구성음을 건반에서 고르거나, 건반에 나온 화음을 보고 코드 이름을 맞혀요. 옥타브는 상관없고, 슬래시 코드는 / 뒤의 음이 맨 아래예요.',['연습문제','#practice']));
  const drill=el('section',{class:'panel'}),lvBox=el('section',{class:'panel'});main.append(drill,lvBox);
  let S=null,timer=null,kb=null,info=null,ctrl=null,sel=new Set();const L=()=>CSLV[st.lv-1];const unlocked=n=>st.all||n===1||(SK()[n-1]||0)>0;
  const MODES=[['play','이름 보고 건반 누르기'],['name','건반 보고 이름 맞히기']];
  function renderLevels(){lvBox.innerHTML='';
    lvBox.append(el('div',{class:'cs-modes',role:'group','aria-label':'연습 방향'},...MODES.map(([k,t])=>el('button',{class:'btn'+(st.mode===k?' primary':''),'aria-pressed':String(st.mode===k),onclick:()=>{if(st.mode===k)return;st.mode=k;save();S=null;clearTimeout(timer);renderLevels();renderDrill()}},t))));
    lvBox.append(el('div',{class:'row',style:'justify-content:space-between;align-items:baseline'},el('h2',{class:'h3'},'레벨'),el('span',{class:'note'},`레벨당 ${CS_LEN}문제 · 80% 이상이면 다음 레벨`)));
    const g=el('div',{class:'lv-grid'});
    CSLV.forEach((lv,i)=>{const n=i+1,s=SK()[n]||0,open=unlocked(n);
      g.append(el('button',{class:'lv'+(st.lv===n?' on':''),disabled:!open,'aria-pressed':String(st.lv===n),onclick:()=>{st.lv=n;save();S=null;clearTimeout(timer);renderLevels();renderDrill()}},
        el('span',{class:'lv-n'},open?'Lv.'+n:'🔒 '+n),el('b',{},lv.t),el('span',{class:'lv-d'},lv.d),el('span',{class:'lv-s','aria-label':`별 ${s}개`},'★'.repeat(s)+'☆'.repeat(3-s))))});
    lvBox.append(g,el('div',{class:'row'},tog('모든 레벨 열기',st.all,()=>{st.all=!st.all;save();renderLevels()})),
      el('p',{class:'note'},'코드 이름이 낯설면 ',el('a',{href:'#learn-chordsym'},'16. 코드 이름 읽기'),' 레슨을 먼저 보세요.'))}
  function newSession(){S={n:0,c:0,q:null,done:false,result:null,miss:{}};nextQ()}
  function nextQ(){S.q=csQ(st.lv-1);if(st.mode==='name')S.q.opts=csOpts(st.lv-1,S.q);S.done=false;sel=new Set();renderDrill();if(st.mode==='name')setTimeout(()=>playSet(csVoice(S.q)),250)}
  const playSet=a=>{if(a.length)playEvents([{at:0,dur:1.4,notes:[...a].sort((x,y)=>x-y),vel:.75}])};
  function press(m){if(!S||!S.q||S.result)return;if(S.done||st.mode==='name'){playEvents([{at:0,dur:.6,notes:[m],vel:.8}]);return}
    if(sel.has(m)){sel.delete(m);kb.unmark(m,'sel')}else{sel.add(m);kb.mark(m,'sel');playEvents([{at:0,dur:.6,notes:[m],vel:.8}])}updInfo()}
  function check(){if(!S||S.done||!sel.size)return;const g=csGrade(S.q,[...sel]);S.done=true;S.n++;if(g.ok)S.c++;else{S.miss[S.q.qk]=(S.miss[S.q.qk]||0)+1;(S.wq=S.wq||[]).push({t:S.q.sym,ev:[{at:0,dur:1.4,notes:[...csVoice(S.q)].sort((x,y)=>x-y),vel:.75}]})}logAct('theory');
    kb.clear();const ans=csVoice(S.q);const low=Math.min(...sel);sel.forEach(m=>kb.mark(m,S.q.pcs.includes(m%12)&&(g.bassOk||m!==low)?'good':'bad'));
    ans.forEach(m=>kb.mark(m,'show'));
    const names=S.q.notes.map(n=>csName(n,true)).join(' ');
    let msg;if(g.ok)msg=`정답! ${S.q.sym} = ${names}`;
    else{const parts=[];if(g.missing.length)parts.push('빠진 음 '+S.q.notes.filter(n=>g.missing.includes(n.pc)).map(n=>csName(n,true)).join('·'));
      if(g.extra.length)parts.push('필요 없는 음 '+g.extra.length+'개');if(!g.bassOk)parts.push('맨 아래 음이 '+csName(S.q.notes.find(n=>n.pc===S.q.bass),true)+'이어야 해요');
      msg=`${S.q.sym} = ${names}. ${parts.join(', ')}.`}
    info.className='feedback '+(g.ok?'good':'bad');info.textContent=msg;
    ctrl.innerHTML='';ctrl.append(el('button',{class:'btn primary',onclick:next},S.n>=CS_LEN?'결과 보기':'다음 문제'),el('button',{class:'btn',onclick:()=>playSet(ans)},'▶ 정답 소리'));
    playSet(ans);if(g.ok&&S.n<CS_LEN)timer=setTimeout(()=>{if(S&&S.done&&!S.result)next()},1600);
    drill.querySelector('.score').replaceWith(scoreEl())}
  function pickName(o,btn,grid){if(!S||S.done)return;const ok=o===S.q;S.done=true;S.n++;if(ok)S.c++;else{S.miss[S.q.qk]=(S.miss[S.q.qk]||0)+1;(S.wq=S.wq||[]).push({t:S.q.sym,ev:[{at:0,dur:1.4,notes:[...csVoice(S.q)].sort((x,y)=>x-y),vel:.75}]})}logAct('theory');
    grid.querySelectorAll('button').forEach((b,j)=>{b.disabled=true;if(S.q.opts[j]===S.q)b.classList.add('good');else if(b===btn)b.classList.add('bad')});
    const names=S.q.notes.map(n=>csName(n,true)).join(' ');
    info.className='feedback '+(ok?'good':'bad');info.textContent=ok?`정답! ${S.q.sym} = ${names}`:`정답은 ${S.q.sym} (${names}). 고른 ${o.sym}는 ${o.notes.map(n=>csName(n,true)).join(' ')}${o.bass!=null?', 맨 아래 '+csName(o.notes[o.bj],true):''}이에요.`;
    ctrl.innerHTML='';ctrl.append(...[el('button',{class:'btn primary',onclick:next},S.n>=CS_LEN?'결과 보기':'다음 문제'),el('button',{class:'btn',onclick:()=>playSet(csVoice(S.q))},'▶ 다시 듣기'),!ok?el('button',{class:'btn',onclick:()=>playSet(csVoice(o))},'▶ 고른 코드 소리'):null].filter(Boolean));
    if(ok&&S.n<CS_LEN)timer=setTimeout(()=>{if(S&&S.done&&!S.result)next()},1500);
    drill.querySelector('.score').replaceWith(scoreEl())}
  function next(){clearTimeout(timer);if(!S)return;if(S.n>=CS_LEN){const p=S.c/S.n,stars=p>=1?3:p>=.9?2:p>=.8?1:0;if(stars>(SK()[st.lv]||0)){SK()[st.lv]=stars;save()}S.result={p,stars};renderLevels();renderDrill();return}nextQ()}
  const scoreEl=()=>el('div',{class:'score'},el('span',{},'정답 ',el('b',{},`${S.c}/${S.n}`)),el('span',{},'정답률 ',el('b',{},(S.n?Math.round(S.c/S.n*100):0)+'%')));
  function updInfo(){if(S.done)return;const n=S.q.notes.length;info.className='note';
    info.textContent=sel.size?`${sel.size}개 골랐어요 (이 코드는 ${n}음). 다 골랐으면 확인을 눌러요.`:`이 코드는 음 ${n}개예요. 건반을 눌러 고르고, 다시 누르면 빠져요.`;
    const b=$('cs-check');if(b)b.disabled=!sel.size}
  const QN={maj:'장3화음',m:'단3화음',dim:'감3화음',aug:'증3화음',maj7:'메이저7',dom7:'도미넌트7',m7:'마이너7',m7b5:'하프디미니시',dim7:'디미니시7',mM7:'마이너 메이저7',six:'6화음',m6:'마이너6',sus4:'sus4',sus2:'sus2',sus47:'7sus4',add9:'add9',dom9:'9',maj9:'maj9'};
  function renderDrill(){drill.innerHTML='';const lv=L(),n=st.lv;
    drill.append(el('div',{class:'row',style:'justify-content:space-between;align-items:baseline'},el('h2',{class:'h3'},`Lv.${n} ${lv.t}`),S&&!S.result?el('span',{class:'note'},`${Math.min(S.n+(S.done?0:1),CS_LEN)} / ${CS_LEN}`):null));
    if(!S){drill.append(el('p',{class:'note'},st.mode==='name'?`${lv.d}. 건반에 표시된 화음을 보고(소리도 함께 나와요) 맞는 코드 이름을 4개 중에서 골라요. 슬래시 코드 레벨에서는 맨 아래 음도 봐야 해요.`:`${lv.d}. 코드 이름을 보고 구성음을 건반에서 모두 고른 뒤 확인을 눌러요. 고를 때마다 소리가 나고, 채점 뒤에는 정답 화음을 들려줘요.`),
      el('div',{class:'row'},el('button',{class:'btn primary big',onclick:newSession},'▶ 시작')));return}
    if(S.result){const{p,stars}=S.result;const weak=Object.entries(S.miss).sort((a,b)=>b[1]-a[1]).slice(0,2).map(([k])=>QN[k]);
      drill.append(resultCard({c:S.c,n:S.n,stars,here:'chordsym',msg:stars?(n<CSLV.length?`통과! Lv.${n+1}이 열렸어요.`:'마지막 레벨까지 통과했어요!'):'80% 이상이면 통과예요. 한 번 더 해 볼까요?',
        miss:S.wq||[],missNote:weak.length?'자주 틀린 코드: '+weak.join(', ')+'. 레슨 표를 한 번 더 보고 다시 해 보세요.':null,
        primary:stars&&n<CSLV.length?['다음 레벨 →',()=>{st.lv++;save();renderLevels();newSession()}]:null,again:['다시 하기',newSession],
        share:shareBtn(`코드 이름 ${st.mode==='name'?'맞히기':'읽기'} Lv.${n} ${lv.t}: ${S.c}/${S.n} ${'★'.repeat(stars)}${'☆'.repeat(3-stars)} 너는 몇 개?`,S.n===CS_LEN?`https://music.yoonjoosung.com/chord-reading/r/${S.c}/`:null,'코드 이름 읽기 · 윤주성 음악교실')}));return}
    drill.append(el('div',{class:'prog'},el('i',{style:`width:${S.n/CS_LEN*100}%`})));
    if(st.mode==='name'){kb=pianoKeys(press,CS_LO,CS_HI);const v=csVoice(S.q);v.forEach(m=>kb.mark(m,'sel'));
      kb.el.setAttribute('aria-label','화면 건반: '+v.map(kbName).join(', ')+' (낮은 음부터)');
      info=el('p',{class:'note',role:'status'},'이 화음의 코드 이름은? 맨 아래 음부터 '+v.map(kbName).join(' · '));
      const grid=el('div',{class:'answers cs-opts'});S.q.opts.forEach(o=>{const b=el('button',{class:'ans',onclick:()=>pickName(o,b,grid)},el('b',{},o.sym));grid.append(b)});
      ctrl=el('div',{class:'row'},el('button',{class:'btn',onclick:()=>playSet(v)},'▶ 다시 듣기'));
      drill.append(el('div',{class:'pkbd-scroll'},kb.el),info,grid,ctrl,scoreEl());return}
    drill.append(el('p',{class:'cs-sym','aria-label':'코드 이름 '+S.q.sym},S.q.sym));
    kb=pianoKeys(press,CS_LO,CS_HI);
    info=el('p',{class:'note',role:'status'});ctrl=el('div',{class:'row'},
      el('button',{class:'btn primary',id:'cs-check',disabled:true,onclick:check},'확인'),
      el('button',{class:'btn',onclick:()=>playSet(sel)},'▶ 고른 음 듣기'),
      el('button',{class:'btn',onclick:()=>{sel.forEach(m=>kb.unmark(m,'sel'));sel=new Set();updInfo()}},'모두 지우기'));
    drill.append(el('div',{class:'pkbd-scroll'},kb.el),info,ctrl,scoreEl());updInfo()}
  const onKey=e=>{if(!S||S.result||e.target.closest('.pk'))return;if(st.mode==='name'&&!S.done&&/^[1-4]$/.test(e.key)){const b=drill.querySelectorAll('.cs-opts .ans')[+e.key-1];if(b)b.click();return}if(e.key==='Enter'){e.preventDefault();S.done?next():(st.mode==='play'&&check())}};
  document.addEventListener('keydown',onKey);renderLevels();renderDrill();
  return()=>{document.removeEventListener('keydown',onKey);clearTimeout(timer)}});

// ===== theory lessons: score examples you can play + quick quizzes =====
const LESSONS={"learn-staff": {"h1": "1. 오선과 음자리표", "lead": "악보는 다섯 줄 위에 음의 높이를 적은 그림이에요. 줄과 칸, 음자리표 두 가지만 알면 읽기 시작할 수 있어요.", "n": 1}, "learn-notes": {"h1": "2. 음표와 쉼표", "lead": "음표의 모양은 소리의 길이를 알려 줘요. 머리가 비었는지, 기둥과 꼬리가 있는지만 보면 돼요.", "n": 2}, "learn-meter": {"h1": "3. 박자와 박자표", "lead": "박자표는 \"한 마디에 무슨 음표가 몇 개 들어가나\"를 알려 주는 분수 모양 숫자예요.", "n": 3}, "learn-intervals": {"h1": "4. 음정", "lead": "두 음 사이의 거리를 음정이라고 해요. 숫자(도수)와 성질(완전·장·단)을 합쳐 \"장3도\"처럼 불러요.", "n": 4}, "learn-major": {"h1": "5. 장음계", "lead": "도레미파솔라시도가 밝게 들리는 이유는 온음과 반음이 놓인 자리 때문이에요. 이 순서만 알면 어느 음에서든 장음계를 만들 수 있어요.", "n": 5}, "learn-minor": {"h1": "6. 단음계", "lead": "단음계는 장음계와 같은 재료로 만든 어두운 색의 음계예요. 쓰임에 따라 자연·화성·가락단음계 세 가지가 있어요.", "n": 6}, "learn-triads": {"h1": "7. 3화음", "lead": "뿌리음 위에 3도씩 두 번 쌓은 화음이 3화음이에요. 3도의 크기 조합에 따라 네 가지 색이 나와요.", "n": 7}, "learn-sevenths": {"h1": "8. 7화음", "lead": "3화음 위에 3도를 한 번 더 쌓으면 7화음이에요. 실용음악·재즈에서는 3화음보다 7화음을 더 많이 써요.", "n": 8}, "learn-diatonic": {"h1": "9. 다이아토닉 코드", "lead": "한 조의 음계 음만으로 쌓은 화음을 다이아토닉 코드라고 해요. 대부분의 노래는 이 7개 안에서 만들어져요.", "n": 9}, "learn-cadence": {"h1": "10. 종지와 코드 진행", "lead": "문장에 마침표가 있듯이 음악에도 끝맺는 화음 패턴이 있어요. 이것을 종지라고 하고, 자주 쓰는 진행은 몇 가지로 정리돼요.", "n": 10}, "learn-keysig": {"h1": "11. 조표 읽기", "lead": "조표는 곡 전체에 붙는 ♯·♭을 모아 둔 표시예요. 순서와 규칙 두 가지만 외우면 몇 초 만에 무슨 조인지 알 수 있어요.", "n": 11}, "learn-counting": {"h1": "12. 리듬 세기", "lead": "리듬은 박을 쪼개서 소리 내어 세면 정확해져요. 쪼갠 박마다 부르는 말을 정해 두면 처음 보는 리듬도 읽을 수 있어요.", "n": 12}, "learn-progressions": {"h1": "13. 코드 진행 외우기", "lead": "C–G–Am–F처럼 코드 이름으로 외우면 키가 바뀔 때마다 다시 외워야 해요. 숫자로 외우면 한 번 외운 진행을 모든 키에서 쓸 수 있어요.", "n": 13}, "learn-intinv": {"h1": "14. 음정 자리바꿈", "lead": "두 음의 위아래를 바꾸면 다른 음정이 돼요. 규칙 세 가지만 알면 6도·7도 같은 넓은 음정도 3도·2도로 바꿔서 빠르게 셀 수 있어요.", "n": 14}, "learn-transpose": {"h1": "15. 조옮김", "lead": "노래가 너무 높거나 낮을 때, 악기에 맞춰야 할 때 곡 전체를 같은 거리만큼 옮기는 것이 조옮김이에요. 숫자로 생각하면 실수가 줄어요.", "n": 15}, "learn-chordsym": {"h1": "16. 코드 이름 읽기", "lead": "악보 위의 Cm7♭5, G7sus4, F/A 같은 코드 이름은 정해진 순서로 읽으면 어렵지 않아요. 한 글자씩 무엇을 뜻하는지 정리했어요.", "n": 16}};
const LORDER=Object.keys(LESSONS).sort((a,b)=>LESSONS[a].n-LESSONS[b].n);
const LSOON=[];
// after each lesson: two drills that turn what was read into what is heard/played
const LPRAC={'learn-staff':[['staff','오선지 악보 읽기','오선 위 음 이름을 빠르게 읽는 연습'],['sing','시창','짧은 악보를 보고 소리 내어 불러 보기']],
 'learn-notes':[['rhythm','리듬','음표 길이를 듣고 맞는 리듬 고르기'],['rdict','리듬 받아쓰기','들은 리듬을 음표로 직접 적어 보기']],
 'learn-meter':[['rhythm','리듬','박자표에 맞는 리듬을 듣고 고르기'],['clap','박수로 리듬 치기','4/4 리듬을 손뼉으로 따라 치기']],
 'learn-intervals':[['ear-int','음정 청음','두 음 사이 거리를 귀로 맞히기'],['singint','음정 부르기','들은 음정을 직접 불러 보기']],
 'learn-major':[['ear-scl','스케일 청음','장음계와 다른 음계를 듣고 구별하기'],['func','기능 청음','조성 안에서 몇 번째 음인지 맞히기']],
 'learn-minor':[['ear-scl','스케일 청음','자연·화성·가락 단음계를 듣고 구별하기'],['ear-mel','멜로디 청음','짧은 선율을 듣고 따라 치기']],
 'learn-triads':[['ear-chd','화음 청음','메이저·마이너·디미니시·오그먼트 구별하기'],['ear-inv','전위 청음','기본형과 자리바꿈 듣고 맞히기']],
 'learn-sevenths':[['ear-chd','화음 청음','레벨을 올려 7화음까지 구별하기'],['kbd','건반 청음','들은 음을 건반에서 찾아 누르기']],
 'learn-diatonic':[['func','기능 청음','조성 안에서 음의 역할 느끼기'],['ear-prg','코드 진행 청음','I·IV·V·vi 진행을 듣고 맞히기']],
 'learn-cadence':[['ear-prg','코드 진행 청음','끝맺음 진행을 귀로 구별하기'],['exam','모의 청음 시험','배운 걸 시험 형식으로 확인하기']],
 'learn-keysig':[['staff','오선지 악보 읽기','조표가 붙은 악보 읽기'],['func','기능 청음','으뜸음을 기준으로 음 듣기']],
 'learn-counting':[['clap','박수로 리듬 치기','악보를 보고 손뼉으로 쳐서 타이밍 채점'],['rhythm','리듬','들은 리듬을 악보에서 고르기']],
 'learn-intinv':[['ear-int','음정 청음','6도·7도를 뒤집은 음정으로 떠올리며 맞히기'],['singint','음정 부르기','위·아래 음정을 직접 불러 보기']],
 'learn-transpose':[['func','기능 청음','으뜸음 기준 숫자로 음 듣기'],['ear-mel','멜로디 청음','여러 시작음에서 같은 선율 모양 찾기']],
 'learn-chordsym':[['chordsym','코드 이름 읽기 연습','코드 이름을 보고 구성음을 건반에서 누르기'],['ear-chd','화음 청음','메이저7·마이너7·도미넌트7 구별하기']],
 'learn-progressions':[['ear-prg','코드 진행 청음','자주 쓰는 진행을 듣고 맞히기'],['test','청음 실력 테스트','지금 수준을 5분 만에 확인하기']]};
// lessons whose first practice opens with matching items already picked (e.g. 7th-chord lesson -> only 7th chords)
const LPRESET={'learn-triads':{mode:'chd',items:['maj','min','dim','aug'],t:'3화음 4가지'},'learn-sevenths':{mode:'chd',items:['7','maj7','m7','m7b5','dim7'],t:'7화음 5가지'},
  'learn-minor':{mode:'scl',items:['aeo','harm','mel'],t:'단음계 3가지'}};
function lessonNext(k){const P=LPRAC[k];if(!P)return null;const pre=LPRESET[k];
  return el('section',{class:'panel lesson-next','aria-labelledby':'ln-h'},el('h2',{id:'ln-h'},'이 레슨 다음 연습'),
    el('p',{},'읽은 내용을 귀와 손으로 바로 익혀 보세요.'),
    el('div',{class:'ln-grid'},...P.map(([v,t,d],i)=>el('a',{class:'ln-card'+(i?'':' main'),href:'#'+v,onclick:()=>{if(!i&&pre)try{sessionStorage.setItem('mc_preset',JSON.stringify(Object.assign({from:LESSONS[k].h1.replace(/^\d+\.\s*/,'')},pre)))}catch(e){}}},i?null:el('span',{class:'ln-k'},'이 레슨 연습하기'),el('b',{},t+' →'),el('small',{},!i&&pre?pre.t+'만 골라 둔 채로 열려요':d)))),
    el('div',{class:'row ln-share'},el('span',{},'도움이 됐다면 친구에게도 보내 주세요.'),
      shareBtn('무료 음악 이론 레슨: '+LESSONS[k].h1.replace(/^\d+\.\s*/,''),'https://music.yoonjoosung.com'+(window.PATHS&&PATHS[k]||'/learn/'),'악보 예시·확인 문제 · 윤주성 음악교실')))}
const LACC={'':0,'#':1,'##':2,'b':-1,'bb':-2};
function keyMidi(k){const m=/^([a-g])(#{1,2}|b{1,2})?\/(\d)$/.exec(k);if(!m)return null;return NAT[LETTERS.indexOf(m[1])]+LACC[m[2]||'']+12*(+m[3]+1)}
// "c/4:q (c/4 e/4):h r:q f#/5:qd" -> [{keys,d,dot,rest,midi:[..],beats}]
function parseEx(str,clef){return str.trim().split(/\s+(?![^(]*\))/).map(tok=>{const i=tok.lastIndexOf(':');const head=tok.slice(0,i);let d=tok.slice(i+1),dot=0;
  let tup=0;if(d.endsWith('t')){tup=3;d=d.slice(0,-1)}
  if(d.endsWith('d')){dot=1;d=d.slice(0,-1)}
  if(head==='r')return{keys:[clef==='bass'?'d/3':'b/4'],d,dot,tup,rest:true,midi:[]};
  const keys=head.replace(/[()]/g,'').split(/\s+/);return{keys,d,dot,tup,midi:keys.map(keyMidi)}})}
function exEvents(notes,bpm){const sp=60/bpm;let t=0;const ev=[];for(const n of notes){const b=beatsOf(n);if(!n.rest)ev.push({at:t*sp,dur:Math.max(.25,b*sp*.95),notes:n.midi,vel:.78});t+=b}return ev}
function enhanceLesson(root,key){
  root.querySelectorAll('figure.ex').forEach(f=>{if(f.dataset.done)return;f.dataset.done=1;const D=f.dataset,clef=D.clef||'treble',time=(D.time||'4/4').split('/').map(Number);
    const notes=parseEx(D.notes,clef);const box=el('div',{class:'ex-score',role:'img','aria-label':'악보 예시'});const cap=f.querySelector('figcaption');
    const btn=el('button',{class:'btn ex-play','aria-label':'예시 듣기: '+(cap?cap.textContent:'')},'▶ 듣기');
    btn.onclick=()=>playEvents(exEvents(notes,+D.bpm||84));
    f.prepend(box);f.append(btn);
    const draw=()=>{try{drawScore(box,{clef,key:D.key||'C',time,notes,minMeasure:splitMeasures(notes,time).some(m=>m.length>4)?170:100,lineH:clef==='bass'?120:110})}catch(e){box.textContent=''}};
    if(window.Vex||window.VEX_URL)draw();else{const w=setInterval(()=>{if(window.Vex){clearInterval(w);draw()}},150);setTimeout(()=>clearInterval(w),8000)}});
  const qs=[...root.querySelectorAll('.quiz')];
  qs.forEach((q,qi)=>{if(q.dataset.done)return;q.dataset.done=1;const ol=q.querySelector('ol');const items=[...ol.children].map(li=>li.textContent);const a=+q.dataset.a;
    const g=el('div',{class:'answers quiz-opts'});const fb=el('p',{class:'feedback',role:'status'});
    items.forEach((t,i)=>g.append(el('button',{class:'ans',onclick:e=>{if(q.dataset.ans!=null)return;q.dataset.ans=i;const ok=i===a;
      g.querySelectorAll('button').forEach((b,j)=>{b.disabled=true;if(j===a)b.classList.add('good');else if(j===i)b.classList.add('bad')});
      fb.className='feedback '+(ok?'good':'bad');fb.textContent=(ok?'정답! ':'정답은 '+(a+1)+'번이에요. ')+(q.dataset.why||'');logAct('learn');
      const r=LS.get('mc_learn',{});r[key]=r[key]||{};r[key][qi]=ok?1:0;LS.set('mc_learn',r);}},el('span',{class:'deg'},el('small',{},String(i+1)),el('b',{},t)))));
    ol.replaceWith(g);q.append(fb)});
  fixLinks(root);
}
function lessonDone(key){const r=LS.get('mc_learn',{})[key];return r?Object.keys(r).length:0}
view('learn','이론 레슨',main=>{
  main.append(pageHead('음악 이론 레슨','악보 읽기부터 코드 이름 읽기까지 16편을 순서대로. 레슨마다 악보 예시를 ▶로 들어 보고, 끝에서 확인 문제 3개를 풀어요.',['홈','#home']));
  // progress over all lessons (a lesson counts once its 3 check questions are answered); finishing them all shows a share card
  const total=LORDER.length,done=LORDER.filter(k=>lessonDone(k)>=3).length,nx=LORDER.find(k=>lessonDone(k)<3);
  const pb=el('section',{class:'panel lesson-prog','aria-label':'레슨 진행'},
    el('div',{class:'row',style:'justify-content:space-between;align-items:baseline'},el('h2',{class:'h3'},done>=total?'🎉 '+total+'편 완주!':'내 진행'),el('span',{class:'lp-n'},el('b',{},String(done)),' / '+total+'편 완료')),
    el('div',{class:'prog',role:'progressbar','aria-valuemin':'0','aria-valuemax':String(total),'aria-valuenow':String(done),'aria-label':`레슨 ${total}편 중 ${done}편 완료`},el('i',{style:`width:${done/total*100}%`})));
  if(done>=total)pb.append(el('p',{},'악보 읽기부터 코드 이름까지 기초 이론을 모두 끝냈어요. 이제 ',el('a',{href:'#exam'},'모의 청음 시험'),'으로 귀까지 확인해 보세요.'),
    el('div',{class:'row'},shareBtn(`무료 음악 이론 레슨 ${total}편을 완주했어요! 악보 읽기부터 코드 이름까지`,'https://music.yoonjoosung.com'+((window.PATHS&&PATHS.learn)||'/learn/'),'이론 레슨 완주 · 윤주성 음악교실')));
  else pb.append(el('p',{class:'note'},done?'':'레슨 끝의 확인 문제 3개를 모두 풀면 완료로 표시돼요. ',
    nx?el('a',{href:'#'+nx},(done?'이어서: ':'시작: ')+LESSONS[nx].h1+' →'):null));
  main.append(pb);
  const list=el('div',{class:'lesson-list'});
  LORDER.forEach(k=>{const L=LESSONS[k],d=lessonDone(k);list.append(el('a',{class:'lesson',href:'#'+k},el('span',{class:'lesson-n'},String(L.n)),
    el('span',{class:'lesson-t'},el('b',{},L.h1.replace(/^\d+\.\s*/,'')),el('small',{},L.lead)),el('span',{class:'lesson-s'},d>=3?'✓ 완료':d?`${d}/3`:'')))});
  LSOON.forEach((t,i)=>list.append(el('div',{class:'lesson soon'},el('span',{class:'lesson-n'},String(LORDER.length+i+1)),el('span',{class:'lesson-t'},el('b',{},t),el('small',{},'준비 중이에요')))));
  main.append(list);fixLinks(main)});
LORDER.forEach(k=>view(k,LESSONS[k].h1.replace(/^\d+\.\s*/,''),main=>{const L=LESSONS[k];
  main.append(pageHead(L.h1,L.lead,['이론 레슨','#learn']));
  let body=null;const g=PUB&&document.querySelector('.guide .prose');
  if(g){body=g;const sec=g.closest('.guide');body.classList.remove('panel');sec.remove()}
  else if(L.html!=null)body=el('div',{class:'prose',html:L.html});
  else{// public build without the body in app.js: take it from the lesson's own page
    body=el('div',{class:'prose'},el('p',{class:'note'},'레슨을 불러오는 중이에요…'));const path=(window.PATHS&&PATHS[k])||'/learn/';
    fetch(path).then(r=>r.ok?r.text():Promise.reject()).then(t=>{const d=new DOMParser().parseFromString(t,'text/html').querySelector('.guide .prose');if(!d||!body.isConnected)throw 0;
      body.innerHTML=d.innerHTML;enhanceLesson(body.closest('.lesson-body'),k);fixLinks(body)}).catch(()=>{if(body.isConnected)body.innerHTML='<p>레슨을 불러오지 못했어요. <a href="'+path+'">레슨 페이지 열기</a></p>'})}
  const wrap=el('article',{class:'panel lesson-body'},body);main.append(wrap);
  const nx=lessonNext(k);if(nx)main.append(nx);
  const i=LORDER.indexOf(k),prev=LORDER[i-1],next=LORDER[i+1];
  main.append(el('nav',{class:'lesson-nav row','aria-label':'레슨 이동'},prev?el('a',{class:'btn',href:'#'+prev},'← '+LESSONS[prev].h1):el('a',{class:'btn',href:'#learn'},'← 레슨 목록'),
    next?el('a',{class:'btn primary',href:'#'+next},LESSONS[next].h1+' →'):el('a',{class:'btn primary',href:'#course'},'단계별 코스로 귀 훈련 →')));
  enhanceLesson(wrap,k);fixLinks(main)}));

// ===== rhythm: listen & choose / read & tap =====
const N=(d,dot=0,rest=false)=>({d,dot,rest});
const T=(d,rest=false)=>({d,dot:0,rest,tup:3}); // triplet member
const RCELLS=[ // [minLevel, beats, notes]
 [1,1,[N('q')]],[1,1,[N('q',0,true)]],[1,2,[N('h')]],[1,4,[N('w')]],
 [2,1,[N('8'),N('8')]],
 [3,2,[N('q',1),N('8')]],[3,1,[N('8',0,true),N('8')]],[3,1,[N('8'),N('8',0,true)]],
 [4,1,[N('16'),N('16'),N('16'),N('16')]],[4,1,[N('8'),N('16'),N('16')]],[4,1,[N('16'),N('16'),N('8')]],
 [5,2,[N('8'),N('q'),N('8')]],[5,1,[N('8',1),N('16')]],[5,1,[N('16'),N('8'),N('16')]],
 // 6 triplets
 [6,1,[T('8'),T('8'),T('8')]],[6,1,[T('8'),T('8'),T('8')]],[6,2,[T('q'),T('q'),T('q')]],
 // 7 sixteenth rests, snap
 [7,1,[N('16',0,true),N('16'),N('16'),N('16')]],[7,1,[N('16'),N('16'),N('16',0,true),N('16')]],[7,1,[N('16',0,true),N('16'),N('8')]],[7,1,[N('8'),N('16',0,true),N('16')]],[7,1,[N('16'),N('8',1)]],
 // 8 syncopation across the beat
 [8,4,[N('8'),N('q'),N('q'),N('q'),N('8')]],[8,2,[N('8'),N('q',1)]],[8,2,[N('8',0,true),N('q'),N('8')]],[8,2,[N('16'),N('8'),N('16'),N('8'),N('8')]],
 // 9 triplet rests, shuffle
 [9,1,[T('8',true),T('8'),T('8')]],[9,1,[T('8'),T('8',true),T('8')]],[9,1,[T('q'),T('8')]],[9,1,[T('q'),T('8')]],[9,2,[T('q',true),T('q'),T('q')]]];
const RLEVELS=['','1단계 · 온·2분·4분음표, 4분쉼표','2단계 · 8분음표 추가','3단계 · 점4분음표, 8분쉼표','4단계 · 16분음표','5단계 · 당김음, 점8분음표','6단계 · 셋잇단음표 (8분·4분 셋잇단)','7단계 · 16분쉼표, 16분+점8분','8단계 · 박을 넘는 당김음','9단계 · 셋잇단 쉼표, 셔플 리듬','10단계 · 1~9단계 종합'];
const RMAX=10;
function genRhythm(level,rng=Math.random){const cells=RCELLS.filter(c=>c[0]<=Math.min(level,9));let beat=0;const out=[];
  while(beat<4){const ok=cells.filter(c=>c[1]<=4-beat&&(c[1]<2||beat%2===0)&&(c[1]<4||beat===0)&&!(c[2].length===1&&c[1]===4&&level>1&&rng()<.85));
    // favor the level's new cells so each level feels different
    const fresh=ok.filter(c=>level>=10?c[0]>=6:c[0]===level);const pool=fresh.length&&rng()<(level>=6?.55:.45)?fresh:ok;const c=pool[Math.floor(rng()*pool.length)];
    out.push(...c[2].map(n=>({...n})));beat+=c[1];}
  if(out.every(n=>n.rest))return genRhythm(level,rng);return out}
function onsets(r){let t=0;const o=[];for(const n of r){if(!n.rest)o.push(+t.toFixed(3));t+=beatsOf(n)}return o}
const rKey=r=>onsets(r).join(',');
function rhythmEvents(r,bpm,countIn=4){const spb=60/bpm;const ev=[],clicks=[];for(let i=0;i<countIn;i++)clicks.push({at:i*spb,accent:i===0});
  let t=0;for(const n of r){const len=beatsOf(n)*spb;if(!n.rest)ev.push({at:(countIn+t)*spb,dur:Math.max(.12,len*.9),notes:[67],vel:.75});t+=beatsOf(n)}
  for(let i=0;i<4;i++)clicks.push({at:(countIn+i)*spb,accent:i===0,vol:.45});return{ev,clicks,start:countIn*spb}}
const rNotes=r=>r.map(n=>({keys:['b/4'],d:n.d,dot:n.dot,rest:n.rest,tup:n.tup}));

view('rhythm','리듬',main=>{
  const st=Object.assign({level:1,bpm:80,mode:'listen'},LS.get('mc_rhythm',{}));const save=()=>LS.set('mc_rhythm',st);
  let Q=null,score={n:0,c:0},taps=[],t0=0,timer=0,raf=0;
  main.append(pageHead('리듬','소리로 듣고 맞는 악보를 고르거나, 악보를 보고 박자에 맞춰 두드려 보세요.',['연습문제','#practice']));
  const ctl=el('div',{class:'panel'});const stage=el('div',{class:'panel'});main.append(ctl,stage);
  function controls(){ctl.innerHTML='';
    ctl.append(el('div',{class:'ctl-row'},el('span',{class:'lbl'},'연습 방식'),seg([['listen','듣고 고르기'],['tap','보고 치기']],st.mode,v=>{st.mode=v;save();controls();next()})));
    ctl.append(el('div',{class:'ctl-row'},el('span',{class:'lbl'},'난이도'),seg(Array.from({length:RMAX},(_,i)=>[i+1,(i+1)+'단계']),st.level,v=>{st.level=v;save();controls();next()})));
    ctl.append(el('p',{class:'note'},RLEVELS[st.level]));
    ctl.append(el('div',{class:'ctl-row'},el('span',{class:'lbl'},'빠르기'),seg([[60,'♩=60'],[80,'♩=80'],[100,'♩=100'],[120,'♩=120']],st.bpm,v=>{st.bpm=v;save();controls()})));}
  function next(){clearTimeout(timer);cancelAnimationFrame(raf);stopAll();taps=[];
    const ans=genRhythm(st.level);const opts=[ans];let guard=0;
    while(opts.length<4&&guard++<200){const r=genRhythm(st.level);if(!opts.some(o=>rKey(o)===rKey(r)))opts.push(r)}
    opts.sort(()=>Math.random()-.5);Q={ans,opts,done:false};render();}
  function play(){if(!Q)return;const {ev,clicks}=rhythmEvents(Q.ans,st.bpm);return playEvents(ev,clicks)}
  // replay with missed notes high and loud, the rest soft (same as the clap page)
  function playMissed(){if(!Q||!Q.res)return;const r=rhythmEvents(Q.ans,st.bpm);let k=0;
    r.ev.forEach(e=>{const res=Q.res[k++];const miss=res&&!res.ok;e.notes=[miss?79:67];e.vel=miss?1:.3});return playEvents(r.ev,r.clicks)}
  const EXACT=.04;
  function tapNotes(res){return el('ol',{class:'cl-notes','aria-label':'음표별 결과'},...res.map((r,i)=>{const ms=r.ok?Math.round(r.dev*1000):0;
    const [cls,txt]=!r.ok?['no','놓침']:Math.abs(r.dev)<=EXACT?['ok','딱 맞음']:r.dev<0?['early',`${-ms}ms 빠름`]:['late',`${ms}ms 느림`];
    return el('li',{class:cls},el('b',{},String(i+1)),txt)}))}
  function tapTip(res){const hit=res.filter(r=>r.ok),e=hit.filter(r=>r.dev<-EXACT).length,l=hit.filter(r=>r.dev>EXACT).length;
    if(e>=2&&e>=l*2)return'박보다 조금 먼저 치는 편이에요. 박 사이를 끝까지 기다렸다가 쳐 보세요.';
    if(l>=2&&l>=e*2)return'박보다 조금 늦게 치는 편이에요. 박을 속으로 세며 미리 준비해 보세요.';
    if(res.some(r=>!r.ok)&&st.bpm>60)return'어려우면 빠르기를 한 단계 낮춰서 익힌 뒤 다시 올려 보세요.';return''}
  function render(){stage.innerHTML='';
    const top=el('div',{class:'stage'},el('button',{class:'play','aria-label':'재생',html:'<svg viewBox="0 0 24 24"><path d="M7 4.5v15l13-7.5z"/></svg>',onclick:()=>st.mode==='tap'?startTap():play()}),
      el('div',{class:'prompt'},el('div',{class:'q'},st.mode==='listen'?'들린 리듬은 어느 것일까요?':'악보를 보고 박자에 맞춰 두드리세요'),
        el('div',{class:'sub'},st.mode==='listen'?'▶를 누르면 4번 똑딱(준비) 뒤에 리듬이 나와요':'▶ 누르고 4번 똑딱 뒤 시작 · 큰 버튼 또는 스페이스바')));
    stage.append(top);
    if(st.mode==='listen'){const grid=el('div',{class:'rgrid'});
      Q.opts.forEach((o,i)=>{const card=el('button',{class:'rcard'+(Q.done?(o===Q.ans?' good':Q.pick===o?' bad':''):''),'aria-label':'보기 '+(i+1),disabled:Q.done,onclick:()=>{Q.done=true;Q.pick=o;score.n++;logAct('rhythm');rhyLog('listen',o===Q.ans);if(o===Q.ans)score.c++;render()}});
        const paper=el('div',{class:'paper'});card.append(el('span',{class:'rnum'},String(i+1)),paper);grid.append(card);
        requestAnimationFrame(()=>drawScore(paper,{clef:'percussion',notes:rNotes(o),showTime:true,lineH:100,minMeasure:150}))});
      stage.append(grid);
      if(Q.done)stage.append(el('div',{class:'feedback '+(Q.pick===Q.ans?'good':'bad')},Q.pick===Q.ans?'정답!':'아쉬워요. 초록색 테두리가 정답이에요.'));}
    else{const paper=el('div',{class:'paper big'});stage.append(paper);
      const hl={};if(Q.res)Q.res.forEach((r,i)=>{hl[r.idx]=r.ok?'#1F8A55':'#C2413A'});
      requestAnimationFrame(()=>drawScore(paper,{clef:'percussion',notes:rNotes(Q.ans),highlight:hl,lineH:110}));
      if(!Q.res)stage.append(el('p',{class:'cl-phase',role:'status'},Q.startAt!=null?'':'▶를 누르면 시작해요'),el('div',{class:'cl-beat','aria-hidden':'true'},el('i',{},'1'),el('i',{},'2'),el('i',{},'3'),el('i',{},'4')));
      stage.append(el('button',{class:'tap-pad',id:'tap',onpointerdown:e=>{e.preventDefault();tap()}},'두드리기'));
      if(Q.res){const good=Q.res.filter(r=>r.ok).length;stage.append(el('div',{class:'feedback '+(good===Q.res.length&&!Q.extra?'good':'bad')},
        `${Q.res.length}개 중 ${good}개 정확`+(Q.extra?` · 남는 두드림 ${Q.extra}번`:'')+(Q.avg!=null?` · 평균 ${Q.avg>0?'늦게':'빨리'} ${Math.abs(Q.avg)}ms`:'')));
        stage.append(tapNotes(Q.res));const tip=tapTip(Q.res);if(tip)stage.append(el('p',{class:'note cl-tip'},tip))}}
    stage.append(el('div',{class:'row'},el('button',{class:'btn primary',onclick:next},'다음 문제'),st.mode==='tap'?el('button',{class:'btn',onclick:play},'정답 리듬 듣기'):el('button',{class:'btn',onclick:play},'다시 듣기'),
      st.mode==='tap'&&Q.res&&Q.res.some(r=>!r.ok)?el('button',{class:'btn',onclick:playMissed,title:'높고 크게 나는 소리가 놓친 박이에요'},'놓친 박 들어 보기'):null));
    stage.append(el('div',{class:'score'},el('span',{},'푼 문제 ',el('b',{},String(score.n))),el('span',{},'정답률 ',el('b',{},(score.n?Math.round(score.c/score.n*100):0)+'%'))));}
  async function startTap(){taps=[];Q.res=null;audio();const spb=60/st.bpm;const clicks=[];for(let i=0;i<8;i++)clicks.push({at:i*spb,accent:i%4===0,vol:i<4?1:.5});
    t0=await playEvents([],clicks);const startAt=t0+4*spb;Q.startAt=startAt;
    clearTimeout(timer);timer=setTimeout(grade,(4*spb+4*spb+.6)*1000+ (t0-ctx.currentTime)*1000);render();
    // same cues as the clap page: count-in number, then which beat of the bar we are on
    const tick=()=>{if(!Q||Q.startAt==null)return;const now=ctx.currentTime,beat=(now-startAt)/spb;
      const ph=stage.querySelector('.cl-phase');if(ph){const txt=beat<0?`준비… ${Math.min(4,Math.max(1,Math.floor(beat+4)+1))}`:beat<4?'지금 치세요!':'채점 중…';if(ph.textContent!==txt)ph.textContent=txt;ph.dataset.phase=beat<0?'count':'clap'}
      stage.querySelectorAll('.cl-beat i').forEach((d,i)=>d.classList.toggle('on',beat>=i&&beat<i+1));raf=requestAnimationFrame(tick)};
    cancelAnimationFrame(raf);raf=requestAnimationFrame(tick);}
  function tap(){if(!Q||Q.startAt==null||!ctx)return;taps.push(ctx.currentTime);wood(ctx.currentTime+.005,.8);const p=$('tap');if(p){p.classList.remove('hit');void p.offsetWidth;p.classList.add('hit')}}
  function grade(){const spb=60/st.bpm;const exp=[];let t=0,i=0;for(const n of Q.ans){if(!n.rest)exp.push({at:Q.startAt+t*spb,idx:i});t+=beatsOf(n);i++}
    const tol=Math.max(.09,spb*.18);const used=new Set();const res=[];let sum=0,cnt=0;
    for(const e of exp){let best=-1,bd=1e9;taps.forEach((x,j)=>{if(used.has(j))return;const d=Math.abs(x-e.at);if(d<bd){bd=d;best=j}});
      const ok=best>=0&&bd<=tol;if(ok){used.add(best);sum+=taps[best]-e.at;cnt++}res.push({idx:e.idx,ok,dev:ok?taps[best]-e.at:null})}
    Q.res=res;Q.extra=taps.length-used.size;Q.avg=cnt?Math.round(sum/cnt*1000):null;score.n++;logAct('rhythm');rhyLog('tap',res.every(r=>r.ok)&&!Q.extra,Q.avg!=null?Math.abs(Q.avg):null);if(res.every(r=>r.ok)&&!Q.extra)score.c++;Q.startAt=null;cancelAnimationFrame(raf);render();}
  const onKey=e=>{if(e.code==='Space'){e.preventDefault();if(st.mode==='tap'&&Q&&Q.startAt!=null)tap();else if(st.mode==='tap')startTap();else play()}
    const n=parseInt(e.key,10);if(st.mode==='listen'&&n>=1&&n<=4){const b=document.querySelectorAll('.rcard')[n-1];if(b&&!b.disabled)b.click()}};
  document.addEventListener('keydown',onKey);
  controls();next();
  return()=>{document.removeEventListener('keydown',onKey);clearTimeout(timer);cancelAnimationFrame(raf)};
});

// ===== clap rhythm (22): hear or read a one-bar rhythm, clap it back; the mic finds each clap =====
const CL_LEN=8;
const CLV=[{g:1,t:'4분·2분음표',d:'온·2분·4분음표와 4분쉼표',bpm:80},{g:2,t:'8분음표',d:'4분음표를 둘로 쪼개기',bpm:80},{g:3,t:'점4분음표·8분쉼표',d:'길게-짧게, 엇박 시작',bpm:80},
  {g:4,t:'16분음표',d:'한 박을 넷으로',bpm:66},{g:5,t:'당김음',d:'박 사이에서 치기',bpm:72},{g:6,t:'셋잇단음표',d:'한 박을 셋으로',bpm:66}];
const CL_SENS={low:.16,mid:.08,high:.035};
// streaming onset detector: feed time-domain buffers with the audio time of their last sample, get clap times back
function clapDetector(sr,base=.08){const kF=Math.exp(-1/(.006*sr)),kS=Math.exp(-1/(.05*sr)),kN=Math.exp(-1/(.8*sr)),refr=.07;
  let fast=0,slow=0,noise=.003,armed=true,last=-1,tLast=null,t0=null;
  return{reset(){fast=slow=0;armed=true;last=-1;tLast=null;t0=null},
    feed(buf,tEnd){const N=buf.length;if(t0==null)t0=tEnd;let n=tLast==null?N:Math.min(N,Math.round((tEnd-tLast)*sr));tLast=tEnd;if(n<=0)return[];
      const out=[];
      for(let i=N-n;i<N;i++){const a=Math.abs(buf[i]),t=tEnd-(N-1-i)/sr;
        fast=a>fast?a:fast*kF;slow=slow*kS+a*(1-kS);const thr=Math.max(base,noise*7);
        if(armed&&t-t0>.15&&fast>thr&&fast>slow*4&&t-last>refr){out.push(t);last=t;armed=false}
        else if(!armed&&t-last>refr&&fast<Math.max(thr*.6,slow*2.5))armed=true;
        if(t-last>.25)noise=noise*kN+a*(1-kN)}
      return out}}}
// greedy nearest match; a constant device delay (median deviation) is removed before the final match
function clapGrade(exp,claps,spb){const tol=Math.max(.1,spb*.2);
  const match=(shift,tl)=>{const used=new Set();return exp.map(e=>{let b=-1,bd=1e9;claps.forEach((c,j)=>{if(used.has(j))return;const d=Math.abs(c-shift-e);if(d<bd){bd=d;b=j}});
    if(b>=0&&bd<=tl){used.add(b);return{ok:true,dev:claps[b]-shift-e,j:b}}return{ok:false,dev:null,j:-1}})};
  const pre=match(0,tol*1.6).filter(r=>r.ok).map(r=>r.dev).sort((a,b)=>a-b);
  let shift=0;if(pre.length&&pre.length>=exp.length/2){shift=pre[Math.floor(pre.length/2)];shift=Math.max(-.12,Math.min(.12,shift))}
  const res=match(shift,tol),hit=res.filter(r=>r.ok),extra=claps.length-hit.length;
  const spread=hit.length?Math.round(hit.reduce((s,r)=>s+Math.abs(r.dev),0)/hit.length*1000):null;
  return{res,extra,shift:Math.round(shift*1000),spread,ok:res.every(r=>r.ok)&&extra===0,tol}}
async function startClap(onClap,base){audio();if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia)throw new Error('nomic');
  const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false}});
  const src=ctx.createMediaStreamSource(stream),an=ctx.createAnalyser();an.fftSize=2048;src.connect(an);
  const det=clapDetector(ctx.sampleRate,base),buf=new Float32Array(an.fftSize);let raf=0,alive=true;
  const loop=()=>{if(!alive)return;an.getFloatTimeDomainData(buf);det.feed(buf,ctx.currentTime).forEach(onClap);raf=requestAnimationFrame(loop)};loop();
  mic={stop(){alive=false;cancelAnimationFrame(raf);stream.getTracks().forEach(t=>t.stop());src.disconnect();mic=null}};return mic}

view('clap','박수로 리듬 치기',main=>{
  const st=Object.assign({lv:1,stars:{},all:false,mode:'listen',input:'mic',sens:'mid',tempo:1},LS.get('mc_clap',{}));const save=()=>LS.set('mc_clap',st);
  main.append(pageHead('박수로 리듬 치기','한 마디 리듬을 듣거나 악보로 보고, 박수로 그대로 쳐 보세요. 마이크가 박수 하나하나의 타이밍을 재서 맞았는지 알려 줘요.',['연습문제','#practice']));
  const drill=el('section',{class:'panel'}),lvBox=el('section',{class:'panel'});main.append(drill,lvBox);
  let S=null,micOn=false,claps=[],win=null,timer=0,raf=0;
  const unlocked=n=>st.all||n===1||(st.stars[n-1]||0)>0;
  const L=()=>CLV[st.lv-1],BPM=()=>Math.round(L().bpm*(st.tempo||1)),spb=()=>60/BPM();
  // practice tempo: slower to learn a level, faster to push it. Stars only count at the level's own tempo or faster
  function renderLevels(){lvBox.innerHTML='';
    lvBox.append(el('div',{class:'row',style:'justify-content:space-between;align-items:baseline'},el('h2',{class:'h3'},'레벨'),el('span',{class:'note'},`레벨당 ${CL_LEN}문제 · 80% 이상이면 다음 레벨`)));
    const g=el('div',{class:'lv-grid'});
    CLV.forEach((lv,i)=>{const n=i+1,s=st.stars[n]||0,open=unlocked(n);
      g.append(el('button',{class:'lv'+(st.lv===n?' on':''),disabled:!open,'aria-pressed':String(st.lv===n),onclick:()=>{st.lv=n;save();halt();S=null;renderLevels();render()}},
        el('span',{class:'lv-n'},open?'Lv.'+n:'🔒 '+n),el('b',{},lv.t),el('span',{class:'lv-d'},`${lv.d} · ♩=${lv.bpm}`),el('span',{class:'lv-s','aria-label':`별 ${s}개`},'★'.repeat(s)+'☆'.repeat(3-s))))});
    lvBox.append(g,el('div',{class:'row'},tog('모든 레벨 열기',st.all,()=>{st.all=!st.all;save();renderLevels()})))}
  function halt(){clearTimeout(timer);cancelAnimationFrame(raf);win=null;stopAll()}
  function micOff(){micOn=false;try{stopMic()}catch(e){}}
  async function micStart(){if(st.input!=='mic'||micOn)return true;
    try{await startClap(t=>{if(win&&t>=win.from&&t<=win.to){claps.push(t);pulse()}},CL_SENS[st.sens]);micOn=true;return true}
    catch(e){micOn=false;st.input='tap';save();render();const m=drill.querySelector('.cl-msg');if(m)m.textContent=MIC_MSG+' 지금은 화면 두드리기로 바꿔 둘게요.';return false}}
  function newSession(){S={n:0,c:0,q:null,log:[]};nextQ()}
  function nextQ(){halt();S.q={r:genRhythm(L().g),done:false,res:null};render()}
  // listen: 4 count-in, rhythm bar (soft clicks), 4 count-in, clap bar.  read: 4 count-in, clap bar
  async function go(){if(!S||!S.q||S.q.done||win)return;await micStart();const b=spb(),q=S.q,listen=st.mode==='listen';
    const clicks=[],pre=listen?8:0;for(let i=0;i<4;i++)clicks.push({at:i*b,accent:i===0});
    const ev=[];if(listen){const r=rhythmEvents(q.r,BPM());r.ev.forEach(e=>ev.push(e));for(let i=0;i<4;i++)clicks.push({at:(4+i)*b,accent:i===0,vol:.35});for(let i=0;i<4;i++)clicks.push({at:(8+i)*b,accent:i===0})}
    claps=[];const t0=await playEvents(ev,clicks);const start=t0+(pre+4)*b,tol=Math.max(.1,b*.2);
    win={start,from:start-tol-.03,to:start+4*b+tol,b};window.__clapWin={start,b,on:onsets(q.r)};q.phase=listen?'listen':'count';render();
    const tick=()=>{if(!win)return;const now=ctx.currentTime;q.phase=listen&&now<start-4*b?'listen':now<start?'count':'clap';
      const ph=drill.querySelector('.cl-phase');if(ph){const txt=q.phase==='listen'?'잘 들어 보세요':q.phase==='count'?`준비… ${Math.min(4,Math.floor((now-(start-4*b))/b)+1)}`:'지금 치세요!';if(ph.textContent!==txt)ph.textContent=txt;ph.dataset.phase=q.phase}
      const beat=(now-start)/b;drill.querySelectorAll('.cl-beat i').forEach((d,i)=>d.classList.toggle('on',q.phase==='clap'&&beat>=i&&beat<i+1));
      const bar=drill.querySelector('.cl-bar i');if(bar)bar.style.width=q.phase==='clap'?Math.min(100,beat/4*100)+'%':'0%';
      if(now>win.to+.05){finish();return}raf=requestAnimationFrame(tick)};raf=requestAnimationFrame(tick)}
  function hit(){if(!win||!ctx)return;const t=ctx.currentTime;if(t<win.from||t>win.to)return;claps.push(t);wood(t+.005,.6);pulse()}
  function pulse(){const p=drill.querySelector('.cl-pad');if(p){p.classList.remove('hit');void p.offsetWidth;p.classList.add('hit')}}
  function finish(){if(!S||!S.q||S.q.done||!win)return;const q=S.q,w=win;win=null;cancelAnimationFrame(raf);
    const exp=onsets(q.r).map(x=>w.start+x*w.b);const g=clapGrade(exp,claps,w.b);
    // map results back to note indexes for the score highlight
    let k=0;q.hl={};q.r.forEach((n,i)=>{if(!n.rest){const r=g.res[k];q.hl[i]=!r.ok?'#C2413A':Math.abs(r.dev)>CL_EXACT?'#9A6510':'#1F8A55';k++}});
    q.marks={exp:exp.map((e,i)=>({x:(e-w.start)/(4*w.b),ok:g.res[i].ok})),claps:claps.map(c=>({x:(c-g.shift/1000-w.start)/(4*w.b)}))};
    q.done=true;q.g=g;S.n++;if(g.ok)S.c++;S.log.push(g.ok);if(!g.ok){const r=rhythmEvents(q.r,BPM());(S.wq=S.wq||[]).push({t:S.n+'번 리듬',ev:r.ev,clicks:r.clicks})}logAct('rhythm');rhyLog('clap',g.ok,g.spread);render();
    if(g.ok&&S.n<CL_LEN)timer=setTimeout(()=>{if(S&&S.q===q)next()},1800)}
  function next(){clearTimeout(timer);if(!S)return;if(S.n>=CL_LEN){const p=S.c/S.n,stars=p>=1?3:p>=.9?2:p>=.8?1:0;const slow=(st.tempo||1)<1;if(!slow&&stars>(st.stars[st.lv]||0)){st.stars[st.lv]=stars;save()}S.result={p,stars,slow};halt();micOff();renderLevels();render();return}nextQ()}
  function playAns(){if(S&&S.q){const r=rhythmEvents(S.q.r,BPM());playEvents(r.ev,r.clicks)}}
  // replay with the missed notes high and loud, the rest soft, so the ear finds exactly where it went wrong
  function playMissed(){if(!S||!S.q||!S.q.g)return;const g=S.q.g,r=rhythmEvents(S.q.r,BPM());
    r.ev.forEach((e,i)=>{const miss=g.res[i]&&!g.res[i].ok;e.notes=[miss?79:67];e.vel=miss?1:.3});playEvents(r.ev,r.clicks)}
  // per note: on time / early / late (after device delay is removed) / missed
  const CL_EXACT=.04;
  function noteList(g){return el('ol',{class:'cl-notes','aria-label':'음표별 결과'},...g.res.map((r,i)=>{const ms=r.ok?Math.round(r.dev*1000):0;
    const [cls,txt]=!r.ok?['no','놓침']:Math.abs(r.dev)<=CL_EXACT?['ok','딱 맞음']:r.dev<0?['early',`${-ms}ms 빠름`]:['late',`${ms}ms 느림`];
    return el('li',{class:cls},el('b',{},String(i+1)),txt)}))}
  function tendency(g){const hit=g.res.filter(r=>r.ok),e=hit.filter(r=>r.dev<-CL_EXACT).length,l=hit.filter(r=>r.dev>CL_EXACT).length;
    if(e>=2&&e>=l*2)return'박보다 조금 먼저 치는 편이에요. 박 사이를 끝까지 기다렸다가 쳐 보세요.';
    if(l>=2&&l>=e*2)return'박보다 조금 늦게 치는 편이에요. 박을 속으로 세며 미리 준비해 보세요.';return''}
  function timeline(q){const w=el('div',{class:'cl-tl',role:'img','aria-label':`가로줄 위 세로 눈금이 쳐야 할 때, 점이 실제로 친 때예요. ${q.g.res.filter(r=>r.ok).length}개 맞음`});
    for(let i=0;i<=4;i++)w.append(el('span',{class:'cl-tl-b',style:`left:${i*25}%`}));
    q.marks.exp.forEach(m=>w.append(el('span',{class:'cl-tl-e'+(m.ok?' ok':' no'),style:`left:${m.x*100}%`})));
    q.marks.claps.forEach(m=>{if(m.x>-.08&&m.x<1.08)w.append(el('span',{class:'cl-tl-c',style:`left:${Math.max(0,Math.min(100,m.x*100))}%`}))});return w}
  function render(){drill.innerHTML='';const lv=L(),n=st.lv;
    drill.append(el('div',{class:'row',style:'justify-content:space-between;align-items:baseline'},el('h2',{class:'h3'},`Lv.${n} ${lv.t}`),S&&!S.result?el('span',{class:'note'},`${Math.min(S.n+(S.q&&S.q.done?0:1),CL_LEN)} / ${CL_LEN}`):null));
    const opts=el('div',{class:'cl-opts'},
      el('div',{class:'ctl-row'},el('span',{class:'lbl'},'방식'),seg([['listen','듣고 따라 치기'],['read','악보 보고 치기']],st.mode,v=>{st.mode=v;save();if(S&&S.q&&!S.q.done){halt();S.q.phase=null}render()})),
      el('div',{class:'ctl-row'},el('span',{class:'lbl'},'입력'),seg([['mic','🎤 박수(마이크)'],['tap','👆 화면 두드리기']],st.input,v=>{st.input=v;save();if(v==='tap')micOff();render()})),
      el('div',{class:'ctl-row'},el('span',{class:'lbl'},'빠르기'),seg([[.75,`느리게 ♩=${Math.round(lv.bpm*.75)}`],[1,`기본 ♩=${lv.bpm}`],[1.2,`빠르게 ♩=${Math.round(lv.bpm*1.2)}`]],st.tempo||1,v=>{st.tempo=v;save();if(S&&!S.result){halt();S=null}render()})),
      st.input==='mic'?el('div',{class:'ctl-row'},el('span',{class:'lbl'},'마이크 감도'),seg([['low','낮게(시끄러운 곳)'],['mid','보통'],['high','높게(조용한 곳)']],st.sens,v=>{st.sens=v;save();micOff();render()})):null);
    if(!S){drill.append(el('p',{class:'note'},`${lv.d}. ▶를 누르면 똑딱 4번(준비) 뒤에 한 마디를 쳐요. '듣고 따라 치기'는 리듬을 먼저 한 번 들려주고 다시 똑딱 4번 뒤에 치면 돼요. 박수 칠 때는 메트로놈 소리가 나지 않으니, 화면의 박 표시를 보며 쳐요.`),opts,
      el('div',{class:'row'},el('button',{class:'btn primary big',onclick:()=>{newSession();go()}},st.input==='mic'?'🎤 시작(마이크 켜기)':'▶ 시작')),el('p',{class:'note cl-msg'}));return}
    if(S.result){const{p,stars,slow}=S.result;
      drill.append(resultCard({c:S.c,n:S.n,stars,here:'clap',msg:slow?(stars?`느리게(♩=${BPM()})로 통과! 기본 빠르기 ♩=${lv.bpm}에서 하면 별과 다음 레벨이 열려요.`:'80% 이상이면 통과예요. 느리게에서 익힌 뒤 기본 빠르기로 올려 보세요.'):stars?(n<CLV.length?`통과! Lv.${n+1}이 열렸어요.`:'마지막 레벨까지 통과했어요!'):'80% 이상이면 통과예요. 한 번 더 해 볼까요?',
        log:el('ul',{class:'si-log','aria-label':'문제별 결과'},...S.log.map((ok,i)=>el('li',{class:ok?'ok':'no'},`${ok?'✓':'✗'} ${i+1}번`))),
        miss:S.wq||[],missNote:(S.wq||[]).length?'틀린 리듬을 들으며 손뼉으로 따라 쳐 본 뒤 다시 해 보세요.':null,
        primary:slow&&stars?[`기본 빠르기 ♩=${lv.bpm}로 →`,()=>{st.tempo=1;save();newSession();go()}]:!slow&&stars&&n<CLV.length?['다음 레벨 →',()=>{st.lv++;save();renderLevels();newSession();go()}]:null,
        again:['다시 하기',()=>{newSession();go()}],share:shareBtn(`박수로 리듬 치기 Lv.${n} ${lv.t} ♩=${BPM()}: ${S.c}/${S.n} ${'★'.repeat(stars)}${'☆'.repeat(3-stars)} 너는 몇 개?`,S.n===CL_LEN?`https://music.yoonjoosung.com/rhythm-clap/r/${S.c}/`:null)}));return}
    const q=S.q,showScore=st.mode==='read'||q.done;
    drill.append(el('div',{class:'prog'},el('i',{style:`width:${S.n/CL_LEN*100}%`})));
    const paper=el('div',{class:'paper big cl-paper'});
    if(showScore)requestAnimationFrame(()=>drawScore(paper,{clef:'percussion',notes:rNotes(q.r),highlight:q.hl||{},showTime:true,lineH:110}));
    else paper.append(el('p',{class:'cl-hidden'},'악보는 치고 나면 보여 드려요'));
    drill.append(paper);
    if(!q.done){drill.append(el('p',{class:'cl-phase',role:'status','data-phase':q.phase||''},q.phase?'':'▶를 누르면 시작해요'),
        el('div',{class:'cl-beat','aria-hidden':'true'},el('i',{},'1'),el('i',{},'2'),el('i',{},'3'),el('i',{},'4')),el('div',{class:'cl-bar'},el('i',{})));
      if(st.input==='tap')drill.append(el('button',{class:'tap-pad cl-pad',onpointerdown:e=>{e.preventDefault();hit()}},'👏 치기 (스페이스바)'));
      else drill.append(el('div',{class:'cl-pad cl-mic','aria-hidden':'true'},'👏'))}
    else{const g=q.g,good=g.res.filter(r=>r.ok).length;
      const miss=g.res.filter(r=>!r.ok).length,tip=q.skip?'':tendency(g);
      drill.append(...[timeline(q),q.skip?null:noteList(g),tip?el('p',{class:'note cl-tip'},tip):null].filter(Boolean),el('div',{class:'feedback cl-fb '+(g.ok?'good':'bad'),role:'status'},
        g.ok?`정답! ${good}개 모두 맞았어요${g.spread!=null?` · 평균 오차 ${g.spread}ms`:''}`:
        `${g.res.length}개 중 ${good}개 맞음`+(g.extra>0?` · 남는 박수 ${g.extra}번`:'')+(q.skip?' · 건너뛰었어요. 리듬 들어 보기로 정답을 확인해 보세요':claps.length===0?(st.input==='mic'?' · 박수 소리가 안 들렸어요. 감도를 높이거나 화면 두드리기로 해 보세요':' · 두드린 게 없었어요'):'')),
        el('p',{class:'note'},`세로 눈금이 쳐야 할 때, 점이 친 때예요. 허용 오차 ±${Math.round(g.tol*1000)}ms${g.shift?`, 기기 지연 ${g.shift}ms 자동 보정`:''}.`))}
    drill.append(el('div',{class:'row'},
      !q.done?el('button',{class:'btn primary',disabled:!!win,onclick:go},'▶ 시작'):el('button',{class:'btn primary',onclick:next},S.n>=CL_LEN?'결과 보기':'다음 문제'),
      el('button',{class:'btn',onclick:playAns,disabled:!!win},'리듬 들어 보기'),
      q.done&&!q.skip&&q.g&&q.g.res.some(r=>!r.ok)&&q.g.res.some(r=>r.ok)?el('button',{class:'btn',onclick:playMissed,title:'높고 크게 나는 소리가 놓친 박이에요'},'놓친 박 들어 보기'):null,
      !q.done&&!win?el('button',{class:'btn',onclick:()=>{q.g=clapGrade(onsets(q.r).map(x=>x),[],spb());claps=[];q.hl={};q.r.forEach((x,i)=>{if(!x.rest)q.hl[i]='#C2413A'});q.marks={exp:onsets(q.r).map(x=>({x:x/4,ok:false})),claps:[]};q.skip=true;q.done=true;S.n++;S.log.push(false);render()}},'건너뛰기'):null),
      el('p',{class:'note cl-msg'}),opts)}
  const onKey=e=>{if(e.code==='Space'&&!e.repeat){if(win&&st.input==='tap'){e.preventDefault();hit()}else if(S&&S.q&&!S.q.done&&!win&&!/^(BUTTON|INPUT|A)$/.test((document.activeElement||{}).tagName||'')){e.preventDefault();go()}}
    else if(e.key==='Enter'&&S&&S.q&&S.q.done&&!S.result&&!/^(BUTTON|A)$/.test((document.activeElement||{}).tagName||'')){next()}};
  document.addEventListener('keydown',onKey);renderLevels();render();
  return()=>{document.removeEventListener('keydown',onKey);halt();micOff()}});

// ===== rhythm dictation (28): hear one bar, write it with note buttons, graded by where each sound starts =====
const RD_LEN=8;
const RD_KEYS='1234567890-';// keyboard keys for palette slots
const RDV=[{g:1,t:'4분·2분·온음표',d:'4분쉼표 포함',bpm:80},{g:2,t:'8분음표',d:'4분음표를 둘로',bpm:80},{g:3,t:'점4분음표·8분쉼표',d:'길게-짧게, 엇박',bpm:76},
  {g:4,t:'16분음표',d:'한 박을 넷으로',bpm:66},{g:5,t:'당김음·점8분음표',d:'박 사이 강세',bpm:66},{g:6,t:'셋잇단음표',d:'한 박을 셋으로',bpm:66}];
// palette: id, label, note, min level
const RDP=[['w','온음표 (4박)',{d:'w',dot:0},1],['h','2분음표 (2박)',{d:'h',dot:0},1],['qd','점4분음표 (1박 반)',{d:'q',dot:1},3],['q','♩ 4분음표 (1박)',{d:'q',dot:0},1],
  ['8d','점8분음표 (¾박)',{d:'8',dot:1},5],['8','♪ 8분음표 (½박)',{d:'8',dot:0},2],['16','16분음표 (¼박)',{d:'16',dot:0},4],
  ['T8','셋잇단 8분음표 (⅓박)',{d:'8',dot:0,tup:3},6],['Tq','셋잇단 4분음표 (⅔박)',{d:'q',dot:0,tup:3},6],
  ['qr','4분쉼표 (1박)',{d:'q',dot:0,rest:true},1],['8r','8분쉼표 (½박)',{d:'8',dot:0,rest:true},3]];
// beats as a mixed fraction (1⅔박), since triplets make decimals unreadable
const RD_FR={1:'1/12',2:'⅙',3:'¼',4:'⅓',5:'5/12',6:'½',7:'7/12',8:'⅔',9:'¾',10:'⅚',11:'11/12'};
function rdFmt(x){const n=Math.round(x*12),w=Math.floor(n/12),r=n%12;return r?(w?w:'')+RD_FR[r]:String(w)}
const rdBeats=seq=>+seq.reduce((s,n)=>s+beatsOf(n),0).toFixed(3);
function rdGrade(ans,mine){const a=onsets(ans),m=onsets(mine);const ok=rdBeats(mine)===4&&a.join(',')===m.join(',');
  // which of the answer's sounds the learner placed right (for the score colours)
  const hit=a.map(x=>m.includes(x));return{ok,hit,extra:m.filter(x=>!a.includes(x)).length}}

view('rdict','리듬 받아쓰기',main=>{
  const st=Object.assign({lv:1,stars:{},all:false},LS.get('mc_rdict',{}));const save=()=>LS.set('mc_rdict',st);
  main.append(pageHead('리듬 받아쓰기','한 마디 리듬을 듣고 음표 버튼으로 직접 적어 보세요. 소리가 시작되는 때가 모두 같으면 정답이에요.',['연습문제','#practice']));
  const drill=el('section',{class:'panel'}),lvBox=el('section',{class:'panel'});main.append(drill,lvBox);
  let S=null,timer=0;
  const unlocked=n=>st.all||n===1||(st.stars[n-1]||0)>0;
  const L=()=>RDV[st.lv-1];
  const pal=()=>RDP.filter(p=>p[3]<=L().g);
  function renderLevels(){lvBox.innerHTML='';
    lvBox.append(el('div',{class:'row',style:'justify-content:space-between;align-items:baseline'},el('h2',{class:'h3'},'레벨'),el('span',{class:'note'},`레벨당 ${RD_LEN}문제 · 80% 이상이면 다음 레벨`)));
    const g=el('div',{class:'lv-grid'});
    RDV.forEach((lv,i)=>{const n=i+1,s=st.stars[n]||0,open=unlocked(n);
      g.append(el('button',{class:'lv'+(st.lv===n?' on':''),disabled:!open,'aria-pressed':String(st.lv===n),onclick:()=>{st.lv=n;save();stopAll();S=null;renderLevels();render()}},
        el('span',{class:'lv-n'},open?'Lv.'+n:'🔒 '+n),el('b',{},lv.t),el('span',{class:'lv-d'},`${lv.d} · ♩=${lv.bpm}`),el('span',{class:'lv-s','aria-label':`별 ${s}개`},'★'.repeat(s)+'☆'.repeat(3-s))))});
    lvBox.append(g,el('div',{class:'row'},tog('모든 레벨 열기',st.all,()=>{st.all=!st.all;save();renderLevels()})))}
  function newSession(){S={n:0,c:0,log:[],missed:[],q:null,len:RD_LEN};nextQ()}
  // retry: the bars missed in the last round, again (no stars, just practice)
  function retrySession(m){S={n:0,c:0,log:[],missed:[],q:null,queue:m.map(r=>r.map(n=>({...n}))),len:m.length,retry:true};nextQ()}
  function nextQ(){clearTimeout(timer);stopAll();const r=S.queue&&S.queue.length?S.queue.shift():genRhythm(L().g);S.q={r,mine:[],done:false,plays:0};render();play()}
  function play(){if(!S||!S.q)return;const r=rhythmEvents(S.q.r,L().bpm);S.q.plays++;playEvents(r.ev,r.clicks)}
  function playMine(){if(!S||!S.q||!S.q.mine.length)return;const r=rhythmEvents(S.q.mine,L().bpm);playEvents(r.ev,r.clicks)}
  function add(p){const q=S&&S.q;if(!q||q.done)return;const n={...p[2]};if(rdBeats(q.mine)+beatsOf(n)>4.0001)return;q.mine.push(n);render()}
  function undo(){const q=S&&S.q;if(!q||q.done||!q.mine.length)return;q.mine.pop();render()}
  function check(){const q=S&&S.q;if(!q||q.done||rdBeats(q.mine)!==4)return;q.g=rdGrade(q.r,q.mine);q.done=true;S.n++;if(q.g.ok)S.c++;else S.missed.push(q.r);S.log.push(q.g.ok);
    logAct('rhythm');rhyLog('dict',q.g.ok,null);render();const fb=drill.querySelector('.rd-fb');if(fb)fb.focus()}
  function giveUp(){const q=S&&S.q;if(!q||q.done)return;q.g={ok:false,hit:onsets(q.r).map(()=>false),extra:0};q.skip=true;q.done=true;S.n++;S.missed.push(q.r);S.log.push(false);render()}
  function next(){clearTimeout(timer);if(!S)return;if(S.n>=S.len){const p=S.c/S.n,stars=S.retry?0:p>=1?3:p>=.9?2:p>=.8?1:0;if(stars>(st.stars[st.lv]||0)){st.stars[st.lv]=stars;save()}S.result={p,stars};stopAll();renderLevels();render();return}nextQ()}
  function paper(notes,hl,label){const p=el('div',{class:'paper big rd-paper',role:'img','aria-label':label});
    requestAnimationFrame(()=>drawScore(p,{clef:'percussion',notes:rNotes(notes),highlight:hl||{},showTime:true,lineH:110}));return p}
  function render(){drill.innerHTML='';const lv=L(),n=st.lv;
    drill.append(el('div',{class:'row',style:'justify-content:space-between;align-items:baseline'},el('h2',{class:'h3'},`Lv.${n} ${lv.t}`),S&&!S.result?el('span',{class:'note'},`${Math.min(S.n+(S.q&&S.q.done?0:1),S.len)} / ${S.len}`):null));
    if(!S){drill.append(el('p',{class:'note'},`${lv.d}. ▶를 누르면 똑딱 4번 뒤에 한 마디 리듬이 나와요. 몇 번이든 다시 들을 수 있어요. 들리는 대로 음표 버튼을 눌러 4박을 채운 뒤 확인을 누르세요.`),
      el('div',{class:'row'},el('button',{class:'btn primary big',onclick:newSession},'▶ 시작')));return}
    if(S.result){const{p,stars}=S.result;const bpm=L().bpm;
      drill.append(resultCard({c:S.c,n:S.n,stars,here:'rdict',msg:S.retry?(S.c===S.n?'틀렸던 리듬을 모두 맞혔어요!':'틀렸던 리듬 다시 풀기를 마쳤어요.'):stars?(n<RDV.length?`통과! Lv.${n+1}이 열렸어요.`:'마지막 레벨까지 통과했어요!'):'80% 이상이면 통과예요. 한 번 더 해 볼까요?',
        log:el('ul',{class:'si-log','aria-label':'문제별 결과'},...S.log.map((ok,i)=>el('li',{class:ok?'ok':'no'},`${ok?'✓':'✗'} ${i+1}번`))),
        miss:S.missed.map((r,i)=>{const x=rhythmEvents(r,bpm);return {t:`틀린 리듬 ${i+1}`,ev:x.ev,clicks:x.clicks}}),
        primary:S.missed.length?[`틀린 리듬 ${S.missed.length}개 다시 받아쓰기`,()=>retrySession(S.missed)]:!S.retry&&stars&&n<RDV.length?['다음 레벨 →',()=>{st.lv++;save();renderLevels();newSession()}]:null,
        again:[S.retry?'새 문제로 하기':'다시 하기',newSession],more:S.missed.length&&!S.retry&&stars&&n<RDV.length?[['다음 레벨 →',()=>{st.lv++;save();renderLevels();newSession()}]]:null,share:shareBtn(`리듬 받아쓰기 Lv.${n} ${lv.t}: ${S.c}/${S.n} ${'★'.repeat(stars)}${'☆'.repeat(3-stars)} 너는 몇 개?`,!S.retry&&S.n===RD_LEN?`https://music.yoonjoosung.com/rhythm-dictation/r/${S.c}/`:null)}));return}
    const q=S.q,used=rdBeats(q.mine),left=+(4-used).toFixed(3);
    drill.append(el('div',{class:'prog'},el('i',{style:`width:${S.n/S.len*100}%`})));
    if(!q.done){
      drill.append(el('div',{class:'row'},el('button',{class:'btn primary',onclick:play},q.plays?'▶ 다시 듣기':'▶ 듣기'),el('span',{class:'note'},q.plays?`${q.plays}번 들었어요`:'')));
      drill.append(q.mine.length?paper(q.mine,null,`내가 적은 리듬, ${rdFmt(used)}박`):el('div',{class:'paper big rd-paper rd-empty'},el('p',{},'여기에 적은 음표가 나타나요')));
      drill.append(el('p',{class:'rd-count',role:'status'},used===4?'4박을 다 채웠어요. 확인을 눌러 보세요.':`${rdFmt(used)}박 / 4박 · ${rdFmt(left)}박 남음`));
      const pg=el('div',{class:'rd-pal',role:'group','aria-label':'음표 고르기'});
      pal().forEach((p,i)=>{const b=beatsOf(p[2]);pg.append(el('button',{class:'btn rd-key'+(p[2].rest?' rest':''),disabled:b>left+.0001,onclick:()=>add(p)},el('small',{},RD_KEYS[i]||''),p[1]))});
      drill.append(pg,el('div',{class:'row'},el('button',{class:'btn',disabled:!q.mine.length,onclick:undo},'⌫ 하나 지우기'),el('button',{class:'btn',disabled:!q.mine.length,onclick:()=>{q.mine=[];render()}},'모두 지우기'),
        el('button',{class:'btn',disabled:!q.mine.length,onclick:playMine},'내 답 들어 보기'),el('button',{class:'btn primary',disabled:used!==4,onclick:check},'확인'),el('button',{class:'btn',onclick:giveUp},'모르겠어요')))}
    else{const g=q.g;let k=0;const hl={};q.r.forEach((x,i)=>{if(!x.rest){hl[i]=g.hit[k]?'#1F8A55':'#C2413A';k++}});
      drill.append(el('div',{class:'feedback rd-fb '+(g.ok?'good':'bad'),role:'status',tabindex:'-1'},g.ok?'정답! 소리가 시작되는 때가 모두 맞았어요.':q.skip?'정답을 보고 다시 들어 보세요.':`아쉬워요. 정답의 소리 ${g.hit.length}개 중 ${g.hit.filter(Boolean).length}개를 맞게 적었어요${g.extra?`, 정답에 없는 소리 ${g.extra}개`:''}.`));
      drill.append(el('h3',{class:'rd-h'},'정답'),paper(q.r,hl,'정답 리듬 악보. 초록은 맞게 적은 소리, 빨강은 놓친 소리'));
      if(!q.skip&&!g.ok)drill.append(el('h3',{class:'rd-h'},'내 답'),paper(q.mine,null,'내가 적은 리듬 악보'));
      drill.append(el('div',{class:'row'},el('button',{class:'btn primary',onclick:next},S.n>=S.len?'결과 보기':'다음 문제'),el('button',{class:'btn',onclick:play},'정답 듣기'),
        !q.skip&&!g.ok?el('button',{class:'btn',onclick:playMine},'내 답 듣기'):null))}}
  const onKey=e=>{if(!S||!S.q||S.result)return;const t=e.target;if(t&&t.closest&&t.closest('input,textarea,select'))return;const q=S.q;
    if(!q.done&&RD_KEYS.includes(e.key)&&e.key.length===1){const p=pal()[RD_KEYS.indexOf(e.key)];if(p){e.preventDefault();add(p)}}
    else if(!q.done&&e.key==='Backspace'){e.preventDefault();undo()}
    else if(e.key==='Enter'&&!(t.closest&&t.closest('button,a'))){e.preventDefault();q.done?next():check()}
    else if(e.code==='Space'&&!(t.closest&&t.closest('button,a'))){e.preventDefault();play()}};
  document.addEventListener('keydown',onKey);renderLevels();render();
  return()=>{document.removeEventListener('keydown',onKey);clearTimeout(timer);stopAll()}});

// ===== mock ear exam (practice example, not an official format): 4 sections, 15-minute timer, 2 plays each, graded at the end =====
const XDIA=[{id:'I',r:0,tri:[0,4,7],t:'I'},{id:'ii',r:2,tri:[0,3,7],t:'ii'},{id:'iii',r:4,tri:[0,3,7],t:'iii'},{id:'IV',r:5,tri:[0,4,7],t:'IV'},
  {id:'V',r:7,tri:[0,4,7],t:'V'},{id:'vi',r:9,tri:[0,3,7],t:'vi'},{id:'vii',r:11,tri:[0,3,6],t:'vii°'}];
const XCHD=['maj','min','dim','aug','maj7','7','m7','m7b5'];
const XSEC=[['int','음정',6,1],['chd','화음',6,1],['prg','코드 진행',4,3],['rhy','리듬',4,1]]; // id, name, count, points per question
const XTIME=15*60,XPLAYS=2,XMAX=XSEC.reduce((s,x)=>s+x[2]*x[3],0);
// close-position triad voicing near a target, voice-led from the previous chord
function xVoice(pcs,prev){const cands=[];for(let base=55;base<=67;base++){if(base%12!==pcs[0]&&base%12!==pcs[1]&&base%12!==pcs[2])continue;
    const v=[base];for(const pc of pcs){if(pc===base%12)continue;let x=base;while(x%12!==pc)x++;v.push(x)}v.sort((a,b)=>a-b);if(v[2]<=76)cands.push(v)}
  if(!prev)return cands.reduce((a,v)=>Math.abs(v[1]-64)<Math.abs(a[1]-64)?v:a);
  return cands.reduce((a,v)=>{const d=x=>x.reduce((s,n,i)=>s+Math.abs(n-prev[i]),0);return d(v)<d(a)?v:a})}
function xPrg(r=Math.random){const key=Math.floor(r()*12),seq=['I'];let prev='I';
  for(let i=0;i<3;i++){const c=XDIA.filter(d=>d.id!==prev);const d=c[Math.floor(r()*c.length)];seq.push(d.id);prev=d.id}
  let up=null;const ev=seq.map((id,i)=>{const d=XDIA.find(x=>x.id===id);const pcs=d.tri.map(x=>(key+d.r+x)%12);let bass=36+key+d.r;if(bass>=44+key)bass-=12;if(bass<33)bass+=12;
    up=xVoice(pcs,up);return{at:i*1.3,dur:1.4,notes:[bass,...up],vel:.74}});
  return{kind:'prg',ans:seq.slice(1),ev,key}}
function xInt(r=Math.random){const it=INTERVALS[Math.floor(r()*INTERVALS.length)],lo=52+Math.floor(r()*10),hi=lo+it.s,m=['asc','desc','harm'][Math.floor(r()*3)];
  const ev=m==='harm'?[{at:0,dur:1.6,notes:[lo,hi],vel:.75}]:m==='desc'?[{at:0,dur:.8,notes:[hi],vel:.8},{at:.75,dur:1.1,notes:[lo],vel:.8}]:[{at:0,dur:.8,notes:[lo],vel:.8},{at:.75,dur:1.1,notes:[hi],vel:.8}];
  return{kind:'int',ans:it.id,ev,mode:m}}
function xChd(r=Math.random){const id=XCHD[Math.floor(r()*XCHD.length)],c=CHORDS.find(x=>x.id===id),root=50+Math.floor(r()*10);
  return{kind:'chd',ans:id,ev:[{at:0,dur:1.8,notes:[root-12,...c.t.map(t=>root+t)],vel:.72}]}}
function xRhy(r=Math.random){const lv=4+Math.floor(r()*3);const ans=genRhythm(lv,r);const opts=[ans];let g=0;
  while(opts.length<4&&g++<300){const o=genRhythm(lv,r);if(!opts.some(x=>rKey(x)===rKey(o)))opts.push(o)}
  for(let i=opts.length-1;i>0;i--){const j=Math.floor(r()*(i+1));[opts[i],opts[j]]=[opts[j],opts[i]]}
  return{kind:'rhy',ans:opts.indexOf(ans),opts,lv,ev:null}}
function xBuild(r=Math.random){const qs=[];
  for(const[id,,n]of XSEC)for(let i=0;i<n;i++){let q;do{q=id==='int'?xInt(r):id==='chd'?xChd(r):id==='prg'?xPrg(r):xRhy(r)}
    while(qs.length&&qs[qs.length-1].kind===q.kind&&JSON.stringify(qs[qs.length-1].ans)===JSON.stringify(q.ans)&&q.kind!=='rhy');q.sec=id;qs.push(q)}return qs}
// points for one answer
function xPts(q,a){if(a==null)return 0;if(q.kind==='prg')return q.ans.reduce((s,id,i)=>s+(a[i]===id?1:0),0);return a===q.ans?1:0}
function xGrade(qs,answers){const sec={};for(const[id,name,n,p]of XSEC)sec[id]={name,got:0,max:n*p};
  qs.forEach((q,i)=>{sec[q.sec].got+=xPts(q,answers[i])});const got=Object.values(sec).reduce((s,x)=>s+x.got,0);return{sec,got,score:Math.round(got/XMAX*100)}}

view('exam','모의 청음 시험',main=>{
  main.append(pageHead('모의 청음 시험','음정·화음·코드 진행·리듬 20문제를 15분 안에 푸는 시험 연습이에요. 문제마다 2번까지 들을 수 있고, 채점은 마지막에 한꺼번에 해요.',['연습문제','#practice']));
  main.append(el('p',{class:'exam-flag',role:'note'},'연습용 예시: 실제 학교·입시의 시험 형식과 다를 수 있어요. 지원하는 곳의 모집 요강을 꼭 확인하세요.'));
  const box=el('section',{class:'panel'});main.append(box);
  let X=null,tick=null,submitArm=false;const hist=()=>LS.get('mc_exam',[]);
  const label=(q,id)=>q.kind==='int'?INTERVALS.find(x=>x.id===id).ko:q.kind==='chd'?CHORDS.find(x=>x.id===id).ko:XDIA.find(x=>x.id===id).t;
  const sub=q=>q.kind==='int'?(q.mode==='harm'?'동시에 울린 두 음':q.mode==='desc'?'내려가는 두 음':'올라가는 두 음')+'의 음정':q.kind==='chd'?'화음의 종류':q.kind==='prg'?'장조, 첫 화음 I 다음 세 화음':'들린 리듬과 같은 악보';
  function start(){X={qs:xBuild(),a:[],plays:[],i:0,t0:Date.now(),left:XTIME,done:null};submitArm=false;clearInterval(tick);tick=setInterval(onTick,1000);render();play()}
  function onTick(){if(!X||X.done)return;X.left=Math.max(0,XTIME-Math.floor((Date.now()-X.t0)/1000));const t=$('xtime');if(t){t.textContent=fmt(X.left);t.classList.toggle('low',X.left<=60)}if(!X.left)submit(true)}
  const fmt=s=>Math.floor(s/60)+':'+String(s%60).padStart(2,'0');
  function play(){if(!X||X.done)return;const q=X.qs[X.i];if((X.plays[X.i]||0)>=XPLAYS)return;X.plays[X.i]=(X.plays[X.i]||0)+1;
    if(q.kind==='rhy'){const{ev,clicks}=rhythmEvents(q.opts[q.ans],80);playEvents(ev,clicks)}else playEvents(q.ev);render()}
  function goQ(i){if(!X)return;stopAll();X.i=Math.max(0,Math.min(X.qs.length-1,i));submitArm=false;render();if(!(X.plays[X.i]))play()}
  function setA(v,slot){const q=X.qs[X.i];if(q.kind==='prg'){const a=(X.a[X.i]||[null,null,null]).slice();a[slot]=v;X.a[X.i]=a}else X.a[X.i]=v;render()}
  function answered(i){const a=X.a[i];return Array.isArray(a)?a.every(x=>x!=null):a!=null}
  function submit(auto){if(!X||X.done)return;clearInterval(tick);stopAll();const g=xGrade(X.qs,X.a);X.done=Object.assign(g,{auto,used:Math.min(XTIME,Math.round((Date.now()-X.t0)/1000))});
    const h=hist();h.unshift({at:dayKey(),score:g.score,sec:Object.fromEntries(Object.entries(g.sec).map(([k,v])=>[k,v.got]))});LS.set('mc_exam',h.slice(0,10));logAct('ear',Math.max(1,X.qs.filter((_,i)=>answered(i)).length));render();window.scrollTo(0,box.offsetTop-70)}
  function render(){box.innerHTML='';
    if(!X){const h=hist();box.append(el('div',{class:'test-intro'},
        el('table',{class:'exam-plan'},el('thead',{},el('tr',{},el('th',{},'영역'),el('th',{},'문제'),el('th',{},'배점'),el('th',{},'내용'))),
          el('tbody',{},...XSEC.map(([id,name,n,p])=>el('tr',{},el('td',{},name),el('td',{},n+'문제'),el('td',{},(n*p)+'점'),el('td',{},id==='int'?'12음정, 상행·하행·동시':id==='chd'?'3화음 4종 + 7화음 4종':id==='prg'?'장조 I 다음 3화음 받아쓰기(화음마다 1점)':'4분의 4박자 한 마디, 보기 4개'))))),
        el('p',{class:'note'},`총 ${XMAX}점을 100점으로 환산해요. 제한 시간 15분, 시간이 끝나면 자동으로 제출돼요.`),
        h.length?el('p',{class:'note'},`최근 기록: ${h.slice(0,5).map(x=>x.at.slice(5).replace('-','/')+' '+x.score+'점').join(' · ')}`):null,
        el('div',{class:'row'},el('button',{class:'btn primary big',onclick:start},'▶ 시험 시작'))));return}
    if(X.done){const g=X.done;box.append(el('div',{class:'result-big test-res'},el('b',{},g.score+'점'),el('span',{class:'grade'},`${g.got} / ${XMAX}`)),
        el('p',{class:'note'},(g.auto?'시간이 끝나서 자동 제출됐어요. ':'')+`걸린 시간 ${fmt(g.used)}`),
        el('div',{class:'catbars'},...Object.entries(g.sec).map(([k,s])=>{const p=Math.round(s.got/s.max*100);return el('div',{class:'catbar'},el('span',{class:'cn'},s.name),el('span',{class:'bar'},el('i',{class:p<60?'low':'',style:`width:${p}%`})),el('span',{class:'cp'},s.got+'/'+s.max),el('span',{class:'cc'},p+'%'))})),
        el('div',{class:'row'},el('button',{class:'btn primary',onclick:start},'새 시험 보기'),shareBtn(`모의 청음 시험 ${g.score}점 (음정 ${g.sec.int.got}/6 · 화음 ${g.sec.chd.got}/6 · 진행 ${g.sec.prg.got}/12 · 리듬 ${g.sec.rhy.got}/4)`)));
      const weakest=Object.entries(g.sec).sort((a,b)=>a[1].got/a[1].max-b[1].got/b[1].max)[0];const to={int:['ear-int','음정 청음'],chd:['ear-chd','화음 청음'],prg:['ear-prg','코드 진행 청음'],rhy:['rhythm','리듬']}[weakest[0]];
      box.append(g.got===XMAX?el('p',{},'모든 영역 만점이에요! 새 시험으로 한 번 더 확인해 보세요.'):el('p',{},`가장 약한 영역은 ${weakest[1].name}이에요. `,el('a',{href:'#'+to[0]},to[1]+' 연습하러 가기 →')));
      const ol=el('ol',{class:'test-review'});X.qs.forEach((q,i)=>{const a=X.a[i],pt=xPts(q,a),mx=q.kind==='prg'?3:1;
        const mine=a==null?'안 풂':q.kind==='prg'?a.map(x=>x?label(q,x):'–').join(' – '):q.kind==='rhy'?'보기 '+(a+1):label(q,a);
        const right=q.kind==='prg'?q.ans.map(x=>label(q,x)).join(' – '):q.kind==='rhy'?'보기 '+(q.ans+1):label(q,q.ans);
        ol.append(el('li',{class:pt===mx?'ok':'no'},el('button',{class:'play sm','aria-label':`${i+1}번 다시 듣기`,html:'<svg viewBox="0 0 24 24"><path d="M7 4.5v15l13-7.5z"/></svg>',
            onclick:()=>{if(q.kind==='rhy'){const{ev,clicks}=rhythmEvents(q.opts[q.ans],80);playEvents(ev,clicks)}else playEvents(q.ev)}}),
          el('span',{class:'tr'},`${i+1}번 · ${XSEC.find(s=>s[0]===q.sec)[1]}`),el('span',{class:'an'},pt===mx?'✓ '+right:`정답 ${right} · 내 답 ${mine}`),el('span',{class:'pt'},`${pt}/${mx}`)))});
      box.append(el('details',{},el('summary',{},'문제별 채점표'),ol));fixLinks(box);return}
    const q=X.qs[X.i],left=XPLAYS-(X.plays[X.i]||0),nAns=X.qs.filter((_,i)=>answered(i)).length;
    box.append(el('div',{class:'exam-top'},el('span',{class:'xtime'+(X.left<=60?' low':''),id:'xtime','aria-label':'남은 시간',role:'timer'},fmt(X.left)),el('span',{class:'note'},`푼 문제 ${nAns}/${X.qs.length}`)));
    const nav=el('div',{class:'exam-nav',role:'navigation','aria-label':'문제 번호'});
    X.qs.forEach((qq,i)=>nav.append(el('button',{class:(i===X.i?'cur ':'')+(answered(i)?'done':''),'aria-label':`${i+1}번${answered(i)?' (답함)':''}`,'aria-current':i===X.i?'true':'false',onclick:()=>goQ(i)},String(i+1))));
    box.append(nav);
    box.append(el('div',{class:'stage'},el('button',{class:'play','aria-label':'듣기',disabled:left<=0,html:'<svg viewBox="0 0 24 24"><path d="M7 4.5v15l13-7.5z"/></svg>',onclick:play}),
      el('div',{class:'prompt'},el('div',{class:'q'},`${X.i+1}. ${XSEC.find(s=>s[0]===q.sec)[1]} · ${sub(q)}`),el('div',{class:'sub'},left>0?`남은 듣기 ${left}번`:'듣기를 다 썼어요'))));
    const a=X.a[X.i];
    if(q.kind==='int'||q.kind==='chd'){const ids=q.kind==='int'?INTERVALS.map(x=>x.id):XCHD;const g=el('div',{class:'answers'+(ids.length>6?' seven':'')});
      ids.forEach(id=>{const x=q.kind==='int'?INTERVALS.find(v=>v.id===id):CHORDS.find(v=>v.id===id);
        g.append(el('button',{class:'ans'+(a===id?' picked':''),'aria-pressed':String(a===id),onclick:()=>setA(id),'aria-label':x.ko},el('span',{class:'deg'},el('b',{},x.ko),el('small',{},q.kind==='int'?x.en:x.sym))))});box.append(g)}
    else if(q.kind==='prg'){const cur=a||[null,null,null];box.append(el('div',{class:'slots'},el('span',{class:'slot good'},'I'),...cur.map((x,j)=>el('span',{class:'slot'+(x?'':' cur')},x?label(q,x):(j+2)+'번째'))));
      cur.forEach((x,j)=>box.append(el('div',{class:'ctl-row'},el('span',{class:'lbl'},(j+2)+'번째 화음'),seg(XDIA.map(d=>[d.id,d.t]),x,v=>setA(v,j)))))}
    else{const grid=el('div',{class:'rgrid'});q.opts.forEach((o,i)=>{const card=el('button',{class:'rcard'+(a===i?' picked':''),'aria-pressed':String(a===i),'aria-label':'보기 '+(i+1),onclick:()=>setA(i)});
        const paper=el('div',{class:'paper'});card.append(el('span',{class:'rnum'},String(i+1)),paper);grid.append(card);
        requestAnimationFrame(()=>drawScore(paper,{clef:'percussion',notes:rNotes(o),showTime:true,lineH:100,minMeasure:150}))});box.append(grid)}
    box.append(el('div',{class:'row'},el('button',{class:'btn',disabled:X.i===0,onclick:()=>goQ(X.i-1)},'← 이전'),
      X.i<X.qs.length-1?el('button',{class:'btn primary',onclick:()=>goQ(X.i+1)},'다음 →'):null,
      el('button',{class:'btn'+(submitArm?' primary':''),onclick:()=>{if(!submitArm&&nAns<X.qs.length){submitArm=true;render();return}submit(false)}},submitArm?`${X.qs.length-nAns}문제 안 풀었어요. 그래도 제출`:'제출하고 채점')));}
  const onKey=e=>{if(!X||X.done)return;if(e.key===' '){e.preventDefault();play();return}if(e.key==='ArrowRight'){goQ(X.i+1);return}if(e.key==='ArrowLeft'){goQ(X.i-1);return}
    const q=X.qs[X.i],k=parseInt(e.key,10);if(!(k>=1&&k<=9))return;if(q.kind==='chd'&&k<=XCHD.length)setA(XCHD[k-1]);else if(q.kind==='int')setA(INTERVALS[k-1].id);else if(q.kind==='rhy'&&k<=4)setA(k-1)};
  document.addEventListener('keydown',onKey);render();
  return()=>{document.removeEventListener('keydown',onKey);clearInterval(tick)}});

// ===== sight-singing: leveled, numbered exercises; optional mic check =====
const SKEYS={ // tonic pitch class, tonic letter index, minor?
 C:[0,0],G:[7,4],F:[5,3],D:[2,1],Bb:[10,6],A:[9,5],Eb:[3,2],
 Am:[9,5,1],Em:[4,2,1],Dm:[2,1,1],Bm:[11,6,1],Gm:[7,4,1]};
const SLV=[null,
 {name:'1단계',desc:'다장조 · 도~솔 · 차례로 가는 음 · 4분음표 · 4마디',keys:['C'],lo:0,hi:4,leap:1,cells:'a',bars:4,times:[[4,4]]},
 {name:'2단계',desc:'다장조 · 한 옥타브 · 3도 도약 · 2분음표 · 4마디',keys:['C'],lo:0,hi:7,leap:2,cells:'b',bars:4,times:[[4,4]],cw:[3,1]},
 {name:'3단계',desc:'다·사·바장조 · 으뜸화음 도약 · 8분음표',keys:['C','G','F'],lo:-3,hi:7,leap:4,cells:'c',bars:2,times:[[4,4]]},
 {name:'4단계',desc:'라·내림나장조 추가 · 6도 도약 · 점4분음표 · 4마디',keys:['C','G','F','D','Bb'],lo:-3,hi:8,leap:5,cells:'d',bars:4,times:[[4,4]]},
 {name:'5단계',desc:'단조 (화성단음계) · 4마디',keys:['Am','Em','Dm'],lo:-3,hi:7,leap:4,cells:'c',bars:4,times:[[4,4]]},
 {name:'6단계',desc:'3/4박자와 6/8박자 · 4마디',keys:['C','G','F','D'],lo:-3,hi:8,leap:4,cells:'c',bars:4,times:[[3,4],[6,8]]},
 {name:'7단계',desc:'가·내림마장조, 나·사단조 · 옥타브 도약 · 4마디',keys:['A','Eb','Bm','Gm','D','Bb'],lo:-3,hi:9,leap:7,cells:'d',bars:4,times:[[4,4],[3,4]]},
 {name:'8단계',desc:'임시표(반음 이웃음) · 4마디',keys:['C','G','F','D'],lo:-3,hi:8,leap:5,cells:'d',bars:4,times:[[4,4]],chrom:true}];
const SCELLS={ // per time signature: [beats(quarter units), notes]
 '4/4':{a:[[1,[N('q')]]],b:[[1,[N('q')]],[2,[N('h')]]],c:[[1,[N('q')]],[2,[N('h')]],[1,[N('8'),N('8')]]],d:[[1,[N('q')]],[2,[N('h')]],[1,[N('8'),N('8')]],[2,[N('q',1),N('8')]]]},
 '3/4':{c:[[1,[N('q')]],[2,[N('h')]],[1,[N('8'),N('8')]]],d:[[1,[N('q')]],[2,[N('h')]],[1,[N('8'),N('8')]],[2,[N('q',1),N('8')]]]},
 '6/8':{c:[[1.5,[N('q',1)]],[1.5,[N('q'),N('8')]],[1.5,[N('8'),N('8'),N('8')]]],d:[[1.5,[N('q',1)]],[1.5,[N('q'),N('8')]],[1.5,[N('8'),N('8'),N('8')]]]}};
const SOLF=['도','레','미','파','솔','라','시'];
function genSing(level,num,clef){const L=SLV[level];const rng=seeded(level*7919+num*104729+13);const pick=a=>a[Math.floor(rng()*a.length)];
  const pickW=(a,w)=>{if(!w||w.length!==a.length)return pick(a);let r=rng()*w.reduce((x,y)=>x+y,0);for(let i=0;i<a.length;i++){r-=w[i];if(r<0)return a[i]}return a[a.length-1]};
  for(let attempt=0;attempt<40;attempt++){
    const key=pick(L.keys);const [pc,letter,minor]=SKEYS[key];const time=pick(L.times);const ts=time[0]+'/'+time[1];
    const cellset=(SCELLS[ts][L.cells]||SCELLS[ts].c);const barLen=time[0]*4/time[1];
    let tonic=pc+60;while(tonic-62.5>6)tonic-=12;while(62.5-tonic>6)tonic+=12;
    const scale=minor?[0,2,3,5,7,8,11]:[0,2,4,5,7,9,11];
    // rhythm
    const rhythm=[];for(let b=0;b<L.bars;b++){let beat=0;const last=b===L.bars-1;
      if(last){const endLen=time[1]===8?3:(time[0]===3?3:(level<=2||rng()<.5?2:4)); // easy levels end on a half note so the line has room to move
        while(beat<barLen-endLen-1e-6){const ok=cellset.filter(c=>c[0]<=barLen-endLen-beat+1e-6);const c=pick(ok);rhythm.push(...c[1].map(n=>({...n})));beat+=c[0]}
        rhythm.push(endLen===4?N('w'):endLen===3?(time[1]===8?N('h',1):N('h',1)):N('h'));}
      else while(beat<barLen-1e-6){const ok=cellset.filter(c=>c[0]<=barLen-beat+1e-6&&!(c[0]>=2&&beat%1));const c=pickW(ok,L.cw&&ok.length===cellset.length?L.cw:null);rhythm.push(...c[1].map(n=>({...n})));beat+=c[0]}}
    const pOf=d=>tonic+12*Math.floor(d/7)+scale[((d%7)+7)%7];let LO=L.lo,HI=L.hi;while(pOf(LO)<59)LO++;while(pOf(HI)>77)HI--;if(HI-LO<4)continue;
    // pitches (scale degrees)
    const n=rhythm.length;const deg=[pick((level<=2?[0,0,2,4,4]:[0,0,2,4]).filter(d=>d<=HI))];let lastLeap=0;
    for(let i=1;i<n;i++){const prev=deg[i-1];let d;
      if(i===n-1)d=0;else if(i===n-2)d=pick([1,-1,4].filter(x=>x>=LO&&x<=HI&&Math.abs(x-prev)<=Math.max(L.leap,2)))??1;
      else{const r=rng();let step=r<.55?1:r<.8?2:Math.min(L.leap,2+Math.floor(rng()*(L.leap-1)));if(L.leap===1)step=1;if(level<=2&&rng()<.16)step=0; // easy levels: some repeated notes (도 도 레 미)
        // melodic line: keep going the same way most of the time (scale runs), turn at the edges, recover after a leap
        const pd=i>1?Math.sign(prev-deg[i-2]):0;let dir=pd&&rng()<(level<=2?.6:.68)?pd:(rng()<.5?1:-1);if(lastLeap>=2||lastLeap<=-2)dir=-Math.sign(lastLeap);
        d=prev+dir*step;if(d<LO||d>HI)d=prev-dir*step;if(d<LO||d>HI)d=prev+(prev<(LO+HI)/2?1:-1);
        if(i>1&&d===deg[i-2]&&Math.abs(d-prev)===1&&rng()<.6){const alt=prev-(d-prev);if(alt>=LO&&alt<=HI)d=alt} // avoid A-B-A wobble
        lastLeap=(d-prev);if(Math.abs(lastLeap)<2)lastLeap=0;}
      deg.push(d);}
    if(deg[n-2]===undefined||Math.abs(deg[n-1]-deg[n-2])>Math.max(L.leap,2))continue;
    // reject dull lines: a repeated two-note wobble (도 레 도 레) or too narrow a range for the level
    let wob=0;for(let i=3;i<n;i++)if(deg[i]===deg[i-2]&&deg[i-1]===deg[i-3]&&deg[i]!==deg[i-1])wob++;
    let tri=0;for(let i=2;i<n;i++)if(deg[i]===deg[i-1]&&deg[i]===deg[i-2])tri++;
    if(attempt<36&&(wob>(L.bars>2&&level>2?1:0)||tri||(n>=5&&Math.max(...deg)-Math.min(...deg)<Math.min(3,HI-LO))))continue;
    const notes=rhythm.map((r,i)=>{const d=deg[i];const oct=Math.floor(d/7),idx=((d%7)+7)%7;let midi=tonic+12*oct+scale[idx];let lt=(letter+d)%7;lt=(lt+7)%7;
      let chrom=false;
      if(L.chrom&&i>0&&i<n-1&&r.d==='8'&&rng()<.0){} // reserved
      const sp=spell(midi,lt);return{...r,midi,keys:[sp.key],deg:idx,chrom}});
    // chromatic neighbors: raise a note a semitone when the next note is a step above (e.g. #4→5)
    if(L.chrom){let added=0;for(let i=1;i<n-2&&added<2;i++){const a=notes[i],b=notes[i+1];if(b.deg-a.deg===1||b.deg-a.deg===-6){const gap=b.midi-a.midi;if(gap===2&&rng()<.6){a.midi+=1;a.keys=[spell(a.midi,((letter+deg[i])%7+7)%7).key];a.chrom=true;added++}}}}
    let shift=clef==='bass'?-12:0;notes.forEach(x=>{if(shift){x.midi+=shift;const k=x.keys[0].split('/');x.keys=[k[0]+'/'+(+k[1]-1)]}});
    const mids=notes.map(x=>x.midi);const lo=Math.min(...mids)-shift,hi=Math.max(...mids)-shift;if(lo<59||hi>77)continue;
    return{key,time,notes,tonic:tonic+shift,minor:!!minor,level,num};}
  return genSing(level,num+1000,clef);}
// numbered exercises 1..100 never repeat inside a level: walk the numbers in order, re-seeding a number whose melody was already used
const _SU={};
function singSig(e){return e.key+'|'+e.time.join('/')+'|'+e.notes.map(n=>n.midi+n.d+(n.dot?'.':'')).join(',')}
function genSingU(level,num,clef){const k=level+':'+clef;const c=_SU[k]||(_SU[k]={seen:new Set(),list:[]});
  while(c.list.length<num){const i=c.list.length+1;let e=null;for(let j=0;j<24;j++){e=genSing(level,i+2000*j,clef);if(!c.seen.has(singSig(e)))break}
    c.seen.add(singSig(e));c.list.push({...e,num:i})}
  return c.list[num-1]}

view('sing','시창',main=>{
  const st=Object.assign({level:1,num:1,bpm:72,clef:'treble',lyr:'none',accv:'m',guide:'off'},LS.get('mc_sing',{}));const save=()=>LS.set('mc_sing',st);
  const done=LS.get('mc_sing_done',{});
  let take=null,recr=null,takeAud=null,takeT=0,ex=null,micOn=false,target=0,hold=0,hl={},live=null,accOn=false,accT=[];
  main.append(pageHead('시창','악보를 보고 노래해 보세요. 레벨마다 문제 100개가 있고, 같은 번호는 언제나 같은 문제예요.',['연습문제','#practice']));
  const ctl=el('div',{class:'panel'}),stage=el('div',{class:'panel'});main.append(ctl,stage);
  function controls(){ctl.innerHTML='';
    ctl.append(el('div',{class:'ctl-row'},el('span',{class:'lbl'},'레벨'),seg([1,2,3,4,5,6,7,8].map(n=>[n,String(n)]),st.level,v=>{st.level=v;st.num=1;save();controls();load()})));
    ctl.append(el('p',{class:'note'},SLV[st.level].desc));
    ctl.append(el('div',{class:'ctl-row'},el('span',{class:'lbl'},'음자리표'),seg([['treble','높은음자리'],['bass','낮은음자리']],st.clef,v=>{st.clef=v;save();controls();load()})));
    ctl.append(el('div',{class:'ctl-row'},el('span',{class:'lbl'},'계이름 표시'),seg([['none','숨기기'],['move','이동도'],['fixed','고정도']],st.lyr,v=>{st.lyr=v;save();controls();draw()})));
    ctl.append(el('div',{class:'ctl-row'},el('span',{class:'lbl'},'빠르기'),seg([[60,'♩=60'],[72,'♩=72'],[90,'♩=90'],[108,'♩=108']],st.bpm,v=>{st.bpm=v;save();controls()})));
    ctl.append(el('div',{class:'ctl-row'},el('span',{class:'lbl'},'반주 음량'),seg([['s','작게'],['m','보통'],['l','크게']],st.accv,v=>{st.accv=v;save();controls()})));
    ctl.append(el('div',{class:'ctl-row'},el('span',{class:'lbl'},'가이드 멜로디'),seg([['off','끄기'],['on','켜기']],st.guide,v=>{st.guide=v;save();controls()})));}
  function load(){stopAcc();stopMicMode();dropTake();ex=genSingU(st.level,st.num,st.clef);hl={};target=0;render()}
  const lyricOf=n=>st.lyr==='move'?(n.chrom?SOLF[n.deg]+'♯':SOLF[n.deg]):st.lyr==='fixed'?PC_KO[((n.midi%12)+12)%12].replace('♯','#').replace('♭','b'):'';
  function draw(){const paper=$('sing-paper');if(!paper)return;drawScore(paper,{clef:st.clef,key:ex.key,time:ex.time,notes:ex.notes.map(n=>({...n,lyric:lyricOf(n)})),highlight:hl,lineH:st.lyr==='none'?110:130,minMeasure:140})}
  function render(){stage.innerHTML='';const doneN=Object.keys(done).filter(k=>k.startsWith(st.level+':')).length;
    stage.append(el('div',{class:'ex-head'},
      el('button',{class:'btn',onclick:()=>{if(st.num>1){st.num--;save();load()}},'aria-label':'이전 문제'},'‹'),
      el('div',{class:'ex-title'},el('b',{},`${st.level}레벨 · ${st.num}번`),el('span',{class:'note'},` / 100 · ${ex.key.endsWith('m')?ex.key.slice(0,-1)+' 단조':ex.key.replace('b','♭')+' 장조'} · ${ex.time.join('/')} · 완료 ${doneN}개`)),
      el('button',{class:'btn',onclick:()=>{if(st.num<100){st.num++;save();load()}},'aria-label':'다음 문제'},'›')));
    stage.append(el('div',{class:'paper big',id:'sing-paper'}));
    stage.append(el('div',{class:'row'},
      el('button',{class:'btn primary',onclick:playStart},'시작음 듣기'),
      el('button',{class:'btn',onclick:()=>accOn?stopAcc():playAcc(),id:'accbtn','aria-pressed':String(accOn)},accOn?'■ 반주 멈추기':'🎹 반주로 부르기'),
      el('button',{class:'btn',onclick:playAll},'정답 듣기'),
      el('button',{class:'btn',onclick:()=>micOn?stopMicMode():startMicMode(),id:'micbtn'},micOn?'노래 확인 끄기':'🎤 노래로 확인'),
      el('button',{class:'btn',onclick:()=>{done[st.level+':'+st.num]=1;logAct('sing');LS.set('mc_sing_done',done);if(st.num<100)st.num++;save();load()}},'다 불렀어요 → 다음')));
    live=el('div',{class:'live',hidden:!micOn});stage.append(live);
    stage.append(el('p',{class:'note'},'순서: ① 시작음 듣기로 조성과 첫 음을 잡고 ② 반주로 부르기(한 마디 세고 시작, 지금 부를 음이 파랗게 표시돼요)로 노래하고 ③ 정답 듣기로 확인하세요. 마이크 확인은 옥타브가 달라도 같은 음이면 맞게 처리해요.'));
    requestAnimationFrame(draw);}
  function playStart(){stopAcc();const t=ex.tonic;const I=ex.minor?[t-12,t,t+3,t+7]:[t-12,t,t+4,t+7];const V=ex.minor?[t-17,t-1,t+2,t+7]:[t-17,t-1,t+2,t+7];
    playEvents([{at:0,dur:.9,notes:I,vel:.6},{at:.9,dur:.9,notes:V,vel:.6},{at:1.8,dur:1.2,notes:I,vel:.6},{at:3.3,dur:1.4,notes:[ex.notes[0].midi]}])}
  function playAll(){stopAcc();const spb=60/st.bpm;const unit=ex.time[1]===8?1.5:1;const beats=ex.time[1]===8?ex.time[0]/3:ex.time[0];
    const clicks=[];for(let i=0;i<beats;i++)clicks.push({at:i*spb,accent:i===0});let t=beats*spb;const ev=[];
    for(const n of ex.notes){const len=beatsOf(n)/unit*spb;if(!n.rest)ev.push({at:t,dur:len*.95,notes:[n.midi],vel:.8});t+=len}
    playEvents(ev,clicks);return t}
  // ---- accompaniment: one bar count-in, then I/IV/V (minor i/iv/V; major also ii/vi) chosen per half bar from the melody's own notes,
  // soft beat clicks, optional guide melody; the note to sing is highlighted as it goes ----
  const ACC_VOL={s:.22,m:.38,l:.58};
  function harmonize(){const unit=ex.time[1]===8?1.5:1,bar=ex.time[0]*4/ex.time[1],segL=ex.time[0]===3&&ex.time[1]===4?bar:bar/2;
    const sc=ex.minor?{I:[0,3,7],IV:[5,8,0],V:[7,11,2]}:{I:[0,4,7],IV:[5,9,0],V:[7,11,2],vi:[9,0,4],ii:[2,5,9]};const rootOf={I:0,IV:5,V:7,vi:9,ii:2};
    const tp=((ex.tonic%12)+12)%12;let b=0;const notes=ex.notes.map(n=>{const o={n,at:b,len:beatsOf(n)};b+=o.len;return o});const total=b;const segs=[];
    for(let s0=0;s0<total-1e-6;s0+=segL){const inSeg=notes.filter(o=>!o.n.rest&&o.at<s0+segL-1e-6&&o.at+o.len>s0+1e-6);segs.push({at:s0,len:Math.min(segL,total-s0),inSeg})}
    segs.forEach((sg,i)=>{let best='I',bs=-1e9;const last=i===segs.length-1,pen=i===segs.length-2;
      for(const[k,pcs]of Object.entries(sc)){let v=0;sg.inSeg.forEach((o,j)=>{const pc=((o.n.midi-tp)%12+12)%12;const w=Math.min(o.len,segL)*(Math.abs(o.at-sg.at)<1e-6?1.6:1);v+=pcs.includes(pc)?w:-.6*w});
        if(k==='I')v+=.15;if(k==='ii'||k==='vi')v-=.25;if(pen&&k==='V')v+=.4;if(i>0&&segs[i-1].ch===k)v-=.05;if(v>bs){bs=v;best=k}}
      sg.ch=last?'I':best;sg.root=rootOf[sg.ch];sg.pcs=sc[sg.ch]});
    return{segs,unit,total}}
  function stopAcc(){accT.forEach(clearTimeout);accT=[];if(accOn){accOn=false;stopAll();hl={};if(ex)draw()}const b=$('accbtn');if(b){b.textContent='🎹 반주로 부르기';b.setAttribute('aria-pressed','false')}}
  async function playAcc(){if(micOn)stopMicMode();stopAcc();accOn=true;const b0=$('accbtn');if(b0){b0.textContent='■ 반주 멈추기';b0.setAttribute('aria-pressed','true')}
    const{segs,unit,total}=harmonize();const spb=60/st.bpm,sec=x=>x/unit*spb;const beatsBar=ex.time[1]===8?ex.time[0]/3:ex.time[0];const lead=beatsBar*spb;
    const vol=ACC_VOL[st.accv]||.38,tn=ex.tonic;const lowT=st.clef==='bass'?tn+12:tn-12; // chords an octave under the melody's tonic (above it for bass clef, so they stay clear)
    const ev=[],clicks=[];for(let i=0;i<beatsBar;i++)clicks.push({at:i*spb,accent:i===0});
    const beatQ=ex.time[1]===8?1.5:1;for(let x=0;x<total-1e-6;x+=beatQ)clicks.push({at:lead+sec(x),accent:Math.abs(x%(ex.time[0]*4/ex.time[1]))<1e-6,vol:.35});
    segs.forEach(sg=>{const root=lowT+sg.root-(sg.root>6?12:0);const chord=sg.pcs.map(pc=>{let m=lowT+((pc-((lowT%12)+12)%12)+12)%12;return m});
      ev.push({at:lead+sec(sg.at),dur:sec(sg.len)*.97,notes:[root-12],vel:vol*1.1},{at:lead+sec(sg.at),dur:sec(sg.len)*.97,notes:chord,vel:vol})});
    if(st.guide==='on'){let t=0;ex.notes.forEach(n=>{const l=beatsOf(n);if(!n.rest)ev.push({at:lead+sec(t),dur:sec(l)*.92,notes:[n.midi],vel:.55});t+=l})}
    const t0=await playEvents(ev,clicks);if(!accOn)return;const wait=Math.max(0,(t0-ctx.currentTime)*1000);
    let t=0;ex.notes.forEach((n,i)=>{const l=beatsOf(n);if(!n.rest)accT.push(setTimeout(()=>{if(!accOn)return;hl={[i]:'#2E47C9'};draw()},wait+(lead+sec(t))*1000));t+=l});
    accT.push(setTimeout(()=>{if(!accOn)return;accOn=false;hl={};draw();const b=$('accbtn');if(b){b.textContent='🎹 반주로 부르기';b.setAttribute('aria-pressed','false')}},wait+(lead+sec(total)+.4)*1000))}
  window.__SINGACC=()=>ex&&harmonize();
  // ---- singing check: live pitch graph (centre line = target note) + per-note result chips ----
  let trace=[],res=[],cents=[];
  function liveUI(){live.innerHTML='';live.append(el('div',{class:'live-txt',id:'live-txt','aria-live':'polite'}),
      el('canvas',{class:'pgraph',id:'pgraph',width:600,height:150,role:'img','aria-label':'내 음높이 그래프. 가운데 선이 목표 음이에요.'}),
      el('div',{class:'nchips',id:'nchips'}),el('p',{class:'note pg-help'},'가운데 선이 목표 음이에요. 선 위면 높고, 아래면 낮아요. 초록색 구간에 0.2초쯤 머무르면 다음 음으로 넘어가요.'));chips()}
  const sungNotes=()=>ex.notes.map((n,i)=>[n,i]).filter(([n])=>!n.rest);
  function chips(){const c=$('nchips');if(!c)return;c.innerHTML='';ex.notes.forEach((n,i)=>{if(n.rest)return;const r=res[i];
      c.append(el('span',{class:'nchip'+(r!=null?(Math.abs(r)<=20?' good':' ok'):i===target?' cur':''),title:r!=null?`${r>0?'+':''}${r}센트`:''},lyricOf(n)||SOLF[n.deg],r!=null?el('small',{},(r>0?'+':'')+r):null))})}
  function setTxt(t,ok){const x=$('live-txt');if(x){x.textContent=t;live.classList.toggle('ok',!!ok)}}
  function graph(){const cv=$('pgraph');if(!cv)return;const W=cv.clientWidth||600,H=150,dpr=Math.min(2,window.devicePixelRatio||1);
    if(cv.width!==Math.round(W*dpr)){cv.width=Math.round(W*dpr);cv.height=Math.round(H*dpr)}const g=cv.getContext('2d');g.setTransform(dpr,0,0,dpr,0,0);g.clearRect(0,0,W,H);
    const cs=getComputedStyle(document.documentElement),col=v=>cs.getPropertyValue(v).trim()||'#888';const mid=H/2,ps=H/2/3.5; // ±3.5 semitones visible
    g.fillStyle=col('--good-soft');g.fillRect(0,mid-ps*.45,W,ps*.9);
    g.strokeStyle=col('--line');g.lineWidth=1;for(let k=-3;k<=3;k++){if(!k)continue;g.beginPath();g.moveTo(0,mid-k*ps);g.lineTo(W,mid-k*ps);g.stroke()}
    g.strokeStyle=col('--accent');g.lineWidth=2;g.beginPath();g.moveTo(0,mid);g.lineTo(W,mid);g.stroke();
    const now=performance.now(),span=6000;g.lineWidth=3;g.lineCap='round';let prev=null;
    for(const p of trace){if(now-p.t>span)continue;const x=W-(now-p.t)/span*W,y=mid-Math.max(-3.4,Math.min(3.4,p.d))*ps;
      if(prev&&p.t-prev.t<120&&p.i===prev.i){g.strokeStyle=Math.abs(p.d)<=.45?col('--good'):col('--warm');g.beginPath();g.moveTo(prev.x,prev.y);g.lineTo(x,y);g.stroke()}prev={...p,x,y}}
    const n=ex.notes[target];if(n){g.fillStyle=col('--accent');g.font='600 13px system-ui,sans-serif';g.fillText('목표 '+(lyricOf(n)||SOLF[n.deg])+' '+midiName(n.midi),8,mid-6)}}
  function finishSummary(){const vals=res.filter(v=>v!=null);if(!vals.length)return;const avg=Math.round(vals.reduce((s,v)=>s+Math.abs(v),0)/vals.length);
    let worst=-1;res.forEach((v,i)=>{if(v!=null&&(worst<0||Math.abs(v)>Math.abs(res[worst])))worst=i});const wn=ex.notes[worst];
    live.append(el('div',{class:'pg-sum'},el('b',{},`평균 ${avg}센트 차이`),' · ',avg<=15?'아주 정확해요!':avg<=30?'좋아요. 조금만 더 다듬으면 돼요.':'음정이 조금 흔들려요. 시작음 듣기를 한 번 더 하고 천천히 불러 보세요.',
      worst>=0&&Math.abs(res[worst])>20?el('span',{},` 가장 어긋난 음: ${worst+1}번째 ${lyricOf(wn)||SOLF[wn.deg]} (${res[worst]>0?'+':''}${res[worst]}센트, ${res[worst]>0?'높게':'낮게'} 불렀어요)`):null),
      el('div',{class:'row',style:'margin-top:8px'},shareBtn(`시창 ${st.level}단계 ${st.num}번 끝까지 불렀어요! 평균 ${avg}센트 차이 ${avg<=15?'🎯':avg<=30?'👍':'💪'}`,'https://music.yoonjoosung.com/sight-singing/','무료 시창 연습 · 윤주성 음악교실')))}
  // my take: recorded only while singing check is on, kept in memory on this device (never uploaded), dropped on next exercise
  function dropTake(){stopTake();if(take){URL.revokeObjectURL(take.url);take=null}const b=document.querySelector('.sing-take');if(b)b.remove()}
  function stopTake(){clearTimeout(takeT);if(takeAud){takeAud.pause();takeAud=null}document.querySelectorAll('.sing-take [aria-pressed]').forEach(b=>b.setAttribute('aria-pressed','false'))}
  function playTake(btn){stopAcc();stopAll();stopTake();if(!take)return;takeAud=new Audio(take.url);takeAud.onended=()=>stopTake();takeAud.play().catch(()=>{});if(btn)btn.setAttribute('aria-pressed','true')}
  function showTake(){const old=document.querySelector('.sing-take');if(old)old.remove();if(!take)return;
    const b1=el('button',{class:'btn','aria-pressed':'false',onclick:e=>playTake(e.currentTarget)},'▶ 내 노래 듣기');
    const b2=el('button',{class:'btn','aria-pressed':'false',onclick:e=>{const b=e.currentTarget;stopTake();const d=playAll();b.setAttribute('aria-pressed','true');takeT=setTimeout(()=>playTake(b),(d+.6)*1000)}},'정답 → 내 노래 이어 듣기');
    const sec=Math.round(take.sec);
    const box=el('div',{class:'sing-take'},el('div',{class:'st-h'},`🎙 방금 부른 내 노래 (${sec}초)`),el('div',{class:'row'},b1,b2,el('button',{class:'btn',onclick:()=>dropTake()},'지우기')),
      el('p',{class:'note'},'녹음은 이 기기 안에서만 잠깐 보관되고 어디에도 보내지 않아요. 다음 문제로 넘어가면 지워져요.'));
    if(live&&live.parentNode)live.after(box);else stage.append(box)}
  function startRec(m){if(!window.MediaRecorder||!m||!m.stream)return;try{const ch=[];const t0=performance.now(),forEx=ex;recr=new MediaRecorder(m.stream);
      recr.ondataavailable=e=>{if(e.data&&e.data.size)ch.push(e.data)};
      recr.onstop=()=>{recr=null;const sec=(performance.now()-t0)/1000;if(!ch.length||sec<1||forEx!==ex||!document.body.contains(stage))return;if(take)URL.revokeObjectURL(take.url);take={url:URL.createObjectURL(new Blob(ch,{type:ch[0].type||'audio/webm'})),sec};showTake()};
      recr.start(250)}catch(e){recr=null}}
  function stopRec(){if(recr&&recr.state!=='inactive'){try{recr.stop()}catch(e){recr=null}}}
  async function startMicMode(){stopAcc();stopTake();try{target=0;while(ex.notes[target]&&ex.notes[target].rest)target++;hl={[target]:'#2E47C9'};micOn=true;trace=[];res=[];cents=[];hold=0;render();live.hidden=false;liveUI();
      await startMic(f=>{if(!micOn)return;const n=ex.notes[target];if(!n){return}
        if(f<0){setTxt(`목표: ${lyricOf(n)||SOLF[n.deg]} (${midiName(n.midi)}) · 소리를 내 주세요`);hold=Math.max(0,hold-1);graph();return}
        const m=69+12*Math.log2(f/440);const diff=((m-n.midi)%12+18)%12-6;const c=Math.round(diff*100);
        trace.push({t:performance.now(),d:diff,i:target});if(trace.length>900)trace.splice(0,300);
        setTxt(`목표: ${midiName(n.midi)} · 지금: ${midiName(Math.round(m))} (${c>0?'+':''}${c}센트)`,Math.abs(c)<=45);
        if(Math.abs(c)<=45){hold++;cents.push(c);if(hold>12){const rec=cents.slice(-hold);res[target]=Math.round(rec.reduce((s,v)=>s+v,0)/rec.length);
            hl[target]='#1F8A55';target++;while(ex.notes[target]&&ex.notes[target].rest)target++;hold=0;cents=[];
            if(target<ex.notes.length)hl[target]='#2E47C9';else{setTxt('끝까지 다 불렀어요! 잘했어요.',true);done[st.level+':'+st.num]=1;logAct('sing');LS.set('mc_sing_done',done);stopMicMode(true);chips();graph();finishSummary();draw();return}
            chips();draw()}}else{hold=Math.max(0,hold-1);if(!hold)cents=[]}
        graph()}).then(m=>{if(micOn)startRec(m);return m});
    }catch(e){micOn=false;render();live.hidden=false;live.textContent=MIC_MSG}}
  function stopMicMode(keep){micOn=false;stopRec();stopMic();const b=$('micbtn');if(b)b.textContent='🎤 노래로 확인';if(!keep&&live)live.hidden=true}
  controls();load();
  const onR=()=>draw();window.addEventListener('resize',onR);
  return()=>{window.removeEventListener('resize',onR);stopRec();dropTake();micOn=false;accT.forEach(clearTimeout);accT=[];accOn=false};
});

// ===== staff: note reading + basics =====
view('staff','오선지 악보',main=>{
  const st=Object.assign({clef:'treble',range:'in',names:'ko',mode:'free',bpm:60,best:{}},LS.get('mc_staff',{}));const save=()=>LS.set('mc_staff',st);
  let q=null,score={n:0,c:0,streak:0};
  main.append(pageHead('오선지 악보 읽기','오선 위의 음표를 보고 이름을 맞혀 보세요. 아래에는 음표·쉼표 길이와 음자리표 정리가 있어요.',null));
  const ctl=el('div',{class:'panel'}),stage=el('div',{class:'panel'}),basics=el('div',{class:'panel'});main.append(ctl,stage,basics);
  // diatonic step index: 0 = C4 ; treble lines E4..F5 , bass lines G2..A3
  const RANGES={treble:{in:[2,10],ext:[-2,13]},bass:{in:[-10,-2],ext:[-14,1]}};
  function controls(){ctl.innerHTML='';
    ctl.append(el('div',{class:'ctl-row'},el('span',{class:'lbl'},'방식'),seg([['free','내 속도로'],['beat','박자 맞춰 읽기']],st.mode,v=>{stopBeat();st.mode=v;save();controls();B.done=false;v==='beat'?render():next()})));
    ctl.append(el('div',{class:'ctl-row'},el('span',{class:'lbl'},'음자리표'),seg([['treble','높은음자리'],['bass','낮은음자리'],['both','섞기']],st.clef,v=>{st.clef=v;save();stopBeat();B.done=false;controls();next()})));
    ctl.append(el('div',{class:'ctl-row'},el('span',{class:'lbl'},'범위'),seg([['in','오선 안'],['ext','덧줄 포함']],st.range,v=>{st.range=v;save();stopBeat();B.done=false;controls();next()})));
    ctl.append(el('div',{class:'ctl-row'},el('span',{class:'lbl'},'답 이름'),seg([['ko','도레미'],['en','CDE'],['both','둘 다']],st.names,v=>{st.names=v;save();controls();render()})));}
  const nameOf=i=>{const ko=SOLF[i],en='CDEFGAB'[i];return st.names==='ko'?ko:st.names==='en'?en:ko+' '+en};
  function mk(prev){const clef=st.clef==='both'?choice(['treble','bass']):st.clef;const [a,b]=RANGES[clef][st.range];let s;do{s=rnd(a,b)}while(prev&&prev.s===s&&prev.clef===clef);
    const letter=((s%7)+7)%7,oct=4+Math.floor(s/7);return{clef,s,letter,midi:12*(oct+1)+NAT[letter],key:LETTERS[letter]+'/'+oct,done:false}}
  function next(){if(st.mode==='beat'){render();return}q=mk(q);render()}
  // ---- beat mode: one note per beat, answer before the next beat; 20 notes per round ----
  const B={run:false,done:false,list:[],i:-1,timers:[],cnt:0};const B_LEN=20,B_BPMS=[40,50,60,72,80,100,120];
  const bkey=()=>`${st.clef}-${st.range}-${st.bpm}`;
  function stopBeat(){B.timers.forEach(clearTimeout);B.timers=[];if(B.run){B.run=false;B.done=false;if(document.body.contains(stage))render()}}
  function startBeat(){audio();if(window.__miniStop)window.__miniStop();stopBeat();B.list=[];let p=null;for(let i=0;i<B_LEN;i++){p=mk(p);B.list.push(p)}B.i=-1;B.cnt=4;B.run=true;B.done=false;
    const spb=60/st.bpm,t0=ctx.currentTime+.15,at=t=>Math.max(0,(t-ctx.currentTime)*1000);
    for(let k=0;k<4+B_LEN+1;k++){const t=t0+k*spb;if(k<4+B_LEN)metroClick(t,k%4===0?3:1,false);
      B.timers.push(setTimeout(()=>beatTick(k),at(t)))}
    render()}
  function beatTick(k){if(!B.run)return;if(k<4){B.cnt=4-k;render();return}
    if(B.i>=0){const c=B.list[B.i];if(!c.done){c.done=true;c.miss=true}}
    B.i=k-4;if(B.i>=B_LEN){B.run=false;B.done=true;B.timers=[];const c=B.list.filter(x=>x.ok).length,pc=Math.round(c/B_LEN*100);
      const bk=bkey();if(!(st.best[bk]>=pc))st.best[bk]=pc;save();logAct('staff',B_LEN);render();return}
    render()}
  function beatAnswer(i,btn){const c=B.list[B.i];if(!B.run||!c||c.done)return;c.done=true;c.pick=i;c.ok=i===c.letter;
    btn.classList.add(c.ok?'good':'bad');stage.querySelectorAll('.answers .ans').forEach(b=>b.disabled=true);
    const sc=stage.querySelector('.bt-score');if(sc)sc.textContent=bScore()}
  function bScore(){const d=B.list.filter(x=>x.done),c=d.filter(x=>x.ok).length,m=d.filter(x=>x.miss).length;return `${Math.max(0,B.i+1)}/${B_LEN} · 맞음 ${c} · 틀림 ${d.length-c-m} · 놓침 ${m}`}
  function renderBeat(){
    if(B.run){const c=B.i>=0?B.list[B.i]:null;
      stage.append(el('div',{class:'bt-top'},el('span',{class:'bt-score','aria-live':'off'},c?bScore():'준비'),el('button',{class:'btn',onclick:stopBeat},'멈추기')));
      const paper=el('div',{class:'paper',style:'max-width:360px;margin:0 auto'});
      if(!c){stage.append(el('div',{class:'bt-count','aria-live':'assertive'},String(B.cnt)),el('p',{class:'note',style:'text-align:center'},'박에 맞춰 시작해요'));return}
      window.__STAFFQ=c.letter;stage.append(el('div',{class:'q',style:'text-align:center'},'다음 박 전에 이름을 누르세요'),paper);
      requestAnimationFrame(()=>drawScore(paper,{clef:c.clef,notes:[{keys:[c.key],d:'w'}],showTime:false,final:false,lineH:120}));
      const g=el('div',{class:'answers seven'});for(let i=0;i<7;i++){const b=el('button',{class:'ans',disabled:c.done},nameOf(i));b.onclick=()=>beatAnswer(i,b);g.append(b)}stage.append(g);return}
    if(B.done){const c=B.list.filter(x=>x.ok).length,m=B.list.filter(x=>x.miss).length,pc=Math.round(c/B_LEN*100),wrong=B.list.filter(x=>!x.ok);
      const nxt=B_BPMS.find(v=>v>st.bpm),prv=[...B_BPMS].reverse().find(v=>v<st.bpm);
      stage.append(el('h2',{class:'h3'},`빠르기 ${st.bpm}에서 ${pc}%`),el('p',{},`20개 중 ${c}개 맞음, 틀림 ${B_LEN-c-m}개, 놓침 ${m}개. `+(pc>=90?(nxt?`아주 좋아요! 빠르기를 ${nxt}로 올려 보세요.`:'가장 빠른 단계까지 해냈어요!'):pc>=70?'좋아요. 같은 빠르기로 한 번 더 해 보세요.':(prv?`조금 빨라요. ${prv}로 낮춰서 익혀 보세요.`:'천천히 여러 번 해 보면 금방 늘어요.'))));
      if(wrong.length){const paper=el('div',{class:'paper'});stage.append(el('p',{class:'note'},'놓치거나 틀린 음 (아래 이름이 정답)'),paper);
        const ws=wrong.slice(0,8);requestAnimationFrame(()=>drawScore(paper,{clef:ws[0].clef,notes:ws.filter(x=>x.clef===ws[0].clef).map(x=>({keys:[x.key],d:'q',lyric:nameOf(x.letter)})),showTime:false,final:false,lineH:120}))}
      const row=el('div',{class:'row'},el('button',{class:'btn primary',onclick:startBeat},'다시 하기'),shareBtn(`악보 박자 맞춰 읽기 빠르기 ${st.bpm}: ${c}/${B_LEN} (${pc}%) ${pc>=90?'🎯':pc>=70?'👍':'💪'} 너는 몇 개?`,'https://music.yoonjoosung.com/staff/','무료 악보 읽기 연습 · 윤주성 음악교실'));
      if(pc>=90&&nxt)row.append(el('button',{class:'btn',onclick:()=>{st.bpm=nxt;save();startBeat()}},`${nxt}로 올려서 하기`));
      stage.append(row);}
    else stage.append(el('p',{},'메트로놈 박마다 음표가 하나씩 바뀌어요. 다음 박이 오기 전에 이름을 누르세요. 네 박 세고 시작해서 20개를 읽어요.'));
    stage.append(el('div',{class:'ctl-row'},el('span',{class:'lbl'},'빠르기'),seg(B_BPMS.map(v=>[v,String(v)]),st.bpm,v=>{st.bpm=v;save();render()})));
    const best=st.best[bkey()];stage.append(el('p',{class:'note'},best!=null?`이 설정(빠르기 ${st.bpm}) 최고 기록 ${best}%`:'이 설정으로는 아직 기록이 없어요.'));
    if(!B.done)stage.append(el('div',{class:'row'},el('button',{class:'btn primary big',onclick:startBeat},'▶ 시작')))}
  function render(){stage.innerHTML='';if(st.mode==='beat'){renderBeat();return}if(!q)q=mk(null);const paper=el('div',{class:'paper',style:'max-width:360px;margin:0 auto'});stage.append(el('div',{class:'q',style:'text-align:center'},'이 음의 이름은?'),paper);
    requestAnimationFrame(()=>drawScore(paper,{clef:q.clef,notes:[{keys:[q.key],d:'w'}],showTime:false,final:false,lineH:120,highlight:q.done?{0:q.ok?'#1F8A55':'#C2413A'}:{}}));
    const g=el('div',{class:'answers seven'});for(let i=0;i<7;i++){const b=el('button',{class:'ans'+(q.done&&i===q.letter?' good':q.done&&i===q.pick&&!q.ok?' bad':''),disabled:q.done,onclick:()=>{q.done=true;q.pick=i;q.ok=i===q.letter;score.n++;logAct('staff');if(q.ok){score.c++;score.streak++}else score.streak=0;playEvents([{at:0,dur:1,notes:[q.midi]}]);render();if(q.ok)setTimeout(()=>{if(q.done&&q.ok&&document.body.contains(stage))next()},700)}},nameOf(i));g.append(b)}
    stage.append(g);
    if(q.done&&!q.ok)stage.append(el('div',{class:'feedback bad'},`정답은 ${nameOf(q.letter)} (${midiName(q.midi)})`));
    stage.append(el('div',{class:'row'},el('button',{class:'btn primary',onclick:next},'다음 음표'),el('button',{class:'btn',onclick:()=>playEvents([{at:0,dur:1,notes:[q.midi]}])},'소리 듣기')));
    stage.append(el('div',{class:'score'},el('span',{},'푼 문제 ',el('b',{},String(score.n))),el('span',{},'정답률 ',el('b',{},(score.n?Math.round(score.c/score.n*100):0)+'%')),el('span',{},'연속 ',el('b',{},String(score.streak)))));}
  function drawBasics(){basics.innerHTML='';basics.append(el('h2',{},'음표와 쉼표의 길이'),el('p',{class:'note'},'4/4박자에서 4분음표 하나가 한 박이에요. 점이 붙으면 원래 길이의 절반만큼 길어져요.'));
    const rows=[['온음표','w','4박'],['2분음표','h','2박'],['4분음표','q','1박'],['8분음표','8','1/2박'],['16분음표','16','1/4박']];
    const g=el('div',{class:'values'});
    rows.forEach(([n,d,b])=>{const pp=el('div',{class:'paper'});g.append(el('div',{class:'val'},el('div',{class:'val-h'},el('b',{},n),el('span',{class:'note'},b+' · 음표와 쉼표')),pp));
      requestAnimationFrame(()=>drawScore(pp,{clef:'percussion',notes:[{keys:['b/4'],d},{keys:['b/4'],d,rest:true}],showTime:false,final:false,lineH:90,minMeasure:100}))});
    basics.append(g);
    basics.append(el('h2',{},'높은음자리표와 낮은음자리표'),el('p',{class:'note'},'높은음자리표는 둘째 줄이 솔(G4), 낮은음자리표는 넷째 줄이 파(F3)예요. 두 악보 사이의 가운데 도(C4)는 덧줄 하나에 적어요.'));
    const p3=el('div',{class:'paper'}),p4=el('div',{class:'paper'});basics.append(p3,p4);
    const sc=(clef,o)=>[0,1,2,3,4,5,6,7].map(i=>({keys:[LETTERS[i%7]+'/'+(o+(i>6?1:0))],d:'q',lyric:SOLF[i%7]+' '+'CDEFGAB'[i%7]}));
    requestAnimationFrame(()=>{drawScore(p3,{clef:'treble',notes:sc('treble',4),time:[4,4],lineH:130,minMeasure:220});drawScore(p4,{clef:'bass',notes:sc('bass',2),time:[4,4],lineH:130,minMeasure:220})});}
  const onKey=e=>{const n=parseInt(e.key,10);if(n>=1&&n<=7){const b=document.querySelectorAll('.answers.seven .ans')[n-1];if(b&&!b.disabled)b.click()}if(e.code==='Space'){e.preventDefault();if(st.mode==='beat'){B.run?stopBeat():startBeat()}else next()}};
  document.addEventListener('keydown',onKey);
  controls();next();drawBasics();
  return()=>{B.run=false;B.timers.forEach(clearTimeout);document.removeEventListener('keydown',onKey)};
});

// ===== metronome =====
const METRO_PATS={1:[['none','없음',[1]]],2:[['first','첫 박',[3,1]],['none','없음',[1,1]]],3:[['first','첫 박',[3,1,1]],['none','없음',[1,1,1]]],
  4:[['first','첫 박',[3,1,1,1]],['back','2·4박',[1,3,1,3]],['none','없음',[1,1,1,1]]],5:[['32','3+2',[3,1,1,2,1]],['23','2+3',[3,1,2,1,1]],['none','없음',[1,1,1,1,1]]],
  6:[['68','1·4박',[3,1,1,2,1,1]],['none','없음',[1,1,1,1,1,1]]],7:[['223','2+2+3',[3,1,2,1,2,1,1]],['322','3+2+2',[3,1,1,2,1,2,1]],['232','2+3+2',[3,1,2,1,1,2,1]]]};
const METRO_LV=['쉼','보통','중간 강세','강세'];
function metroLvOf(st,n){const a=st.lv&&st.lv[n];if(Array.isArray(a)&&a.length===Math.max(1,n))return a;const P=METRO_PATS[n]||METRO_PATS[4];return (st.accent===false?P[P.length-1]:P[0])[2].slice()}
const METRO_METERS=[[2,'2/4'],[3,'3/4'],[4,'4/4'],[5,'5/4'],[6,'6/8'],[7,'7/8'],[1,'박 없음']];
// small metronome shown on practice pages (sight-singing, staff reading); shares settings with the metronome page
function miniMetro(){const load=()=>{const st=Object.assign({bpm:90,beats:4,sub:1,accent:true,lv:{}},LS.get('mc_metro',{}));if(!st.lv||typeof st.lv!=='object')st.lv={};return st};
  let st=load(),running=false,nextT=0,beat=0,subI=0,timer=0,raf=0,queue=[];
  const save=()=>{const cur=LS.get('mc_metro',{});cur.bpm=st.bpm;cur.beats=st.beats;LS.set('mc_metro',cur)};
  const n=()=>Math.max(1,st.beats);
  const dot=el('span',{class:'mm-dot','aria-hidden':'true'}),bpmEl=el('output',{class:'mm-bpm','aria-live':'off'});
  const play=el('button',{class:'btn mm-play','aria-pressed':'false'},'▶ 메트로놈');
  const sel=el('select',{class:'mm-sel','aria-label':'박자'});METRO_METERS.forEach(([v,l])=>sel.append(el('option',{value:v},l)));
  const msg=el('span',{class:'mm-msg','aria-live':'polite'});
  function setBpm(b){st.bpm=Math.max(30,Math.min(260,Math.round(b)));bpmEl.textContent=st.bpm;save()}
  function pulse(){const spb=60/st.bpm;return st.beats===6?spb/3:st.beats===7?spb/2:spb/st.sub}
  function schedule(){while(nextT<ctx.currentTime+.12){const isBeat=subI===0,L=metroLvOf(st,n());
      if(isBeat){metroClick(nextT,n()===1?1:L[beat],false);queue.push({t:nextT,b:beat,lv:L[beat]})}else metroClick(nextT,1,true);
      const sub=(st.beats===6||st.beats===7)?1:st.sub;const dt=pulse();subI++;if(subI>=sub){subI=0;beat=(beat+1)%n()}nextT+=dt}
    timer=setTimeout(schedule,25)}
  function paint(){const now=ctx.currentTime;while(queue.length&&queue[0].t<=now){const q=queue.shift();dot.className='mm-dot on'+(q.lv===3?' acc':'');setTimeout(()=>dot.className='mm-dot',90)}raf=requestAnimationFrame(paint)}
  function start(){audio();st=Object.assign(load(),{bpm:st.bpm,beats:st.beats});running=true;beat=0;subI=0;queue=[];nextT=ctx.currentTime+.08;schedule();paint();play.textContent='■ 멈추기';play.setAttribute('aria-pressed','true');msg.textContent=''}
  function stop(why){if(!running)return;running=false;clearTimeout(timer);cancelAnimationFrame(raf);dot.className='mm-dot';play.textContent='▶ 메트로놈';play.setAttribute('aria-pressed','false');
    msg.textContent=why==='mic'?'마이크를 켜서 메트로놈을 멈췄어요':''}
  play.onclick=()=>running?stop():start();
  sel.value=String(st.beats);sel.onchange=()=>{st.beats=+sel.value;beat=0;subI=0;save()};
  const box=el('div',{class:'mini-metro',role:'group','aria-label':'메트로놈'},play,
    el('div',{class:'mm-tempo'},el('button',{class:'mm-r','aria-label':'4 느리게',onclick:()=>setBpm(st.bpm-4)},'−'),dot,bpmEl,el('span',{class:'mm-u'},'BPM'),el('button',{class:'mm-r','aria-label':'4 빠르게',onclick:()=>setBpm(st.bpm+4)},'+')),
    sel,el('a',{class:'mm-more',href:'#metronome'},'강세·설정'),msg);
  setBpm(st.bpm);window.__miniStop=stop;window.__MINI={start,stop,st:()=>st};
  return box}

function metroClick(when,lv,sub){if(lv<=0)return;// lv 3 strong, 2 medium, 1 normal; sub = subdivision tick (different timbre)
  const o=ctx.createOscillator(),g=ctx.createGain(),f=ctx.createBiquadFilter();
  if(sub){o.type='triangle';o.frequency.value=2637;f.type='highpass';f.frequency.value=1500;
    g.gain.setValueAtTime(0,when);g.gain.linearRampToValueAtTime(.16,when+.001);g.gain.exponentialRampToValueAtTime(.0005,when+.025)}
  else{const fr=[0,1175,1480,1760][lv],v=[0,.3,.42,.52][lv];o.type='square';o.frequency.value=fr;f.type='bandpass';f.frequency.value=fr*1.4;f.Q.value=2;
    g.gain.setValueAtTime(0,when);g.gain.linearRampToValueAtTime(v,when+.001);g.gain.exponentialRampToValueAtTime(.0005,when+(lv===3?.07:.05))}
  o.connect(f);f.connect(g);g.connect(master);o.start(when);o.stop(when+.08);}
view('metronome','메트로놈',main=>{
  const st=Object.assign({bpm:90,beats:4,sub:1,accent:true,lv:{},ramp:false,rStep:2,rEvery:4,rTo:140,gap:false,gOn:2,gOff:2,slots:[null,null,null]},LS.get('mc_metro',{}));
  if(!Array.isArray(st.slots)||st.slots.length!==3)st.slots=[null,null,null];const save=()=>LS.set('mc_metro',st);
  if(!st.lv||typeof st.lv!=='object')st.lv={};
  const lvOf=n=>{const a=st.lv[n];if(Array.isArray(a)&&a.length===Math.max(1,n))return a;const P=METRO_PATS[n];return (st.accent===false?P[P.length-1]:P[0])[2].slice()};
  let running=false,nextT=0,beat=0,subI=0,timer=0,queue=[],raf=0,taps=[],wake=null,bars=0,fromBpm=0;
  main.append(pageHead('메트로놈','빠르기와 박자를 정하고 시작하세요. 박 동그라미를 누르면 강세를 바꿀 수 있고, 연습용으로 점점 빠르게 할 수도 있어요.',null));
  const p=el('div',{class:'panel metro'});main.append(p);
  const TEMPO=[[40,'Grave'],[60,'Largo'],[66,'Larghetto'],[76,'Adagio'],[108,'Andante'],[120,'Moderato'],[156,'Allegro'],[176,'Vivace'],[200,'Presto'],[999,'Prestissimo']];
  const tName=b=>{for(const[x,n]of TEMPO)if(b<x)return n;return'Prestissimo'};
  const bpmEl=el('div',{class:'bpm'}),nameEl=el('div',{class:'note'}),dots=el('div',{class:'dots',role:'group','aria-label':'박별 강세'});
  const rampEl=el('p',{class:'m-ramp-st','aria-live':'polite'}),gapEl=el('p',{class:'m-gap-st'});
  const slider=el('input',{type:'range',min:30,max:260,value:st.bpm,id:'bpm-range','aria-label':'빠르기'});
  slider.oninput=()=>setBpm(+slider.value);
  function setBpm(b){st.bpm=Math.max(30,Math.min(260,Math.round(b)));slider.value=st.bpm;bpmEl.textContent=st.bpm;nameEl.textContent=tName(st.bpm)+' · BPM'+(st.beats===6?' (점4분)':'');save()}
  const startBtn=el('button',{class:'btn primary big',onclick:()=>running?stop():start()},'시작');
  p.append(el('div',{class:'bpm-row'},el('button',{class:'round',onclick:()=>setBpm(st.bpm-1),'aria-label':'1 느리게'},'−'),el('div',{class:'bpm-box'},bpmEl,nameEl),el('button',{class:'round',onclick:()=>setBpm(st.bpm+1),'aria-label':'1 빠르게'},'+')),
    slider,dots,el('p',{class:'m-dot-hint'},'동그라미를 누를 때마다 강세 → 중간 → 보통 → 쉼'),el('div',{class:'row center'},startBtn,el('button',{class:'btn big',onclick:tap},'탭으로 빠르기 재기')),rampEl,gapEl);
  const opts=el('div');p.append(opts);
  const slotsEl=el('div',{class:'panel m-slots'});main.append(slotsEl);
  const n=()=>Math.max(1,st.beats);
  function drawOpts(){opts.innerHTML='';
    opts.append(el('div',{class:'ctl-row'},el('span',{class:'lbl'},'박자'),seg([[2,'2/4'],[3,'3/4'],[4,'4/4'],[5,'5/4'],[6,'6/8'],[7,'7/8'],[1,'박 없음']],st.beats,v=>{st.beats=v;save();drawOpts();drawDots();setBpm(st.bpm)})));
    if(st.beats===6||st.beats===7)opts.append(el('div',{class:'ctl-row'},el('span',{class:'lbl'},'쪼개기'),el('span',{class:'m-note'},st.beats===6?'8분음표 6개를 세요. 빠르기는 점4분음표 기준이에요.':'8분음표 7개를 세요. 빠르기는 4분음표 기준이에요.')));
    else opts.append(el('div',{class:'ctl-row'},el('span',{class:'lbl'},'쪼개기'),seg([[1,'♩'],[2,'♪♪'],[3,'셋잇단'],[4,'16분']],st.sub,v=>{st.sub=v;save();drawOpts()})));
    const P=METRO_PATS[n()],cur=lvOf(n()).join(),hit=P.find(x=>x[2].join()===cur);
    if(P.length>1)opts.append(el('div',{class:'ctl-row'},el('span',{class:'lbl'},'강세'),seg(P.map(x=>[x[0],x[1]]),hit?hit[0]:'',v=>{st.lv[n()]=P.find(x=>x[0]===v)[2].slice();save();drawOpts();drawDots()}),hit?'':el('span',{class:'m-note'},'직접 정함')));
    const rr=el('div',{class:'ctl-row'},el('span',{class:'lbl'},'점점 빠르게'),seg([[false,'끄기'],[true,'켜기']],st.ramp,v=>{st.ramp=v;if(v&&st.rTo<=st.bpm)st.rTo=Math.min(260,st.bpm+20);save();drawOpts();rampStatus()}));opts.append(rr);
    if(st.ramp){const to=el('input',{type:'number',min:31,max:260,value:st.rTo,id:'ramp-to',class:'m-num',inputmode:'numeric'});
      to.onchange=()=>{st.rTo=Math.max(31,Math.min(260,Math.round(+to.value||st.rTo)));to.value=st.rTo;save();rampStatus()};
      opts.append(el('div',{class:'ctl-row'},el('span',{class:'lbl'},'올리는 폭'),seg([[1,'+1'],[2,'+2'],[4,'+4'],[5,'+5']],st.rStep,v=>{st.rStep=v;save();drawOpts();rampStatus()})),
        el('div',{class:'ctl-row'},el('span',{class:'lbl'},'몇 마디마다'),seg([[1,'1'],[2,'2'],[4,'4'],[8,'8']],st.rEvery,v=>{st.rEvery=v;save();drawOpts();rampStatus()})),
        el('div',{class:'ctl-row'},el('label',{class:'lbl',for:'ramp-to'},'목표 빠르기'),to,el('span',{class:'m-note'},'에 닿으면 멈춰요')))}
    opts.append(el('div',{class:'ctl-row'},el('span',{class:'lbl'},'소리 빼기'),seg([[false,'끄기'],[true,'켜기']],st.gap,v=>{st.gap=v;save();drawOpts();gapStatus()})));
    if(st.gap)opts.append(el('div',{class:'ctl-row'},el('span',{class:'lbl'},'들리는 마디'),seg([[1,'1'],[2,'2'],[4,'4']],st.gOn,v=>{st.gOn=v;save();drawOpts();gapStatus()})),
      el('div',{class:'ctl-row'},el('span',{class:'lbl'},'조용한 마디'),seg([[1,'1'],[2,'2'],[4,'4']],st.gOff,v=>{st.gOff=v;save();drawOpts();gapStatus()})));}
  function gapStatus(muted){if(!st.gap){gapEl.textContent='';gapEl.classList.remove('mute');return}
    if(!running){gapEl.textContent=`${st.gOn}마디 들리고 ${st.gOff}마디 조용해요. 조용할 때 속으로 박을 세고, 소리가 돌아올 때 맞는지 확인하세요.`;gapEl.classList.remove('mute');return}
    gapEl.textContent=muted?'조용한 마디: 속으로 세세요':'들리는 마디';gapEl.classList.toggle('mute',!!muted)}
  const desc=o=>`${o.bpm} · ${({1:'박 없음',6:'6/8',7:'7/8'})[o.beats]||o.beats+'/4'}${o.ramp?' · 점점 빠르게':''}${o.gap?' · 소리 빼기':''}`;
  function drawSlots(){slotsEl.innerHTML='';slotsEl.append(el('h2',{class:'m-slots-h'},'내 설정 3칸'),el('p',{class:'m-note'},'곡마다 쓰는 빠르기·박자·강세를 저장해 두고 한 번에 불러오세요.'));
    const KEYS=['bpm','beats','sub','ramp','rStep','rEvery','rTo','gap','gOn','gOff'];
    st.slots.forEach((o,i)=>{const load=el('button',{class:'btn m-slot-load',disabled:o?null:'','aria-label':o?`${i+1}번 불러오기: ${desc(o)}`:`${i+1}번 비어 있음`},el('b',{},`${i+1}`),' ',o?desc(o):'비어 있음');
      load.onclick=()=>{if(!o)return;KEYS.forEach(k=>{if(o[k]!==undefined)st[k]=o[k]});if(o.lv)st.lv[o.beats]=o.lv.slice();const was=running;if(was)stop();save();setBpm(st.bpm);drawOpts();drawDots();rampStatus();gapStatus();drawSlots();flash(`${i+1}번 설정을 불러왔어요`);if(was)start()};
      const sv=el('button',{class:'btn','aria-label':`지금 설정을 ${i+1}번에 저장`},'저장');
      sv.onclick=()=>{const o2={};KEYS.forEach(k=>o2[k]=st[k]);o2.lv=lvOf(n()).slice();st.slots[i]=o2;save();drawSlots();flash(`${i+1}번에 저장했어요`)};
      slotsEl.append(el('div',{class:'m-slot'},load,sv))});
    slotsEl.append(slotMsg)}
  const slotMsg=el('p',{class:'m-note','aria-live':'polite'});let flashT=0;
  function flash(t){slotMsg.textContent=t;clearTimeout(flashT);flashT=setTimeout(()=>slotMsg.textContent='',2500)}
  function rampStatus(msg){if(msg!==undefined){rampEl.textContent=msg;return}
    if(!st.ramp){rampEl.textContent='';return}
    if(!running){rampEl.textContent=`${st.rEvery}마디마다 +${st.rStep}, ${st.rTo}까지 올려요.`;return}
    const left=st.rEvery-(bars%st.rEvery);rampEl.textContent=st.bpm>=st.rTo?`목표 ${st.rTo}에 닿았어요.`:`다음 +${st.rStep}까지 ${left}마디 · 목표 ${st.rTo}`}
  function drawDots(){dots.innerHTML='';const L=lvOf(n());
    L.forEach((lv,i)=>{const d=el('button',{class:'m-dot l'+lv,'aria-label':`${i+1}박: ${METRO_LV[lv]}`});
      d.onclick=()=>{const a=lvOf(n());a[i]=a[i]===0?3:a[i]-1;st.lv[n()]=a;save();drawDots();drawOpts()};dots.append(d)})}
  function pulse(){const spb=60/st.bpm;return st.beats===6?spb/3:st.beats===7?spb/2:spb/st.sub}
  function schedule(){const ahead=.12;
    while(nextT<ctx.currentTime+ahead){const isBeat=subI===0,L=lvOf(n());const muted=st.gap&&(bars%(st.gOn+st.gOff))>=st.gOn;
      if(isBeat){if(!muted)metroClick(nextT,n()===1?1:L[beat],false);queue.push({t:nextT,b:beat,m:muted})}else if(!muted)metroClick(nextT,1,true);
      const sub=(st.beats===6||st.beats===7)?1:st.sub;const dt=pulse();subI++;
      if(subI>=sub){subI=0;beat=(beat+1)%n();
        if(beat===0){bars++;if(st.ramp&&bars%st.rEvery===0&&st.bpm<st.rTo)setBpm(Math.min(st.rTo,st.bpm+st.rStep));queue.push({t:nextT+dt,r:1})}}
      nextT+=dt;}
    timer=setTimeout(schedule,25);}
  function paint(){const now=ctx.currentTime;while(queue.length&&queue[0].t<=now){const q=queue.shift();if(q.r){rampStatus();continue}dots.classList.toggle('mute',!!q.m);if(st.gap&&(q.b===0||n()===1))gapStatus(q.m);[...dots.children].forEach((d,i)=>d.classList.toggle('on',!q.m&&i===q.b))}raf=requestAnimationFrame(paint)}
  async function start(){audio();running=true;beat=0;subI=0;bars=0;fromBpm=st.bpm;nextT=ctx.currentTime+.08;queue=[];schedule();paint();startBtn.textContent='정지';rampStatus();gapStatus(false);
    try{wake=await navigator.wakeLock?.request('screen')}catch(e){}}
  function stop(){if(!running)return;running=false;clearTimeout(timer);cancelAnimationFrame(raf);startBtn.textContent='시작';[...dots.children].forEach(d=>d.classList.remove('on'));dots.classList.remove('mute');gapStatus();try{wake&&wake.release()}catch(e){}
    if(st.ramp&&st.bpm!==fromBpm){const f=fromBpm;rampStatus(`${f} → ${st.bpm}까지 올렸어요.`);rampEl.append(' ',el('button',{class:'btn',onclick:()=>{setBpm(f);rampStatus()}},`처음 빠르기(${f})로`))}else rampStatus()}
  function tap(){const t=performance.now();taps=taps.filter(x=>t-x<2500);taps.push(t);if(taps.length>=2){const d=(taps[taps.length-1]-taps[0])/(taps.length-1);setBpm(60000/d)}}
  const onKey=e=>{if(e.target.matches&&e.target.matches('input[type=number]'))return;if(e.code==='Space'){e.preventDefault();running?stop():start()}if(e.key==='t'||e.key==='T')tap();if(e.key==='ArrowUp')setBpm(st.bpm+1);if(e.key==='ArrowDown')setBpm(st.bpm-1)};
  document.addEventListener('keydown',onKey);
  setBpm(st.bpm);drawOpts();drawDots();rampStatus();gapStatus();drawSlots();
  window.__METRO={st,lvOf,pulse,bars:()=>bars};
  return()=>{stop();document.removeEventListener('keydown',onKey)};
});

// ===== tuner =====
// instrument presets: open strings (MIDI); chromatic = any note
const TUNINGS={chrom:{ko:'자동(모든 음)',s:[]},guitar:{ko:'기타',s:[['6번 E2',40],['5번 A2',45],['4번 D3',50],['3번 G3',55],['2번 B3',59],['1번 E4',64]]},
 bass:{ko:'베이스',fold:true,note:'베이스 낮은 줄은 마이크가 잘 못 잡아서, 한 옥타브 위 소리(배음)로도 맞춰 줘요.',s:[['4번 E1',28],['3번 A1',33],['2번 D2',38],['1번 G2',43]]},uke:{ko:'우쿨렐레',s:[['4번 G4',67],['3번 C4',60],['2번 E4',64],['1번 A4',69]]},
 violin:{ko:'바이올린',s:[['G3',55],['D4',62],['A4',69],['E5',76]]},cello:{ko:'첼로',s:[['C2',36],['G2',43],['D3',50],['A3',57]]}};
function tunerView(main,fixed){
  const st=Object.assign({a4:440,names:'en',inst:'chrom',refTone:'tone',refMode:'hold'},LS.get('mc_tuner',{}));if(fixed)st.inst=fixed;if(!TUNINGS[st.inst])st.inst='chrom';st.a4=Math.max(415,Math.min(466,st.a4|0||440));const save=()=>LS.set('mc_tuner',st);
  let on=false,smooth=null,refNodes=null,hist=[],lastT=0,fade=0,done=new Set(),hold=null,tunedAt=null;// tunedAt: log one finished tuning per instrument per visit
  main.append(fixed?pageHead(TUNINGS[fixed].ko+' 튜너',`마이크를 켜고 줄을 하나씩 튕기면 가장 가까운 줄을 찾아 높은지 낮은지 알려 줘요. 표준 튜닝: ${TUNINGS[fixed].s.map(x=>x[0].split(' ').pop()).join(' ')}`,['튜너','#tuner']):pageHead('튜너','마이크로 소리를 듣고 음 높이를 알려줘요. 악기를 고르면 가장 가까운 줄을 찾아 맞춰 줘요.',null));
  const p=el('div',{class:'panel tuner'});main.append(p);
  const target=el('div',{class:'t-target'},''),note=el('div',{class:'t-note','aria-live':'polite'},'–'),hz=el('div',{class:'note'},'마이크를 켜 주세요'),needle=el('div',{class:'needle'});
  const meter=el('div',{class:'meter'},el('div',{class:'scale',html:'<span>-50</span><span>-25</span><span>0</span><span>+25</span><span>+50</span>'}),el('div',{class:'track'},el('div',{class:'zone'}),needle));
  const cents=el('div',{class:'t-cents'},''),hint=el('div',{class:'t-hint'},'');
  const btn=el('button',{class:'btn primary big',onclick:()=>on?off():go()},'🎤 마이크 켜기');const msg=el('p',{class:'note'});
  const strings=el('div',{class:'t-strings',role:'group','aria-label':'줄 기준음'}),prog=el('div',{class:'t-prog','aria-live':'polite'});
  p.append(target,note,cents,meter,hint,hz,strings,prog,el('div',{class:'row center'},btn),msg);
  const opts=el('div',{class:'panel'});main.append(opts);
  const nm=m=>(st.names==='ko'?PC_KO:PC_EN)[((m%12)+12)%12]+(st.names==='en'?(Math.floor(m/12)-1):'');
  function drawStrings(){strings.innerHTML='';const T=TUNINGS[st.inst];strings.hidden=!T.s.length;if(T.note)strings.append(el('p',{class:'note t-fold'},T.note));
    T.s.forEach(([l,m])=>strings.append(el('button',{class:'tog t-str','data-m':m,'aria-pressed':'false',onclick:e=>ref(m,e.currentTarget),title:'기준음 듣기'},el('span',{class:'t-ck','aria-hidden':'true'},'✓'),l)));markStrings()}
  // per-string progress: a string counts as tuned after ~0.4s within ±5 cents, and loses its check if it drifts past ±12
  function markStrings(){const T=TUNINGS[st.inst];if(!T.s.length){prog.hidden=true;return}prog.hidden=false;
    const nx=T.s.find(x=>!done.has(x[1]));
    strings.querySelectorAll('.t-str').forEach(b=>{const m=+b.dataset.m,l=T.s.find(x=>x[1]===m)[0];b.classList.toggle('done',done.has(m));b.classList.toggle('next',!!nx&&nx[1]===m);b.setAttribute('aria-label',l+(done.has(m)?' (맞춤)':'')+' 기준음 듣기')});
    prog.innerHTML='';
    if(!nx){prog.append(el('span',{class:'t-all'},`모든 줄을 맞췄어요 (${T.s.length}/${T.s.length})`),el('button',{class:'btn',onclick:()=>{done.clear();hold=null;markStrings()}},'처음부터 다시'),shareBtn(`무료 ${T.ko} 튜너로 ${T.s.length}줄 다 맞췄어요 🎸`,'https://music.yoonjoosung.com'+((window.PATHS&&PATHS['tuner-'+st.inst])||'/tuner/'),'설치 없는 온라인 튜너 · 윤주성 음악교실'));return}
    prog.append(el('span',{},`맞춘 줄 ${done.size}/${T.s.length}`),el('span',{class:'t-nx'},`다음: ${nx[0]}`));
    if(done.size)prog.append(el('button',{class:'btn',onclick:()=>{done.clear();hold=null;markStrings()}},'체크 지우기'))}
  function track(m,c){const now=performance.now(),ok=Math.abs(c)<=5,bad=Math.abs(c)>12;
    if(!hold||hold.m!==m||hold.ok!==ok||(!ok&&!bad)){hold={m,ok,t:now};if(!ok&&!bad)return}
    if(now-hold.t<400)return;
    if(ok&&!done.has(m)){done.add(m);const T=TUNINGS[st.inst];if(T.s.length&&T.s.every(([,x])=>done.has(x))&&tunedAt!==st.inst){tunedAt=st.inst;logAct('tuner')}markStrings()}else if(bad&&done.has(m)){done.delete(m);markStrings()}}
  function drawOpts(){opts.innerHTML='';
    opts.append(el('div',{class:'ctl-row'},el('span',{class:'lbl'},'악기'),seg(Object.entries(TUNINGS).map(([k,v])=>[k,v.ko]),st.inst,v=>{st.inst=v;save();stopRef();done.clear();hold=null;drawOpts();drawStrings();reset()})));
    opts.append(el('div',{class:'ctl-row'},el('span',{class:'lbl'},'기준 A4'),el('div',{class:'seg'},el('button',{class:'tog','aria-label':'기준음 1Hz 내리기',onclick:()=>{st.a4=Math.max(415,st.a4-1);save();drawOpts()}},'−'),el('span',{class:'a4','aria-live':'polite'},st.a4+' Hz'),el('button',{class:'tog','aria-label':'기준음 1Hz 올리기',onclick:()=>{st.a4=Math.min(466,st.a4+1);save();drawOpts()}},'+')),
      seg([[440,'440'],[442,'442'],[443,'443'],[445,'445']],st.a4,v=>{st.a4=v;save();drawOpts()})));
    opts.append(el('p',{class:'note'},'보통 440Hz, 오케스트라·합창은 442~443Hz를 많이 써요.'));
    opts.append(el('div',{class:'ctl-row'},el('span',{class:'lbl'},'음 이름'),seg([['en','C D E'],['ko','도 레 미']],st.names,v=>{st.names=v;save();drawOpts();drawStrings()})));
    opts.append(el('h2',{},'기준음 틀기'),
      el('div',{class:'ctl-row'},el('span',{class:'lbl'},'소리'),seg([['tone','전자음'],['piano','피아노']],st.refTone,v=>{st.refTone=v;save();stopRef();drawOpts()})),
      el('div',{class:'ctl-row'},el('span',{class:'lbl'},'울리기'),seg([['hold','계속'],['once','한 번']],st.refMode,v=>{st.refMode=v;save();stopRef();drawOpts()})),
      el('p',{class:'note'},(st.refMode==='hold'?(st.refTone==='piano'?'누르면 피아노로 2초쯤마다 다시 쳐 주고, 한 번 더 누르면 멈춰요.':'누르면 계속 울리고, 한 번 더 누르면 멈춰요.'):'누르면 한 번만 울리고 저절로 멈춰요.')+' 악기를 고르면 위에 줄별 기준음 버튼이 생겨요.'));
    const g=el('div',{class:'refgrid'});[['A4',69],['C4',60],['B♭3 (관악)',58],['F4 (호른)',65],['E♭4 (알토 색소폰)',63]].forEach(([l,m])=>g.append(el('button',{class:'tog','aria-pressed':'false',onclick:e=>ref(m,e.currentTarget)},l)));
    opts.append(g);}
  function stopRef(){if(refNodes){clearInterval(refNodes.iv);clearTimeout(refNodes.to);const t=ctx.currentTime;try{refNodes.g.gain.cancelScheduledValues(t);refNodes.g.gain.setValueAtTime(refNodes.g.gain.value,t);refNodes.g.gain.linearRampToValueAtTime(0,t+.04)}catch(e){}
      refNodes.o.forEach(o=>{try{o.stop(t+.05)}catch(e){}});refNodes.btn.setAttribute('aria-pressed','false');refNodes=null}}
  // piano reference: the nearest Salamander sample, retuned to the chosen A4 (442 etc.) with a fractional playback rate
  function pianoStrike(mf,g){let s=SAMPLES[0];for(const x of SAMPLES)if(Math.abs(x-mf)<Math.abs(s-mf))s=x;const b=BUF[s];if(!b)return null;
    const src=ctx.createBufferSource();src.buffer=b;src.playbackRate.value=Math.pow(2,(mf-s)/12);const v=ctx.createGain();v.gain.value=(NORM[s]||1)*2.6;src.connect(v);v.connect(g);src.start();return src}
  async function ref(m,b){audio();const was=refNodes&&refNodes.m===m&&refNodes.btn===b;stopRef();if(was)return;
    if(st.refTone==='piano'){const mf=m+12*Math.log2(st.a4/440),g=ctx.createGain();g.connect(master);const node={m,o:[],g,btn:b};refNodes=node;b.setAttribute('aria-pressed','true');
      await Promise.race([loadPiano(),new Promise(r=>setTimeout(r,4000))]);if(refNodes!==node)return;
      const strike=()=>{const src=pianoStrike(mf,g);if(src){node.o.push(src);if(node.o.length>3)node.o.shift()}};
      g.gain.value=1;strike();if(!node.o.length){stopRef();st.refTone='tone';save();drawOpts();return ref(m,b)}
      if(st.refMode==='hold')node.iv=setInterval(strike,1800);else node.to=setTimeout(()=>{if(refNodes===node)stopRef()},2600);return}
    const f=st.a4*Math.pow(2,(m-69)/12),t=ctx.currentTime;const g=ctx.createGain();g.connect(master);const o1=ctx.createOscillator();o1.frequency.value=f;
    // low strings (bass, cello, guitar 6th) sit below what phone speakers play, so they get a brighter, filtered saw:
    // the overtones carry the pitch even when the fundamental is inaudible. Short fades stop start/stop clicks.
    let lvl=.18;if(f<150){o1.type='sawtooth';const lp=ctx.createBiquadFilter(),hp=ctx.createBiquadFilter();lp.type='lowpass';lp.frequency.value=1800;lp.Q.value=.4;hp.type='highpass';hp.frequency.value=160;hp.Q.value=.5;o1.connect(hp);hp.connect(lp);lp.connect(g);lvl=.11}else{o1.type='triangle';o1.connect(g)}
    g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(lvl,t+.02);o1.start(t);
    refNodes={m,o:[o1],g,btn:b};b.setAttribute('aria-pressed','true');if(st.refMode==='once'){const node=refNodes;node.to=setTimeout(()=>{if(refNodes===node)stopRef()},2000)}}
  function reset(){smooth=null;hist=[];note.textContent='–';cents.textContent='';hint.textContent='';target.textContent='';needle.style.left='50%';p.classList.remove('intune','stale')}
  // steadier needle: median of the last 5 readings, then smoothing that follows fast when the pitch really moves
  function show(f){const now=performance.now();
    if(f<0){hold=null;if(smooth!=null&&now-lastT>700&&!p.classList.contains('stale')){p.classList.add('stale');hz.textContent='소리를 내 주세요'}hist=[];return}
    lastT=now;p.classList.remove('stale');const m=69+12*Math.log2(f/st.a4);hist.push(m);if(hist.length>5)hist.shift();
    const med=[...hist].sort((a,b)=>a-b)[hist.length>>1];if(smooth==null||Math.abs(med-smooth)>.6)smooth=med;else{const a=Math.abs(med-smooth)>.15?.35:.15;smooth=smooth*(1-a)+med*a}
    const T=TUNINGS[st.inst];let ref_=Math.round(smooth),lab='',cur=smooth;
    if(T.s.length){let best=null;for(const sh of T.fold?[0,-12,-24]:[0])for(const[l,sm]of T.s){const v=smooth+sh;if(best==null||Math.abs(v-sm)<Math.abs(best[2]-best[1]))best=[l,sm,v]}ref_=best[1];lab=best[0];cur=best[2];
      strings.querySelectorAll('.t-str').forEach(b=>b.classList.toggle('near',+b.dataset.m===ref_))}
    const c=Math.round((cur-ref_)*100);const far=Math.abs(c)>300;if(T.s.length&&!far)track(ref_,c);
    target.textContent=T.s.length?(far?'가장 가까운 줄: ':'')+lab:'';note.textContent=nm(T.s.length&&!far?ref_:Math.round(smooth));
    const cc=Math.max(-50,Math.min(50,c));cents.textContent=(c>0?'+':'')+c+' 센트';needle.style.left=(50+cc)+'%';
    const ok=Math.abs(c)<=5;p.classList.toggle('intune',ok);
    hint.textContent=ok?'딱 맞아요':Math.abs(c)>50?(c>0?'많이 높아요 · 줄을 풀어 주세요':'많이 낮아요 · 줄을 감아 주세요'):(c>0?'조금 높아요':'조금 낮아요');
    if(!T.s.length)hint.textContent=ok?'딱 맞아요':(c>0?'조금 높아요':'조금 낮아요');
    hz.textContent=f.toFixed(1)+' Hz'}
  async function go(){try{msg.textContent='';reset();await startMic(show);on=true;btn.textContent='마이크 끄기';}catch(e){msg.textContent=MIC_MSG}}
  function off(){stopMic();on=false;btn.textContent='🎤 마이크 켜기';hz.textContent='마이크를 켜 주세요'}
  window.__TUNER=f=>show(f);
  drawOpts();drawStrings();
  return()=>{off();stopRef();delete window.__TUNER};
}
view('tuner','튜너',main=>tunerView(main));
[['guitar','기타'],['uke','우쿨렐레'],['violin','바이올린'],['bass','베이스'],['cello','첼로']].forEach(([k,n])=>view('tuner-'+k,n+' 튜너',main=>tunerView(main,k)));

// ===== pages: home, practice hub, genres, terms, about =====
const ICON={ // simple line icons (24x24)
 rhythm:'<path d="M6 18V6l12-2v12"/><circle cx="4" cy="18" r="2"/><circle cx="16" cy="16" r="2"/>',
 interval:'<path d="M4 17h4V7h4v6h4V4h4"/>',
 chord:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M8 4v10M12 4v10M16 4v10"/>',
 scale:'<path d="M3 20h4v-4h4v-4h4V8h4V4"/>',
 sing:'<path d="M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3z"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
 staff:'<path d="M3 6h18M3 10h18M3 14h18M3 18h18"/><circle cx="9" cy="14" r="2.2" fill="currentColor"/>',
 metro:'<path d="M9 3h6l4 18H5z"/><path d="M12 15l5-9"/>',
 tuner:'<path d="M4 16a8 8 0 0 1 16 0"/><path d="M12 16l4-6"/>',
 book:'<path d="M4 4h7a3 3 0 0 1 3 3v13a2 2 0 0 0-2-2H4z"/><path d="M20 4h-4a3 3 0 0 0-3 3"/>',
 genre:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5"/>',
 person:'<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
 ear:'<path d="M6 10a6 6 0 1 1 12 0c0 4-4 5-4 8a3 3 0 0 1-6 0"/><path d="M10 10a2 2 0 1 1 4 0"/>',
 chart:'<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
 steps:'<path d="M3 20h5v-5h5v-5h5V5h3"/><path d="M17 2l1 2 2 .3-1.5 1.4.4 2.1-1.9-1-1.9 1 .4-2.1L14 4.3 16 4z"/>',
 keys:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M8 4v16M13 4v16M18 4v16"/><path d="M6.5 4v8h3V4M16.5 4v8h3V4" fill="currentColor"/>',
 redo:'<path d="M4 12a8 8 0 1 0 2.4-5.7"/><path d="M4 4v4h4"/><path d="M9 12l2 2 4-4"/>',
 spark:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/><path d="M12 13l1 2 2 .3-1.5 1.4.4 2-1.9-1-1.9 1 .4-2L9 15.3l2-.3z"/>',
 target:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5"/>',
 cap:'<path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11v5c3 2.5 9 2.5 12 0v-5"/><path d="M22 9v6"/>',
 prog:'<rect x="2" y="7" width="5" height="10" rx="1"/><rect x="17" y="7" width="5" height="10" rx="1"/><path d="M8 12h8M13 9l3 3-3 3"/>',
 inv:'<path d="M7 4v16M7 20l-3-3M7 20l3-3"/><path d="M17 20V4M17 4l-3 3M17 4l3 3"/>',
 melody:'<path d="M3 17l5-6 4 3 5-7 4 3"/><circle cx="8" cy="11" r="1.6"/><circle cx="12" cy="14" r="1.6"/><circle cx="17" cy="7" r="1.6"/>'};
const ico=k=>`<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg>`;
function card(href,icon,title,desc){const nw=href[0]==='#'&&isNew(href.slice(1));
  return el('a',{class:'card'+(nw?' is-new':''),href},el('span',{class:'card-ico',html:ico(icon)}),el('span',{class:'card-t'},title,nw?el('span',{class:'card-new'},'NEW'):null),el('span',{class:'card-d'},desc))}

// what's new: newest first; shown for 21 days after its date, until the learner closes it (comes back when something newer is added)
const NEWS=[['2026-12-10','pitch','절대음감 테스트','피아노 음 하나를 듣고 기준음 없이 음 이름 맞히기. 12문제 2분, 문제별 다시 듣기'],['2026-12-10','course','연습 끝 화면 새 모양','레벨 연습 7가지 결과 화면을 하나로: 틀린 문제를 ▶로 바로 다시 듣고, 다음에 할 연습을 추천해 줘요'],['2026-12-10','practice','인터넷이 약하거나 끊겨도 연습','한 번 열어 본 사이트는 오프라인에서도 연습 그대로, 인터넷이 느리면 저장된 화면을 먼저 보여 줘요'],['2026-12-09','ear-stats','기록 백업·다른 기기로 옮기기','홈의 "기록 백업·옮기기"에서 파일로 내보내고, 새 기기에서 가져오기 전에 내용을 미리 확인, 7일 안에 되돌리기'],['2026-12-09','tuner','튜너 기준음 피아노 소리','기준음을 피아노로 듣기(442Hz 등 기준에 맞춰 조율), 한 번만 울리기 선택'],['2026-12-09','learn','레슨에서 바로 맞춤 연습','3화음·7화음·단음계 레슨의 연습 버튼을 누르면 그 레슨 항목만 골라진 채로 열려요'],['2026-12-09','tuner','튜너 기준음 소리 개선','베이스·첼로 낮은 줄 기준음이 휴대폰 스피커에서도 들리게, 켜고 끌 때 딸깍 소리 없앰'],['2026-12-08','rhythm','리듬 보고 치기 음표별 결과','준비 박·지금 치세요 표시, 음표마다 빠름·느림, 놓친 박 들어 보기'],['2026-12-08','rhythm-clap','박수 리듬 빠르기 선택','느리게·기본·빠르게, 느리게로 익힌 뒤 기본 빠르기로 별 받기'],['2026-12-08','tuner','오늘의 연습에 튜닝 기록','모든 줄을 맞추면 오늘 한 일에 튜닝으로 남아요'],['2026-12-07','staff','악보 읽기 박자 맞춰 읽기','박마다 음표가 바뀌고 다음 박 전에 답하기, 빠르기별 기록'],['2026-12-07','sing','시창 내 노래 다시 듣기','노래 확인 뒤 내 목소리와 정답을 이어 듣기, 기기 밖으로 안 보냄'],['2026-12-07','tuner','튜너 줄별 체크','맞춘 줄에 체크, 다음 줄 안내, 모두 맞추면 완료'],['2026-12-07','sing','시창·악보 읽기에 미니 메트로놈','메트로놈 페이지 설정 그대로, 마이크 켜면 자동 멈춤'],['2026-12-07','metronome','메트로놈 강세·점점 빠르게·소리 빼기','3+2 강세, 자동 빠르기 올림, 조용한 마디로 혼자 박 지키기, 설정 3칸 저장'],['2026-12-06','tuner','튜너 악기별 맞추기','기타·베이스·우쿨렐레·바이올린·첼로 전용 페이지, 줄 자동 인식'],['2026-12-06','sing','시창 반주로 부르기·새 1~2단계','화음 반주와 함께, 1~2단계는 4마디 새 문제 100개'],['2026-12-06','ear-mel','멜로디 받아쓰기 악보 비교','틀리면 정답과 내 답을 악보로 나란히, 각각 듣기'],['2026-12-06','ear-prg','코드 진행 건반으로 보기','정답 뒤 화음마다 보이싱·베이스 라인을 건반에 표시'],['2026-12-05','singint','마이크 판정 개선','시끄러운 곳에서도 음정을 더 정확히, 시작 1초에 주변 소음 측정'],['2026-12-05','chordsym','코드 이름 읽기 연습','코드 이름 보고 건반으로 구성음, 슬래시 코드까지'],['2026-12-04','rdict','리듬 받아쓰기','듣고 음표로 적어 채점, 셋잇단까지 6레벨'],['2026-12-03','clap','박수로 리듬 치기','음표별 빠름·느림, 놓친 박 다시 듣기'],
  ['2026-12-02','learn','이론 레슨 3편','조표 읽기 · 리듬 세기 · 코드 진행 외우기']];
// "new" = announced in the last 7 days (KST) and not opened yet on this device; opening the page clears its badge
const newsAge=d=>Date.now()-new Date(d+'T00:00:00+09:00').getTime();
function isNew(v){const e=NEWS.find(n=>n[1]===v);if(!e)return false;const a=newsAge(e[0]);return a>-864e5&&a<7*864e5&&!(LS.get('mc_new_'+v,'')>=e[0])}
function markNewSeen(v){const e=NEWS.find(n=>n[1]===v);if(e&&newsAge(e[0])<7*864e5)LS.set('mc_new_'+v,e[0])}
function newsBand(){const seen=LS.get('mc_news_seen','');
  let items=NEWS.filter(([d])=>newsAge(d)<7*864e5&&d>seen),week=true;
  if(!items.length){items=NEWS.filter(([d])=>newsAge(d)<21*864e5&&d>seen);week=false}
  if(!items.length)return null;const fresh=items.filter(([,v])=>isNew(v)).length;
  const md=d=>+d.slice(5,7)+'.'+ +d.slice(8,10);
  const box=el('section',{class:'news','aria-labelledby':'news-h'},
    el('div',{class:'news-top'},el('span',{class:'news-k'},'NEW'),el('div',{class:'news-tt'},el('h2',{id:'news-h',class:'news-h'},week?`이번 주 새로 생긴 것 ${items.length}개`:'최근 새로 생긴 것'),
      fresh?el('span',{class:'news-c'},`아직 안 해 본 것 ${fresh}개`):null),
      el('button',{class:'news-x','aria-label':'새 소식 닫기',onclick:()=>{LS.set('mc_news_seen',NEWS[0][0]);box.remove()}},'✕')),
    el('ul',{id:'news-l'},...items.slice(0,6).map(([d,v,t,s],i)=>el('li',{class:isNew(v)?'unseen':'',hidden:i>=3},el('a',{href:'#'+v},el('time',{datetime:d},md(d)),el('b',{},t),el('span',{},s))))));
  if(items.length>3){const more=el('button',{class:'linkbtn news-more','aria-expanded':'false','aria-controls':'news-l',onclick:()=>{box.querySelectorAll('li[hidden]').forEach(l=>l.hidden=false);more.remove();fixLinks(box)}},`${Math.min(items.length,6)-3}개 더 보기`);box.append(more)}
  return box}
view('home','',main=>{
  const last=LS.get('mc_last',null),cont=last&&VIEWS[last.id]?last:null,fresh=isFirstVisit();
  main.append(el('section',{class:'hero'},el('div',{class:'hero-in'},
    el('p',{class:'eyebrow'},'무료 음악 연습실 · Yoon Joosung Music Academy'),
    el('h1',{},'윤주성 음악교실'),
    el('p',{class:'lead'},'청음, 리듬, 시창, 악보 읽기를 매일 조금씩. 회원가입 없이 휴대폰과 아이패드에서 바로 연습하세요.'),
    cont?el('div',{class:'row'},el('a',{class:'btn primary big cont-btn',href:'#'+cont.id},'이어서 하기 · '+(cont.title||'지난 연습')),el('a',{class:'btn big',href:'#practice'},'다른 연습 고르기'),el('a',{class:'btn big',href:'#metronome'},'메트로놈'))
      :el('div',{class:'row'},el('a',{class:'btn primary big',href:'#practice'},'연습 시작하기'),el('a',{class:'btn big',href:'#metronome'},'메트로놈'),el('a',{class:'btn big',href:'#test'},'내 청음 레벨 테스트')),
    el('div',{class:'hero-staff',html:'<svg viewBox="0 0 600 70" preserveAspectRatio="none" aria-hidden="true"><g stroke="currentColor" stroke-width="1"><path d="M0 10H600M0 22H600M0 34H600M0 46H600M0 58H600"/></g><g fill="currentColor"><ellipse cx="90" cy="52" rx="7" ry="5" transform="rotate(-20 90 52)"/><ellipse cx="170" cy="40" rx="7" ry="5" transform="rotate(-20 170 40)"/><ellipse cx="250" cy="28" rx="7" ry="5" transform="rotate(-20 250 28)"/><ellipse cx="330" cy="40" rx="7" ry="5" transform="rotate(-20 330 40)"/><ellipse cx="410" cy="16" rx="7" ry="5" transform="rotate(-20 410 16)"/><ellipse cx="490" cy="28" rx="7" ry="5" transform="rotate(-20 490 28)"/></g><g stroke="currentColor" stroke-width="1.6"><path d="M96 50V14M176 38V2M256 26V-10M336 38V2M416 14V-22M496 26V-10"/></g></svg>'}))));
  // a first-time visitor has nothing to compare 'new' against: skip the news band and count everything up to now as seen
  if(fresh)LS.set('mc_news_seen',NEWS[0][0]);else{const nb=newsBand();if(nb)main.append(nb)}
  main.append(fresh?welcome():dashboard());
  const ih=installHint();if(ih)main.append(ih);
  main.append(el('h2',{class:'sec'},'연습문제'));
  main.append(el('div',{class:'cards'},card('#daily','spark','오늘의 청음 5문제','매일 새 문제 5개, 1분 도전'),card('#test','target','청음 실력 테스트','12문제 3분, 내 레벨과 추천 연습'),card('#pitch','ear','절대음감 테스트','피아노 음 하나 듣고 음 이름 맞히기, 2분'),card('#course','steps','단계별 코스','처음이라면 여기부터: 음정·화음 10레벨'),card('#rhythm','rhythm','리듬','듣고 고르기 · 보고 치기, 10단계'),card('#ear-int','interval','음정','장·단·완전 음정, 상행·하행·화성'),card('#ear-chd','chord','화음','3화음부터 7화음 16종, 전위 선택'),card('#ear-scl','scale','음계','장·단음계와 교회선법'),card('#sing','sing','시창','8레벨 × 문제 100개, 마이크로 확인')));
  main.append(el('h2',{class:'sec'},'도구'));
  main.append(el('div',{class:'cards'},card('#metronome','metro','메트로놈','강세 패턴·점점 빠르게'),card('#tuner','tuner','튜너','기타·우쿨렐레·바이올린 줄 맞추기')));
  main.append(el('h2',{class:'sec'},'배우기'));
  main.append(el('div',{class:'cards'},card('#learn','cap','이론 레슨','오선·음표·박자·음정·장음계, 소리와 문제'),card('#staff','staff','오선지 악보','음표 읽기 연습과 기초 정리'),card('#terms','book','음악 용어','빠르기·셈여림·화성 용어 사전'),card('#genres','genre','음악 장르','장르별 특징과 대표 진행 듣기'),card('#about','person','소개','이 사이트와 만든 사람')));
});

view('practice','연습문제',main=>{
  main.append(pageHead('연습문제','무엇부터 할지 모르겠다면 리듬 1단계와 음정부터 시작해 보세요.',['홈','#home']));
  main.append(el('div',{class:'cards'},card('#daily','spark','오늘의 청음 5문제','매일 새 문제, 1분 도전'),card('#review','redo','틀린 문제 복습','틀린 소리만 모아 다시, 두 번 맞히면 졸업'),card('#plan','steps','청음 독학 4주 계획','하루 15분, 무엇부터 할지 순서대로'),card('#test','target','청음 실력 테스트','12문제로 내 레벨 확인'),card('#pitch','ear','절대음감 테스트','기준음 없이 음 이름 맞히기, 12문제'),card('#exam','cap','모의 청음 시험','20문제 15분, 영역별 채점표'),card('#course','steps','단계별 코스','음정·화음 각 10레벨, 별 모으기'),card('#rhythm','rhythm','리듬','듣고 고르기 · 보고 치기'),card('#clap','rhythm','박수로 리듬 치기','듣고 따라 치면 마이크가 채점'),card('#rdict','rhythm','리듬 받아쓰기','듣고 음표로 직접 적기'),card('#ear-int','interval','음정','두 음 사이의 거리 듣기'),card('#ear-chd','chord','화음','코드 성질 듣기'),card('#ear-scl','scale','음계','음계 종류 듣기'),card('#func','target','기능 청음','조성 안에서 몇 번째 음인지'),card('#kbd','keys','건반 청음','건반으로 음·리듬 받아쓰기'),card('#chordsym','keys','코드 이름 읽기','Cm7♭5·G7sus4·C/E 구성음 누르기'),card('#sing','sing','시창','악보 보고 노래하기'),card('#singint','sing','음정 부르기','기준음 듣고 음정을 목소리로')));
  main.append(el('h2',{class:'sec'},'청음 더 하기'));
  main.append(el('div',{class:'cards'},card('#ear-inv','inv','전위','기본형·1·2·3전위 구분'),card('#ear-prg','prog','코드 진행','장·단조·세컨더리·ii–V–I'),card('#ear-mel','melody','멜로디 받아쓰기','계이름으로 받아쓰기'),card('#staff','staff','음표 읽기','오선 위 음 이름 맞히기'),card('#ear-stats','chart','내 기록','청음 정답률과 약점')));
});
const EAR_TITLES={int:'음정',chd:'화음',inv:'전위',scl:'음계',prg:'코드 진행',mel:'멜로디 받아쓰기',stats:'내 기록'};
for(const m of Object.keys(EAR_TITLES))view('ear-'+m,EAR_TITLES[m],main=>mountEar(main,m));

// ---------- genres ----------
const GENRES=[
 {n:'클래식',e:'Classical',d:'서양 예술음악 전통. 바로크·고전·낭만·현대로 시대를 나눠요.',f:['조성과 형식(소나타 형식, 푸가 등)이 뚜렷해요','오케스트라, 피아노, 현악 4중주 같은 편성','셈여림과 빠르기 변화로 표현해요'],t:'곡마다 다름',a:'바흐, 모차르트, 베토벤, 쇼팽',p:{key:60,ch:[['C',0,[0,4,7]],['F',5,[0,4,7]],['G',7,[0,4,7]],['C',0,[0,4,7]]],lab:'I – IV – V – I (정격종지)'}},
 {n:'재즈',e:'Jazz',d:'20세기 초 미국 뉴올리언스에서 시작된 음악. 즉흥연주가 중심이에요.',f:['스윙: 8분음표를 길게-짧게 연주해요','7화음과 텐션(9·11·13)을 많이 써요','ii – V – I 진행이 기본 뼈대예요'],t:'스윙 120~200 BPM',a:'Louis Armstrong, Miles Davis, Bill Evans, Ella Fitzgerald',p:{key:60,ch:[['Dm7',2,[0,3,7,10]],['G7',7,[0,4,7,10]],['CΔ7',0,[0,4,7,11]],['CΔ7',0,[0,4,7,11]]],lab:'ii-7 – V7 – IΔ7'}},
 {n:'블루스',e:'Blues',d:'미국 남부 흑인 음악에서 나온 장르. 록·재즈·R&B의 뿌리예요.',f:['12마디 형식이 가장 흔해요','모든 코드를 도미넌트7로 쓰기도 해요','블루 노트(♭3, ♭5, ♭7)로 특유의 느낌을 내요'],t:'셔플 60~120 BPM',a:'Robert Johnson, Muddy Waters, B.B. King',p:{key:60,ch:[['C7',0],['F7',5],['C7',0],['C7',0],['F7',5],['F7',5],['C7',0],['C7',0],['G7',7],['F7',5],['C7',0],['G7',7]].map(([l,r])=>[l,r,[0,4,7,10]]),lab:'12마디 블루스 (C)',fast:true}},
 {n:'록',e:'Rock',d:'1950년대 로큰롤에서 출발해 일렉트릭 기타 중심으로 커진 장르.',f:['드럼이 2·4박을 세게 치는 백비트','근음과 5도만 치는 파워코드','기타 리프가 곡의 얼굴이 돼요'],t:'100~160 BPM',a:'The Beatles, Led Zeppelin, Queen, Nirvana',p:{key:52,ch:[['E5',0,[0,7,12]],['D5',-2,[0,7,12]],['A5',5,[0,7,12]],['E5',0,[0,7,12]]],lab:'I – ♭VII – IV – I (파워코드)'}},
 {n:'팝',e:'Pop',d:'많은 사람이 즐기도록 만든 대중음악. 여러 장르를 자유롭게 섞어요.',f:['외우기 쉬운 멜로디와 후렴(코러스)','보통 3~4분 길이의 벌스–코러스 구성','I – V – vi – IV 같은 익숙한 진행'],t:'90~130 BPM',a:'Michael Jackson, Adele, Taylor Swift',p:{key:60,ch:[['C',0,[0,4,7]],['G',7,[0,4,7]],['Am',9,[0,3,7]],['F',5,[0,4,7]]],lab:'I – V – vi – IV'}},
 {n:'R&B · 소울',e:'R&B · Soul',d:'가스펠과 블루스에서 나온 흑인 대중음악. 보컬 표현이 핵심이에요.',f:['7화음·9화음 같은 풍성한 화성','베이스와 드럼의 그루브','보컬 애드리브와 멜리스마(한 음절에 여러 음)'],t:'60~110 BPM',a:'Aretha Franklin, Marvin Gaye, Stevie Wonder',p:{key:60,ch:[['FΔ7',5,[0,4,7,11]],['E-7',4,[0,3,7,10]],['D-7',2,[0,3,7,10]],['CΔ7',0,[0,4,7,11]]],lab:'IVΔ7 – iii-7 – ii-7 – IΔ7'}},
 {n:'펑크 (Funk)',e:'Funk',d:'1960년대 후반 리듬을 가장 앞에 둔 음악. 펑크록(Punk)과는 다른 장르예요.',f:['첫 박("The One")을 강하게','16분음표 기타 커팅과 슬랩 베이스','코드 하나나 둘로 오래 반복(뱀프)'],t:'90~120 BPM',a:'James Brown, Parliament-Funkadelic, Earth, Wind & Fire',p:{key:52,ch:[['E9',0,[0,4,10,14]],['E9',0,[0,4,10,14]],['A9',5,[0,4,10,14]],['E9',0,[0,4,10,14]]],lab:'도미넌트9 뱀프'}},
 {n:'힙합',e:'Hip-hop',d:'1970년대 뉴욕에서 시작된 문화이자 음악. 랩과 비트가 중심이에요.',f:['짧은 루프를 반복하는 비트','샘플링과 드럼 머신','붐뱁(약 85~100 BPM), 트랩(약 130~150 BPM, 반박자 느낌)'],t:'85~150 BPM',a:'Run-D.M.C., Nas, Kendrick Lamar',p:{key:57,ch:[['Am7',0,[0,3,7,10]],['Dm7',5,[0,3,7,10]],['Am7',0,[0,3,7,10]],['E7',7,[0,4,7,10]]],lab:'i-7 – iv-7 루프'}},
 {n:'가스펠',e:'Gospel',d:'미국 흑인 교회 음악. 합창과 오르간·피아노가 중심이에요.',f:['부르고 답하는 콜 앤 리스폰스','경과화음과 IV – iv 같은 풍성한 움직임','큰 다이내믹과 클라이맥스'],t:'60~140 BPM',a:'Mahalia Jackson, Kirk Franklin',p:{key:60,ch:[['C',0,[0,4,7]],['C7',0,[0,4,7,10]],['F',5,[0,4,7]],['Fm',5,[0,3,7]],['C',0,[0,4,7]]],lab:'I – I7 – IV – iv – I'}},
 {n:'보사노바 · 라틴',e:'Bossa nova · Latin',d:'보사노바는 1950년대 브라질에서 삼바와 재즈가 만나 생겼어요.',f:['나일론 기타의 부드러운 싱코페이션','재즈 화성을 조용하게','라틴 음악은 클라베 리듬이 기준이에요'],t:'보사노바 110~140 BPM',a:'João Gilberto, Antônio Carlos Jobim',p:{key:60,ch:[['CΔ7',0,[0,4,7,11]],['A7',9,[0,4,7,10]],['D-7',2,[0,3,7,10]],['G7',7,[0,4,7,10]]],lab:'IΔ7 – VI7 – ii-7 – V7'}},
 {n:'컨트리 · 포크',e:'Country · Folk',d:'어쿠스틱 기타와 이야기하듯 부르는 가사가 중심인 음악.',f:['통기타·밴조·피들(바이올린)','단순한 I – IV – V 화성','가사의 이야기가 중요해요'],t:'80~140 BPM',a:'Johnny Cash, Dolly Parton, Bob Dylan',p:{key:55,ch:[['G',0,[0,4,7]],['C',5,[0,4,7]],['D',7,[0,4,7]],['G',0,[0,4,7]]],lab:'I – IV – V – I (G)'}},
 {n:'일렉트로닉 (EDM)',e:'Electronic',d:'신시사이저와 드럼 머신으로 만드는 음악. 하우스, 테크노, 덥스텝 등이 있어요.',f:['킥 드럼이 매 박 쿵쿵(포 온 더 플로어)','빌드업으로 긴장을 쌓고 드롭에서 터뜨려요','반복과 소리 변화(필터)로 진행해요'],t:'하우스 120~130 BPM',a:'Daft Punk, Avicii',p:{key:57,ch:[['Am',0,[0,3,7]],['F',-4,[0,4,7]],['C',3,[0,4,7]],['G',-2,[0,4,7]]],lab:'vi – IV – I – V'}},
 {n:'K-팝',e:'K-pop',d:'한국 대중음악. 한 곡 안에 여러 장르를 섞고 퍼포먼스를 함께 만들어요.',f:['팝·힙합·R&B·EDM을 섞은 구성','후렴 앞뒤로 분위기를 바꾸는 전개','IVΔ7 – V – iii – vi 같은 진행이 자주 쓰여요'],t:'곡마다 다름',a:'BTS, BLACKPINK, NewJeans',p:{key:60,ch:[['FΔ7',5,[0,4,7,11]],['G',7,[0,4,7]],['Em7',4,[0,3,7,10]],['Am',9,[0,3,7]]],lab:'IVΔ7 – V – iii-7 – vi'}},
 {n:'한국 발라드',e:'Korean ballad',d:'느린 템포에 감정을 담아 부르는 한국 대중가요.',f:['피아노와 스트링 중심 편곡','후반에 키를 올리는 전조가 흔해요','가사 전달과 보컬 다이내믹이 중요해요'],t:'60~80 BPM',a:'이문세, 성시경',p:{key:60,ch:[['C',0,[0,4,7]],['G/B',-1,[0,3,8]],['Am',-3,[0,3,7]],['F',-7,[0,4,7]]],lab:'I – V/7 – vi – IV (베이스 하행)'}}];
function genreEvents(p){const ev=[];let upper=null;const d=p.fast?.7:1.1;
  p.ch.forEach(([l,r,iv],i)=>{const root=p.key+r;const pcs=[...new Set(iv.map(x=>((root+x)%12+12)%12))];const cand=[];
    for(let k=0;k<pcs.length;k++){const order=pcs.slice(k).concat(pcs.slice(0,k));for(let base=55;base<=66;base++){if(base%12!==order[0])continue;const v=[base];for(const x of order.slice(1)){let n=x;while(n<=v[v.length-1])n+=12;v.push(n)}cand.push(v)}}
    let best=cand[0],bd=1e9;for(const v of cand){const sc=upper?v.reduce((a,n,j)=>a+Math.abs(n-(upper[j]??upper[upper.length-1])),0):Math.abs(v[0]-60);if(sc<bd){bd=sc;best=v}}
    upper=best;let bass=root;while(bass>52)bass-=12;while(bass<38)bass+=12;
    ev.push({at:i*d,dur:d*1.05,notes:[bass,...best],vel:.7})});return ev}
view('genres','음악 장르',main=>{
  main.append(pageHead('음악 장르','장르마다 리듬, 화성, 악기 편성이 달라요. ▶를 누르면 그 장르에서 자주 쓰는 코드 진행을 들을 수 있어요.',['홈','#home']));
  const list=el('div',{class:'genres'});
  GENRES.forEach(g=>{list.append(el('article',{class:'genre'},
    el('div',{class:'g-head'},el('h2',{},g.n,el('small',{},g.e)),el('button',{class:'play sm','aria-label':g.n+' 진행 듣기',html:'<svg viewBox="0 0 24 24"><path d="M7 4.5v15l13-7.5z"/></svg>',onclick:()=>playEvents(genreEvents(g.p))})),
    el('p',{},g.d),el('ul',{},...g.f.map(x=>el('li',{},x))),
    el('dl',{},el('dt',{},'빠르기'),el('dd',{},g.t),el('dt',{},'들어볼 음악가'),el('dd',{},g.a),el('dt',{},'대표 진행'),el('dd',{},g.p.lab+' · '+g.p.ch.map(c=>c[0]).join(' – ')))))});
  main.append(list);
  main.append(el('p',{class:'note'},'장르 구분은 겹치는 부분이 많아요. 빠르기는 대략적인 범위예요.'));
});

// ---------- terms ----------
const TERMS=[
 ['빠르기','Grave','그라베','아주 느리고 무겁게'],['빠르기','Largo','라르고','아주 느리고 폭넓게'],['빠르기','Lento','렌토','느리게'],['빠르기','Adagio','아다지오','느리고 침착하게'],
 ['빠르기','Andante','안단테','걷는 빠르기로'],['빠르기','Andantino','안단티노','안단테보다 조금 빠르게'],['빠르기','Moderato','모데라토','보통 빠르기로'],['빠르기','Allegretto','알레그레토','조금 빠르게'],
 ['빠르기','Allegro','알레그로','빠르게'],['빠르기','Vivace','비바체','빠르고 생기 있게'],['빠르기','Presto','프레스토','매우 빠르게'],['빠르기','Prestissimo','프레스티시모','가능한 한 빠르게'],
 ['빠르기','accelerando (accel.)','아첼레란도','점점 빠르게'],['빠르기','ritardando (rit.)','리타르단도','점점 느리게'],['빠르기','rallentando (rall.)','랄렌탄도','점점 느리게'],['빠르기','a tempo','아 템포','본래 빠르기로'],
 ['빠르기','Tempo I (primo)','템포 프리모','처음 빠르기로'],['빠르기','rubato','루바토','박을 자유롭게 늘이고 줄이며'],['빠르기','più mosso','피우 모소','지금보다 빠르게'],['빠르기','meno mosso','메노 모소','지금보다 느리게'],
 ['셈여림','pp (pianissimo)','피아니시모','매우 여리게'],['셈여림','p (piano)','피아노','여리게'],['셈여림','mp (mezzo piano)','메조 피아노','조금 여리게'],['셈여림','mf (mezzo forte)','메조 포르테','조금 세게'],
 ['셈여림','f (forte)','포르테','세게'],['셈여림','ff (fortissimo)','포르티시모','매우 세게'],['셈여림','crescendo (cresc.)','크레셴도','점점 세게'],['셈여림','decrescendo / diminuendo','데크레셴도 / 디미누엔도','점점 여리게'],
 ['셈여림','sforzando (sfz)','스포르찬도','그 음만 특히 세게'],['셈여림','fp (fortepiano)','포르테피아노','세게, 곧 여리게'],['셈여림','subito','수비토','갑자기'],
 ['나타냄','dolce','돌체','부드럽게'],['나타냄','cantabile','칸타빌레','노래하듯이'],['나타냄','espressivo','에스프레시보','표정을 담아'],['나타냄','legato','레가토','음을 끊지 않고 이어서'],
 ['나타냄','staccato','스타카토','음을 짧게 끊어서'],['나타냄','tenuto','테누토','음 길이를 충분히 지켜서'],['나타냄','marcato','마르카토','한 음 한 음 또렷하게'],['나타냄','con brio','콘 브리오','생기 있게'],
 ['나타냄','grazioso','그라치오소','우아하게'],['나타냄','maestoso','마에스토소','장엄하게'],['나타냄','agitato','아지타토','격하게, 흥분하여'],['나타냄','sostenuto','소스테누토','음을 충분히 끌면서'],
 ['나타냄','leggiero','레지에로','가볍게'],['나타냄','tranquillo','트란퀼로','조용하고 차분하게'],['나타냄','sempre','셈프레','항상, 계속'],['나타냄','poco a poco','포코 아 포코','조금씩'],['나타냄','molto','몰토','매우'],
 ['기호','D.C. (Da Capo)','다 카포','처음으로 돌아가서'],['기호','D.S. (Dal Segno)','달 세뇨','𝄋 표시로 돌아가서'],['기호','Fine','피네','끝'],['기호','Coda','코다','곡의 마무리 부분. 𝄌 표시에서 건너가요'],
 ['기호','도돌이표','Repeat sign','표시한 부분을 한 번 더'],['기호','1·2번 괄호','Volta','반복할 때 처음과 두 번째를 다르게'],['기호','붙임줄','Tie','같은 높이의 두 음을 한 음처럼 이어서'],['기호','이음줄','Slur','높이가 다른 음들을 부드럽게 이어서'],
 ['기호','늘임표','Fermata','그 음이나 쉼표를 충분히 늘여서'],['기호','셋잇단음표','Triplet','두 개 길이에 음표 세 개'],['기호','8va','옥타바','한 옥타브 높게'],['기호','제자리표 ♮','Natural','올림·내림을 없애고 원래 음으로'],
 ['이론','온음 · 반음','Whole / half step','반음은 피아노 바로 옆 건반, 온음은 반음 두 개'],['이론','음정','Interval','두 음 사이의 거리. 장·단·완전·증·감으로 불러요'],['이론','조성','Tonality / key','으뜸음을 중심으로 음들이 짜인 체계'],
 ['이론','으뜸음 · 딸림음 · 버금딸림음','Tonic · Dominant · Subdominant','음계의 1·5·4번째 음, 그리고 그 위의 화음'],['이론','이끈음','Leading tone','으뜸음 바로 아래 반음. 으뜸음으로 끌려가요'],
 ['이론','3화음 · 7화음','Triad · Seventh chord','3도씩 쌓은 세 음 · 네 음 화음'],['이론','전위','Inversion','화음의 맨 아래 음을 근음이 아닌 다른 음으로 바꾼 것'],['이론','다이아토닉 코드','Diatonic chord','한 조의 음계 음만으로 만든 화음'],
 ['이론','정격종지','Authentic cadence','V – I로 끝맺기'],['이론','변격종지','Plagal cadence','IV – I로 끝맺기 ("아멘" 종지)'],['이론','반종지','Half cadence','V에서 잠시 멈추기'],['이론','거짓종지','Deceptive cadence','V 다음에 I 대신 vi로 가기'],
 ['이론','전조','Modulation','곡 중간에 다른 조로 바뀌는 것'],['이론','나란한조','Relative key','조표가 같은 장조와 단조 (예: 다장조 – 가단조)'],['이론','같은으뜸음조','Parallel key','으뜸음이 같은 장조와 단조 (예: 다장조 – 다단조)'],
 ['이론','텐션','Tension','7화음 위에 더하는 9·11·13번째 음'],['이론','세컨더리 도미넌트','Secondary dominant','I가 아닌 다른 화음으로 가는 딸림화음 (예: V7/ii)'],['이론','투파이브원','ii – V – I','재즈의 기본 진행'],['이론','교회선법','Modes','도리안, 프리지안, 리디안, 믹솔리디안 등'],
 ['실용음악','그루브','Groove','몸이 저절로 움직이는 리듬의 흐름'],['실용음악','스윙','Swing','8분음표를 길게-짧게 연주하는 느낌'],['실용음악','셔플','Shuffle','셋잇단음표를 바탕으로 튀는 리듬'],['실용음악','싱코페이션 (당김음)','Syncopation','센박이 아닌 곳에 강세를 두는 것'],
 ['실용음악','백비트','Backbeat','2·4박에 강세 (팝·록의 스네어)'],['실용음악','필인','Fill-in','다음 부분으로 넘어갈 때 넣는 짧은 연주'],['실용음악','벌스 · 코러스 · 브리지','Verse · Chorus · Bridge','노래의 절 · 후렴 · 분위기를 바꾸는 부분'],
 ['실용음악','애드리브','Ad lib','정해진 악보 없이 자유롭게 연주하거나 노래하기'],['실용음악','콜 앤 리스폰스','Call and response','한쪽이 부르고 다른 쪽이 답하는 형식'],['실용음악','리드시트','Lead sheet','멜로디와 코드 이름만 적은 악보'],
 ['실용음악','보이싱','Voicing','화음 구성음을 어떤 순서·높이로 놓는지'],['실용음악','컴핑','Comping','솔로나 노래 뒤에서 화음으로 반주하기'],['실용음악','카운트인','Count-in','시작 전에 박을 세어 주는 것'],['실용음악','BPM','Beats per minute','1분에 들어가는 박의 수. 빠르기 단위'],
 ['보컬','비브라토','Vibrato','음 높이를 규칙적으로 살짝 흔드는 소리'],['보컬','팔세토 (가성)','Falsetto','성대를 얇게 써서 내는 가벼운 고음'],['보컬','벨팅','Belting','가슴 소리를 높은 음까지 강하게 끌어올리는 발성'],['보컬','믹스 보이스','Mixed voice','흉성과 두성을 섞어 자연스럽게 잇는 발성'],
 ['녹음·제작','DAW','Digital Audio Workstation','컴퓨터로 녹음·편집하는 프로그램 (Logic Pro, Ableton Live 등)'],['녹음·제작','MIDI','Musical Instrument Digital Interface','악기와 컴퓨터가 음 정보를 주고받는 규격. 소리가 아니라 연주 정보'],
 ['녹음·제작','퀀타이즈','Quantize','연주 타이밍을 박자 칸에 맞춰 정리하기'],['녹음·제작','리버브','Reverb','공간의 울림을 더하는 효과'],['녹음·제작','컴프레서','Compressor','큰 소리와 작은 소리의 차이를 줄이는 장치'],['녹음·제작','EQ','Equalizer','주파수별로 소리 크기를 조절하는 장치']];
view('terms','음악 용어',main=>{
  let cat='전체',qs='';main.append(pageHead('음악 용어','악보와 수업에서 자주 보는 용어를 모았어요. 검색하거나 분류를 골라 보세요.',['홈','#home']));
  const cats=['전체',...new Set(TERMS.map(t=>t[0]))];const p=el('div',{class:'panel'});main.append(p);
  const input=el('input',{type:'search',id:'term-q',placeholder:'예: 알레그로, 점점 세게, 전위',class:'search','aria-label':'용어 검색'});
  const segBox=el('div');const out=el('div',{class:'terms'});const cnt=el('p',{class:'note'});p.append(input,segBox,cnt,out);
  function draw(){segBox.innerHTML='';segBox.append(seg(cats.map(c=>[c,c]),cat,v=>{cat=v;draw()}));
    const q=qs.trim().toLowerCase();const rows=TERMS.filter(t=>(cat==='전체'||t[0]===cat)&&(!q||t.join(' ').toLowerCase().includes(q)));
    cnt.textContent=rows.length+'개';out.innerHTML='';rows.forEach(t=>out.append(el('div',{class:'term'},el('div',{class:'term-w'},el('b',{},t[1]),el('span',{},t[2])),el('div',{class:'term-m'},t[3]),el('span',{class:'chip-s'},t[0]))));}
  input.oninput=()=>{qs=input.value;draw()};draw();
});

// ---------- about ----------
view('about','소개',main=>{
  main.append(pageHead('소개',null,['홈','#home']));
  main.append(el('section',{class:'panel prose'},el('h2',{},'윤주성 음악교실은'),
    el('p',{},'음악을 공부하는 누구나 무료로 쓰는 온라인 연습실이에요. 청음, 리듬, 시창, 악보 읽기 연습과 메트로놈·튜너 같은 도구를 한곳에 모았어요.'),
    el('ul',{},el('li',{},'회원가입이 없어요. 들어와서 바로 연습하면 돼요.'),el('li',{},'연습 기록은 지금 쓰는 기기의 브라우저에만 저장돼요. 개인정보를 모으지 않아요.'),el('li',{},'휴대폰과 아이패드에서 쓰기 좋게 만들었어요. 아이폰은 무음 모드를 꺼야 소리가 나요.'))));
  main.append(el('section',{class:'panel prose'},el('h2',{},'만든 사람'),
    el('p',{},'윤주성입니다. 오랫동안 사업을 하다가 서른셋 무렵 다시 음악 공부를 시작했어요. 서울재즈아카데미에서 실용음악을 공부했고, 지금도 계속 공부하고 있어요. 솔로 앨범을 낸 적도 있어요.'),
    el('p',{},'입시를 준비하며 매일 청음과 시창을 연습했는데, 한국어로 편하게 쓸 수 있는 무료 연습 도구가 많지 않았어요. 그때 있었으면 좋았을 연습을 하나씩 만들고 있어요.')));
  main.append(el('section',{class:'panel prose'},el('h2',{},'알려드려요'),
    el('p',{},'문제는 규칙에 따라 자동으로 만들어져요. 잘못된 문제나 소리를 발견하면 알려 주세요.'),
    el('p',{class:'note'},'피아노 음원: Salamander Grand Piano V3, Alexander Holm (CC BY 3.0). 악보 표시: VexFlow (MIT 라이선스).')));
});

// ---------- privacy / contact ----------
const LEGAL={"privacy": "<p>윤주성 음악교실(이하 \"사이트\")은 회원가입 없이 쓰는 무료 음악 연습 사이트예요. 이 방침은 사이트가 어떤 정보를 어떻게 다루는지 설명해요.</p>\n<h2>1. 모으는 개인정보</h2><p>사이트는 이름, 이메일, 전화번호 같은 개인정보를 받지 않아요. 회원가입과 로그인 기능이 없어요.</p>\n<h2>2. 이 기기에만 저장되는 정보</h2><p>연습 기록(맞힌 문제 수, 설정, 마지막으로 푼 문제 번호 등)은 브라우저의 로컬 저장소(localStorage)에 저장돼요. 이 정보는 서버로 보내지 않고, 지금 쓰는 기기에만 남아요. 브라우저의 사이트 데이터를 지우면 함께 지워져요.</p>\n<h2>3. 마이크 사용</h2><p>튜너와 시창의 \"노래로 확인\" 기능은 사용자가 허용한 경우에만 마이크를 써요. 소리는 기기 안에서 음높이를 계산하는 데 쓰이고, 서버로 보내지 않아요. 시창에서는 방금 부른 노래를 다시 들을 수 있도록 노래 확인을 켜 둔 동안만 브라우저 메모리에 임시로 녹음해 두며, 다음 문제로 넘어가거나 지우기를 누르거나 페이지를 떠나면 바로 지워져요(기기 저장소에도 남기지 않아요). 페이지를 떠나거나 기능을 끄면 마이크도 꺼져요.</p>\n<h2>4. 외부 서비스</h2><ul><li>글꼴: Google Fonts에서 글꼴 파일을 불러와요. 이 과정에서 Google이 접속 IP 등 기술 정보를 받을 수 있어요.</li><li>호스팅: 사이트 파일은 Cloudflare를 통해 전달돼요. Cloudflare는 보안과 운영을 위해 접속 기록을 처리할 수 있어요.</li><li>광고: 사이트에 Google AdSense 광고가 표시될 수 있어요. Google 등 제3자 광고 사업자는 쿠키를 사용해 이 사이트나 다른 사이트 방문 기록을 바탕으로 광고를 보여줄 수 있어요. 맞춤 광고는 <a href=\"https://adssettings.google.com\" rel=\"noopener\">Google 광고 설정</a>에서 끌 수 있고, 자세한 내용은 <a href=\"https://policies.google.com/technologies/ads?hl=ko\" rel=\"noopener\">Google 광고 정책</a>에서 볼 수 있어요.</li></ul>\n<h2>5. 어린이</h2><p>사이트는 누구나 쓸 수 있는 연습 도구이며, 어린이의 개인정보를 따로 모으지 않아요.</p>\n<h2>6. 문의와 변경</h2><p>개인정보 관련 문의는 <a href=\"/contact/\">문의 페이지</a>의 연락처로 보내 주세요. 방침이 바뀌면 이 페이지에 알리고 시행일을 고쳐 적어요.</p>\n<p class=\"note\">시행일: 2026년 12월</p>", "contact": "<p>잘못된 문제나 소리, 고장 난 기능을 발견했거나 넣고 싶은 연습이 있으면 알려 주세요. 레슨·협업 문의도 받아요.</p>\n<h2>연락처</h2><p>이메일: 준비 중이에요</p>\n<h2>보내 주시면 좋은 내용</h2><ul><li>문제가 생긴 페이지 (예: 화음 연습)</li><li>쓰고 있는 기기와 브라우저 (예: 아이패드 사파리)</li><li>어떤 문제였는지, 화면 캡처가 있으면 함께</li></ul>"};
for(const [id,t] of [['privacy','개인정보처리방침'],['contact','문의']])view(id,t,main=>{
  main.append(pageHead(t,null,['홈','#home']));
  if(!PUB){const s=el('section',{class:'panel prose'});s.innerHTML=LEGAL[id]||'';main.append(s)}
});

// ---------- home dashboard ----------
// picks what to practise next from this device's history (most useful first)
function recommend(){const out=[];const add=(id,title,why)=>{if(VIEWS[id]&&!out.some(o=>o.id===id))out.push({id,title,why})};
  const a=actLog(),days=Object.keys(a).filter(d=>dayTotal(a,d)>0).sort(),test=LS.get('mc_test',null),st=LS.get('er_stats',{});
  const ago=k=>{if(!k)return 1e9;const t=new Date(k+'T12:00:00');return Math.round((Date.now()-t)/864e5)};
  const lastKind=kind=>{let best=null;for(const d of days)if((a[d]||{})[kind])best=d;return best};
  if(!test&&days.length<2)add('test','청음 실력 테스트','3분, 12문제로 내 레벨과 시작점을 알려 줘요');
  const CN={int:['음정','ear-int'],chd:['화음','ear-chd'],inv:['전위','ear-inv'],scl:['음계','ear-scl'],prg:['코드 진행','ear-prg'],mel:['멜로디','ear-mel']};
  const w=Object.entries(st).filter(([k,v])=>CN[k.split(':')[0]]&&v.n>=3&&v.c/v.n<.7).sort((x,y)=>x[1].c/x[1].n-y[1].c/y[1].n||y[1].n-x[1].n)[0];
  if(w){const[c,id]=w[0].split(':');const it=c==='int'?INTERVALS.find(x=>x.id===id):c==='chd'?CHORDS.find(x=>x.id===id):null;
    add(CN[c][1],`${CN[c][0]} 약점 잡기${it?' · '+it.ko:''}`,`정답률 ${Math.round(w[1].c/w[1].n*100)}% (${w[1].c}/${w[1].n}). 틀린 항목이 더 자주 나와요`)}
  const co=LS.get('mc_course',null);if(co)for(const tr of [co.track||'int','int','chd']){const P=co[tr];if(!P)continue;const lv=P.lv||1;
    if(!(P.stars||{})[lv]){add('course',`단계별 코스 · ${tr==='int'?'음정':'화음'} Lv.${lv}`,'80% 넘으면 다음 레벨이 열려요');break}}
  {const wn=LS.get('mc_wrong',[]).length;if(wn>=3)add('review','틀린 문제 복습',`모아 둔 틀린 소리 ${wn}개. 두 번 연속 맞히면 졸업해요`)}
  if(days.length&&!(LS.get('mc_daily',{hist:{}}).hist||{})[dayKey()])add('daily','오늘의 청음 5문제','1분, 오늘 모두가 푸는 같은 문제');
  if(test&&ago(test.at)>=7)add('test','청음 실력 테스트 다시 보기',`지난 점수 ${test.last}점 · ${ago(test.at)}일 전`);
  if(test&&test.best>=60&&!LS.get('mc_exam',[]).length)add('exam','모의 청음 시험','20문제 15분, 시험처럼 점검해 보기');
  {const rs=LS.get('mc_rstats',{}),acc=s=>rs[s]&&rs[s].n>=5?rs[s].c/rs[s].n:null,cl=LS.get('mc_clap',null);
    const weakR=['listen','tap','clap'].map(s=>[s,acc(s)]).filter(([,p])=>p!=null&&p<.7).sort((x,y)=>x[1]-y[1])[0];
    if(weakR){add(weakR[0]==='clap'?'clap':'rhythm',`리듬 약점 잡기 · ${weakR[0]==='listen'?'듣고 고르기':weakR[0]==='tap'?'보고 치기':'박수로 치기'}`,`정답률 ${Math.round(weakR[1]*100)}%. 한 단계 낮춰 정확하게 쳐 보세요`);
      if(!lessonDone('learn-counting'))add('learn-counting','이론 레슨 · 12. 리듬 세기','1 앤 2 앤으로 소리 내어 세면 박이 안 흔들려요')}
    else if(days.length&&ago(lastKind('rhythm'))>=5){if(lastKind('rhythm')&&!cl)add('clap','박수로 리듬 치기','들은 리듬을 손뼉으로 치면 마이크가 박마다 채점해요');
      else add('rhythm','리듬 연습',lastKind('rhythm')?`${ago(lastKind('rhythm'))}일 동안 안 했어요`:'아직 안 해 봤어요. 귀만큼 박자도 중요해요')}}
  if(typeof LORDER!=='undefined'){const nx=LORDER.find(k=>!lessonDone(k));if(nx)add(nx,'이론 레슨 · '+LESSONS[nx].h1,'5분 읽기와 확인 문제 3개')}
  if(!co)add('course','단계별 코스','쉬운 음정부터 한 단계씩, 별 모으기');
  add('ear-chd','화음 청음','메이저·마이너부터 7화음까지');add('func','기능 청음','조성 안에서 음 찾기, 멜로디 받아쓰기의 바탕');
  return out}
// first visit (nothing practiced on this device yet): three ways in instead of an empty dashboard
function isFirstVisit(){if(LS.get('mc_welcome_off',0)||LS.get('mc_last',null))return false;const a=LS.get('mc_act',null)||{};if(Object.keys(a).length)return false;
  return !Object.keys(LS.get('er_stats',{})).length&&!Object.keys(LS.get('er_days',{})).length}
function welcome(){
  const path=(n,icon,t,d,...links)=>el('li',{class:'path'},el('span',{class:'path-n','aria-hidden':'true'},n),el('div',{class:'path-b'},el('h3',{class:'path-t'},el('span',{class:'card-ico',html:ico(icon)}),t),el('p',{class:'path-d'},d),el('div',{class:'row path-go'},...links)));
  const box=el('section',{class:'panel welcome','aria-labelledby':'wel-h'},
    el('div',{class:'wel-head'},el('div',{},el('div',{class:'dash-k'},'처음 오셨나요?'),el('h2',{id:'wel-h',class:'wel-t'},'이 셋 중 하나로 시작해 보세요')),
      el('button',{class:'btn wel-x',type:'button','aria-label':'시작 안내 닫기',onclick:()=>{LS.set('mc_welcome_off',1);box.replaceWith(dashboard())}},'닫기')),
    el('ol',{class:'paths'},
      path('1','target','내 귀 실력부터 알아보기','12문제 3분이면 끝나요. 결과에 맞춰 무엇을 연습할지 알려 드려요.',el('a',{class:'btn primary',href:'#test'},'청음 테스트 시작')),
      path('2','cap','이론을 처음부터 차근차근','오선과 음표부터 한 편에 5분. 읽고, 소리 듣고, 문제로 확인해요.',el('a',{class:'btn',href:'#learn-staff'},'레슨 1편 보기'),el('a',{class:'btn',href:'#learn'},'레슨 목록')),
      path('3','metro','연습할 때 바로 쓰는 도구','설치 없이 지금 켜서 쓰는 메트로놈과 악기 튜너예요.',el('a',{class:'btn',href:'#metronome'},'메트로놈'),el('a',{class:'btn',href:'#tuner'},'튜너'))),
    el('p',{class:'note wel-foot'},'회원가입 없이 쓰고, 연습 기록은 이 기기에만 저장돼요. 다른 기기에서 쓰던 기록이 있다면 ',el('a',{href:'#ear-stats',onclick:()=>{try{sessionStorage.setItem('mc_goto','backup')}catch(e){}}},'기록 파일 가져오기'),'.'));
  return box}
function dashboard(){
  const a=actLog(),today=dayKey(),n=dayTotal(a,today),goal=LS.get('mc_goal',20),streak=streakDays(a);
  const last=LS.get('mc_last',null);const pct=Math.min(1,n/goal);
  const box=el('section',{class:'panel dash','aria-label':'오늘의 연습'});
  const R=34,C=2*Math.PI*R;
  const ring=el('div',{class:'ring',html:`<svg viewBox="0 0 84 84" aria-hidden="true"><circle cx="42" cy="42" r="${R}" class="ring-bg"/><circle cx="42" cy="42" r="${R}" class="ring-fg" stroke-dasharray="${C}" stroke-dashoffset="${C*(1-pct)}" transform="rotate(-90 42 42)"/></svg><div class="ring-t"><b>${n}</b><span>/ ${goal}</span></div>`});
  const head=el('div',{class:'dash-head'},ring,el('div',{class:'dash-txt'},
    el('div',{class:'dash-k'},'오늘의 연습'),
    el('div',{class:'dash-big'},n>=goal?'오늘 목표 달성! 🎉':n?`목표까지 ${goal-n}문제`:'오늘 첫 문제를 풀어 볼까요?'),
    el('div',{class:'dash-sub'},streak?`🔥 ${streak}일 연속 연습 중`:'하루 한 번이라도 풀면 연속 기록이 시작돼요')));
  box.append(head);
  // what today's count is made of, per practice kind (links back to each)
  const TK=[['ear','청음','practice'],['rhythm','리듬·박수','rhythm'],['sing','부르기','singint'],['staff','악보 읽기','staff'],['learn','레슨 문제','learn'],['theory','코드 이름','chordsym'],['tuner','튜닝','tuner']];
  const td=a[today]||{};const parts=TK.filter(([k])=>td[k]);
  if(parts.length)box.append(el('ul',{class:'dash-kinds','aria-label':'오늘 한 연습 종류별 횟수'},...parts.map(([k,t,v])=>el('li',{},el('a',{href:'#'+v},t+' ',el('b',{},k==='tuner'?td[k]+'번':String(td[k])))))));
  // 7-day bars
  const days=[];const d=new Date();d.setDate(d.getDate()-6);for(let i=0;i<7;i++){days.push([new Date(d),dayTotal(a,dayKey(d))]);d.setDate(d.getDate()+1)}
  const mx=Math.max(goal,...days.map(x=>x[1]));const WK='일월화수목금토';
  const bars=el('div',{class:'week','aria-label':'최근 7일 푼 문제 수'});
  days.forEach(([dt,v],i)=>bars.append(el('div',{class:'wk'+(i===6?' now':''),title:`${dayKey(dt)}: ${v}문제`},el('div',{class:'wk-bar'},el('i',{style:`height:${v?Math.max(6,v/mx*100):0}%`+(v>=goal?';background:var(--good,#1F8A55)':'')})),el('span',{},WK[dt.getDay()]))));
  box.append(bars);
  // weak area (ear stats by category)
  const st=LS.get('er_stats',{});const cat={};for(const[k,s]of Object.entries(st)){const p=k.split(':')[0];cat[p]=cat[p]||{c:0,n:0};cat[p].c+=s.c;cat[p].n+=s.n}
  const CN={int:['음정','ear-int'],chd:['화음','ear-chd'],inv:['전위','ear-inv'],scl:['음계','ear-scl'],prg:['코드 진행','ear-prg'],mel:['멜로디','ear-mel']};
  const weak=Object.entries(cat).filter(([p,s])=>CN[p]&&s.n>=10&&s.c/s.n<.85).sort((x,y)=>x[1].c/x[1].n-y[1].c/y[1].n)[0];
  const recs=recommend();const top=recs[0];
  const rec=el('div',{class:'rec'},el('div',{class:'dash-k'},'오늘의 추천 연습'),
    el('a',{class:'rec-main',href:'#'+top.id},el('b',{},top.title),el('span',{},top.why),el('i',{'aria-hidden':'true'},'→')));
  const alt=el('div',{class:'row rec-alt'});
  recs.slice(1).filter(r=>!(last&&r.id===last.id)).slice(0,2).forEach(r=>alt.append(el('a',{class:'btn',href:'#'+r.id,title:r.why},r.title)));
  rec.append(alt);box.append(rec);
  box.append(el('div',{class:'dash-goal'},el('span',{},'하루 목표'),seg([[10,'10'],[20,'20'],[40,'40'],[60,'60']],goal,v=>{LS.set('mc_goal',v);box.replaceWith(dashboard())}),el('span',{class:'note'},'문제'),
    el('a',{class:'dash-bk',href:'#ear-stats',onclick:()=>{try{sessionStorage.setItem('mc_goto','backup')}catch(e){}}},'기록 백업·옮기기')));
  return box}

// ---------- 4-week self-study plan (M13): 20 days × 15 min, every task links to a page, progress saved on this device ----------
const PLAN=[
 {w:'1주: 귀 열기',d:'넓은 음정, 장·단 3화음, 4분·8분음표 리듬',days:[
  [['test','청음 실력 테스트','3분, 지금 점수 기록해 두기'],['learn-intervals','이론 레슨 4. 음정 세는 법','5분 읽기']],
  [['course','단계별 코스: 음정 Lv.1~2','넓은 음정부터'],['rhythm','리듬 1단계','듣고 고르기']],
  [['course','단계별 코스: 화음 Lv.1~2','메이저와 마이너'],['sing','시창 Lv.1','2문제 불러 보기']],
  [['ear-int','음정 청음','상행 3도·4도·5도만 골라서'],['rhythm','리듬 2단계','8분음표 섞기'],['learn-counting','이론 레슨 12. 리듬 세기','5분 읽기, 1 앤 2 앤']],
  [['func','기능 청음 Lv.1','도·미·솔부터'],['kbd','건반 청음 Lv.1~2','들은 음 건반으로 누르기']]]},
 {w:'2주: 3화음과 음계',d:'3화음 4종, 장·단음계, 짧은 멜로디',days:[
  [['learn-triads','이론 레슨 7. 3화음','5분 읽기'],['course','단계별 코스: 음정 Lv.3~4','장3도·단3도, 2도와 3도']],
  [['ear-chd','화음 청음','3화음 4종(메이저·마이너·디미니시·오그먼트)'],['clap','박수로 리듬 치기 Lv.1~3','들은 리듬을 손뼉으로 따라 치기']],
  [['learn-keysig','이론 레슨 11. 조표 읽기','5분 읽기'],['ear-scl','음계 청음','장음계·자연단음계·화성단음계']],
  [['ear-mel','멜로디 받아쓰기','3음, 계이름 버튼으로'],['sing','시창 Lv.2','2문제']],
  [['kbd','건반 청음 Lv.5~6','멜로디 3~4음'],['course','단계별 코스: 화음 Lv.3~4','3화음 4종·서스 화음']]]},
 {w:'3주: 7화음과 코드 진행',d:'7화음 4종, 장조 진행 받아쓰기, 전위',days:[
  [['learn-sevenths','이론 레슨 8. 7화음','5분 읽기'],['course','단계별 코스: 화음 Lv.5~6','메이저7·도미넌트7부터']],
  [['learn-cadence','이론 레슨 10. 종지와 진행','5분 읽기'],['ear-prg','코드 진행 청음','장조 3화음']],
  [['ear-inv','화음 전위','기본형·1·2전위'],['rhythm','리듬 5~6단계','당김음·셋잇단음표']],
  [['ear-mel','멜로디 받아쓰기','4음, 설정에서 건반으로 누르기'],['sing','시창 Lv.3','2문제']],
  [['ear-prg','코드 진행 청음','장조 7화음'],['func','기능 청음 Lv.3','장음계 7음']]]},
 {w:'4주: 실전처럼',d:'하행·화성 음정, 단조와 세컨더리 도미넌트, 시간 재고 풀기',days:[
  [['course','단계별 코스: 음정 Lv.9~10','하행·동시에 울리는 음정'],['rhythm','리듬 8~9단계','박을 넘는 당김음·셔플']],
  [['ear-prg','코드 진행 청음','단조, 그다음 세컨더리 도미넌트'],['learn-progressions','이론 레슨 13. 코드 진행 외우기','숫자로 외우고 다른 키로 옮기기']],
  [['kbd','건반 청음 Lv.11','멜로디+리듬 받아쓰기'],['sing','시창 Lv.4','2문제']],
  [['exam','모의 청음 시험','15분, 시간 재고 한 번에']],
  [['ear-stats','내 청음 기록','약한 항목 TOP5 다시'],['test','청음 실력 테스트 다시 보기','첫날 점수와 비교']]]}];
view('plan','청음 독학 4주 계획',main=>{
  main.append(pageHead('청음 독학 4주 계획','하루 15분, 주 5일, 4주. 무엇부터 해야 할지 모를 때 이 순서대로 하면 돼요. 할 일을 누르면 그 연습으로 바로 가고, 다 한 날은 체크해 두면 이 기기에 저장돼요.',['연습문제','#practice']));
  const st=Object.assign({done:{}},LS.get('mc_plan',{}));const save=()=>LS.set('mc_plan',st);
  const total=PLAN.reduce((s,w)=>s+w.days.length,0);const box=el('div');main.append(box);
  function render(){box.innerHTML='';const n=Object.keys(st.done).filter(k=>st.done[k]).length;
    let next=null;PLAN.forEach((w,wi)=>w.days.forEach((_,di)=>{if(!next&&!st.done[`${wi+1}-${di+1}`])next=`${wi+1}-${di+1}`}));
    const top=el('section',{class:'panel plan-top'},
      el('div',{class:'row',style:'justify-content:space-between;align-items:baseline'},el('h2',{class:'h3'},next?`오늘 할 차례: ${next.replace('-','주 ')}일`:'4주 계획을 모두 마쳤어요!'),el('span',{class:'note'},`${total}일 중 ${n}일 완료`)),
      el('div',{class:'prog',role:'progressbar','aria-label':'계획 진행률','aria-valuemin':'0','aria-valuemax':String(total),'aria-valuenow':String(n)},el('i',{style:`width:${n/total*100}%`})),
      next?el('div',{class:'row'},el('button',{class:'btn primary',onclick:()=>{const t=document.getElementById('plan-'+next);if(t){t.scrollIntoView({behavior:'smooth',block:'center'});t.querySelector('a')?.focus({preventScroll:true})}}},'오늘 할 일 보기 ↓')):el('p',{class:'note'},'첫날 본 청음 테스트 점수와 비교해 보세요. 다시 처음부터 하거나, 약한 영역만 골라 반복해도 좋아요.'));
    box.append(top);
    PLAN.forEach((w,wi)=>{const sec=el('section',{class:'panel plan-week'},el('h2',{class:'h3'},w.w),el('p',{class:'note'},w.d));const ol=el('ol',{class:'plan-days'});
      w.days.forEach((tasks,di)=>{const id=`${wi+1}-${di+1}`,done=!!st.done[id];
        ol.append(el('li',{class:'plan-day'+(done?' done':'')+(id===next?' now':''),id:'plan-'+id},
          el('div',{class:'pd-head'},el('b',{},`${di+1}일`),
            el('button',{class:'btn plan-chk','aria-pressed':String(done),'aria-label':`${wi+1}주 ${di+1}일 ${done?'완료 취소':'완료로 표시'}`,onclick:()=>{if(done)delete st.done[id];else{st.done[id]=dayKey()}save();render()}},done?'✓ 완료':'다 했어요')),
          el('ul',{},...tasks.map(([k,t,d])=>el('li',{},el('a',{href:'#'+k},t),el('span',{class:'pd-d'},' · '+d))))))});
      sec.append(ol);box.append(sec)});
    if(n)box.append(el('div',{class:'row'},el('button',{class:'btn',onclick:()=>{st.done={};save();render()}},'체크 모두 지우기')));
    box.append(el('p',{class:'note'},'연습 순서는 이 사이트 기능 기준의 참고용이에요. 실력에 따라 쉬운 날은 건너뛰고, 어려운 날은 하루 더 해도 괜찮아요.'));
    fixLinks(box)}
  render()});


document.getElementById('menu-btn').onclick=()=>{document.getElementById('sheet').hidden=false};
document.getElementById('sheet-close').onclick=closeMenu;
document.getElementById('sheet').onclick=e=>{if(e.target.id==='sheet')closeMenu()};
route();
