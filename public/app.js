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
function detectPitch(buf,sr){let rms=0;for(const v of buf)rms+=v*v;rms=Math.sqrt(rms/buf.length);if(rms<.008)return -1;
  let r1=0,r2=buf.length-1;const th=.2;for(let i=0;i<buf.length/2;i++)if(Math.abs(buf[i])<th){r1=i;break}
  for(let i=1;i<buf.length/2;i++)if(Math.abs(buf[buf.length-i])<th){r2=buf.length-i;break}
  const b=buf.slice(r1,r2),n=Math.min(b.length,Math.ceil(sr/65)+2);const L=b.length;const c=new Float32Array(n);for(let i=0;i<n;i++)for(let j=0;j<L-i;j++)c[i]+=b[j]*b[j+i];
  let d=0;while(d<n-1&&c[d]>0)d++;if(d>=n-1){d=0;while(d<n-1&&c[d]>c[d+1])d++}let mx=-1,mp=-1;for(let i=d;i<n;i++)if(c[i]>mx){mx=c[i];mp=i}
  if(mp<1||mp>=n-1||mx*L/(L-mp)<c[0]*.45)return -1;for(let i=d+1;i<mp;i++)if(c[i]>=mx*.9&&c[i]>=c[i-1]&&c[i]>=c[i+1]){mp=i;break}const x1=c[mp-1],x2=c[mp],x3=c[mp+1];const a=(x1+x3-2*x2)/2,bb=(x3-x1)/2;let T0=mp;if(a)T0=mp-bb/(2*a);
  const f=sr/T0;return f>50&&f<2000?f:-1;}
let mic=null;
async function startMic(onPitch){audio();if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia)throw new Error('nomic');
  const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false}});
  const src=ctx.createMediaStreamSource(stream),an=ctx.createAnalyser();an.fftSize=2048;src.connect(an);
  const buf=new Float32Array(an.fftSize);let raf=0,alive=true;
  const loop=()=>{if(!alive)return;an.getFloatTimeDomainData(buf);onPitch(detectPitch(buf,ctx.sampleRate));raf=requestAnimationFrame(loop)};loop();
  mic={stop(){alive=false;cancelAnimationFrame(raf);stream.getTracks().forEach(t=>t.stop());src.disconnect();mic=null}};return mic;}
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
  if(curCleanup){try{curCleanup()}catch(e){}curCleanup=null}stopMic();stopAll();
  const main=$('main');main.innerHTML='';curView=id;
  if(!PUB)document.title=(v.title?v.title+' · ':'')+'윤주성 음악교실';
  const r=v.render(main,id);if(typeof r==='function')curCleanup=r;
  document.querySelectorAll('[data-nav]').forEach(a=>a.setAttribute('aria-current',String(a.dataset.nav===id||(id.startsWith(a.dataset.nav)&&a.dataset.nav!=='home'))));fixLinks();
  if(SHORTCUTS[id]&&!window.matchMedia('(hover:none)').matches)main.append(el('p',{class:'kbd-hint'},'키보드로도 할 수 있어요 · ',el('button',{class:'linkbtn',onclick:showKeys},el('kbd',{},'?'),' 단축키 보기')));
  closeMenu();window.scrollTo(0,0);}
// ---------- keyboard: shortcut help + keep Space/Enter native on focused controls ----------
const K_EAR=[['Space','듣기 · 다시 듣기'],['1–9','보기 고르기'],['Enter','다음 문제'],['A','다시 듣기'],['D','한 음씩 듣기']];
const K_LV=[['Space','듣기'],['1–9','보기 고르기'],['Enter','다음 문제']];
const SHORTCUTS={chordsym:[['건반 누르기','음 고르기 · 다시 누르면 빼기'],['Enter','확인 · 다음 문제']],rdict:[['1–9 · 0 · -','음표 넣기'],['Backspace','하나 지우기'],['Enter','확인 · 다음 문제'],['Space','듣기']],'ear-int':K_EAR,'ear-chd':K_EAR,'ear-inv':K_EAR,'ear-scl':K_EAR,'ear-prg':K_EAR,'ear-mel':K_EAR,course:K_LV,test:K_LV,daily:K_LV,review:K_LV,clap:[['Space','시작 · 화면 두드리기 모드에서 치기'],['Enter','다음 문제'],['마이크','박수를 치면 자동 채점']],singint:[['Tab → Enter','버튼 고르기'],['마이크','음을 부르면 자동 채점']],exam:[['Space','듣기(문제마다 2번)'],['← →','이전 · 다음 문제'],['1–9','보기 고르기(음정·화음·리듬)']],func:K_LV,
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
if(PUB&&'serviceWorker' in navigator){window.addEventListener('load',()=>navigator.serviceWorker.register('/sw.js').catch(()=>{}))}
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
const ACT_PAGES=['chordsym','clap','rdict','singint','review','daily','test','exam','course','kbd','func','rhythm','ear-int','ear-chd','ear-inv','ear-scl','ear-prg','ear-mel','sing','staff'];
const dayKey=(d=new Date())=>{const z=n=>String(n).padStart(2,'0');return d.getFullYear()+'-'+z(d.getMonth()+1)+'-'+z(d.getDate())};
function actLog(){let a=LS.get('mc_act',null);if(!a){a={};const old=LS.get('er_days',{});for(const[d,n]of Object.entries(old))a[d]={ear:n};LS.set('mc_act',a)}return a}
// rhythm accuracy across rhythm pages: src = listen | tap | clap; err = mean timing error in ms (tap/clap)
function rhyLog(src,ok,err){const r=LS.get('mc_rstats',{});const s=r[src]=r[src]||{n:0,c:0,e:0,en:0};s.n++;if(ok)s.c++;if(err!=null){s.e+=err;s.en++}LS.set('mc_rstats',r)}
function logAct(kind,n){const a=actLog(),d=dayKey();a[d]=a[d]||{};a[d][kind]=(a[d][kind]||0)+(n||1);LS.set('mc_act',a);
  if(curView&&ACT_PAGES.includes(curView))LS.set('mc_last',{id:curView,title:(VIEWS[curView]||{}).title||'',at:Date.now()})}
function dayTotal(a,d){return Object.values(a[d]||{}).reduce((x,y)=>x+y,0)}
function streakDays(a){let n=0;const d=new Date();if(!dayTotal(a,dayKey(d)))d.setDate(d.getDate()-1);while(dayTotal(a,dayKey(d))>0){n++;d.setDate(d.getDate()-1)}return n}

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
function keyWidth(k){const n={C:0,Am:0,G:1,Em:1,F:1,Dm:1,D:2,Bm:2,Bb:2,Gm:2,A:3,'F#m':3,Eb:3,Cm:3,E:4,Ab:4}[k];return (n||0)*11}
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
    return {key:'mel',seq,ans:seq.slice(1).map(String),choices:SOL.map((x,i)=>({id:String(i),ko:x,en:NUM[i]})),ev,notes,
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
    return {alt:g=>build([seq[0],...g]).ev,key:'prg',set,seq,ans:seq.slice(1),choices:P.ids.map(id=>({id,ko:lab(id),en:lab(id)})),ev,notes:allNotes,sub:t('subP_'+set),multi:true,pos:0,res:[],kp:'prg:',first:P.first,lab,eachNotes:p=>ev[Math.min(p+1,3)].notes};}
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
  if(finished){$('next').textContent=t('again');$('each').hidden=true}
  drawKbd(answered&&Q?Q.notes:[]);
  $('score').innerHTML=`<span>${t('cnt')} <b>${sess.n}${cfg.len?' / '+cfg.len:''}</b></span><span>${t('acc')} <b>${sess.n?Math.round(sess.c/sess.n*100):0}%</b></span><span>${t('streak')} <b>${streak}</b></span>`;}
function newQ(){if(finished)return;Q=gen();answered=false;$('fb').textContent='';$('fb').className='feedback';renderQ();replay();}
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
    if(Q.pos>=Q.ans.length){answered=true;const all=Q.res.every(r=>r.ok);if(!all&&cfg.mode==='prg')Q.mine=Q.res.map(r=>r.g);sess.n++;if(all){sess.c++;streak++}else streak=0;if(cfg.len&&sess.n>=cfg.len)finished=true;
      $('fb').textContent=all?t('good'):t('bad')+' '+Q.ans.map(Q.lab).join(' – ');$('fb').className='feedback '+(all?'good':'bad');}
    renderQ();return;}
  answered=true;const ok=id===Q.ans;if(!ok)Q.mine=id;rec(Q.key,ok);tally(Q.key,ok);sess.n++;if(ok){sess.c++;streak++}else streak=0;if(cfg.len&&sess.n>=cfg.len)finished=true;
  renderQ();document.querySelectorAll('.ans').forEach(b=>{if(b.dataset.id===Q.ans)b.classList.add('good');else if(b.dataset.id===id)b.classList.add('bad')});
  const c=Q.choices.find(x=>x.id===Q.ans);$('fb').textContent=ok?t('good'):`${t('bad')} ${lang==='ko'?c.ko:c.en}`;$('fb').className='feedback '+(ok?'good':'bad');
  if(ok&&cfg.auto&&!finished){const q0=Q;setTimeout(()=>{if(Q===q0&&view==='drill'&&document.body.contains(main.firstChild))newQ()},1100)}}

// keyboard C3..B5 (MIDI 48..83)
const NAMES=['C','C♯','D','E♭','E','F','F♯','G','A♭','A','B♭','B'];
function drawKbd(hl){const svg=$('kbd');const lo=48,hi=83;const whites=[];for(let m=lo;m<=hi;m++)if(![1,3,6,8,10].includes(m%12))whites.push(m);
  const W=700/whites.length;let s='';const H=new Set(hl);
  whites.forEach((m,i)=>{s+=`<rect x="${i*W+.5}" y="1" width="${W-1}" height="86" rx="3" fill="${H.has(m)?'var(--key-hi)':'var(--key-w)'}" stroke="var(--line)"/>`;
    if(m%12===0)s+=`<text x="${i*W+W/2}" y="80" font-size="9" text-anchor="middle" fill="${H.has(m)?'var(--accent-ink)':'#7a8090'}" font-family="IBM Plex Mono,monospace">C${Math.floor(m/12)-1}</text>`;});
  for(let m=lo;m<=hi;m++){if(![1,3,6,8,10].includes(m%12))continue;const wi=whites.filter(x=>x<m).length;
    s+=`<rect x="${wi*W-W*.32}" y="1" width="${W*.64}" height="54" rx="2" fill="${H.has(m)?'var(--key-hi)':'var(--key-b)'}"/>`;}
  svg.innerHTML=s;svg.setAttribute('aria-label',hl.length?t('tones')+': '+hl.map(m=>NAMES[m%12]+(Math.floor(m/12)-1)).join(' '):'');}

function renderResult(){const keys=Object.keys(sess.items).sort((a,b)=>(sess.items[b].w/sess.items[b].n)-(sess.items[a].w/sess.items[a].n));
  let h=`<div class="q" style="font-family:var(--f-display);font-weight:700;font-size:1.15rem">${t('done')} · ${t('total')} ${sess.n?Math.round(sess.c/sess.n*100):0}%</div>`;
  h+=`<div style="overflow-x:auto"><table><thead><tr><th>${t('item')}</th><th>${t('heard')}</th><th>${t('wrong')}</th><th>${t('acc')}</th><th></th></tr></thead><tbody>`;
  keys.forEach(k=>{const it=sess.items[k];const p=Math.round((it.n-it.w)/it.n*100);h+=`<tr><td>${labelFor(k)}</td><td>${it.n}</td><td>${it.w}</td><td>${p}%</td><td><div class="bar"><i class="${p<60?'low':''}" style="width:${p}%"></i></div></td></tr>`});
  $('result').innerHTML=h+'</tbody></table></div>';}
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
function exportData(){const data={};backupKeys().forEach(k=>{try{data[k]=JSON.parse(localStorage.getItem(k))}catch(e){}});
  const blob=new Blob([JSON.stringify({app:'music.yoonjoosung.com',v:1,at:new Date().toISOString(),data},null,1)],{type:'application/json'});
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='music-practice-backup-'+dayKey()+'.json';document.body.append(a);a.click();
  setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},1000)}
