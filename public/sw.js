// 윤주성 음악교실 service worker: offline practice. Version replaced at build.
const V='mc-273049abfe';const PRE=["/", "/practice/", "/course/", "/daily/", "/review/", "/ear-test/", "/perfect-pitch/", "/mock-exam/", "/ear-training-plan/", "/rhythm/", "/rhythm-clap/", "/rhythm-dictation/", "/interval/", "/chord/", "/inversion/", "/scale/", "/functional/", "/bass/", "/chord-tones/", "/keyboard-ear/", "/chord-reading/", "/progression/", "/melody/", "/stats/", "/sight-singing/", "/interval-singing/", "/staff/", "/metronome/", "/transpose/", "/bpm/", "/tuner/", "/tuner/guitar/", "/tuner/ukulele/", "/tuner/violin/", "/tuner/bass/", "/tuner/cello/", "/terms/", "/genres/", "/learn/", "/learn/staff/", "/learn/notes/", "/learn/time-signature/", "/learn/intervals/", "/learn/major-scale/", "/learn/minor-scale/", "/learn/triads/", "/learn/seventh-chords/", "/learn/diatonic-chords/", "/learn/cadence/", "/learn/key-signatures/", "/learn/counting-rhythm/", "/learn/chord-progressions/", "/learn/interval-inversion/", "/learn/transposition/", "/learn/chord-symbols/", "/learn/interval-songs/", "/about/", "/privacy/", "/contact/", "/chord-finder/", "/scale-finder/", "/backing/", "/eq-lab/", "/library/", "/app.js?v=273049abfe", "/style.css?v=273049abfe", "/vendor/vexflow-bravura.js", "/icon.svg", "/icon-192.png", "/piano/42.mp3", "/piano/45.mp3", "/piano/48.mp3", "/piano/51.mp3", "/piano/54.mp3", "/piano/57.mp3", "/piano/60.mp3", "/piano/63.mp3", "/piano/66.mp3", "/piano/69.mp3", "/piano/72.mp3", "/piano/75.mp3", "/piano/78.mp3", "/piano/81.mp3", "/piano/84.mp3", "/piano/87.mp3"];const NAV_WAIT=3500;
self.addEventListener('install',e=>{e.waitUntil(caches.open(V).then(c=>c.addAll(PRE)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k.startsWith('mc-')&&k!==V).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
const put=(r,res)=>{if(res&&(res.ok||res.type==='opaque')){const cp=res.clone();caches.open(V).then(c=>c.put(r,cp))}return res};
self.addEventListener('fetch',e=>{const r=e.request;if(r.method!=='GET')return;const u=new URL(r.url);
  if(u.origin!==location.origin)return;
  if(r.mode==='navigate'){ // network first; on a weak connection fall back to the saved page after a few seconds, keep updating in the background
    const net=fetch(r).then(res=>put(r,res));
    const saved=()=>caches.match(r,{ignoreSearch:true}).then(m=>m||caches.match('/'));
    e.respondWith(new Promise(done=>{let over=false;
      const t=setTimeout(()=>saved().then(m=>{if(m&&!over){over=true;done(m)}}),NAV_WAIT);
      net.then(res=>{clearTimeout(t);if(!over){over=true;done(res)}}).catch(()=>{clearTimeout(t);saved().then(m=>{if(!over){over=true;done(m||Response.error())}})})}));
    e.waitUntil(net.catch(()=>{}));return}
  e.respondWith(caches.match(r).then(m=>m||fetch(r).then(res=>{if(res.ok)put(r,res);return res})));
});
