#!/usr/bin/env python3
"""music-site/public(웹 사이트 빌드)를 앱용 www/로 바꾼다.
- /course/ 같은 폴더 주소를 /course/index.html로 (앱 안 서버는 폴더 주소를 모름)
- 서비스 워커·설치 안내 끔, 공유 주소는 실제 사이트 주소로
- native.js(알림·진동·공유)와 app.css 주입
사용: python3 build_app.py [웹 빌드 폴더, 기본 ../music-site/public]"""
import os, re, shutil, sys, pathlib
ROOT = pathlib.Path(__file__).resolve().parent
SRC = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else ROOT.parent / 'public').resolve()
OUT = ROOT / 'www'
SKIP = {'sw.js', '_headers', 'robots.txt', 'sitemap.xml', 'manifest.webmanifest', '404.html'}

if OUT.exists(): shutil.rmtree(OUT)
shutil.copytree(SRC, OUT, ignore=lambda d, names: [n for n in names if n in SKIP and pathlib.Path(d) == SRC])
# 공유 결과 미리보기 페이지(/r/)는 웹 전용
for p in OUT.glob('*/r'): shutil.rmtree(p)
shutil.copy(ROOT / 'src' / 'native.js', OUT / 'native.js')
shutil.copy(ROOT / 'src' / 'app.css', OUT / 'app.css')

PATH_RE = re.compile(r'(["\'])(/(?:[a-z0-9-]+/)*)(\?[^"\'#]*)?(#[^"\']*)?\1')
def fix_path(m):
    q, p, qs, h = m.group(1), m.group(2), m.group(3) or '', m.group(4) or ''
    if (OUT / p.lstrip('/') / 'index.html').exists():
        return f'{q}{p}index.html{qs}{h}{q}'
    return m.group(0)

GUARD = ("<script>(function(){var p=location.pathname;if(p!=='/'&&p!=='/index.html'&&!/\\.[a-z0-9]+$/i.test(p))"
         "location.replace(p.replace(/\\/?$/,'/')+'index.html'+location.search+location.hash)})()</script>")
n = 0
for f in OUT.rglob('*.html'):
    s = f.read_text(encoding='utf-8')
    s = re.sub(r'<link rel="manifest"[^>]*>', '', s)
    s = re.sub(r'<link rel="canonical"[^>]*>', '', s)
    s = PATH_RE.sub(fix_path, s)
    inject = '<link rel="stylesheet" href="/app.css"><script src="/native.js"></script>'
    if f == OUT / 'index.html': inject = GUARD + inject
    s = s.replace('</head>', inject + '</head>', 1)
    f.write_text(s, encoding='utf-8'); n += 1

js = (OUT / 'app.js').read_text(encoding='utf-8')
rep = [
    ("navigator.serviceWorker.register('/sw.js')", "Promise.resolve()"),
    ("location.hostname.endsWith('yoonjoosung.com')", "true"),
    ("location.origin+location.pathname", "'https://music.yoonjoosung.com'+location.pathname.replace(/index\\.html$/,'')"),
]
for a, b in rep:
    if a not in js: print('경고: app.js에서 못 찾음 ->', a)
    js = js.replace(a, b)
(OUT / 'app.js').write_text(js, encoding='utf-8')
print(f'www/ 완료: html {n}개, 원본 {SRC}')