function parseBackup(txt){let o;try{o=JSON.parse(txt)}catch(e){return null}
  if(!o||typeof o!=='object'||!o.data||typeof o.data!=='object'||Array.isArray(o.data))return null;
  const d={};for(const[k,v]of Object.entries(o.data))if(/^(mc_|er_)[a-z_0-9]{1,40}$/.test(k))d[k]=v;return Object.keys(d).length?d:null}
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
  h+=`<div class="backup"><div class="note">기록 백업 <small>기록은 이 기기에만 저장돼요. 파일로 내보내면 다른 기기나 새 브라우저에서 가져올 수 있어요.</small></div>
    <div class="row"><button class="btn" id="exp">내보내기 (파일 저장)</button><label class="btn" for="impf">가져오기</label><input type="file" id="impf" accept="application/json,.json" hidden></div>
    ${impArm?`<div class="feedback bad" role="alert">이 파일의 기록 ${Object.keys(impArm).length}개 항목으로 지금 기록을 바꿀까요? <button class="btn" id="impok">바꾸기</button> <button class="btn" id="impno">취소</button></div>`:''}
    ${impMsg?`<p class="note" role="status">${esc(impMsg)}</p>`:''}</div>`;
  h+=`<div><button class="btn" id="reset">${resetArm?t('resetQ'):t('reset')}</button></div>`;
  box.innerHTML=h;
  box.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>go(b.dataset.go));
  $('exp').onclick=()=>{exportData();impMsg='기록 파일을 저장했어요.';renderStats()};
  $('impf').onchange=e=>{const f=e.target.files&&e.target.files[0];if(!f)return;if(f.size>2e6){impMsg='파일이 너무 커요.';renderStats();return}
    f.text().then(txt=>{const d=parseBackup(txt);if(!d){impArm=null;impMsg='음악교실 기록 파일이 아니에요.'}else{impArm=d;impMsg=''}renderStats()})};
  if(impArm){$('impok').onclick=()=>{backupKeys().forEach(k=>{try{localStorage.removeItem(k)}catch(e){}});const n=Object.keys(impArm).length;
      Object.entries(impArm).forEach(([k,v])=>LS.set(k,v));impArm=null;stats=LS.get('er_stats',{});days=LS.get('er_days',{});impMsg=`가져왔어요 (${n}개 항목).`;renderStats()};
    $('impno').onclick=()=>{impArm=null;impMsg='';renderStats()}}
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
    if(S.result){const{p,stars}=S.result;drill.append(el('div',{class:'result-big'},el('b',{},Math.round(p*100)+'%'),el('span',{class:'lv-s big'},'★'.repeat(stars)+'☆'.repeat(3-stars))),
      el('p',{},stars?(st.lv<8?`통과! Lv.${st.lv+1}이 열렸어요.`:'마지막 레벨까지 통과했어요!'):'80% 이상이면 통과예요. 한 번 더 해 볼까요?'));
      const ms=Object.entries(S.miss).sort((a,b)=>b[1]-a[1]);if(ms.length)drill.append(el('p',{class:'note'},'자주 틀린 음: '+ms.slice(0,4).map(([o,n])=>`${FDEG[o][0]}(${FDEG[o][1]}) ${n}번`).join(', ')));
      drill.append(el('div',{class:'row'},el('button',{class:'btn',onclick:newSession},'다시 하기'),shareBtn(`기능 청음 Lv.${st.lv}: ${Math.round(p*100)}% ${'★'.repeat(stars)}${'☆'.repeat(3-stars)}`),stars&&st.lv<8?el('button',{class:'btn primary',onclick:()=>{st.lv++;save();S=null;renderLevels();newSession()}},'다음 레벨 →'):null));return}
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
  function newSession(){S={n:0,c:0,q:null,ans:null,done:false,miss:{},result:null};nextQ()}
  function nextQ(){S.q=courseQ(st.track,P().lv-1,Math.random,S.q);S.ans=null;S.done=false;renderDrill();play()}
  function play(){if(S&&S.q)playEvents(S.q.ev)}
  function arp(){if(S&&S.q)playEvents(courseArp(st.track,S.q))}
  function hearMine(){if(!S||S.ans==null)return;// correct answer, then the chosen answer on the same root
    const mine=st.track==='int'?(()=>{const s=INTERVALS.find(x=>x.id===S.ans).s,lo=S.q.root;const m=L().mode;return m==='harm'?[{at:0,dur:1.5,notes:[lo,lo+s],vel:.75}]:m==='desc'?[{at:0,dur:.8,notes:[lo+s],vel:.8},{at:.75,dur:1.1,notes:[lo],vel:.8}]:[{at:0,dur:.8,notes:[lo],vel:.8},{at:.75,dur:1.1,notes:[lo+s],vel:.8}]})()
      :[{at:0,dur:1.7,notes:[S.q.root-12,...CHORDS.find(x=>x.id===S.ans).t.map(t=>S.q.root+t)],vel:.72}];
    playEvents([...S.q.ev,...mine.map(e=>({...e,at:e.at+2}))])}
  function answer(id){if(!S||S.done||S.result)return;S.done=true;S.ans=id;S.n++;const ok=id===S.q.id;if(ok)S.c++;else{S.miss[S.q.id]=(S.miss[S.q.id]||0)+1;wrongAdd(st.track,P().lv-1,S.q)}
    logAct('ear');renderDrill();if(ok&&S.n<CLEN)timer=setTimeout(()=>{if(S&&S.done&&!S.result)nextQ()},900)}
  function next(){if(!S)return;if(S.n>=CLEN){finish();return}nextQ()}
  function finish(){const p=S.c/S.n,stars=p>=1?3:p>=.9?2:p>=.8?1:0;if(stars>(P().stars[P().lv]||0)){P().stars[P().lv]=stars;save()}S.result={p,stars};renderTabs();renderLevels();renderDrill()}
  function renderDrill(){drill.innerHTML='';const lv=L(),n=P().lv;
    drill.append(el('div',{class:'row',style:'justify-content:space-between;align-items:baseline'},el('h2',{class:'h3'},`${T().name} Lv.${n} ${lv.t}`),
      S&&!S.result?el('span',{class:'note'},`${Math.min(S.n+(S.done?0:1),CLEN)} / ${CLEN}`):null));
    if(!S){drill.append(el('p',{class:'note'},`${lv.d}. 소리를 듣고 이름을 고르세요. 틀리면 정답과 내 답을 이어서 들어 볼 수 있어요.`),
      el('div',{class:'row'},el('button',{class:'btn primary big',onclick:newSession},'▶ 시작')));return}
    if(S.result){const{p,stars}=S.result;drill.append(el('div',{class:'result-big'},el('b',{},Math.round(p*100)+'%'),el('span',{class:'lv-s big'},'★'.repeat(stars)+'☆'.repeat(3-stars))),
      el('p',{},stars?(n<10?`통과! Lv.${n+1}이 열렸어요.`:`${T().name}를 끝까지 통과했어요!`):'80% 이상이면 통과예요. 한 번 더 해 볼까요?'));
      const ms=Object.entries(S.miss).sort((a,b)=>b[1]-a[1]);if(ms.length)drill.append(el('p',{class:'note'},'자주 틀린 것: '+ms.slice(0,4).map(([id,k])=>`${name(id)[0]} ${k}번`).join(', ')));
      drill.append(el('div',{class:'row'},el('button',{class:'btn',onclick:newSession},'다시 하기'),shareBtn(`${T().name} Lv.${n} ${lv.t}: ${Math.round(p*100)}% ${'★'.repeat(stars)}${'☆'.repeat(3-stars)}`),stars&&n<10?el('button',{class:'btn primary',onclick:()=>{P().lv++;save();renderLevels();newSession()}},'다음 레벨 →'):null));return}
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
    box.append(el('h2',{class:'h3'},'문제 다시 듣기'),ol);fixLinks(box)}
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
          el('p',{class:'test-sum'},S.grad?`두 번 연속 맞힌 ${S.grad}개는 목록에서 뺐어요.`:'한 번 맞힌 소리는 다음 복습에서 한 번 더 맞히면 졸업해요.'))}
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
    S.log.push({s:S.q.s,ok});render();const fb=drill.querySelector('.feedback');
    if(fb)fb.textContent=ok?`정답! ${SI_NAME(S.q.s)}를 정확히 불렀어요.`:`${why||''} 정답 소리를 들려 드릴게요. 기준음 → ${SI_NAME(S.q.s)}${best!=null&&Math.abs(best)<=300?` (가장 가까웠던 때 ${best>0?'+':''}${best}센트)`:''}`;
    if(!ok)setTimeout(playAns,300);else if(S.n<SI_LEN)timer=setTimeout(()=>{if(S&&S.done&&!S.result)next()},1300)}
  function next(){clearTimeout(timer);if(!S)return;if(S.n>=SI_LEN){const p=S.c/S.n,stars=p>=1?3:p>=.9?2:p>=.8?1:0;if(stars>(st.stars[st.lv]||0)){st.stars[st.lv]=stars;save()}S.result={p,stars};stopSi();renderLevels();render();return}nextQ()}
  function render(){drill.innerHTML='';const lv=SILV[st.lv-1],n=st.lv;
    drill.append(el('div',{class:'row',style:'justify-content:space-between;align-items:baseline'},el('h2',{class:'h3'},`Lv.${n} ${lv.t}`),S&&!S.result?el('span',{class:'note'},`${Math.min(S.n+(S.done?0:1),SI_LEN)} / ${SI_LEN}`):null));
    if(!S){drill.append(el('p',{class:'note'},`${lv.d}. 기준음이 나오면 마음속으로 음정을 떠올린 뒤 소리 내어 불러요. 맞는 높이를 잠깐(0.6초) 유지하면 정답이에요. 이어폰을 쓰면 더 정확해요.`),
      el('div',{class:'row'},el('button',{class:'btn primary big',onclick:()=>{newSession();if(!micOn)micStart()}},'🎤 시작(마이크 켜기)')),el('p',{class:'note si-msg'}));return}
    if(S.result){const{p,stars}=S.result;drill.append(el('div',{class:'result-big'},el('b',{},Math.round(p*100)+'%'),el('span',{class:'lv-s big'},'★'.repeat(stars)+'☆'.repeat(3-stars))),
      el('p',{},stars?(n<SILV.length?`통과! Lv.${n+1}이 열렸어요.`:'마지막 레벨까지 통과했어요!'):'80% 이상이면 통과예요. 한 번 더 해 볼까요?'),
      el('ul',{class:'si-log'},...S.log.map(x=>el('li',{class:x.ok?'ok':'no'},(x.ok?'✓ ':'✗ ')+SI_NAME(x.s)))),
      el('div',{class:'row'},el('button',{class:'btn',onclick:()=>{newSession();micStart()}},'다시 하기'),shareBtn(`음정 부르기 Lv.${n} ${lv.t}: ${Math.round(p*100)}% ${'★'.repeat(stars)}${'☆'.repeat(3-stars)}`),stars&&n<SILV.length?el('button',{class:'btn primary',onclick:()=>{st.lv++;save();renderLevels();newSession();micStart()}},'다음 레벨 →'):null));return}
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
  function finishQ(ok,msg){S.done=true;S.n++;if(ok)S.c++;logAct('ear');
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
    if(S.result){const{p,stars}=S.result;drill.append(el('div',{class:'result-big'},el('b',{},Math.round(p*100)+'%'),el('span',{class:'lv-s big'},'★'.repeat(stars)+'☆'.repeat(3-stars))),
      el('p',{},stars?(n<KBLV.length?`통과! Lv.${n+1}이 열렸어요.`:'마지막 레벨까지 통과했어요!'):'80% 이상이면 통과예요. 한 번 더 해 볼까요?'),
      el('div',{class:'row'},el('button',{class:'btn',onclick:newSession},'다시 하기'),shareBtn(`건반 청음 Lv.${n} ${lv.t}: ${Math.round(p*100)}% ${'★'.repeat(stars)}${'☆'.repeat(3-stars)}`),stars&&n<KBLV.length?el('button',{class:'btn primary',onclick:()=>{st.lv++;save();renderLevels();newSession()}},'다음 레벨 →'):null));return}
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
function csQ(i,r=Math.random){const L=CSLV[i];const pick=a=>a[Math.floor(r()*a.length)];
  for(let t=0;t<100;t++){const root=pick(CS_ROOTS[L.roots]),qk=pick(L.q),Q=CS_Q[qk];
    const notes=Q.f.map(([d,s])=>csSpell(root,d,s));
    // keep spellings readable: no double sharps/flats except the 𝄫7 of a dim7
    if(notes.some((n,j)=>Math.abs(n.acc)>1&&!(qk==='dim7'&&j===3)))continue;
    // and no C♭/F♭/E♯/B♯: those chords are normally written from the other spelling (C♯m, not D♭m)
    if(notes.some(n=>(n.acc===-1&&(n.li===0||n.li===3))||(n.acc===1&&(n.li===2||n.li===6))))continue;
    const suf=i>=3&&!L.slash?pick(Q.s):Q.s[0];let sym=csName(notes[0])+suf,bass=null;
    if(L.slash){const j=1+Math.floor(r()*(notes.length-1));bass=notes[j];sym+='/'+csName(bass)}
    return{sym,qk,notes,pcs:[...new Set(notes.map(n=>n.pc))].sort((a,b)=>a-b),bass:bass?bass.pc:null}}
  return csQ(0,r)}
// grade a set of pressed midi notes: same pitch classes (any octave), and for slash chords the lowest note is the bass
function csGrade(q,sel){const pcs=[...new Set(sel.map(m=>m%12))].sort((a,b)=>a-b);
  const missing=q.pcs.filter(p=>!pcs.includes(p)),extra=pcs.filter(p=>!q.pcs.includes(p));
  const low=sel.length?Math.min(...sel)%12:null,bassOk=q.bass==null||low===q.bass;
  return{ok:!missing.length&&!extra.length&&bassOk,missing,extra,bassOk}}
// a playable voicing of the answer: bass (or root) low, the rest stacked above
function csVoice(q){const first=q.bass!=null?q.bass:q.notes[0].pc;
  return[48+first,...[...new Set(q.notes.map(n=>n.pc))].filter(p=>p!==first).map(p=>60+p).sort((a,b)=>a-b)]}

view('chordsym','코드 이름 읽기 연습',main=>{
  const st=Object.assign({lv:1,stars:{},all:false},LS.get('mc_chordsym',{}));const save=()=>LS.set('mc_chordsym',st);
  main.append(pageHead('코드 이름 읽기 연습','코드 이름을 보고 구성음을 화면 건반에서 골라요. 옥타브는 상관없고, 슬래시 코드는 / 뒤의 음을 가장 낮게 눌러요.',['연습문제','#practice']));
  const drill=el('section',{class:'panel'}),lvBox=el('section',{class:'panel'});main.append(drill,lvBox);
  let S=null,timer=null,kb=null,info=null,ctrl=null,sel=new Set();const L=()=>CSLV[st.lv-1];const unlocked=n=>st.all||n===1||(st.stars[n-1]||0)>0;
  function renderLevels(){lvBox.innerHTML='';
    lvBox.append(el('div',{class:'row',style:'justify-content:space-between;align-items:baseline'},el('h2',{class:'h3'},'레벨'),el('span',{class:'note'},`레벨당 ${CS_LEN}문제 · 80% 이상이면 다음 레벨`)));
    const g=el('div',{class:'lv-grid'});
    CSLV.forEach((lv,i)=>{const n=i+1,s=st.stars[n]||0,open=unlocked(n);
      g.append(el('button',{class:'lv'+(st.lv===n?' on':''),disabled:!open,'aria-pressed':String(st.lv===n),onclick:()=>{st.lv=n;save();S=null;clearTimeout(timer);renderLevels();renderDrill()}},
        el('span',{class:'lv-n'},open?'Lv.'+n:'🔒 '+n),el('b',{},lv.t),el('span',{class:'lv-d'},lv.d),el('span',{class:'lv-s','aria-label':`별 ${s}개`},'★'.repeat(s)+'☆'.repeat(3-s))))});
    lvBox.append(g,el('div',{class:'row'},tog('모든 레벨 열기',st.all,()=>{st.all=!st.all;save();renderLevels()})),
      el('p',{class:'note'},'코드 이름이 낯설면 ',el('a',{href:'#learn-chordsym'},'16. 코드 이름 읽기'),' 레슨을 먼저 보세요.'))}
  function newSession(){S={n:0,c:0,q:null,done:false,result:null,miss:{}};nextQ()}
  function nextQ(){S.q=csQ(st.lv-1);S.done=false;sel=new Set();renderDrill()}
  const playSet=a=>{if(a.length)playEvents([{at:0,dur:1.4,notes:[...a].sort((x,y)=>x-y),vel:.75}])};
  function press(m){if(!S||!S.q||S.result)return;if(S.done){playEvents([{at:0,dur:.6,notes:[m],vel:.8}]);return}
    if(sel.has(m)){sel.delete(m);kb.unmark(m,'sel')}else{sel.add(m);kb.mark(m,'sel');playEvents([{at:0,dur:.6,notes:[m],vel:.8}])}updInfo()}
  function check(){if(!S||S.done||!sel.size)return;const g=csGrade(S.q,[...sel]);S.done=true;S.n++;if(g.ok)S.c++;else S.miss[S.q.qk]=(S.miss[S.q.qk]||0)+1;logAct('theory');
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
  function next(){clearTimeout(timer);if(!S)return;if(S.n>=CS_LEN){const p=S.c/S.n,stars=p>=1?3:p>=.9?2:p>=.8?1:0;if(stars>(st.stars[st.lv]||0)){st.stars[st.lv]=stars;save()}S.result={p,stars};renderLevels();renderDrill();return}nextQ()}
  const scoreEl=()=>el('div',{class:'score'},el('span',{},'정답 ',el('b',{},`${S.c}/${S.n}`)),el('span',{},'정답률 ',el('b',{},(S.n?Math.round(S.c/S.n*100):0)+'%')));
  function updInfo(){if(S.done)return;const n=S.q.notes.length;info.className='note';
    info.textContent=sel.size?`${sel.size}개 골랐어요 (이 코드는 ${n}음). 다 골랐으면 확인을 눌러요.`:`이 코드는 음 ${n}개예요. 건반을 눌러 고르고, 다시 누르면 빠져요.`;
    const b=$('cs-check');if(b)b.disabled=!sel.size}
  const QN={maj:'장3화음',m:'단3화음',dim:'감3화음',aug:'증3화음',maj7:'메이저7',dom7:'도미넌트7',m7:'마이너7',m7b5:'하프디미니시',dim7:'디미니시7',mM7:'마이너 메이저7',six:'6화음',m6:'마이너6',sus4:'sus4',sus2:'sus2',sus47:'7sus4',add9:'add9',dom9:'9',maj9:'maj9'};
  function renderDrill(){drill.innerHTML='';const lv=L(),n=st.lv;
    drill.append(el('div',{class:'row',style:'justify-content:space-between;align-items:baseline'},el('h2',{class:'h3'},`Lv.${n} ${lv.t}`),S&&!S.result?el('span',{class:'note'},`${Math.min(S.n+(S.done?0:1),CS_LEN)} / ${CS_LEN}`):null));
    if(!S){drill.append(el('p',{class:'note'},`${lv.d}. 코드 이름을 보고 구성음을 건반에서 모두 고른 뒤 확인을 눌러요. 고를 때마다 소리가 나고, 채점 뒤에는 정답 화음을 들려줘요.`),
      el('div',{class:'row'},el('button',{class:'btn primary big',onclick:newSession},'▶ 시작')));return}
    if(S.result){const{p,stars}=S.result;const weak=Object.entries(S.miss).sort((a,b)=>b[1]-a[1]).slice(0,2).map(([k])=>QN[k]);
      drill.append(el('div',{class:'result-big'},el('b',{},Math.round(p*100)+'%'),el('span',{class:'lv-s big'},'★'.repeat(stars)+'☆'.repeat(3-stars))),
      el('p',{},stars?(n<CSLV.length?`통과! Lv.${n+1}이 열렸어요.`:'마지막 레벨까지 통과했어요!'):'80% 이상이면 통과예요. 한 번 더 해 볼까요?'),
      weak.length?el('p',{class:'note'},'자주 틀린 코드: '+weak.join(', ')+'. 레슨 표를 한 번 더 보고 다시 해 보세요.'):null,
      el('div',{class:'row'},el('button',{class:'btn',onclick:newSession},'다시 하기'),shareBtn(`코드 이름 읽기 Lv.${n} ${lv.t}: ${Math.round(p*100)}% ${'★'.repeat(stars)}${'☆'.repeat(3-stars)}`),stars&&n<CSLV.length?el('button',{class:'btn primary',onclick:()=>{st.lv++;save();renderLevels();newSession()}},'다음 레벨 →'):null));return}
    drill.append(el('div',{class:'prog'},el('i',{style:`width:${S.n/CS_LEN*100}%`})));
    drill.append(el('p',{class:'cs-sym','aria-label':'코드 이름 '+S.q.sym},S.q.sym));
    kb=pianoKeys(press,CS_LO,CS_HI);
    info=el('p',{class:'note',role:'status'});ctrl=el('div',{class:'row'},
      el('button',{class:'btn primary',id:'cs-check',disabled:true,onclick:check},'확인'),
      el('button',{class:'btn',onclick:()=>playSet(sel)},'▶ 고른 음 듣기'),
      el('button',{class:'btn',onclick:()=>{sel.forEach(m=>kb.unmark(m,'sel'));sel=new Set();updInfo()}},'모두 지우기'));
    drill.append(el('div',{class:'pkbd-scroll'},kb.el),info,ctrl,scoreEl());updInfo()}
  const onKey=e=>{if(!S||S.result||e.target.closest('.pk'))return;if(e.key==='Enter'){e.preventDefault();S.done?next():check()}};
  document.addEventListener('keydown',onKey);renderLevels();renderDrill();
  return()=>{document.removeEventListener('keydown',onKey);clearTimeout(timer)}});

// ===== theory lessons: score examples you can play + quick quizzes =====
const LESSONS={"learn-staff": {"h1": "1. 오선과 음자리표", "lead": "악보는 다섯 줄 위에 음의 높이를 적은 그림이에요. 줄과 칸, 음자리표 두 가지만 알면 읽기 시작할 수 있어요.", "html": "<h2>오선: 다섯 줄과 네 칸</h2><p>악보의 다섯 줄을 <b>오선</b>이라고 해요. 줄은 아래에서부터 제1선, 제2선… 제5선, 줄 사이의 공간은 아래에서부터 제1간~제4간이라고 불러요. 음표가 <b>위에 있을수록 높은 소리</b>예요.</p><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"c/4:q d/4:q e/4:q f/4:q g/4:q a/4:q b/4:q c/5:q\" data-play=\"seq\" data-bpm=\"84\"><figcaption>도부터 한 칸씩, 한 줄씩 올라가면 음도 한 음씩 올라가요. ▶로 들어 보세요.</figcaption></figure><h2>높은음자리표</h2><p>오선 맨 앞의 기호를 <b>음자리표</b>라고 해요. 노래, 피아노 오른손, 기타·바이올린 악보에 쓰는 <b>높은음자리표</b>(사자리표)는 제2선을 감고 시작하는데, 그 줄이 <b>솔(G)</b>이라는 뜻이에요. 솔 자리를 알면 나머지는 위아래로 세면 돼요.</p><ul><li>줄 위의 음(아래부터): 미 · 솔 · 시 · 레 · 파</li><li>칸 안의 음(아래부터): 파 · 라 · 도 · 미</li></ul><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"e/4:q g/4:q b/4:q d/5:q f/5:w\" data-play=\"seq\" data-bpm=\"84\"><figcaption>높은음자리표의 다섯 줄: 미 솔 시 레 파</figcaption></figure><h2>낮은음자리표</h2><p>피아노 왼손, 베이스, 첼로 악보에는 <b>낮은음자리표</b>(바음자리표)를 써요. 두 점이 제4선을 사이에 두고 찍혀 있고, 그 줄이 <b>파(F)</b>예요.</p><figure class=\"ex\" data-key=\"C\" data-clef=\"bass\" data-time=\"4/4\" data-notes=\"g/2:q b/2:q d/3:q f/3:q a/3:w\" data-play=\"seq\" data-bpm=\"84\"><figcaption>낮은음자리표의 다섯 줄: 솔 시 레 파 라</figcaption></figure><h2>덧줄과 가온 다</h2><p>오선보다 높거나 낮은 음은 짧은 줄을 더 그어서 적어요. 이 짧은 줄이 <b>덧줄</b>이에요. 높은음자리표 아래 덧줄 하나에 걸친 음이 피아노 한가운데의 <b>도</b>로, <b>가온 다</b>(가운데 도, C4)라고 불러요. 낮은음자리표에서는 위쪽 덧줄 하나에 있어요. 두 악보가 이 음에서 만나요.</p><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"c/4:w\" data-play=\"seq\" data-bpm=\"84\"><figcaption>높은음자리표의 가온 다(C4)</figcaption></figure><figure class=\"ex\" data-key=\"C\" data-clef=\"bass\" data-time=\"4/4\" data-notes=\"c/4:w\" data-play=\"seq\" data-bpm=\"84\"><figcaption>낮은음자리표의 가온 다(C4), 같은 소리예요</figcaption></figure><h2>계이름과 음이름</h2><p>도레미파솔라시는 <b>계이름</b>이에요. 음 자체의 이름(<b>음이름</b>)은 우리말로 다라마바사가나, 영어로 C D E F G A B라고 해요. 실용음악에서는 코드 이름 때문에 영어 음이름을 가장 많이 써요.</p><div class=\"quiz\" data-a=\"1\" data-why=\"높은음자리표는 제2선을 감고 시작하고, 그 줄이 솔(G)이에요.\"><p class=\"quiz-q\">높은음자리표에서 제2선(아래에서 두 번째 줄)에 있는 음은?</p><ol><li>미</li><li>솔</li><li>시</li><li>도</li></ol></div><div class=\"quiz\" data-a=\"0\" data-why=\"낮은음자리표는 바음자리표라고도 불러요. 제4선이 파(F)예요.\"><p class=\"quiz-q\">낮은음자리표의 두 점 사이에 있는 줄(제4선)의 음은?</p><ol><li>파</li><li>솔</li><li>도</li><li>라</li></ol></div><div class=\"quiz\" data-a=\"2\" data-why=\"높은음자리표에서 가온 다는 오선 아래 덧줄 하나에 걸쳐 적어요.\"><p class=\"quiz-q\">가온 다(C4)는 높은음자리표에서 어디에 적나요?</p><ol><li>제1선</li><li>제1간</li><li>아래 덧줄 하나</li><li>위 덧줄 하나</li></ol></div>", "n": 1}, "learn-notes": {"h1": "2. 음표와 쉼표", "lead": "음표의 모양은 소리의 길이를 알려 줘요. 머리가 비었는지, 기둥과 꼬리가 있는지만 보면 돼요.", "html": "<h2>음표의 길이</h2><p>4분음표를 <b>1박</b>으로 셀 때 길이는 이렇게 나뉘어요. 하나가 둘로, 둘이 넷으로 쪼개지는 구조예요.</p><table><thead><tr><th>음표</th><th>모양</th><th>박 수</th></tr></thead><tbody><tr><td>온음표</td><td>빈 머리, 기둥 없음</td><td>4박</td></tr><tr><td>2분음표</td><td>빈 머리 + 기둥</td><td>2박</td></tr><tr><td>4분음표</td><td>찬 머리 + 기둥</td><td>1박</td></tr><tr><td>8분음표</td><td>꼬리 1개</td><td>1/2박</td></tr><tr><td>16분음표</td><td>꼬리 2개</td><td>1/4박</td></tr></tbody></table><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"c/5:w\" data-play=\"seq\" data-bpm=\"80\"><figcaption>온음표: 4박</figcaption></figure><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"c/5:h c/5:h\" data-play=\"seq\" data-bpm=\"80\"><figcaption>2분음표 두 개: 2박 + 2박</figcaption></figure><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"c/5:q c/5:q c/5:q c/5:q\" data-play=\"seq\" data-bpm=\"80\"><figcaption>4분음표 네 개: 1박씩</figcaption></figure><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"c/5:8 c/5:8 c/5:8 c/5:8 c/5:8 c/5:8 c/5:8 c/5:8\" data-play=\"seq\" data-bpm=\"80\"><figcaption>8분음표 여덟 개: 반 박씩 (꼬리는 보통 빔으로 이어 그려요)</figcaption></figure><h2>점음표</h2><p>음표 오른쪽에 점이 붙으면 <b>원래 길이의 절반이 더해져요</b>. 점2분음표는 2+1=3박, 점4분음표는 1+½=1½박이에요.</p><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"c/5:hd c/5:q\" data-play=\"seq\" data-bpm=\"80\"><figcaption>점2분음표(3박) + 4분음표(1박)</figcaption></figure><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"c/5:qd c/5:8 c/5:qd c/5:8\" data-play=\"seq\" data-bpm=\"80\"><figcaption>점4분음표 + 8분음표: \"따~안 따\" 리듬</figcaption></figure><h2>쉼표</h2><p>쉼표는 소리를 내지 않는 길이예요. 음표마다 같은 길이의 쉼표가 있어요. 온쉼표는 줄에 매달린 네모, 2분쉼표는 줄 위에 얹힌 네모예요(모양이 비슷해서 \"온쉼표는 무거워서 매달린다\"로 외우면 쉬워요).</p><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"c/5:q r:q c/5:q r:q\" data-play=\"seq\" data-bpm=\"80\"><figcaption>4분음표와 4분쉼표가 번갈아</figcaption></figure><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"c/5:h r:h\" data-play=\"seq\" data-bpm=\"80\"><figcaption>2분음표 + 2분쉼표</figcaption></figure><div class=\"quiz\" data-a=\"2\" data-why=\"2분음표 2박에 절반인 1박이 더해져 3박이에요.\"><p class=\"quiz-q\">4분음표를 1박으로 셀 때, 점2분음표는 몇 박인가요?</p><ol><li>2박</li><li>2½박</li><li>3박</li><li>4박</li></ol></div><div class=\"quiz\" data-a=\"1\" data-why=\"2분음표 = 2박, 8분음표 = 반 박이라 4개가 필요해요.\"><p class=\"quiz-q\">8분음표 몇 개가 2분음표 하나와 같은 길이인가요?</p><ol><li>2개</li><li>4개</li><li>6개</li><li>8개</li></ol></div><div class=\"quiz\" data-a=\"2\" data-why=\"꼬리 하나는 8분음표, 둘은 16분음표예요.\"><p class=\"quiz-q\">꼬리가 2개 달린 음표는?</p><ol><li>4분음표</li><li>8분음표</li><li>16분음표</li><li>32분음표</li></ol></div>", "n": 2}, "learn-meter": {"h1": "3. 박자와 박자표", "lead": "박자표는 \"한 마디에 무슨 음표가 몇 개 들어가나\"를 알려 주는 분수 모양 숫자예요.", "html": "<h2>마디와 세로줄</h2><p>악보를 일정한 박 수로 나누는 세로줄을 <b>세로줄</b>(마디줄), 세로줄 사이를 <b>마디</b>라고 해요. 곡 끝에는 굵은 끝세로줄을 그어요.</p><h2>박자표 읽기</h2><p>박자표의 <b>아래 숫자</b>는 기준 음표(4 = 4분음표, 8 = 8분음표), <b>위 숫자</b>는 한 마디에 그 음표가 몇 개 들어가는지예요. 4/4는 \"4분음표가 4개\", 3/4는 \"4분음표가 3개\"예요.</p><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"c/5:q e/5:q g/5:q e/5:q c/5:q e/5:q g/5:h\" data-play=\"seq\" data-bpm=\"96\"><figcaption>4/4박자: 강 · 약 · 중강 · 약</figcaption></figure><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"3/4\" data-notes=\"c/5:q e/5:q e/5:q d/5:q f/5:q f/5:q e/5:hd\" data-play=\"seq\" data-bpm=\"120\"><figcaption>3/4박자: 강 · 약 · 약 (왈츠)</figcaption></figure><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"2/4\" data-notes=\"c/5:q e/5:q g/5:q e/5:q c/5:h\" data-play=\"seq\" data-bpm=\"100\"><figcaption>2/4박자: 강 · 약 (행진곡)</figcaption></figure><h2>홑박자와 겹박자</h2><p>2/4, 3/4, 4/4처럼 한 박이 둘로 쪼개지는 박자를 <b>홑박자</b>라고 해요. 6/8처럼 8분음표 셋이 한 덩어리(점4분음표 1박)로 묶이는 박자는 <b>겹박자</b>예요. 6/8은 8분음표가 6개지만 실제로는 <b>크게 두 박</b>으로 느껴요: \"<b>하</b>나둘셋 <b>둘</b>둘셋\".</p><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"6/8\" data-notes=\"c/5:8 e/5:8 g/5:8 c/5:8 e/5:8 g/5:8 d/5:8 f/5:8 a/5:8 g/5:qd\" data-play=\"seq\" data-bpm=\"150\"><figcaption>6/8박자: 8분음표 셋씩 두 덩어리</figcaption></figure><h2>실용음악에서 자주 보는 박자</h2><ul><li>4/4: 팝·록·R&B·힙합 대부분</li><li>3/4: 왈츠, 재즈 왈츠, 일부 발라드</li><li>6/8·12/8: 느린 블루스, 셔플 느낌 발라드, 소울</li></ul><p>박을 몸으로 익히려면 <a href=\"#metronome\">메트로놈</a>에서 박자와 강세를 바꿔 가며 손뼉을 쳐 보세요.</p><div class=\"quiz\" data-a=\"1\" data-why=\"위 숫자 3 = 개수, 아래 숫자 4 = 4분음표예요.\"><p class=\"quiz-q\">3/4박자의 한 마디에는 4분음표가 몇 개 들어가나요?</p><ol><li>2개</li><li>3개</li><li>4개</li><li>6개</li></ol></div><div class=\"quiz\" data-a=\"0\" data-why=\"8분음표 셋이 한 덩어리라서 6개가 두 덩어리, 크게 2박이에요.\"><p class=\"quiz-q\">6/8박자는 크게 몇 박으로 느끼나요?</p><ol><li>2박</li><li>3박</li><li>6박</li><li>8박</li></ol></div><div class=\"quiz\" data-a=\"0\" data-why=\"4/4는 강·약·중강·약이에요. 첫 박이 가장 세요.\"><p class=\"quiz-q\">4/4박자에서 가장 센 박은?</p><ol><li>첫째 박</li><li>둘째 박</li><li>셋째 박</li><li>넷째 박</li></ol></div>", "n": 3}, "learn-intervals": {"h1": "4. 음정", "lead": "두 음 사이의 거리를 음정이라고 해요. 숫자(도수)와 성질(완전·장·단)을 합쳐 \"장3도\"처럼 불러요.", "html": "<h2>1단계: 도수 세기</h2><p>아래 음을 <b>1</b>로 치고 위 음까지 음이름을 세요. 도→미는 도(1)·레(2)·미(3)라서 <b>3도</b>, 도→솔은 <b>5도</b>예요. 같은 음은 1도, 한 옥타브 위 같은 음은 8도예요.</p><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"c/4:h e/4:h c/4:h g/4:h\" data-play=\"seq\" data-bpm=\"84\"><figcaption>도–미(3도), 도–솔(5도)</figcaption></figure><h2>2단계: 성질 붙이기</h2><p>같은 3도라도 도–미(반음 4개)와 레–파(반음 3개)는 소리가 달라요. 그래서 반음 수로 성질을 구분해요.</p><ul><li><b>완전음정</b>: 1도, 4도, 5도, 8도. 울림이 맑고 단단해요.</li><li><b>장음정·단음정</b>: 2도, 3도, 6도, 7도. 장음정이 반음 하나 넓고, 단음정은 반음 하나 좁아요.</li></ul><table><thead><tr><th>음정</th><th>반음 수</th><th>도에서 예</th></tr></thead><tbody><tr><td>완전1도</td><td>0</td><td>도–도</td></tr><tr><td>단2도</td><td>1</td><td>도–레♭</td></tr><tr><td>장2도</td><td>2</td><td>도–레</td></tr><tr><td>단3도</td><td>3</td><td>도–미♭</td></tr><tr><td>장3도</td><td>4</td><td>도–미</td></tr><tr><td>완전4도</td><td>5</td><td>도–파</td></tr><tr><td>증4도/감5도</td><td>6</td><td>도–파♯ / 도–솔♭</td></tr><tr><td>완전5도</td><td>7</td><td>도–솔</td></tr><tr><td>단6도</td><td>8</td><td>도–라♭</td></tr><tr><td>장6도</td><td>9</td><td>도–라</td></tr><tr><td>단7도</td><td>10</td><td>도–시♭</td></tr><tr><td>장7도</td><td>11</td><td>도–시</td></tr><tr><td>완전8도</td><td>12</td><td>도–도(옥타브 위)</td></tr></tbody></table><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"c/4:h e/4:h c/4:h eb/4:h\" data-play=\"seq\" data-bpm=\"84\"><figcaption>장3도(밝음)와 단3도(어두움)</figcaption></figure><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"(c/4 e/4):h (c/4 eb/4):h\" data-play=\"chord\" data-bpm=\"84\"><figcaption>같은 두 음정을 동시에(화성 음정)</figcaption></figure><h2>증음정과 감음정</h2><p>완전음정이나 장음정보다 반음 넓으면 <b>증</b>, 완전음정이나 단음정보다 반음 좁으면 <b>감</b>이에요. 도–파♯(증4도)와 도–솔♭(감5도)은 둘 다 반음 6개로 소리는 같지만 이름이 달라요. 이 음정을 <b>트라이톤</b>이라고도 불러요.</p><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"c/4:h f#/4:h c/4:h gb/4:h\" data-play=\"seq\" data-bpm=\"84\"><figcaption>증4도와 감5도: 같은 소리, 다른 이름</figcaption></figure><h2>귀로 익히기</h2><p>이론으로 센 다음에는 꼭 소리로 익혀야 해요. <a href=\"#course\">단계별 코스</a>의 음정 코스는 5도와 옥타브부터 한 단계씩 넓혀 가요. 자유롭게 연습하려면 <a href=\"#ear-int\">음정 청음</a>을 이용하세요.</p><div class=\"quiz\" data-a=\"1\" data-why=\"레(1)·미(2)·파(3)·솔(4)·라(5), 5도예요. 반음 7개라 완전5도예요.\"><p class=\"quiz-q\">레–라는 몇 도인가요?</p><ol><li>4도</li><li>5도</li><li>6도</li><li>7도</li></ol></div><div class=\"quiz\" data-a=\"1\" data-why=\"장3도는 반음 4개, 단3도는 반음 3개예요. 3도에는 \"완전\"이 없어요.\"><p class=\"quiz-q\">반음 3개인 3도는?</p><ol><li>장3도</li><li>단3도</li><li>완전3도</li><li>증3도</li></ol></div><div class=\"quiz\" data-a=\"2\" data-why=\"완전음정은 1·4·5·8도뿐이에요.\"><p class=\"quiz-q\">다음 중 완전음정이 될 수 있는 것은?</p><ol><li>2도</li><li>3도</li><li>4도</li><li>6도</li></ol></div>", "n": 4}, "learn-major": {"h1": "5. 장음계", "lead": "도레미파솔라시도가 밝게 들리는 이유는 온음과 반음이 놓인 자리 때문이에요. 이 순서만 알면 어느 음에서든 장음계를 만들 수 있어요.", "html": "<h2>온음과 반음</h2><p>피아노에서 바로 옆 건반(검은 건반 포함)까지가 <b>반음</b>, 반음 두 개가 <b>온음</b>이에요. 흰 건반만 보면 <b>미–파</b>, <b>시–도</b> 사이에만 검은 건반이 없어서 이 두 곳이 반음이에요.</p><h2>장음계의 공식: 온 온 반 온 온 온 반</h2><p>다(C)장조 음계 도레미파솔라시도는 3–4음(미–파)과 7–8음(시–도) 사이가 반음이고, 나머지는 온음이에요. 이 순서 <b>온·온·반·온·온·온·반</b>이 모든 장음계의 공식이에요.</p><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"c/4:q d/4:q e/4:q f/4:q g/4:q a/4:q b/4:q c/5:q\" data-play=\"seq\" data-bpm=\"84\"><figcaption>다장조(C major): 미–파, 시–도가 반음</figcaption></figure><h2>다른 음에서 시작하기</h2><p>솔에서 같은 공식을 적용하면 마지막 온음을 맞추려고 파를 반음 올려야 해요(파♯). 그래서 사장조(G major)에는 ♯이 하나 붙어요. 파에서 시작하면 넷째 음을 반음 내려야 해서(시♭) 바장조(F major)에는 ♭이 하나예요.</p><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"g/4:q a/4:q b/4:q c/5:q d/5:q e/5:q f#/5:q g/5:q\" data-play=\"seq\" data-bpm=\"84\"><figcaption>사장조(G major): 파♯ 하나</figcaption></figure><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"f/4:q g/4:q a/4:q bb/4:q c/5:q d/5:q e/5:q f/5:q\" data-play=\"seq\" data-bpm=\"84\"><figcaption>바장조(F major): 시♭ 하나</figcaption></figure><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"d/4:q e/4:q f#/4:q g/4:q a/4:q b/4:q c#/5:q d/5:q\" data-play=\"seq\" data-bpm=\"84\"><figcaption>라장조(D major): 파♯, 도♯ 두 개</figcaption></figure><h2>조표</h2><p>곡 내내 붙는 ♯·♭을 음자리표 바로 옆에 모아 적은 것을 <b>조표</b>라고 해요. 순서는 정해져 있어요.</p><ul><li>♯ 순서: 파 · 도 · 솔 · 레 · 라 · 미 · 시 (F C G D A E B)</li><li>♭ 순서: 시 · 미 · 라 · 레 · 솔 · 도 · 파 (B E A D G C F, ♯의 반대)</li></ul><p>빠른 판별법: ♯ 조표는 <b>마지막 ♯의 반음 위</b>가 으뜸음, ♭ 조표는 <b>끝에서 두 번째 ♭</b>이 으뜸음이에요(♭ 하나는 바장조).</p><figure class=\"ex\" data-key=\"D\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"d/4:q f#/4:q a/4:q d/5:q\" data-play=\"seq\" data-bpm=\"84\"><figcaption>조표 ♯ 둘(파♯·도♯): 라장조. 마지막 ♯인 도♯의 반음 위 = 레</figcaption></figure><h2>귀로 익히기</h2><p>장음계 안에서 각 음이 어떤 느낌인지 익히려면 <a href=\"#func\">기능 청음</a>을 해 보세요. 조성을 먼저 들려주고 한 음이 몇 번째 음인지 맞히는 연습이에요.</p><div class=\"quiz\" data-a=\"1\" data-why=\"온·온·반·온·온·온·반, 3–4음과 7–8음 사이가 반음이에요.\"><p class=\"quiz-q\">장음계에서 반음이 오는 곳은?</p><ol><li>1–2음, 5–6음</li><li>3–4음, 7–8음</li><li>2–3음, 6–7음</li><li>4–5음, 7–8음</li></ol></div><div class=\"quiz\" data-a=\"0\" data-why=\"솔에서 공식대로 쌓으면 일곱째 음 파를 반음 올려야 해요.\"><p class=\"quiz-q\">사장조(G major)의 조표는?</p><ol><li>♯ 하나(파♯)</li><li>♭ 하나(시♭)</li><li>♯ 둘</li><li>조표 없음</li></ol></div><div class=\"quiz\" data-a=\"2\" data-why=\"파에서 시작하면 넷째 음 시를 반음 내려야 해서 시♭ 하나예요.\"><p class=\"quiz-q\">♭이 하나인 장조는?</p><ol><li>다장조</li><li>사장조</li><li>바장조</li><li>라장조</li></ol></div>", "n": 5}, "learn-minor": {"h1": "6. 단음계", "lead": "단음계는 장음계와 같은 재료로 만든 어두운 색의 음계예요. 쓰임에 따라 자연·화성·가락단음계 세 가지가 있어요.", "html": "<h2>자연단음계</h2><p>다장조 음계를 <b>라</b>에서 시작하면 라시도레미파솔라, 가(A) <b>자연단음계</b>가 돼요. 반음 자리가 2–3음, 5–6음으로 옮겨 가서 어두운 소리가 나요. 공식은 <b>온·반·온·온·반·온·온</b>이에요.</p><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"a/4:q b/4:q c/5:q d/5:q e/5:q f/5:q g/5:q a/5:q\" data-play=\"seq\" data-bpm=\"84\"><figcaption>가 자연단음계(A natural minor): 시–도, 미–파가 반음</figcaption></figure><h2>나란한조와 같은으뜸음조</h2><ul><li><b>나란한조</b>(관계조): 다장조와 가단조처럼 조표가 같은 장조·단조. 장조의 으뜸음에서 <b>단3도 아래</b>가 단조의 으뜸음이에요.</li><li><b>같은으뜸음조</b>: 다장조와 다단조처럼 으뜸음이 같은 장조·단조. 다단조는 조표 ♭ 셋(시·미·라)이에요.</li></ul><h2>화성단음계</h2><p>자연단음계의 7음(솔)은 으뜸음과 온음 떨어져 있어서 \"도로 돌아가고 싶은\" 힘이 약해요. 그래서 <b>7음을 반음 올려</b>(솔♯) 이끔음을 만든 것이 <b>화성단음계</b>예요. 6–7음 사이가 증2도(반음 3개)로 벌어져서 중동풍의 독특한 소리가 나요.</p><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"a/4:q b/4:q c/5:q d/5:q e/5:q f/5:q g#/5:q a/5:q\" data-play=\"seq\" data-bpm=\"84\"><figcaption>가 화성단음계: 솔♯(이끔음), 파–솔♯이 증2도</figcaption></figure><h2>가락단음계</h2><p>화성단음계의 증2도는 노래하기 어려워서, 올라갈 때 <b>6음과 7음을 모두 반음 올린</b> 것이 <b>가락단음계</b>예요. 클래식 이론에서는 내려올 때 다시 자연단음계로 부르고, 재즈에서는 올라갈 때와 같은 음으로 내려오는 형태(재즈 마이너)를 써요.</p><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"a/4:q b/4:q c/5:q d/5:q e/5:q f#/5:q g#/5:q a/5:q\" data-play=\"seq\" data-bpm=\"84\"><figcaption>가 가락단음계(상행): 파♯, 솔♯</figcaption></figure><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"a/5:q g/5:q f/5:q e/5:q d/5:q c/5:q b/4:q a/4:q\" data-play=\"seq\" data-bpm=\"84\"><figcaption>클래식식 하행: 자연단음계로 내려와요</figcaption></figure><h2>귀로 익히기</h2><p>세 단음계의 차이는 <a href=\"#ear-scl\">음계 청음</a>에서 직접 비교해 보세요. 단조 안에서 음의 역할은 <a href=\"#func\">기능 청음</a> Lv.5(단조 7음)에서 연습할 수 있어요.</p><div class=\"quiz\" data-a=\"0\" data-why=\"장조 으뜸음 파에서 단3도 아래는 레, 라단조(D minor)예요. 조표 ♭ 하나로 같아요.\"><p class=\"quiz-q\">바장조(F major)의 나란한조(관계조)는?</p><ol><li>라단조</li><li>가단조</li><li>마단조</li><li>바단조</li></ol></div><div class=\"quiz\" data-a=\"2\" data-why=\"7음을 반음 올려 으뜸음으로 끌리는 이끔음을 만들어요.\"><p class=\"quiz-q\">화성단음계는 자연단음계에서 무엇을 바꾼 것인가요?</p><ol><li>3음을 반음 올림</li><li>6음을 반음 내림</li><li>7음을 반음 올림</li><li>6·7음을 반음 올림</li></ol></div><div class=\"quiz\" data-a=\"0\" data-why=\"6음 파와 7음 솔을 반음 올려 파♯·솔♯이 돼요.\"><p class=\"quiz-q\">가 가락단음계 상행에서 올라가는 두 음은?</p><ol><li>파·솔</li><li>미·파</li><li>솔·라</li><li>도·레</li></ol></div>", "n": 6}, "learn-triads": {"h1": "7. 3화음", "lead": "뿌리음 위에 3도씩 두 번 쌓은 화음이 3화음이에요. 3도의 크기 조합에 따라 네 가지 색이 나와요.", "html": "<h2>3도씩 쌓기</h2><p>도 위에 3도(미), 그 위에 다시 3도(솔)를 쌓으면 도·미·솔 3화음이에요. 맨 아래 음을 <b>근음</b>(루트), 가운데를 <b>3음</b>, 위를 <b>5음</b>이라고 불러요. 근음의 음이름이 코드 이름이 돼요.</p><h2>네 가지 3화음</h2><table><thead><tr><th>이름</th><th>코드</th><th>아래 3도 + 위 3도</th><th>도에서</th></tr></thead><tbody><tr><td>장3화음(메이저)</td><td>C</td><td>장3도 + 단3도</td><td>도 미 솔</td></tr><tr><td>단3화음(마이너)</td><td>Cm</td><td>단3도 + 장3도</td><td>도 미♭ 솔</td></tr><tr><td>감3화음(디미니시)</td><td>Cdim, C°</td><td>단3도 + 단3도</td><td>도 미♭ 솔♭</td></tr><tr><td>증3화음(오그먼트)</td><td>Caug, C+</td><td>장3도 + 장3도</td><td>도 미 솔♯</td></tr></tbody></table><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"(c/4 e/4 g/4):h (c/4 eb/4 g/4):h\" data-play=\"seq\" data-bpm=\"84\"><figcaption>C(밝음)와 Cm(어두움): 3음 하나 차이</figcaption></figure><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"(c/4 eb/4 gb/4):h (c/4 e/4 g#/4):h\" data-play=\"seq\" data-bpm=\"84\"><figcaption>Cdim(좁고 불안)과 Caug(붕 뜬 느낌)</figcaption></figure><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"c/4:q e/4:q g/4:q (c/4 e/4 g/4):q c/4:q eb/4:q g/4:q (c/4 eb/4 g/4):q\" data-play=\"seq\" data-bpm=\"84\"><figcaption>한 음씩 들은 뒤 동시에: C, Cm</figcaption></figure><h2>전위</h2><p>같은 세 음이라도 맨 아래 음을 바꿀 수 있어요. 근음이 맨 아래면 <b>기본형</b>, 3음이 맨 아래면 <b>1전위</b>(C/E), 5음이 맨 아래면 <b>2전위</b>(C/G)예요. 코드의 성질은 같고 울림의 무게만 달라져요.</p><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"(c/4 e/4 g/4):q (e/4 g/4 c/5):q (g/4 c/5 e/5):h\" data-play=\"seq\" data-bpm=\"84\"><figcaption>C 기본형, 1전위, 2전위</figcaption></figure><h2>귀로 익히기</h2><p><a href=\"#course\">단계별 코스</a>의 화음 코스 1~3레벨이 바로 이 네 가지예요. 전위는 <a href=\"#ear-inv\">화음 전위 청음</a>에서 연습해요.</p><div class=\"quiz\" data-a=\"1\" data-why=\"도–미♭(단3도), 미♭–솔(장3도): Cm이에요.\"><p class=\"quiz-q\">단3도 위에 장3도를 쌓은 3화음은?</p><ol><li>메이저</li><li>마이너</li><li>디미니시</li><li>오그먼트</li></ol></div><div class=\"quiz\" data-a=\"0\" data-why=\"솔 위에 장3도(시), 그 위 단3도(레)예요.\"><p class=\"quiz-q\">G 코드(사장3화음)의 구성음은?</p><ol><li>솔 시 레</li><li>솔 시♭ 레</li><li>솔 시 레♯</li><li>솔 라 레</li></ol></div><div class=\"quiz\" data-a=\"1\" data-why=\"3음이 베이스면 1전위, 5음이면 2전위예요.\"><p class=\"quiz-q\">E/G♯처럼 3음이 맨 아래인 형태는?</p><ol><li>기본형</li><li>1전위</li><li>2전위</li><li>3전위</li></ol></div>", "n": 7}, "learn-sevenths": {"h1": "8. 7화음", "lead": "3화음 위에 3도를 한 번 더 쌓으면 7화음이에요. 실용음악·재즈에서는 3화음보다 7화음을 더 많이 써요.", "html": "<h2>3화음 + 7음</h2><p>근음에서 7도 위의 음을 더하면 7화음이에요. 어떤 3화음에 어떤 7도(장7도·단7도·감7도)를 더하느냐로 이름이 정해져요.</p><table><thead><tr><th>이름</th><th>표기</th><th>구조</th><th>도에서</th></tr></thead><tbody><tr><td>메이저7</td><td>Cmaj7, CΔ7</td><td>장3화음 + 장7도</td><td>도 미 솔 시</td></tr><tr><td>도미넌트7</td><td>C7</td><td>장3화음 + 단7도</td><td>도 미 솔 시♭</td></tr><tr><td>마이너7</td><td>Cm7, C-7</td><td>단3화음 + 단7도</td><td>도 미♭ 솔 시♭</td></tr><tr><td>하프디미니시</td><td>Cm7♭5, Cø7</td><td>감3화음 + 단7도</td><td>도 미♭ 솔♭ 시♭</td></tr><tr><td>디미니시7</td><td>Cdim7, C°7</td><td>감3화음 + 감7도</td><td>도 미♭ 솔♭ 시𝄫(=라)</td></tr></tbody></table><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"(c/4 e/4 g/4 b/4):h (c/4 e/4 g/4 bb/4):h\" data-play=\"seq\" data-bpm=\"84\"><figcaption>Cmaj7(맑고 부드러움)과 C7(긴장, 해결하고 싶음)</figcaption></figure><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"(c/4 eb/4 g/4 bb/4):h (c/4 eb/4 gb/4 bb/4):h\" data-play=\"seq\" data-bpm=\"84\"><figcaption>Cm7(부드럽고 어두움)과 Cm7♭5(어둡고 불안)</figcaption></figure><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"(c/4 eb/4 gb/4 a/4):w\" data-play=\"seq\" data-bpm=\"84\"><figcaption>Cdim7: 단3도만 네 번, 가장 긴장된 소리</figcaption></figure><h2>\"7\"만 쓰면 도미넌트7</h2><p>코드 표기에서 C7처럼 숫자 7만 붙으면 <b>도미넌트7</b>(장3화음 + 단7도)이에요. 장7도를 쓰려면 반드시 maj7이나 Δ7을 붙여요. 처음 코드를 읽을 때 가장 많이 헷갈리는 부분이에요.</p><h2>귀로 구분하는 요령</h2><ul><li>maj7: 꼭대기 음이 근음 바로 아래에서 반짝이는 느낌</li><li>7: 어딘가로 가야 할 것 같은 긴장</li><li>m7: 편안하고 어두운 색</li><li>m7♭5: m7보다 좁고 흐린 느낌</li><li>dim7: 영화 속 위기 장면 같은 소리</li></ul><p><a href=\"#course\">단계별 코스</a> 화음 5~8레벨에서 이 순서대로 연습할 수 있어요.</p><div class=\"quiz\" data-a=\"1\" data-why=\"숫자 7만 붙으면 장3화음 + 단7도, 도미넌트7이에요.\"><p class=\"quiz-q\">C7의 구성음은?</p><ol><li>도 미 솔 시</li><li>도 미 솔 시♭</li><li>도 미♭ 솔 시♭</li><li>도 미♭ 솔♭ 시♭</li></ol></div><div class=\"quiz\" data-a=\"2\" data-why=\"감3화음 + 단7도 = m7♭5(ø7), 감3화음 + 감7도 = dim7이에요.\"><p class=\"quiz-q\">감3화음 위에 단7도를 쌓은 화음은?</p><ol><li>디미니시7</li><li>마이너7</li><li>하프디미니시(m7♭5)</li><li>도미넌트7</li></ol></div><div class=\"quiz\" data-a=\"0\" data-why=\"레 위에 단3도(파), 장3도(라), 그리고 단7도(도)예요.\"><p class=\"quiz-q\">Dm7의 구성음은?</p><ol><li>레 파 라 도</li><li>레 파♯ 라 도</li><li>레 파 라 도♯</li><li>레 파 라♭ 도</li></ol></div>", "n": 8}, "learn-diatonic": {"h1": "9. 다이아토닉 코드", "lead": "한 조의 음계 음만으로 쌓은 화음을 다이아토닉 코드라고 해요. 대부분의 노래는 이 7개 안에서 만들어져요.", "html": "<h2>음계 위에 3화음 쌓기</h2><p>다장조 음계의 각 음 위에 <b>음계 음만 써서</b> 3도씩 쌓으면 7개의 화음이 나와요. 몇 번째 음 위의 화음인지를 로마 숫자로 적어요(대문자 = 메이저, 소문자나 m = 마이너).</p><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"(c/4 e/4 g/4):q (d/4 f/4 a/4):q (e/4 g/4 b/4):q (f/4 a/4 c/5):q (g/4 b/4 d/5):q (a/4 c/5 e/5):q (b/4 d/5 f/5):q (c/5 e/5 g/5):q\" data-play=\"seq\" data-bpm=\"72\"><figcaption>다장조 다이아토닉 3화음: C Dm Em F G Am Bdim C</figcaption></figure><table><thead><tr><th>도수</th><th>3화음</th><th>7화음</th><th>다장조</th></tr></thead><tbody><tr><td>I</td><td>메이저</td><td>maj7</td><td>C · Cmaj7</td></tr><tr><td>II</td><td>마이너</td><td>m7</td><td>Dm · Dm7</td></tr><tr><td>III</td><td>마이너</td><td>m7</td><td>Em · Em7</td></tr><tr><td>IV</td><td>메이저</td><td>maj7</td><td>F · Fmaj7</td></tr><tr><td>V</td><td>메이저</td><td>7(도미넌트)</td><td>G · G7</td></tr><tr><td>VI</td><td>마이너</td><td>m7</td><td>Am · Am7</td></tr><tr><td>VII</td><td>디미니시</td><td>m7♭5</td><td>Bdim · Bm7♭5</td></tr></tbody></table><p>이 배열(메이저·마이너·마이너·메이저·메이저·마이너·디미니시)은 <b>모든 장조에서 똑같아요</b>. 사장조라면 G Am Bm C D Em F♯dim이에요.</p><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"(c/4 e/4 g/4 b/4):h (d/4 f/4 a/4 c/5):h (g/3 b/3 d/4 f/4):h (c/4 e/4 g/4 b/4):h\" data-play=\"seq\" data-bpm=\"72\"><figcaption>7화음으로: Cmaj7 Dm7 G7 Cmaj7</figcaption></figure><h2>세 가지 기능</h2><ul><li><b>으뜸(토닉)</b>: I, (VI, III) — 안정, 집에 온 느낌</li><li><b>버금딸림(서브도미넌트)</b>: IV, (II) — 집을 떠나는 느낌</li><li><b>딸림(도미넌트)</b>: V, (VII) — 긴장, 집으로 돌아가고 싶은 느낌</li></ul><p>대부분의 진행은 <b>으뜸 → 버금딸림 → 딸림 → 으뜸</b>의 흐름을 따라요.</p><h2>귀로 익히기</h2><p><a href=\"#ear-prg\">코드 진행 받아쓰기</a>는 다이아토닉 코드로 만든 진행을 듣고 로마 숫자로 적는 연습이에요.</p><div class=\"quiz\" data-a=\"3\" data-why=\"7음 위의 화음이 감3화음이에요(다장조 Bdim).\"><p class=\"quiz-q\">장조 다이아토닉 3화음 중 디미니시는 몇 번째 화음인가요?</p><ol><li>II</li><li>IV</li><li>VI</li><li>VII</li></ol></div><div class=\"quiz\" data-a=\"2\" data-why=\"사장조 5음은 레(D), 그 위 7화음은 D7이에요.\"><p class=\"quiz-q\">사장조(G major)의 V7은?</p><ol><li>G7</li><li>C7</li><li>D7</li><li>Dmaj7</li></ol></div><div class=\"quiz\" data-a=\"0\" data-why=\"2음 레 위의 7화음: 레 파 라 도 = Dm7이에요.\"><p class=\"quiz-q\">다장조에서 IIm7은?</p><ol><li>Dm7</li><li>Em7</li><li>Am7</li><li>Fmaj7</li></ol></div>", "n": 9}, "learn-cadence": {"h1": "10. 종지와 코드 진행", "lead": "문장에 마침표가 있듯이 음악에도 끝맺는 화음 패턴이 있어요. 이것을 종지라고 하고, 자주 쓰는 진행은 몇 가지로 정리돼요.", "html": "<h2>네 가지 종지</h2><ul><li><b>정격종지</b>(V → I): 가장 확실한 마침. \"끝!\"</li><li><b>변격종지</b>(IV → I): 부드러운 마침. 찬송가 끝의 \"아멘\"</li><li><b>반종지</b>(… → V): V에서 멈춤. 쉼표처럼 다음을 기다리게 함</li><li><b>거짓종지</b>(V → VI): I로 갈 줄 알았는데 VIm으로 비켜 감. 놀람</li></ul><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"(g/3 b/3 d/4 f/4):h (c/4 e/4 g/4 c/5):h\" data-play=\"seq\" data-bpm=\"84\"><figcaption>정격종지: G7 → C</figcaption></figure><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"(f/3 a/3 c/4 f/4):h (c/4 e/4 g/4 c/5):h\" data-play=\"seq\" data-bpm=\"84\"><figcaption>변격종지: F → C</figcaption></figure><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"(c/4 e/4 g/4):h (g/3 b/3 d/4 g/4):h\" data-play=\"seq\" data-bpm=\"84\"><figcaption>반종지: C → G에서 멈춤</figcaption></figure><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"(g/3 b/3 d/4 f/4):h (a/3 c/4 e/4 a/4):h\" data-play=\"seq\" data-bpm=\"84\"><figcaption>거짓종지: G7 → Am</figcaption></figure><h2>실용음악에서 자주 쓰는 진행</h2><ul><li><b>I – IV – V – I</b>: 가장 기본. 블루스·록의 뼈대</li><li><b>ii – V – I</b>(IIm7 – V7 – Imaj7): 재즈의 기본 단위. 입시 화성 문제에도 자주 나와요</li><li><b>I – V – vi – IV</b>: 팝 발라드에서 가장 많이 쓰는 진행</li><li><b>vi – IV – I – V</b>: 같은 4개 화음을 마이너에서 시작</li></ul><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"(d/4 f/4 a/4 c/5):h (g/3 b/3 d/4 f/4):h (c/4 e/4 g/4 b/4):w\" data-play=\"seq\" data-bpm=\"76\"><figcaption>ii–V–I: Dm7 → G7 → Cmaj7</figcaption></figure><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"(c/4 e/4 g/4):q (g/3 b/3 d/4):q (a/3 c/4 e/4):q (f/3 a/3 c/4):q (c/4 e/4 g/4):w\" data-play=\"seq\" data-bpm=\"76\"><figcaption>I–V–vi–IV–I: C G Am F C</figcaption></figure><h2>왜 V → I가 강할까</h2><p>G7의 <b>시</b>는 반음 위 <b>도</b>로, <b>파</b>는 반음 아래 <b>미</b>로 가고 싶어 해요. 이 두 음(트라이톤)이 동시에 풀리면서 강한 마침이 생겨요. <a href=\"#func\">기능 청음</a>에서 들리는 \"해결\" 소리가 바로 이 원리예요.</p><h2>여기서부터</h2><p>이론 레슨 10편을 마쳤다면 <a href=\"#ear-prg\">코드 진행 받아쓰기</a>로 진행을 귀로 듣고 적는 연습을 해 보세요. 하루 10분이면 충분해요.</p><div class=\"quiz\" data-a=\"0\" data-why=\"딸림화음에서 으뜸화음으로 가는 가장 강한 마침이에요.\"><p class=\"quiz-q\">V → I로 끝나는 종지는?</p><ol><li>정격종지</li><li>변격종지</li><li>반종지</li><li>거짓종지</li></ol></div><div class=\"quiz\" data-a=\"1\" data-why=\"2도 Dm7, 5도 G7, 1도 Cmaj7이에요.\"><p class=\"quiz-q\">다장조에서 ii–V–I은?</p><ol><li>C–F–G</li><li>Dm7–G7–Cmaj7</li><li>Am–F–C</li><li>Em7–A7–Dm7</li></ol></div><div class=\"quiz\" data-a=\"3\" data-why=\"기대한 I을 피해 가는 거짓종지(속임종지)예요.\"><p class=\"quiz-q\">V 다음에 I 대신 VIm이 나오는 종지는?</p><ol><li>정격종지</li><li>변격종지</li><li>반종지</li><li>거짓종지</li></ol></div>", "n": 10}, "learn-keysig": {"h1": "11. 조표 읽기", "lead": "조표는 곡 전체에 붙는 ♯·♭을 모아 둔 표시예요. 순서와 규칙 두 가지만 외우면 몇 초 만에 무슨 조인지 알 수 있어요.", "html": "<h2>조표가 하는 일</h2><p>음자리표 바로 옆에 붙은 ♯·♭은 곡이 끝날 때까지 <b>그 음이름 전부</b>에 적용돼요. 조표에 파♯이 있으면 높은 파든 낮은 파든 모두 파♯으로 쳐요. 잠깐 원래 음으로 돌리고 싶을 때만 음표 앞에 제자리표(♮)를 붙여요.</p><h2>순서는 늘 같아요</h2><ul><li>♯ 순서: <b>파 · 도 · 솔 · 레 · 라 · 미 · 시</b> (F C G D A E B)</li><li>♭ 순서: <b>시 · 미 · 라 · 레 · 솔 · 도 · 파</b> (B E A D G C F, ♯ 순서를 거꾸로)</li></ul><p>그래서 ♯이 둘이면 반드시 파♯·도♯, ♭이 셋이면 반드시 시♭·미♭·라♭이에요. 중간을 건너뛰는 조표는 없어요.</p><h2>규칙 1: ♯은 마지막 ♯의 반음 위</h2><p>맨 오른쪽 ♯ 바로 반음 위가 장조의 으뜸음이에요. ♯ 셋(파·도·솔)이면 마지막 솔♯의 반음 위인 <b>라</b>, 가장조(A major)예요.</p><figure class=\"ex\" data-key=\"A\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"a/4:q c#/5:q e/5:q a/5:q\" data-play=\"seq\" data-bpm=\"84\"><figcaption>♯ 셋: 가장조. 마지막 ♯(솔♯)의 반음 위 = 라</figcaption></figure><h2>규칙 2: ♭은 끝에서 두 번째 ♭</h2><p>♭이 둘 이상이면 <b>끝에서 두 번째 ♭</b>이 장조의 으뜸음이에요. ♭ 셋(시·미·라)이면 미♭, 내림마장조(E♭ major). ♭ 하나는 예외로 외워요: <b>바장조</b>(F major).</p><figure class=\"ex\" data-key=\"Eb\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"eb/4:q g/4:q bb/4:q eb/5:q\" data-play=\"seq\" data-bpm=\"84\"><figcaption>♭ 셋: 내림마장조. 끝에서 두 번째 ♭ = 미♭</figcaption></figure><h2>개수별 한눈에 보기</h2><table><thead><tr><th>조표</th><th>장조</th><th>나란한 단조</th></tr></thead><tbody><tr><td>없음</td><td>다장조 C</td><td>가단조 Am</td></tr><tr><td>♯ 1</td><td>사장조 G</td><td>마단조 Em</td></tr><tr><td>♯ 2</td><td>라장조 D</td><td>나단조 Bm</td></tr><tr><td>♯ 3</td><td>가장조 A</td><td>올림바단조 F♯m</td></tr><tr><td>♯ 4</td><td>마장조 E</td><td>올림다단조 C♯m</td></tr><tr><td>♭ 1</td><td>바장조 F</td><td>라단조 Dm</td></tr><tr><td>♭ 2</td><td>내림나장조 B♭</td><td>사단조 Gm</td></tr><tr><td>♭ 3</td><td>내림마장조 E♭</td><td>다단조 Cm</td></tr><tr><td>♭ 4</td><td>내림가장조 A♭</td><td>바단조 Fm</td></tr></tbody></table><h2>장조일까 단조일까</h2><p>조표 하나에 장조와 단조가 한 쌍씩 있어요. 단조의 으뜸음은 장조 으뜸음에서 <b>단3도 아래</b>(장음계의 6번째 음)예요. 어느 쪽인지는 이렇게 짐작해요.</p><ul><li>곡의 <b>마지막 음과 마지막 화음</b>이 무엇인지 봐요.</li><li>단조에서는 7음을 반음 올린 이끔음이 임시표로 자주 나와요. 조표가 없는데 <b>솔♯</b>이 자꾸 보이면 가단조일 가능성이 커요.</li></ul><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"a/4:q c/5:q e/5:q g#/4:q a/4:w\" data-play=\"seq\" data-bpm=\"84\"><figcaption>조표 없음 + 솔♯ 임시표 → 가단조의 소리</figcaption></figure><h2>5도권으로 이어 보기</h2><p>다장조에서 완전5도씩 올라가면(다→사→라→가→마) ♯이 하나씩 늘고, 완전5도씩 내려가면(다→바→내림나→내림마) ♭이 하나씩 늘어요. 이 고리를 <b>5도권</b>이라고 해요. 이웃한 조끼리는 음이 하나만 달라서 조바꿈이 자연스러워요.</p><h2>연습으로 굳히기</h2><p>조표가 붙은 악보를 바로 읽는 연습은 <a href=\"#staff\">오선지 음표 읽기</a>, 조성 안에서 음의 역할을 듣는 연습은 <a href=\"#func\">기능 청음</a>에서 할 수 있어요. 장음계 만드는 법이 헷갈리면 <a href=\"#learn-major\">5. 장음계</a>를 먼저 보세요.</p><div class=\"quiz\" data-a=\"0\" data-why=\"♯ 넷은 파·도·솔·레. 마지막 레♯의 반음 위가 미, 마장조예요.\"><p class=\"quiz-q\">조표에 ♯이 네 개면 무슨 장조일까요?</p><ol><li>마장조(E)</li><li>가장조(A)</li><li>나장조(B)</li><li>라장조(D)</li></ol></div><div class=\"quiz\" data-a=\"1\" data-why=\"끝에서 두 번째 ♭이 시♭이라서 내림나장조예요.\"><p class=\"quiz-q\">조표에 ♭이 두 개(시·미)면 무슨 장조일까요?</p><ol><li>바장조(F)</li><li>내림나장조(B♭)</li><li>내림마장조(E♭)</li><li>사장조(G)</li></ol></div><div class=\"quiz\" data-a=\"2\" data-why=\"♯ 하나는 사장조. 솔에서 단3도 아래인 미, 마단조가 나란한 단조예요.\"><p class=\"quiz-q\">조표 ♯ 하나(파♯)를 쓰는 단조는?</p><ol><li>가단조</li><li>라단조</li><li>마단조</li><li>나단조</li></ol></div>", "n": 11}, "learn-counting": {"h1": "12. 리듬 세기", "lead": "리듬은 박을 쪼개서 소리 내어 세면 정확해져요. 쪼갠 박마다 부르는 말을 정해 두면 처음 보는 리듬도 읽을 수 있어요.", "html": "<h2>박을 세는 말 정하기</h2><table><thead><tr><th>쪼개는 단위</th><th>한 박을 세는 말</th></tr></thead><tbody><tr><td>4분음표(한 박)</td><td>1 · 2 · 3 · 4</td></tr><tr><td>8분음표(둘로)</td><td>1 앤 · 2 앤 (1 &amp; 2 &amp;)</td></tr><tr><td>16분음표(넷으로)</td><td>1 이 앤 아 (1 e &amp; a)</td></tr><tr><td>셋잇단(셋으로)</td><td>1 트 렛 (tri-pl-et)</td></tr></tbody></table><p>숫자는 언제나 박의 머리에 와요. 손이나 발로 박을 짚으면서 입으로 쪼갠 말을 세고, 음표가 있는 자리에서만 소리를 내요.</p><h2>8분음표: 1 앤 2 앤</h2><p>한 박을 둘로 나누면 박 머리가 \"1\", 박 사이가 \"앤\"이에요. 발이 바닥에 닿을 때가 숫자, 발이 올라갈 때가 앤이라고 생각하면 쉬워요.</p><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"c/5:8 c/5:8 c/5:q c/5:8 c/5:8 c/5:q\" data-play=\"seq\" data-bpm=\"80\"><figcaption>1 앤 2 · 3 앤 4</figcaption></figure><h2>16분음표: 1 이 앤 아</h2><p>한 박을 넷으로 나누면 \"1 이 앤 아\"예요. 8분+16분+16분은 \"1 · 앤 아\", 16분+16분+8분은 \"1 이 앤 ·\"처럼 원래 말에서 소리 나는 자리만 골라 쳐요.</p><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"c/5:16 c/5:16 c/5:16 c/5:16 c/5:8 c/5:16 c/5:16 c/5:16 c/5:16 c/5:8 c/5:q\" data-play=\"seq\" data-bpm=\"66\"><figcaption>1 이 앤 아 · 2 앤 아 · 3 이 앤 · 4</figcaption></figure><h2>점음표: 길이를 반 더하기</h2><p>점은 원래 길이의 반을 더해요. 점4분음표는 1박 반이라서 \"1 (2)\"까지 이어지고 \"앤\"에 다음 음이 와요. 점8분+16분은 \"1 (이 앤) 아\"예요.</p><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"c/5:qd c/5:8 c/5:h\" data-play=\"seq\" data-bpm=\"80\"><figcaption>점4분+8분: 1 (2) 앤 · 3 (4)</figcaption></figure><h2>쉼표와 당김음</h2><p>쉼표에서도 세는 말은 멈추지 않아요. 박 머리가 아닌 \"앤\"에서 치고 다음 박 머리를 이어 버리는 것이 <b>당김음</b>이에요. 박을 짚는 손발은 그대로 두고 입으로 \"앤\"을 또렷하게 세면 흔들리지 않아요.</p><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"c/5:8 c/5:q c/5:8 c/5:h\" data-play=\"seq\" data-bpm=\"80\"><figcaption>당김음: 1 앤 (2) 앤 3 (4)</figcaption></figure><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"r:q c/5:8 c/5:8 r:8 c/5:8 c/5:q\" data-play=\"seq\" data-bpm=\"80\"><figcaption>쉼표: (1) 2 앤 (3) 앤 4</figcaption></figure><h2>셋잇단음표</h2><p>한 박을 셋으로 똑같이 나눈 것이 셋잇단음표예요. \"1 트 렛 2 트 렛\"으로 세고, 8분음표의 \"1 앤\"보다 둥글게 굴러가는 느낌이에요. 셔플과 블루스 리듬은 셋잇단의 첫째와 셋째만 치는 것이에요.</p><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"c/5:8t c/5:8t c/5:8t c/5:8t c/5:8t c/5:8t c/5:q c/5:q\" data-play=\"seq\" data-bpm=\"72\"><figcaption>셋잇단: 1 트 렛 2 트 렛 · 3 · 4</figcaption></figure><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"c/5:qt c/5:8t c/5:qt c/5:8t c/5:qt c/5:8t c/5:q\" data-play=\"seq\" data-bpm=\"80\"><figcaption>셔플: 1 (트) 렛 2 (트) 렛 3 (트) 렛 4</figcaption></figure><h2>세는 연습 순서</h2><ol><li><a href=\"#metronome\">메트로놈</a>을 느리게(♩=60) 켜고 발로 박을 짚어요.</li><li>입으로 쪼갠 말을 소리 내어 세요.</li><li>음표 자리에서만 손뼉을 쳐요. <a href=\"#clap\">박수로 리듬 치기</a>에서 맞았는지 바로 확인할 수 있어요.</li><li>익숙해지면 <a href=\"#rhythm\">리듬 듣고 고르기</a>로 귀로도 확인해요.</li></ol><p>박자표 자체가 헷갈리면 <a href=\"#learn-meter\">3. 박자표</a>를 먼저 보세요.</p><div class=\"quiz\" data-a=\"1\" data-why=\"점은 원래 길이의 반을 더해요. 1박 + 반 박 = 1박 반이에요.\"><p class=\"quiz-q\">점4분음표는 몇 박일까요? (4분음표 = 1박)</p><ol><li>1박</li><li>1박 반</li><li>2박</li><li>3박</li></ol></div><div class=\"quiz\" data-a=\"2\" data-why=\"1(첫째) 이(둘째) 앤(셋째) 아(넷째)예요. 8분음표의 \"앤\"과 같은 자리예요.\"><p class=\"quiz-q\">\"1 이 앤 아\"에서 \"앤\"은 한 박을 넷으로 나눈 것 중 몇 번째일까요?</p><ol><li>첫째</li><li>둘째</li><li>셋째</li><li>넷째</li></ol></div><div class=\"quiz\" data-a=\"2\" data-why=\"1 + (반+반) + 2 = 4박, 한 마디가 꽉 차요.\"><p class=\"quiz-q\">4/4박자 한 마디: 4분쉼표, 8분음표 둘, 2분음표. 모두 몇 박일까요?</p><ol><li>3박</li><li>3박 반</li><li>4박</li><li>5박</li></ol></div>", "n": 12}, "learn-progressions": {"h1": "13. 코드 진행 외우기", "lead": "C–G–Am–F처럼 코드 이름으로 외우면 키가 바뀔 때마다 다시 외워야 해요. 숫자로 외우면 한 번 외운 진행을 모든 키에서 쓸 수 있어요.", "html": "<h2>코드 이름 대신 숫자로</h2><p>장음계의 각 음 위에 3화음을 쌓으면 일곱 코드가 나와요. 몇 번째 음에서 시작했는지를 로마숫자로 적고, 장3화음은 대문자, 단3화음은 소문자로 써요.</p><table><thead><tr><th>숫자</th><th>I</th><th>ii</th><th>iii</th><th>IV</th><th>V</th><th>vi</th><th>vii°</th></tr></thead><tbody><tr><td>C키</td><td>C</td><td>Dm</td><td>Em</td><td>F</td><td>G</td><td>Am</td><td>B°</td></tr><tr><td>G키</td><td>G</td><td>Am</td><td>Bm</td><td>C</td><td>D</td><td>Em</td><td>F♯°</td></tr><tr><td>F키</td><td>F</td><td>Gm</td><td>Am</td><td>B♭</td><td>C</td><td>Dm</td><td>E°</td></tr></tbody></table><p>C–G–Am–F도, G–D–Em–C도, F–C–Dm–B♭도 숫자로는 모두 <b>I–V–vi–IV</b>예요. 숫자 하나만 외우면 세 키를 다 친 셈이에요.</p><h2>먼저 외울 진행 다섯 개</h2><ul><li><b>I – V – vi – IV</b>: 팝·발라드에서 가장 흔한 진행</li><li><b>vi – IV – I – V</b>: 같은 네 코드를 단조 느낌으로 시작</li><li><b>I – vi – IV – V</b>: 1950년대 팝, 동요에도 많아요</li><li><b>ii – V – I</b>: 재즈의 기본 단위. 7화음으로 Dm7–G7–Cmaj7</li><li><b>IV – V – iii – vi</b>: 한국·일본 발라드와 애니메이션 음악에서 사랑받는 진행</li></ul><figure class=\"ex\" data-key=\"G\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"(g/4 b/4 d/5):h (f#/4 a/4 d/5):h (e/4 g/4 b/4):h (e/4 g/4 c/5):h\" data-play=\"seq\" data-bpm=\"76\"><figcaption>G키 I–V–vi–IV: G D Em C</figcaption></figure><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"(f/4 a/4 c/5 e/5):h (g/4 b/4 d/5 f/5):h (e/4 g/4 b/4 d/5):h (a/4 c/5 e/5 g/5):h\" data-play=\"seq\" data-bpm=\"72\"><figcaption>C키 IV–V–iii–vi: Fmaj7 G7 Em7 Am7</figcaption></figure><h2>외우는 세 단계</h2><ol><li><b>말하면서 치기</b>: \"일, 오, 육, 사\"처럼 숫자를 소리 내며 코드를 쳐요. 손이 코드 이름이 아니라 숫자를 기억하게 돼요.</li><li><b>키 옮기기</b>: 같은 진행을 C → G → F → D 순서로 옮겨 쳐요. 위의 표처럼 키마다 숫자 줄을 한 번 적어 보면 금방 익숙해져요.</li><li><b>듣고 숫자 맞히기</b>: 노래를 들으면서 베이스가 1·5·6·4 중 어디로 움직이는지 따라가요. 베이스만 들려도 진행의 절반은 맞힌 거예요.</li></ol><h2>귀로 확인하기</h2><p><a href=\"#ear-prg\">코드 진행 청음</a>에서 들은 진행을 숫자로 맞히는 연습을 할 수 있어요. 각 코드가 왜 그런 느낌인지는 <a href=\"#learn-diatonic\">9. 다이아토닉 코드</a>와 <a href=\"#learn-cadence\">10. 종지와 코드 진행</a>에 정리돼 있어요.</p><div class=\"quiz\" data-a=\"0\" data-why=\"D키 숫자 줄은 D(I) Em(ii) F♯m(iii) G(IV) A(V) Bm(vi)이에요.\"><p class=\"quiz-q\">D키에서 I–V–vi–IV는 어떤 코드일까요?</p><ol><li>D A Bm G</li><li>D G Bm A</li><li>D A Em G</li><li>D Bm G A</li></ol></div><div class=\"quiz\" data-a=\"1\" data-why=\"F키의 2번째 음은 솔, 5번째 음은 도예요. Gm7–C7–Fmaj7이에요.\"><p class=\"quiz-q\">F키의 ii–V–I(7화음)는?</p><ol><li>Dm7–G7–Cmaj7</li><li>Gm7–C7–Fmaj7</li><li>Am7–D7–Gmaj7</li><li>Gm7–C7–B♭maj7</li></ol></div><div class=\"quiz\" data-a=\"1\" data-why=\"미 위에 3도씩 쌓으면 미·솔·시, 단3화음 Em이에요.\"><p class=\"quiz-q\">C키에서 iii 코드는?</p><ol><li>E</li><li>Em</li><li>E°</li><li>Am</li></ol></div>", "n": 13}, "learn-intinv": {"h1": "14. 음정 자리바꿈", "lead": "두 음의 위아래를 바꾸면 다른 음정이 돼요. 규칙 세 가지만 알면 6도·7도 같은 넓은 음정도 3도·2도로 바꿔서 빠르게 셀 수 있어요.", "html": "<h2>자리바꿈이란</h2><p>두 음 중 <b>아래 음을 한 옥타브 올리거나, 위 음을 한 옥타브 내리면</b> 위아래가 바뀌어요. 이것을 음정의 자리바꿈(전회)이라고 해요. 음이름은 그대로인데 거리가 달라져서 이름이 바뀌어요.</p><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"c/4:h e/4:h e/4:h c/5:h\" data-play=\"seq\" data-bpm=\"84\"><figcaption>도–미(장3도)의 도를 한 옥타브 올리면 미–도(단6도)</figcaption></figure><h2>규칙 1: 도수의 합은 9</h2><p>원래 음정과 자리바꿈한 음정의 도수를 더하면 언제나 <b>9</b>예요. 3도는 6도, 2도는 7도, 4도는 5도가 돼요. 1도와 8도도 서로 짝이에요.</p><h2>규칙 2: 성질은 뒤집혀요</h2><ul><li><b>장음정 ↔ 단음정</b>: 장3도 → 단6도, 단2도 → 장7도</li><li><b>완전음정 → 완전음정</b>: 완전4도 ↔ 완전5도</li><li><b>증음정 ↔ 감음정</b>: 증4도 → 감5도</li></ul><h2>규칙 3: 반음 수의 합은 12</h2><p>두 음정을 이어 붙이면 꼭 한 옥타브(반음 12개)가 돼요. 장3도가 반음 4개니까 자리바꿈한 단6도는 12 − 4 = 8개예요.</p><table><thead><tr><th>음정</th><th>반음</th><th>자리바꿈</th><th>반음</th></tr></thead><tbody><tr><td>단2도</td><td>1</td><td>장7도</td><td>11</td></tr><tr><td>장2도</td><td>2</td><td>단7도</td><td>10</td></tr><tr><td>단3도</td><td>3</td><td>장6도</td><td>9</td></tr><tr><td>장3도</td><td>4</td><td>단6도</td><td>8</td></tr><tr><td>완전4도</td><td>5</td><td>완전5도</td><td>7</td></tr><tr><td>증4도</td><td>6</td><td>감5도</td><td>6</td></tr></tbody></table><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"(c/4 g/4):h (g/4 c/5):h\" data-play=\"chord\" data-bpm=\"84\"><figcaption>완전5도(도–솔)와 자리바꿈한 완전4도(솔–도), 동시에 울리기</figcaption></figure><h2>넓은 음정을 빨리 세는 법</h2><p>도–라처럼 넓은 음정은 세기 번거로워요. 위아래를 바꾼 <b>라–도</b>는 반음 3개인 단3도라서 금방 보여요. 단3도의 자리바꿈이니까 도–라는 <b>장6도</b>예요. 레–도도 도–레(장2도)를 뒤집은 것이라서 <b>단7도</b>예요.</p><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"d/4:h c/5:h c/4:h d/4:h\" data-play=\"seq\" data-bpm=\"84\"><figcaption>레–도(단7도)와 뒤집은 도–레(장2도)</figcaption></figure><h2>귀로 연결하기</h2><p>자리바꿈한 두 음정은 같은 두 음이라 색깔이 닮았어요. 단3도가 익숙하면 장6도도, 장2도가 익숙하면 단7도도 비슷한 느낌으로 들려요. <a href=\"#ear-int\">음정 청음</a>에서 6도·7도가 헷갈릴 때 뒤집은 음정을 떠올려 보세요. 음정의 기본 이름은 <a href=\"#learn-intervals\">4. 음정</a>에 정리돼 있어요.</p><div class=\"quiz\" data-a=\"1\" data-why=\"도수 합 9로 6도, 장은 단으로 바뀌어서 단6도예요.\"><p class=\"quiz-q\">장3도를 자리바꿈하면?</p><ol><li>장6도</li><li>단6도</li><li>단3도</li><li>완전5도</li></ol></div><div class=\"quiz\" data-a=\"0\" data-why=\"완전음정은 자리바꿈해도 완전음정이에요. 4 + 5 = 9.\"><p class=\"quiz-q\">완전4도를 자리바꿈하면?</p><ol><li>완전5도</li><li>장5도</li><li>증5도</li><li>완전4도</li></ol></div><div class=\"quiz\" data-a=\"1\" data-why=\"뒤집은 레–미가 장2도라서, 미–레는 단7도예요.\"><p class=\"quiz-q\">미–레(위로)는 몇 도일까요? 뒤집어서 세어 보세요.</p><ol><li>장7도</li><li>단7도</li><li>장6도</li><li>단6도</li></ol></div>", "n": 14}, "learn-transpose": {"h1": "15. 조옮김", "lead": "노래가 너무 높거나 낮을 때, 악기에 맞춰야 할 때 곡 전체를 같은 거리만큼 옮기는 것이 조옮김이에요. 숫자로 생각하면 실수가 줄어요.", "html": "<h2>조옮김이란</h2><p>곡의 모든 음을 <b>같은 음정만큼</b> 올리거나 내리는 것이에요. 멜로디 모양과 화음은 그대로이고 높이만 바뀌어요. 노래방에서 키를 올리고 내리는 것과 같아요.</p><h2>방법 1: 음정만큼 한 음씩 옮기기</h2><p>옮길 거리를 먼저 정해요. 다장조(C)를 라장조(D)로 옮기면 <b>장2도 위</b>예요. 모든 음을 장2도씩 올리고, 조표를 새 키(♯ 둘)로 바꿔요. 음이름도 한 글자씩 올라가야 해요. 미를 장2도 올리면 솔♭이 아니라 <b>파♯</b>으로 적어요.</p><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"c/4:q d/4:q e/4:q g/4:q c/5:h\" data-play=\"seq\" data-bpm=\"84\"><figcaption>원래 멜로디: C키 도 레 미 솔 도</figcaption></figure><figure class=\"ex\" data-key=\"D\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"d/4:q e/4:q f#/4:q a/4:q d/5:h\" data-play=\"seq\" data-bpm=\"84\"><figcaption>장2도 위 D키: 레 미 파♯ 라 레</figcaption></figure><h2>방법 2: 숫자로 옮기기</h2><p>원래 키에서 각 음이 몇 번째 음인지(1 2 3 5 1) 적고, 새 키에서 같은 번째 음을 고르면 끝이에요. 장음계 모양이 같아서 결과는 방법 1과 똑같아요. 기능 청음처럼 <b>으뜸음 기준으로 듣는 습관</b>이 있으면 이 방법이 훨씬 빨라요.</p><h2>코드 진행 옮기기</h2><p>코드는 근음만 옮기고 m·7 같은 꼬리는 그대로 둬요. C–Am–F–G를 장2도 위로 옮기면 <b>D–Bm–G–A</b>예요. 숫자(I–vi–IV–V)로 외워 두면 어느 키로든 바로 옮길 수 있어요. 숫자 외우는 법은 <a href=\"#learn-progressions\">13. 코드 진행 외우기</a>에 있어요.</p><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"(c/4 e/4 g/4):h (a/3 c/4 e/4):h (f/3 a/3 c/4):h (g/3 b/3 d/4):h\" data-play=\"seq\" data-bpm=\"80\"><figcaption>C키: C Am F G</figcaption></figure><figure class=\"ex\" data-key=\"D\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"(d/4 f#/4 a/4):h (b/3 d/4 f#/4):h (g/3 b/3 d/4):h (a/3 c#/4 e/4):h\" data-play=\"seq\" data-bpm=\"80\"><figcaption>장2도 위 D키: D Bm G A</figcaption></figure><h2>임시표가 붙은 음</h2><p>임시표도 같은 거리만큼 옮겨요. C키의 파♯(4번째 음을 반음 올린 음)은 D키에서 4번째 음 솔을 반음 올린 <b>솔♯</b>이 돼요. 조표에 이미 있는 음은 새 키에서 제자리표(♮)가 필요할 수도 있으니 마지막에 한 번 더 확인해요.</p><h2>카포와 이조 악기</h2><ul><li><b>기타 카포</b>: 카포를 2프렛에 끼우고 C 모양으로 치면 실제 소리는 장2도 위 D예요.</li><li><b>B♭ 악기</b>(트럼펫, 클라리넷, 테너 색소폰): 악보의 도를 불면 실제로는 시♭이 나요(테너 색소폰은 한 옥타브 더 아래). 그래서 이 악기용 악보는 실제 소리보다 장2도 위로 적어요.</li><li><b>E♭ 알토 색소폰</b>: 악보의 도가 실제 미♭(장6도 아래)이라서, 악보는 실제 소리보다 장6도 위로 적어요.</li></ul><h2>연습으로 굳히기</h2><p>짧은 동요를 다른 키로 바꿔 불러 보는 것이 가장 좋은 연습이에요. <a href=\"#func\">기능 청음</a>으로 숫자 감각을, <a href=\"#ear-mel\">멜로디 청음</a>으로 다른 시작음에서 같은 모양을 찾는 감각을 기를 수 있어요. 조표가 헷갈리면 <a href=\"#learn-keysig\">11. 조표 읽기</a>를 먼저 보세요.</p><div class=\"quiz\" data-a=\"0\" data-why=\"G키의 1·2·3번째 음이니까 C키의 1·2·3번째 음, 도 레 미예요.\"><p class=\"quiz-q\">G키 멜로디 \"솔 라 시\"를 C키로 옮기면?</p><ol><li>도 레 미</li><li>파 솔 라</li><li>레 미 파♯</li><li>도 레 미♭</li></ol></div><div class=\"quiz\" data-a=\"0\" data-why=\"G 아래 장2도는 F. 근음만 옮기고 꼬리는 그대로라서 F–Dm–B♭–C예요.\"><p class=\"quiz-q\">G–Em–C–D를 장2도 아래로 옮기면?</p><ol><li>F–Dm–B♭–C</li><li>F–Dm–B–C</li><li>E–C♯m–A–B</li><li>A–F♯m–D–E</li></ol></div><div class=\"quiz\" data-a=\"2\" data-why=\"B♭ 악기는 적힌 음보다 장2도 아래 소리가 나요. 레의 장2도 아래는 도예요.\"><p class=\"quiz-q\">B♭ 클라리넷 악보에 레가 적혀 있으면 실제 소리는?</p><ol><li>레</li><li>미</li><li>도</li><li>시♭</li></ol></div>", "n": 15}, "learn-chordsym": {"h1": "16. 코드 이름 읽기", "lead": "악보 위의 Cm7♭5, G7sus4, F/A 같은 코드 이름은 정해진 순서로 읽으면 어렵지 않아요. 한 글자씩 무엇을 뜻하는지 정리했어요.", "html": "<h2>읽는 순서</h2><p>코드 이름은 거의 언제나 이 순서로 붙어요. 앞에서부터 하나씩 읽으면 구성음이 나와요.</p><ol><li><b>근음</b>: 맨 앞 알파벳(♯·♭ 포함). C, F♯, B♭</li><li><b>3화음 성질</b>: 아무것도 없으면 장3화음, m은 단3화음, dim(°)은 감3화음, aug(+)는 증3화음</li><li><b>7의 종류</b>: 7, maj7, m7 등</li><li><b>더하거나 바꾼 음</b>: 6, sus4, add9, ♭5, 9·11·13</li><li><b>/뒤의 음</b>: 맨 아래에서 칠 베이스 음</li></ol><h2>같은 코드, 여러 표기</h2><table><thead><tr><th>뜻</th><th>표기</th><th>도에서</th></tr></thead><tbody><tr><td>단3화음</td><td>Cm, Cmi, C−</td><td>도 미♭ 솔</td></tr><tr><td>메이저7</td><td>Cmaj7, CM7, CΔ7</td><td>도 미 솔 시</td></tr><tr><td>마이너7</td><td>Cm7, Cmi7, C−7</td><td>도 미♭ 솔 시♭</td></tr><tr><td>하프디미니시</td><td>Cm7♭5, Cø7</td><td>도 미♭ 솔♭ 시♭</td></tr><tr><td>디미니시7</td><td>Cdim7, C°7</td><td>도 미♭ 솔♭ 시𝄫</td></tr><tr><td>마이너 메이저7</td><td>Cm(maj7), CmM7</td><td>도 미♭ 솔 시</td></tr></tbody></table><p>M(대문자)은 메이저7, m(소문자)은 마이너예요. 숫자 7만 있으면 도미넌트7(도 미 솔 시♭)이에요. 7화음 하나하나의 소리는 <a href=\"#learn-sevenths\">8. 7화음</a>에 있어요.</p><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"(c/4 eb/4 g/4 b/4):h (c/4 eb/4 g/4 bb/4):h\" data-play=\"seq\" data-bpm=\"84\"><figcaption>Cm(maj7)과 Cm7: 꼭대기 음 시와 시♭만 달라요</figcaption></figure><h2>6, sus, add</h2><ul><li><b>C6</b>: 장3화음 + 장6도(라). 도 미 솔 라. Cm6은 도 미♭ 솔 라.</li><li><b>Csus4</b>: 3음(미) 대신 4음(파). 도 파 솔. 보통 다음에 C로 풀려요. <b>Csus2</b>는 도 레 솔.</li><li><b>Cadd9</b>: 7음 없이 9음(레)만 더해요. 도 미 솔 레.</li><li><b>G7sus4</b>: G7의 3음(시)을 4음(도)으로. 솔 도 레 파.</li></ul><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"(c/4 f/4 g/4):h (c/4 e/4 g/4):h\" data-play=\"seq\" data-bpm=\"84\"><figcaption>Csus4 → C: 파가 미로 내려가며 풀려요</figcaption></figure><h2>9, 11, 13 (텐션)</h2><p>9·11·13은 2·4·6을 한 옥타브 위에서 부르는 이름이에요. 텐션 숫자가 붙으면 보통 7음도 함께 있다는 뜻이에요.</p><ul><li><b>C9</b> = C7 + 9: 도 미 솔 시♭ 레</li><li><b>Cmaj9</b> = Cmaj7 + 9: 도 미 솔 시 레</li><li><b>C7(♭9)</b>, <b>C7(♯11)</b>: 괄호 안 ♭·♯은 그 텐션을 반음 내리거나 올리라는 뜻</li></ul><p>add9와 9의 차이는 <b>7음이 있느냐</b>예요. Cadd9는 시♭이 없고, C9는 있어요.</p><figure class=\"ex\" data-key=\"C\" data-clef=\"treble\" data-time=\"4/4\" data-notes=\"(c/4 e/4 g/4 d/5):h (c/4 e/4 g/4 bb/4 d/5):h\" data-play=\"seq\" data-bpm=\"84\"><figcaption>Cadd9(7음 없음)와 C9(시♭ 있음)</figcaption></figure><h2>슬래시 코드</h2><p><b>C/E</b>는 \"C 코드를 치되 베이스는 미\"라는 뜻이에요. 베이스가 코드 구성음이면 자리바꿈(전위)이고, F/G처럼 구성음이 아니면 베이스 위에 다른 코드를 얹은 소리예요. 일본·한국 악보에서는 C on E라고도 적어요. 베이스 라인을 부드럽게 이을 때 자주 써요.</p><figure class=\"ex\" data-key=\"C\" data-clef=\"bass\" data-time=\"4/4\" data-notes=\"(c/3 e/3 g/3):h (e/3 g/3 c/4):h\" data-play=\"seq\" data-bpm=\"84\"><figcaption>C와 C/E: 맨 아래 음만 도에서 미로</figcaption></figure><h2>연습으로 굳히기</h2><p>코드 이름을 읽으면 바로 소리가 떠오르도록 <a href=\"#ear-chd\">화음 청음</a>에서 메이저7·마이너7·도미넌트7을 구별해 보세요. 진행 안에서 듣는 연습은 <a href=\"#ear-prg\">코드 진행 청음</a>에 있어요.</p><div class=\"quiz\" data-a=\"1\" data-why=\"m은 단3화음(도 미♭ 솔), maj7은 장7도(시)예요.\"><p class=\"quiz-q\">Cm(maj7)의 구성음은?</p><ol><li>도 미♭ 솔 시♭</li><li>도 미♭ 솔 시</li><li>도 미 솔 시</li><li>도 미♭ 솔♭ 시♭</li></ol></div><div class=\"quiz\" data-a=\"1\" data-why=\"G7(솔 시 레 파)에서 3음 시를 4음 도로 바꿔요.\"><p class=\"quiz-q\">G7sus4의 구성음은?</p><ol><li>솔 시 레 파</li><li>솔 도 레 파</li><li>솔 도 레</li><li>솔 라 레 파</li></ol></div><div class=\"quiz\" data-a=\"3\" data-why=\"/ 뒤의 음이 베이스예요. Am7(라 도 미 솔)을 솔 위에 쳐요.\"><p class=\"quiz-q\">Am7/G에서 베이스로 치는 음은?</p><ol><li>라</li><li>도</li><li>미</li><li>솔</li></ol></div>", "n": 16}};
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
function lessonNext(k){const P=LPRAC[k];if(!P)return null;
  return el('section',{class:'panel lesson-next','aria-labelledby':'ln-h'},el('h2',{id:'ln-h'},'이 레슨 다음 연습'),
    el('p',{},'읽은 내용을 귀와 손으로 바로 익혀 보세요.'),
    el('div',{class:'ln-grid'},...P.map(([v,t,d])=>el('a',{class:'ln-card',href:'#'+v},el('b',{},t+' →'),el('small',{},d)))),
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
  const list=el('div',{class:'lesson-list'});
  LORDER.forEach(k=>{const L=LESSONS[k],d=lessonDone(k);list.append(el('a',{class:'lesson',href:'#'+k},el('span',{class:'lesson-n'},String(L.n)),
    el('span',{class:'lesson-t'},el('b',{},L.h1.replace(/^\d+\.\s*/,'')),el('small',{},L.lead)),el('span',{class:'lesson-s'},d>=3?'✓ 완료':d?`${d}/3`:'')))});
  LSOON.forEach((t,i)=>list.append(el('div',{class:'lesson soon'},el('span',{class:'lesson-n'},String(LORDER.length+i+1)),el('span',{class:'lesson-t'},el('b',{},t),el('small',{},'준비 중이에요')))));
  main.append(list);fixLinks(main)});
LORDER.forEach(k=>view(k,LESSONS[k].h1.replace(/^\d+\.\s*/,''),main=>{const L=LESSONS[k];
  main.append(pageHead(L.h1,L.lead,['이론 레슨','#learn']));
  let body=null;const g=PUB&&document.querySelector('.guide .prose');
  if(g){body=g;const sec=g.closest('.guide');body.classList.remove('panel');sec.remove()}else body=el('div',{class:'prose',html:L.html});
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
  let Q=null,score={n:0,c:0},taps=[],t0=0,timer=0;
  main.append(pageHead('리듬','소리로 듣고 맞는 악보를 고르거나, 악보를 보고 박자에 맞춰 두드려 보세요.',['연습문제','#practice']));
  const ctl=el('div',{class:'panel'});const stage=el('div',{class:'panel'});main.append(ctl,stage);
  function controls(){ctl.innerHTML='';
    ctl.append(el('div',{class:'ctl-row'},el('span',{class:'lbl'},'연습 방식'),seg([['listen','듣고 고르기'],['tap','보고 치기']],st.mode,v=>{st.mode=v;save();controls();next()})));
    ctl.append(el('div',{class:'ctl-row'},el('span',{class:'lbl'},'난이도'),seg(Array.from({length:RMAX},(_,i)=>[i+1,(i+1)+'단계']),st.level,v=>{st.level=v;save();controls();next()})));
    ctl.append(el('p',{class:'note'},RLEVELS[st.level]));
    ctl.append(el('div',{class:'ctl-row'},el('span',{class:'lbl'},'빠르기'),seg([[60,'♩=60'],[80,'♩=80'],[100,'♩=100'],[120,'♩=120']],st.bpm,v=>{st.bpm=v;save();controls()})));}
  function next(){clearTimeout(timer);stopAll();taps=[];
    const ans=genRhythm(st.level);const opts=[ans];let guard=0;
    while(opts.length<4&&guard++<200){const r=genRhythm(st.level);if(!opts.some(o=>rKey(o)===rKey(r)))opts.push(r)}
    opts.sort(()=>Math.random()-.5);Q={ans,opts,done:false};render();}
  function play(){if(!Q)return;const {ev,clicks}=rhythmEvents(Q.ans,st.bpm);return playEvents(ev,clicks)}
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
      stage.append(el('button',{class:'tap-pad',id:'tap',onpointerdown:e=>{e.preventDefault();tap()}},'두드리기'));
      if(Q.res){const good=Q.res.filter(r=>r.ok).length;stage.append(el('div',{class:'feedback '+(good===Q.res.length&&!Q.extra?'good':'bad')},
        `${Q.res.length}개 중 ${good}개 정확`+(Q.extra?` · 남는 두드림 ${Q.extra}번`:'')+(Q.avg!=null?` · 평균 ${Q.avg>0?'늦게':'빨리'} ${Math.abs(Q.avg)}ms`:'')));}}
    stage.append(el('div',{class:'row'},el('button',{class:'btn primary',onclick:next},'다음 문제'),st.mode==='tap'?el('button',{class:'btn',onclick:play},'정답 리듬 듣기'):el('button',{class:'btn',onclick:play},'다시 듣기')));
    stage.append(el('div',{class:'score'},el('span',{},'푼 문제 ',el('b',{},String(score.n))),el('span',{},'정답률 ',el('b',{},(score.n?Math.round(score.c/score.n*100):0)+'%'))));}
  async function startTap(){taps=[];Q.res=null;audio();const spb=60/st.bpm;const clicks=[];for(let i=0;i<8;i++)clicks.push({at:i*spb,accent:i%4===0,vol:i<4?1:.5});
    t0=await playEvents([],clicks);const startAt=t0+4*spb;Q.startAt=startAt;
    clearTimeout(timer);timer=setTimeout(grade,(4*spb+4*spb+.6)*1000+ (t0-ctx.currentTime)*1000);render();}
  function tap(){if(!Q||Q.startAt==null||!ctx)return;taps.push(ctx.currentTime);wood(ctx.currentTime+.005,.8);const p=$('tap');if(p){p.classList.remove('hit');void p.offsetWidth;p.classList.add('hit')}}
  function grade(){const spb=60/st.bpm;const exp=[];let t=0,i=0;for(const n of Q.ans){if(!n.rest)exp.push({at:Q.startAt+t*spb,idx:i});t+=beatsOf(n);i++}
    const tol=Math.max(.09,spb*.18);const used=new Set();const res=[];let sum=0,cnt=0;
    for(const e of exp){let best=-1,bd=1e9;taps.forEach((x,j)=>{if(used.has(j))return;const d=Math.abs(x-e.at);if(d<bd){bd=d;best=j}});
      const ok=best>=0&&bd<=tol;if(ok){used.add(best);sum+=taps[best]-e.at;cnt++}res.push({idx:e.idx,ok})}
    Q.res=res;Q.extra=taps.length-used.size;Q.avg=cnt?Math.round(sum/cnt*1000):null;score.n++;logAct('rhythm');rhyLog('tap',res.every(r=>r.ok)&&!Q.extra,Q.avg!=null?Math.abs(Q.avg):null);if(res.every(r=>r.ok)&&!Q.extra)score.c++;Q.startAt=null;render();}
  const onKey=e=>{if(e.code==='Space'){e.preventDefault();if(st.mode==='tap'&&Q&&Q.startAt!=null)tap();else if(st.mode==='tap')startTap();else play()}
    const n=parseInt(e.key,10);if(st.mode==='listen'&&n>=1&&n<=4){const b=document.querySelectorAll('.rcard')[n-1];if(b&&!b.disabled)b.click()}};
  document.addEventListener('keydown',onKey);
  controls();next();
  return()=>{document.removeEventListener('keydown',onKey);clearTimeout(timer)};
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
  const st=Object.assign({lv:1,stars:{},all:false,mode:'listen',input:'mic',sens:'mid'},LS.get('mc_clap',{}));const save=()=>LS.set('mc_clap',st);
  main.append(pageHead('박수로 리듬 치기','한 마디 리듬을 듣거나 악보로 보고, 박수로 그대로 쳐 보세요. 마이크가 박수 하나하나의 타이밍을 재서 맞았는지 알려 줘요.',['연습문제','#practice']));
  const drill=el('section',{class:'panel'}),lvBox=el('section',{class:'panel'});main.append(drill,lvBox);
  let S=null,micOn=false,claps=[],win=null,timer=0,raf=0;
  const unlocked=n=>st.all||n===1||(st.stars[n-1]||0)>0;
  const L=()=>CLV[st.lv-1],spb=()=>60/L().bpm;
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
    const ev=[];if(listen){const r=rhythmEvents(q.r,L().bpm);r.ev.forEach(e=>ev.push(e));for(let i=0;i<4;i++)clicks.push({at:(4+i)*b,accent:i===0,vol:.35});for(let i=0;i<4;i++)clicks.push({at:(8+i)*b,accent:i===0})}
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
    q.done=true;q.g=g;S.n++;if(g.ok)S.c++;S.log.push(g.ok);logAct('rhythm');rhyLog('clap',g.ok,g.spread);render();
    if(g.ok&&S.n<CL_LEN)timer=setTimeout(()=>{if(S&&S.q===q)next()},1800)}
  function next(){clearTimeout(timer);if(!S)return;if(S.n>=CL_LEN){const p=S.c/S.n,stars=p>=1?3:p>=.9?2:p>=.8?1:0;if(stars>(st.stars[st.lv]||0)){st.stars[st.lv]=stars;save()}S.result={p,stars};halt();micOff();renderLevels();render();return}nextQ()}
  function playAns(){if(S&&S.q){const r=rhythmEvents(S.q.r,L().bpm);playEvents(r.ev,r.clicks)}}
  // replay with the missed notes high and loud, the rest soft, so the ear finds exactly where it went wrong
  function playMissed(){if(!S||!S.q||!S.q.g)return;const g=S.q.g,r=rhythmEvents(S.q.r,L().bpm);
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
      st.input==='mic'?el('div',{class:'ctl-row'},el('span',{class:'lbl'},'마이크 감도'),seg([['low','낮게(시끄러운 곳)'],['mid','보통'],['high','높게(조용한 곳)']],st.sens,v=>{st.sens=v;save();micOff();render()})):null);
    if(!S){drill.append(el('p',{class:'note'},`${lv.d}. ▶를 누르면 똑딱 4번(준비) 뒤에 한 마디를 쳐요. '듣고 따라 치기'는 리듬을 먼저 한 번 들려주고 다시 똑딱 4번 뒤에 치면 돼요. 박수 칠 때는 메트로놈 소리가 나지 않으니, 화면의 박 표시를 보며 쳐요.`),opts,
      el('div',{class:'row'},el('button',{class:'btn primary big',onclick:()=>{newSession();go()}},st.input==='mic'?'🎤 시작(마이크 켜기)':'▶ 시작')),el('p',{class:'note cl-msg'}));return}
    if(S.result){const{p,stars}=S.result;drill.append(el('div',{class:'result-big'},el('b',{},Math.round(p*100)+'%'),el('span',{class:'lv-s big'},'★'.repeat(stars)+'☆'.repeat(3-stars))),
      el('p',{},stars?(n<CLV.length?`통과! Lv.${n+1}이 열렸어요.`:'마지막 레벨까지 통과했어요!'):'80% 이상이면 통과예요. 한 번 더 해 볼까요?'),
      el('ul',{class:'si-log'},...S.log.map((ok,i)=>el('li',{class:ok?'ok':'no'},`${ok?'✓':'✗'} ${i+1}번`))),
      el('div',{class:'row'},el('button',{class:'btn',onclick:()=>{newSession();go()}},'다시 하기'),shareBtn(`박수로 리듬 치기 Lv.${n} ${lv.t}: ${S.c}/${S.n} ${'★'.repeat(stars)}${'☆'.repeat(3-stars)} 너는 몇 개?`,S.n===CL_LEN?`https://music.yoonjoosung.com/rhythm-clap/r/${S.c}/`:null),
        stars&&n<CLV.length?el('button',{class:'btn primary',onclick:()=>{st.lv++;save();renderLevels();newSession();go()}},'다음 레벨 →'):null));return}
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
    if(S.result){const{p,stars}=S.result;drill.append(el('div',{class:'result-big'},el('b',{},Math.round(p*100)+'%'),el('span',{class:'lv-s big'},'★'.repeat(stars)+'☆'.repeat(3-stars))),
      el('p',{},S.retry?(S.c===S.n?'틀렸던 리듬을 모두 맞혔어요!':'틀렸던 리듬 다시 풀기를 마쳤어요.'):stars?(n<RDV.length?`통과! Lv.${n+1}이 열렸어요.`:'마지막 레벨까지 통과했어요!'):'80% 이상이면 통과예요. 한 번 더 해 볼까요?'),
      el('ul',{class:'si-log'},...S.log.map((ok,i)=>el('li',{class:ok?'ok':'no'},`${ok?'✓':'✗'} ${i+1}번`))),
      el('div',{class:'row'},S.missed.length?el('button',{class:'btn primary',onclick:()=>retrySession(S.missed)},`틀린 리듬 ${S.missed.length}개 다시 받아쓰기`):null,el('button',{class:'btn',onclick:newSession},S.retry?'새 문제로 하기':'다시 하기'),shareBtn(`리듬 받아쓰기 Lv.${n} ${lv.t}: ${S.c}/${S.n} ${'★'.repeat(stars)}${'☆'.repeat(3-stars)} 너는 몇 개?`,!S.retry&&S.n===RD_LEN?`https://music.yoonjoosung.com/rhythm-dictation/r/${S.c}/`:null),
        !S.retry&&stars&&n<RDV.length?el('button',{class:'btn primary',onclick:()=>{st.lv++;save();renderLevels();newSession()}},'다음 레벨 →'):null));return}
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
 {name:'1단계',desc:'다장조 · 도~솔 · 차례로 가는 음 · 4분음표',keys:['C'],lo:0,hi:4,leap:1,cells:'a',bars:2,times:[[4,4]]},
 {name:'2단계',desc:'다장조 · 한 옥타브 · 3도 도약 · 2분음표',keys:['C'],lo:0,hi:7,leap:2,cells:'b',bars:2,times:[[4,4]]},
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
  for(let attempt=0;attempt<40;attempt++){
    const key=pick(L.keys);const [pc,letter,minor]=SKEYS[key];const time=pick(L.times);const ts=time[0]+'/'+time[1];
    const cellset=(SCELLS[ts][L.cells]||SCELLS[ts].c);const barLen=time[0]*4/time[1];
    let tonic=pc+60;while(tonic-62.5>6)tonic-=12;while(62.5-tonic>6)tonic+=12;
    const scale=minor?[0,2,3,5,7,8,11]:[0,2,4,5,7,9,11];
    // rhythm
    const rhythm=[];for(let b=0;b<L.bars;b++){let beat=0;const last=b===L.bars-1;
      if(last){const endLen=time[1]===8?3:(time[0]===3?3:(rng()<.5?2:4));
        while(beat<barLen-endLen-1e-6){const ok=cellset.filter(c=>c[0]<=barLen-endLen-beat+1e-6);const c=pick(ok);rhythm.push(...c[1].map(n=>({...n})));beat+=c[0]}
        rhythm.push(endLen===4?N('w'):endLen===3?(time[1]===8?N('h',1):N('h',1)):N('h'));}
      else while(beat<barLen-1e-6){const ok=cellset.filter(c=>c[0]<=barLen-beat+1e-6&&!(c[0]>=2&&beat%1));const c=pick(ok);rhythm.push(...c[1].map(n=>({...n})));beat+=c[0]}}
    const pOf=d=>tonic+12*Math.floor(d/7)+scale[((d%7)+7)%7];let LO=L.lo,HI=L.hi;while(pOf(LO)<59)LO++;while(pOf(HI)>77)HI--;if(HI-LO<4)continue;
    // pitches (scale degrees)
    const n=rhythm.length;const deg=[pick([0,0,2,4].filter(d=>d<=HI))];let lastLeap=0;
    for(let i=1;i<n;i++){const prev=deg[i-1];let d;
      if(i===n-1)d=0;else if(i===n-2)d=pick([1,-1,4].filter(x=>x>=LO&&x<=HI&&Math.abs(x-prev)<=Math.max(L.leap,2)))??1;
      else{const r=rng();let step=r<.55?1:r<.8?2:Math.min(L.leap,2+Math.floor(rng()*(L.leap-1)));if(L.leap===1)step=1;
        let dir=rng()<.5?1:-1;if(lastLeap>=2)dir=-Math.sign(lastLeap)||dir; // recover after a leap
        d=prev+dir*step;if(d<LO||d>HI)d=prev-dir*step;if(d<LO||d>HI)d=prev+(prev<(LO+HI)/2?1:-1);
        lastLeap=(d-prev);if(Math.abs(lastLeap)<2)lastLeap=0;}
      deg.push(d);}
    if(deg[n-2]===undefined||Math.abs(deg[n-1]-deg[n-2])>Math.max(L.leap,2))continue;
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

view('sing','시창',main=>{
  const st=Object.assign({level:1,num:1,bpm:72,clef:'treble',lyr:'none'},LS.get('mc_sing',{}));const save=()=>LS.set('mc_sing',st);
  const done=LS.get('mc_sing_done',{});
  let ex=null,micOn=false,target=0,hold=0,hl={},live=null;
  main.append(pageHead('시창','악보를 보고 노래해 보세요. 레벨마다 문제 100개가 있고, 같은 번호는 언제나 같은 문제예요.',['연습문제','#practice']));
  const ctl=el('div',{class:'panel'}),stage=el('div',{class:'panel'});main.append(ctl,stage);
  function controls(){ctl.innerHTML='';
    ctl.append(el('div',{class:'ctl-row'},el('span',{class:'lbl'},'레벨'),seg([1,2,3,4,5,6,7,8].map(n=>[n,String(n)]),st.level,v=>{st.level=v;st.num=1;save();controls();load()})));
    ctl.append(el('p',{class:'note'},SLV[st.level].desc));
    ctl.append(el('div',{class:'ctl-row'},el('span',{class:'lbl'},'음자리표'),seg([['treble','높은음자리'],['bass','낮은음자리']],st.clef,v=>{st.clef=v;save();controls();load()})));
    ctl.append(el('div',{class:'ctl-row'},el('span',{class:'lbl'},'계이름 표시'),seg([['none','숨기기'],['move','이동도'],['fixed','고정도']],st.lyr,v=>{st.lyr=v;save();controls();draw()})));
    ctl.append(el('div',{class:'ctl-row'},el('span',{class:'lbl'},'빠르기'),seg([[60,'♩=60'],[72,'♩=72'],[90,'♩=90'],[108,'♩=108']],st.bpm,v=>{st.bpm=v;save();controls()})));}
  function load(){stopMicMode();ex=genSing(st.level,st.num,st.clef);hl={};target=0;render()}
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
      el('button',{class:'btn',onclick:playAll},'정답 듣기'),
      el('button',{class:'btn',onclick:()=>micOn?stopMicMode():startMicMode(),id:'micbtn'},micOn?'노래 확인 끄기':'🎤 노래로 확인'),
      el('button',{class:'btn',onclick:()=>{done[st.level+':'+st.num]=1;logAct('sing');LS.set('mc_sing_done',done);if(st.num<100)st.num++;save();load()}},'다 불렀어요 → 다음')));
    live=el('div',{class:'live',hidden:!micOn});stage.append(live);
    stage.append(el('p',{class:'note'},'순서: ① 시작음 듣기로 조성과 첫 음을 잡고 ② 박자를 세며 노래하고 ③ 정답 듣기로 확인하세요. 마이크 확인은 옥타브가 달라도 같은 음이면 맞게 처리해요.'));
    requestAnimationFrame(draw);}
  function playStart(){const t=ex.tonic;const I=ex.minor?[t-12,t,t+3,t+7]:[t-12,t,t+4,t+7];const V=ex.minor?[t-17,t-1,t+2,t+7]:[t-17,t-1,t+2,t+7];
    playEvents([{at:0,dur:.9,notes:I,vel:.6},{at:.9,dur:.9,notes:V,vel:.6},{at:1.8,dur:1.2,notes:I,vel:.6},{at:3.3,dur:1.4,notes:[ex.notes[0].midi]}])}
  function playAll(){const spb=60/st.bpm;const unit=ex.time[1]===8?1.5:1;const beats=ex.time[1]===8?ex.time[0]/3:ex.time[0];
    const clicks=[];for(let i=0;i<beats;i++)clicks.push({at:i*spb,accent:i===0});let t=beats*spb;const ev=[];
    for(const n of ex.notes){const len=beatsOf(n)/unit*spb;if(!n.rest)ev.push({at:t,dur:len*.95,notes:[n.midi],vel:.8});t+=len}
    playEvents(ev,clicks)}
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
      worst>=0&&Math.abs(res[worst])>20?el('span',{},` 가장 어긋난 음: ${worst+1}번째 ${lyricOf(wn)||SOLF[wn.deg]} (${res[worst]>0?'+':''}${res[worst]}센트, ${res[worst]>0?'높게':'낮게'} 불렀어요)`):null))}
  async function startMicMode(){try{target=0;while(ex.notes[target]&&ex.notes[target].rest)target++;hl={[target]:'#2E47C9'};micOn=true;trace=[];res=[];cents=[];hold=0;render();live.hidden=false;liveUI();
      await startMic(f=>{if(!micOn)return;const n=ex.notes[target];if(!n){return}
        if(f<0){setTxt(`목표: ${lyricOf(n)||SOLF[n.deg]} (${midiName(n.midi)}) · 소리를 내 주세요`);hold=Math.max(0,hold-1);graph();return}
        const m=69+12*Math.log2(f/440);const diff=((m-n.midi)%12+18)%12-6;const c=Math.round(diff*100);
        trace.push({t:performance.now(),d:diff,i:target});if(trace.length>900)trace.splice(0,300);
        setTxt(`목표: ${midiName(n.midi)} · 지금: ${midiName(Math.round(m))} (${c>0?'+':''}${c}센트)`,Math.abs(c)<=45);
        if(Math.abs(c)<=45){hold++;cents.push(c);if(hold>12){const rec=cents.slice(-hold);res[target]=Math.round(rec.reduce((s,v)=>s+v,0)/rec.length);
            hl[target]='#1F8A55';target++;while(ex.notes[target]&&ex.notes[target].rest)target++;hold=0;cents=[];
            if(target<ex.notes.length)hl[target]='#2E47C9';else{setTxt('끝까지 다 불렀어요! 잘했어요.',true);done[st.level+':'+st.num]=1;logAct('sing');LS.set('mc_sing_done',done);stopMicMode(true);chips();graph();finishSummary();draw();return}
            chips();draw()}}else{hold=Math.max(0,hold-1);if(!hold)cents=[]}
        graph()});
    }catch(e){micOn=false;render();live.hidden=false;live.textContent=MIC_MSG}}
  function stopMicMode(keep){micOn=false;stopMic();const b=$('micbtn');if(b)b.textContent='🎤 노래로 확인';if(!keep&&live)live.hidden=true}
  controls();load();
  const onR=()=>draw();window.addEventListener('resize',onR);
  return()=>{window.removeEventListener('resize',onR);micOn=false};
});

