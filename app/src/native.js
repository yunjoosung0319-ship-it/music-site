/* 하루청음 앱 전용 연결 코드: 웹 사이트(music.yoonjoosung.com)를 앱 안에서 돌릴 때만 쓰인다. */
(function(){
  var C = window.Capacitor;
  window.MC_APP = true;
  document.documentElement.classList.add('in-app');
  if (!C || !C.isNativePlatform || !C.isNativePlatform()) return;
  var P = function(n){ return (C.Plugins && C.Plugins[n]) || (C.registerPlugin && C.registerPlugin(n)); };
  var Share = P('Share'), Haptics = P('Haptics'), LN = P('LocalNotifications'), App = P('App'), SB = P('StatusBar');

  // 1) 공유: 휴대폰 기본 공유창(카톡 등)
  try {
    navigator.share = function(d){ return Share.share({ title: d.title, text: d.text, url: d.url, dialogTitle: '공유하기' }); };
  } catch(e){}

  // 2) 진동: iPhone에서도 정답·오답 진동
  try {
    navigator.vibrate = function(p){
      if (Array.isArray(p)) Haptics.notification({ type: 'ERROR' }); else Haptics.impact({ style: 'LIGHT' });
      return true;
    };
  } catch(e){}

  // 3) 매일 연습 알림 (기기 안 알림, 서버 없음)
  var KEY = 'mc_app_remind'; // {on:true, h:20, m:0}
  function getR(){ try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch(e){ return null; } }
  function setR(r){ try { localStorage.setItem(KEY, JSON.stringify(r)); } catch(e){} }
  var LINES = [
    '오늘의 청음 5문제가 나왔어요. 1분이면 끝나요.',
    '연속 기록 이어 가기, 오늘 5문제만 풀어요.',
    '귀는 매일 조금씩 열려요. 오늘의 5문제!',
    '어제보다 하나 더 맞혀 볼까요? 오늘의 청음'
  ];
  async function schedule(r){
    await LN.cancel({ notifications: [{ id: 1 }] }).catch(function(){});
    if (!r || !r.on) return;
    var perm = await LN.checkPermissions();
    if (perm.display !== 'granted') perm = await LN.requestPermissions();
    if (perm.display !== 'granted') return false;
    await LN.schedule({ notifications: [{
      id: 1, title: '하루청음', body: LINES[new Date().getDate() % LINES.length],
      schedule: { on: { hour: r.h, minute: r.m }, allowWhileIdle: true },
      extra: { go: '/daily/index.html' }
    }]});
    return true;
  }
  window.MC_REMIND = { get: getR, set: async function(r){ setR(r); return schedule(r); } };
  LN.addListener('localNotificationActionPerformed', function(ev){
    var go = ev && ev.notification && ev.notification.extra && ev.notification.extra.go;
    if (go) location.href = go;
  });
  // 알림 문구가 매일 바뀌도록 앱을 열 때마다 다시 예약
  var r0 = getR(); if (r0 && r0.on) schedule(r0);

  // 4) 안드로이드 뒤로 가기: 이전 화면, 홈이면 앱 종료
  App.addListener('backButton', function(e){
    var home = location.pathname === '/' || location.pathname === '/index.html';
    if (home) App.exitApp(); else history.back();
  });

  // 5) 홈 화면에 알림 설정 카드
  document.addEventListener('DOMContentLoaded', function(){
    var home = location.pathname === '/' || location.pathname === '/index.html';
    if (!home) return;
    var r = getR() || { on: false, h: 20, m: 0 };
    var box = document.createElement('section');
    box.className = 'app-remind';
    box.setAttribute('aria-label', '매일 연습 알림');
    box.innerHTML = '<div class="ar-t"><b>매일 연습 알림</b><span>정한 시간에 오늘의 5문제를 알려 드려요</span></div>' +
      '<div class="ar-c"><input type="time" aria-label="알림 시간" value="' + String(r.h).padStart(2,'0') + ':' + String(r.m).padStart(2,'0') + '">' +
      '<button type="button" class="btn ar-b" aria-pressed="' + (r.on?'true':'false') + '">' + (r.on?'켜짐':'꺼짐') + '</button></div>';
    var main = document.querySelector('main') || document.body;
    main.insertBefore(box, main.children[1] || null);
    var t = box.querySelector('input'), b = box.querySelector('button');
    async function save(on){
      var v = t.value.split(':'); var nr = { on: on, h: +v[0] || 20, m: +v[1] || 0 };
      var ok = await window.MC_REMIND.set(nr);
      if (on && ok === false) { nr.on = false; setR(nr); alertNo(); }
      b.textContent = nr.on ? '켜짐' : '꺼짐'; b.setAttribute('aria-pressed', nr.on ? 'true' : 'false');
    }
    function alertNo(){ var s = box.querySelector('.ar-t span'); s.textContent = '설정 앱에서 하루청음 알림을 허용해 주세요'; }
    b.addEventListener('click', function(){ save(b.getAttribute('aria-pressed') !== 'true'); });
    t.addEventListener('change', function(){ if (b.getAttribute('aria-pressed') === 'true') save(true); });
  });
})();
