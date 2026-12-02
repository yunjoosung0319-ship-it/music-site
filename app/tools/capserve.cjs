// Capacitor 앱 안 서버 흉내: 확장자 없는 주소는 루트 index.html을 돌려줌
const http=require('http'),fs=require('fs'),path=require('path');
const root=path.resolve(process.argv[2]||'www'),port=+process.argv[3]||8765;
const T={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.mp3':'audio/mpeg','.png':'image/png','.svg':'image/svg+xml','.jpg':'image/jpeg','.json':'application/json','.woff2':'font/woff2'};
http.createServer((q,r)=>{let p=decodeURIComponent(new URL(q.url,'http://x').pathname);
 const last=p.split('/').pop(); if(p==='/'||!last.includes('.'))p='/index.html';
 const f=path.join(root,p); fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end()} r.writeHead(200,{'content-type':T[path.extname(f)]||'application/octet-stream'});r.end(d)})}).listen(port);