// ===== staff: note reading + basics =====
view('staff','오선지 악보',main=>{
  const st=Object.assign({clef:'treble',range:'in',names:'ko'},LS.get('mc_staff',{}));const save=()=>LS.set('mc_staff',st);
  let q=null,score={n:0,c:0,streak:0};
  main.append(pageHead('오선지 악보 읽기','오선 위의 음표를 보고 이름을 맞혀 보세요. 아래에는 음표·쉼표 길이와 음자리표 정리가 있어요.',null));
  const ctl=el('div',{class:'panel'}),stage=el('div',{class:'panel'}),basics=el('div',{class:'panel'});main.append(ctl,stage,basics);
  // diatonic step index: 0 = C4 ; treble lines E4..F5 , bass lines G2..A3
  const RANGES={treble:{in:[2,10],ext:[-2,13]},bass:{in:[-10,-2],ext:[-14,1]}};
  function controls(){ctl.innerHTML='';
    ctl.append(el('div',{class:'ctl-row'},el('span',{class:'lbl'},'음자리표'),seg([['treble','높은음자리'],['bass','낮은음자리'],['both','섞기']],st.clef,v=>{st.clef=v;save();controls();next()})));
    ctl.append(el('div',{class:'ctl-row'},el('span',{class:'lbl'},'범위'),seg([['in','오선 안'],['ext','덧줄 포함']],st.range,v=>{st.range=v;save();controls();next()})));
    ctl.append(el('div',{class:'ctl-row'},el('span',{class:'lbl'},'답 이름'),seg([['ko','도레미'],['en','CDE'],['both','둘 다']],st.names,v=>{st.names=v;save();controls();render()})));}
  const nameOf=i=>{const ko=SOLF[i],en='CDEFGAB'[i];return st.names==='ko'?ko:st.names==='en'?en:ko+' '+en};
  function next(){const clef=st.clef==='both'?choice(['treble','bass']):st.clef;const [a,b]=RANGES[clef][st.range];let s;do{s=rnd(a,b)}while(q&&q.s===s&&q.clef===clef);
    const letter=((s%7)+7)%7,oct=4+Math.floor(s/7);q={clef,s,letter,midi:12*(oct+1)+NAT[letter],key:LETTERS[letter]+'/'+oct,done:false};render()}
  function render(){stage.innerHTML='';const paper=el('div',{class:'paper',style:'max-width:360px;margin:0 auto'});stage.append(el('div',{class:'q',style:'text-align:center'},'이 음의 이름은?'),paper);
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
  const onKey=e=>{const n=parseInt(e.key,10);if(n>=1&&n<=7){const b=document.querySelectorAll('.answers.seven .ans')[n-1];if(b&&!b.disabled)b.click()}if(e.code==='Space'){e.preventDefault();next()}};
  document.addEventListener('keydown',onKey);
  controls();next();drawBasics();
  return()=>document.removeEventListener('keydown',onKey);
});

// ===== metronome =====
view('metronome','메트로놈',main=>{
  const st=Object.assign({bpm:90,beats:4,sub:1,accent:true},LS.get('mc_metro',{}));const save=()=>LS.set('mc_metro',st);
  let running=false,nextT=0,beat=0,subI=0,timer=0,queue=[],raf=0,taps=[],wake=null;
  main.append(pageHead('메트로놈','빠르기와 박자를 정하고 시작하세요. 화면을 두드려 빠르기를 잴 수도 있어요.',null));
  const p=el('div',{class:'panel metro'});main.append(p);
  const TEMPO=[[40,'Grave'],[60,'Largo'],[66,'Larghetto'],[76,'Adagio'],[108,'Andante'],[120,'Moderato'],[156,'Allegro'],[176,'Vivace'],[200,'Presto'],[999,'Prestissimo']];
  const tName=b=>{for(const[x,n]of TEMPO)if(b<x)return n;return'Prestissimo'};
  const bpmEl=el('div',{class:'bpm'}),nameEl=el('div',{class:'note'}),dots=el('div',{class:'dots'});
  const slider=el('input',{type:'range',min:30,max:260,value:st.bpm,id:'bpm-range','aria-label':'빠르기'});
  slider.oninput=()=>setBpm(+slider.value);
  function setBpm(b){st.bpm=Math.max(30,Math.min(260,Math.round(b)));slider.value=st.bpm;bpmEl.textContent=st.bpm;nameEl.textContent=tName(st.bpm)+' · BPM';save()}
  const startBtn=el('button',{class:'btn primary big',onclick:()=>running?stop():start()},'시작');
  p.append(el('div',{class:'bpm-row'},el('button',{class:'round',onclick:()=>setBpm(st.bpm-1),'aria-label':'1 느리게'},'−'),el('div',{class:'bpm-box'},bpmEl,nameEl),el('button',{class:'round',onclick:()=>setBpm(st.bpm+1),'aria-label':'1 빠르게'},'+')),
    slider,dots,el('div',{class:'row center'},startBtn,el('button',{class:'btn big',onclick:tap},'탭으로 빠르기 재기')));
  const opts=el('div');p.append(opts);
  function drawOpts(){opts.innerHTML='';
    opts.append(el('div',{class:'ctl-row'},el('span',{class:'lbl'},'박자'),seg([[2,'2/4'],[3,'3/4'],[4,'4/4'],[5,'5/4'],[6,'6/8'],[1,'박 없음']],st.beats,v=>{st.beats=v;save();drawOpts();drawDots()})));
    opts.append(el('div',{class:'ctl-row'},el('span',{class:'lbl'},'쪼개기'),seg([[1,'♩'],[2,'♪♪'],[3,'셋잇단'],[4,'16분']],st.sub,v=>{st.sub=v;save();drawOpts()})));
    opts.append(el('div',{class:'ctl-row'},el('span',{class:'lbl'},'첫 박 강세'),seg([[true,'켜기'],[false,'끄기']],st.accent,v=>{st.accent=v;save();drawOpts()})));}
  function drawDots(){dots.innerHTML='';const n=st.beats===6?6:st.beats;for(let i=0;i<Math.max(1,n);i++)dots.append(el('span',{class:i===0&&st.accent?'acc':''}))}
  function schedule(){const spb=60/st.bpm;const ahead=.12;const n=Math.max(1,st.beats);
    while(nextT<ctx.currentTime+ahead){const isBeat=subI===0;const acc=st.accent&&beat===0&&isBeat&&st.beats>1;
      click(nextT,acc,st.beats===6?(beat===0||beat===3?1:.5):(isBeat?1:.45));if(isBeat)queue.push({t:nextT,b:beat});
      const sub=st.beats===6?1:st.sub;subI++;if(subI>=sub){subI=0;beat=(beat+1)%n}
      nextT+=st.beats===6?spb/3:spb/sub;}
    timer=setTimeout(schedule,25);}
  function paint(){const now=ctx.currentTime;while(queue.length&&queue[0].t<=now){const q=queue.shift();[...dots.children].forEach((d,i)=>d.classList.toggle('on',i===q.b))}raf=requestAnimationFrame(paint)}
  async function start(){audio();running=true;beat=0;subI=0;nextT=ctx.currentTime+.08;queue=[];schedule();paint();startBtn.textContent='정지';
    try{wake=await navigator.wakeLock?.request('screen')}catch(e){}}
  function stop(){running=false;clearTimeout(timer);cancelAnimationFrame(raf);startBtn.textContent='시작';[...dots.children].forEach(d=>d.classList.remove('on'));try{wake&&wake.release()}catch(e){}}
  function tap(){const t=performance.now();taps=taps.filter(x=>t-x<2500);taps.push(t);if(taps.length>=2){const d=(taps[taps.length-1]-taps[0])/(taps.length-1);setBpm(60000/d)}}
  const onKey=e=>{if(e.code==='Space'){e.preventDefault();running?stop():start()}if(e.key==='t'||e.key==='T')tap();if(e.key==='ArrowUp')setBpm(st.bpm+1);if(e.key==='ArrowDown')setBpm(st.bpm-1)};
  document.addEventListener('keydown',onKey);
  setBpm(st.bpm);drawOpts();drawDots();
  return()=>{stop();document.removeEventListener('keydown',onKey)};
});

// ===== tuner =====
view('tuner','튜너',main=>{
  const st=Object.assign({a4:440,names:'en'},LS.get('mc_tuner',{}));const save=()=>LS.set('mc_tuner',st);
  let on=false,smooth=null,refNodes=null;
  main.append(pageHead('튜너','마이크로 소리를 듣고 음 높이를 알려줘요. 기준음을 틀어 놓고 맞출 수도 있어요.',null));
  const p=el('div',{class:'panel tuner'});main.append(p);
  const note=el('div',{class:'t-note'},'–'),hz=el('div',{class:'note'},'마이크를 켜 주세요'),needle=el('div',{class:'needle'});
  const meter=el('div',{class:'meter'},el('div',{class:'scale',html:'<span>-50</span><span>-25</span><span>0</span><span>+25</span><span>+50</span>'}),el('div',{class:'track'},el('div',{class:'zone'}),needle));
  const cents=el('div',{class:'t-cents'},'');
  const btn=el('button',{class:'btn primary big',onclick:()=>on?off():go()},'🎤 마이크 켜기');const msg=el('p',{class:'note'});
  p.append(note,cents,meter,hz,el('div',{class:'row center'},btn),msg);
  const opts=el('div',{class:'panel'});main.append(opts);
  function drawOpts(){opts.innerHTML='';
    opts.append(el('div',{class:'ctl-row'},el('span',{class:'lbl'},'기준 A4'),el('div',{class:'seg'},el('button',{class:'tog',onclick:()=>{st.a4--;save();drawOpts()}},'−'),el('span',{class:'a4'},st.a4+' Hz'),el('button',{class:'tog',onclick:()=>{st.a4++;save();drawOpts()}},'+'))));
    opts.append(el('div',{class:'ctl-row'},el('span',{class:'lbl'},'음 이름'),seg([['en','C D E'],['ko','도 레 미']],st.names,v=>{st.names=v;save();drawOpts()})));
    opts.append(el('h2',{},'기준음 틀기'),el('p',{class:'note'},'누르면 계속 울리고, 한 번 더 누르면 멈춰요.'));
    const g=el('div',{class:'refgrid'});[['A4',69],['C4',60],['B♭3 (관악)',58],['E2 (기타 6번줄)',40],['A2',45],['D3',50],['G3',55],['B3',59],['E4 (1번줄)',64]].forEach(([l,m])=>g.append(el('button',{class:'tog',onclick:e=>ref(m,e.currentTarget)},l)));
    opts.append(g);}
  function ref(m,b){audio();const was=refNodes&&refNodes.m===m;if(refNodes){refNodes.o.forEach(o=>o.stop());refNodes.btn.setAttribute('aria-pressed','false');refNodes=null}if(was)return;
    const f=st.a4*Math.pow(2,(m-69)/12);const g=ctx.createGain();g.gain.value=.18;g.connect(master);const o1=ctx.createOscillator();o1.type='triangle';o1.frequency.value=f;o1.connect(g);o1.start();
    refNodes={m,o:[o1],btn:b};b.setAttribute('aria-pressed','true');}
  async function go(){try{msg.textContent='';await startMic(f=>{if(f<0){hz.textContent='소리를 내 주세요';return}
        const m=69+12*Math.log2(f/st.a4);smooth=smooth==null||Math.abs(m-smooth)>.7?m:smooth*.8+m*.2;const r=Math.round(smooth);const c=Math.round((smooth-r)*100);
        note.textContent=(st.names==='ko'?PC_KO:PC_EN)[((r%12)+12)%12]+(st.names==='en'?(Math.floor(r/12)-1):'');cents.textContent=(c>0?'+':'')+c+' 센트';
        hz.textContent=f.toFixed(1)+' Hz';needle.style.left=(50+Math.max(-50,Math.min(50,c)))+'%';p.classList.toggle('intune',Math.abs(c)<=5)});
      on=true;btn.textContent='마이크 끄기';}catch(e){msg.textContent=MIC_MSG}}
  function off(){stopMic();on=false;btn.textContent='🎤 마이크 켜기';hz.textContent='마이크를 켜 주세요'}
  drawOpts();
  return()=>{off();if(refNodes){refNodes.o.forEach(o=>o.stop());refNodes=null}};
});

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
function card(href,icon,title,desc){return el('a',{class:'card',href},el('span',{class:'card-ico',html:ico(icon)}),el('span',{class:'card-t'},title),el('span',{class:'card-d'},desc))}

// what's new: newest first; shown for 21 days after its date, until the learner closes it (comes back when something newer is added)
const NEWS=[['2026-12-05','chordsym','코드 이름 읽기 연습','코드 이름 보고 건반으로 구성음, 슬래시 코드까지'],['2026-12-04','rdict','리듬 받아쓰기','듣고 음표로 적어 채점, 셋잇단까지 6레벨'],['2026-12-03','clap','박수로 리듬 치기','음표별 빠름·느림, 놓친 박 다시 듣기'],
  ['2026-12-02','learn','이론 레슨 3편','조표 읽기 · 리듬 세기 · 코드 진행 외우기']];
function newsBand(){const now=Date.now(),seen=LS.get('mc_news_seen','');
  const items=NEWS.filter(([d])=>now-new Date(d+'T00:00:00+09:00').getTime()<21*864e5&&d>seen).slice(0,3);if(!items.length)return null;
  const box=el('section',{class:'news','aria-label':'새로 생긴 연습'},el('span',{class:'news-k'},'NEW'),
    el('ul',{},...items.map(([d,v,t,s])=>el('li',{},el('a',{href:'#'+v},el('b',{},t),el('span',{},s))))),
    el('button',{class:'news-x','aria-label':'새 소식 닫기',onclick:()=>{LS.set('mc_news_seen',NEWS[0][0]);box.remove()}},'✕'));return box}
view('home','',main=>{
  main.append(el('section',{class:'hero'},el('div',{class:'hero-in'},
    el('p',{class:'eyebrow'},'무료 음악 연습실 · Yoon Joosung Music Academy'),
    el('h1',{},'윤주성 음악교실'),
    el('p',{class:'lead'},'청음, 리듬, 시창, 악보 읽기를 매일 조금씩. 회원가입 없이 휴대폰과 아이패드에서 바로 연습하세요.'),
    el('div',{class:'row'},el('a',{class:'btn primary big',href:'#practice'},'연습 시작하기'),el('a',{class:'btn big',href:'#metronome'},'메트로놈'),el('a',{class:'btn big',href:'#test'},'내 청음 레벨 테스트')),
    el('div',{class:'hero-staff',html:'<svg viewBox="0 0 600 70" preserveAspectRatio="none" aria-hidden="true"><g stroke="currentColor" stroke-width="1"><path d="M0 10H600M0 22H600M0 34H600M0 46H600M0 58H600"/></g><g fill="currentColor"><ellipse cx="90" cy="52" rx="7" ry="5" transform="rotate(-20 90 52)"/><ellipse cx="170" cy="40" rx="7" ry="5" transform="rotate(-20 170 40)"/><ellipse cx="250" cy="28" rx="7" ry="5" transform="rotate(-20 250 28)"/><ellipse cx="330" cy="40" rx="7" ry="5" transform="rotate(-20 330 40)"/><ellipse cx="410" cy="16" rx="7" ry="5" transform="rotate(-20 410 16)"/><ellipse cx="490" cy="28" rx="7" ry="5" transform="rotate(-20 490 28)"/></g><g stroke="currentColor" stroke-width="1.6"><path d="M96 50V14M176 38V2M256 26V-10M336 38V2M416 14V-22M496 26V-10"/></g></svg>'}))));
  const nb=newsBand();if(nb)main.append(nb);
  main.append(dashboard());
  const ih=installHint();if(ih)main.append(ih);
  main.append(el('h2',{class:'sec'},'연습문제'));
  main.append(el('div',{class:'cards'},card('#daily','spark','오늘의 청음 5문제','매일 새 문제 5개, 1분 도전'),card('#test','target','청음 실력 테스트','12문제 3분, 내 레벨과 추천 연습'),card('#course','steps','단계별 코스','처음이라면 여기부터: 음정·화음 10레벨'),card('#rhythm','rhythm','리듬','듣고 고르기 · 보고 치기, 10단계'),card('#ear-int','interval','음정','장·단·완전 음정, 상행·하행·화성'),card('#ear-chd','chord','화음','3화음부터 7화음 16종, 전위 선택'),card('#ear-scl','scale','음계','장·단음계와 교회선법'),card('#sing','sing','시창','8레벨 × 문제 100개, 마이크로 확인')));
  main.append(el('h2',{class:'sec'},'도구'));
  main.append(el('div',{class:'cards'},card('#metronome','metro','메트로놈','박자·쪼개기·탭 템포'),card('#tuner','tuner','튜너','마이크 음 높이 측정, 기준음')));
  main.append(el('h2',{class:'sec'},'배우기'));
  main.append(el('div',{class:'cards'},card('#learn','cap','이론 레슨','오선·음표·박자·음정·장음계, 소리와 문제'),card('#staff','staff','오선지 악보','음표 읽기 연습과 기초 정리'),card('#terms','book','음악 용어','빠르기·셈여림·화성 용어 사전'),card('#genres','genre','음악 장르','장르별 특징과 대표 진행 듣기'),card('#about','person','소개','이 사이트와 만든 사람')));
});

view('practice','연습문제',main=>{
  main.append(pageHead('연습문제','무엇부터 할지 모르겠다면 리듬 1단계와 음정부터 시작해 보세요.',['홈','#home']));
  main.append(el('div',{class:'cards'},card('#daily','spark','오늘의 청음 5문제','매일 새 문제, 1분 도전'),card('#review','redo','틀린 문제 복습','틀린 소리만 모아 다시, 두 번 맞히면 졸업'),card('#plan','steps','청음 독학 4주 계획','하루 15분, 무엇부터 할지 순서대로'),card('#test','target','청음 실력 테스트','12문제로 내 레벨 확인'),card('#exam','cap','모의 청음 시험','20문제 15분, 영역별 채점표'),card('#course','steps','단계별 코스','음정·화음 각 10레벨, 별 모으기'),card('#rhythm','rhythm','리듬','듣고 고르기 · 보고 치기'),card('#clap','rhythm','박수로 리듬 치기','듣고 따라 치면 마이크가 채점'),card('#rdict','rhythm','리듬 받아쓰기','듣고 음표로 직접 적기'),card('#ear-int','interval','음정','두 음 사이의 거리 듣기'),card('#ear-chd','chord','화음','코드 성질 듣기'),card('#ear-scl','scale','음계','음계 종류 듣기'),card('#func','target','기능 청음','조성 안에서 몇 번째 음인지'),card('#kbd','keys','건반 청음','건반으로 음·리듬 받아쓰기'),card('#chordsym','keys','코드 이름 읽기','Cm7♭5·G7sus4·C/E 구성음 누르기'),card('#sing','sing','시창','악보 보고 노래하기'),card('#singint','sing','음정 부르기','기준음 듣고 음정을 목소리로')));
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
const LEGAL={"privacy": "<p>윤주성 음악교실(이하 \"사이트\")은 회원가입 없이 쓰는 무료 음악 연습 사이트예요. 이 방침은 사이트가 어떤 정보를 어떻게 다루는지 설명해요.</p>\n<h2>1. 모으는 개인정보</h2><p>사이트는 이름, 이메일, 전화번호 같은 개인정보를 받지 않아요. 회원가입과 로그인 기능이 없어요.</p>\n<h2>2. 이 기기에만 저장되는 정보</h2><p>연습 기록(맞힌 문제 수, 설정, 마지막으로 푼 문제 번호 등)은 브라우저의 로컬 저장소(localStorage)에 저장돼요. 이 정보는 서버로 보내지 않고, 지금 쓰는 기기에만 남아요. 브라우저의 사이트 데이터를 지우면 함께 지워져요.</p>\n<h2>3. 마이크 사용</h2><p>튜너와 시창의 \"노래로 확인\" 기능은 사용자가 허용한 경우에만 마이크를 써요. 소리는 기기 안에서 음높이를 계산하는 데만 쓰이고, 녹음하거나 저장하거나 서버로 보내지 않아요. 페이지를 떠나거나 기능을 끄면 마이크도 꺼져요.</p>\n<h2>4. 외부 서비스</h2><ul><li>글꼴: Google Fonts에서 글꼴 파일을 불러와요. 이 과정에서 Google이 접속 IP 등 기술 정보를 받을 수 있어요.</li><li>호스팅: 사이트 파일은 Cloudflare를 통해 전달돼요. Cloudflare는 보안과 운영을 위해 접속 기록을 처리할 수 있어요.</li><li>광고: 사이트에 Google AdSense 광고가 표시될 수 있어요. Google 등 제3자 광고 사업자는 쿠키를 사용해 이 사이트나 다른 사이트 방문 기록을 바탕으로 광고를 보여줄 수 있어요. 맞춤 광고는 <a href=\"https://adssettings.google.com\" rel=\"noopener\">Google 광고 설정</a>에서 끌 수 있고, 자세한 내용은 <a href=\"https://policies.google.com/technologies/ads?hl=ko\" rel=\"noopener\">Google 광고 정책</a>에서 볼 수 있어요.</li></ul>\n<h2>5. 어린이</h2><p>사이트는 누구나 쓸 수 있는 연습 도구이며, 어린이의 개인정보를 따로 모으지 않아요.</p>\n<h2>6. 문의와 변경</h2><p>개인정보 관련 문의는 <a href=\"/contact/\">문의 페이지</a>의 연락처로 보내 주세요. 방침이 바뀌면 이 페이지에 알리고 시행일을 고쳐 적어요.</p>\n<p class=\"note\">시행일: 2026년 12월</p>", "contact": "<p>잘못된 문제나 소리, 고장 난 기능을 발견했거나 넣고 싶은 연습이 있으면 알려 주세요. 레슨·협업 문의도 받아요.</p>\n<h2>연락처</h2><p>이메일: 준비 중이에요</p>\n<h2>보내 주시면 좋은 내용</h2><ul><li>문제가 생긴 페이지 (예: 화음 연습)</li><li>쓰고 있는 기기와 브라우저 (예: 아이패드 사파리)</li><li>어떤 문제였는지, 화면 캡처가 있으면 함께</li></ul>"};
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
  const TK=[['ear','청음','practice'],['rhythm','리듬·박수','rhythm'],['sing','부르기','singint'],['staff','악보 읽기','staff'],['learn','레슨 문제','learn'],['theory','코드 이름','chordsym']];
  const td=a[today]||{};const parts=TK.filter(([k])=>td[k]);
  if(parts.length)box.append(el('ul',{class:'dash-kinds','aria-label':'오늘 한 연습 종류별 문제 수'},...parts.map(([k,t,v])=>el('li',{},el('a',{href:'#'+v},t+' ',el('b',{},String(td[k])))))));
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
  if(last&&VIEWS[last.id]&&last.id!==top.id)alt.append(el('a',{class:'btn',href:'#'+last.id},'이어서 · '+(last.title||'')));
  recs.slice(1).filter(r=>!(last&&r.id===last.id)).slice(0,last&&VIEWS[last.id]&&last.id!==top.id?1:2).forEach(r=>alt.append(el('a',{class:'btn',href:'#'+r.id,title:r.why},r.title)));
  rec.append(alt);box.append(rec);
  box.append(el('div',{class:'dash-goal'},el('span',{},'하루 목표'),seg([[10,'10'],[20,'20'],[40,'40'],[60,'60']],goal,v=>{LS.set('mc_goal',v);box.replaceWith(dashboard())}),el('span',{class:'note'},'문제')));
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
