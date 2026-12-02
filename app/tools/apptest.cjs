const {chromium}=require('playwright');
(async()=>{const b=await chromium.launch();const errs=[];
 const ctx=await b.newContext({viewport:{width:390,height:844},deviceScaleFactor:1,isMobile:true,hasTouch:true});
 await ctx.addInitScript(()=>{const calls=window.__calls=[];const mk=n=>new Proxy({},{get:(t,k)=>(...a)=>{calls.push(n+'.'+String(k));if(k==='checkPermissions'||k==='requestPermissions')return Promise.resolve({display:'granted'});return Promise.resolve({})}});
   window.Capacitor={isNativePlatform:()=>true,Plugins:{Share:mk('Share'),Haptics:mk('Haptics'),LocalNotifications:mk('LN'),App:mk('App'),StatusBar:mk('SB')}}});
 const pg=await ctx.newPage();pg.on('pageerror',e=>errs.push(e.message));pg.on('console',m=>{if(m.type()==='error')errs.push(m.text())});
 await pg.goto('http://localhost:8765/');await pg.waitForTimeout(800);
 console.log('home', await pg.title(), 'remind card:', await pg.locator('.app-remind').count(), 'install box visible:', await pg.locator('.panel.install').isVisible().catch(()=>false));
 await pg.screenshot({path:process.argv[2]+'/home.png',fullPage:false});
 // 직접 폴더 주소로 들어와도(알림 등) 제자리로 가는지
 await pg.goto('http://localhost:8765/course/');await pg.waitForTimeout(800);console.log('guard ->',new URL(pg.url()).pathname, await pg.title());
 // 링크 이동
 await pg.goto('http://localhost:8765/index.html');await pg.waitForTimeout(500);
 const links=await pg.$$eval('a[href^="/"]',as=>[...new Set(as.map(a=>a.getAttribute('href')))]);
 let bad=[];for(const h of links){const r=await pg.request.get('http://localhost:8765'+h.split('#')[0]);const t=await r.text();if(r.status()!==200)bad.push(h);}
 console.log('links',links.length,'bad',bad);
 await pg.click('.app-remind .ar-b');await pg.waitForTimeout(300);console.log('remind', await pg.locator('.app-remind .ar-b').textContent(), (await pg.evaluate(()=>window.__calls)).filter(c=>c.startsWith('LN')).join(','));
 await pg.goto('http://localhost:8765/daily/index.html');await pg.waitForTimeout(1200);await pg.screenshot({path:process.argv[2]+'/daily.png'});
 console.log('daily', await pg.title());
 console.log('errors',errs.filter(e=>!/fonts\.g/.test(e)));await b.close()})();
