"""안드로이드 아이콘·스플래시를 ../public 아이콘으로 만든다. 사용: python3 tools/make_icons.py"""
from PIL import Image, ImageDraw
import pathlib
A = pathlib.Path(__file__).resolve().parents[1]
RES = A / 'android/app/src/main/res'
PUB = A.parent / 'public'
icon = Image.open(PUB / 'icon-512.png').convert('RGBA')
mask = Image.open(PUB / 'icon-maskable-512.png').convert('RGBA')
BG = '#2E47C9'
for d, s in {'mdpi': 48, 'hdpi': 72, 'xhdpi': 96, 'xxhdpi': 144, 'xxxhdpi': 192}.items():
    out = RES / f'mipmap-{d}'
    i = icon.resize((s, s), Image.LANCZOS)
    i.save(out / 'ic_launcher.png')
    m = Image.new('L', (s, s), 0); ImageDraw.Draw(m).ellipse((0, 0, s - 1, s - 1), fill=255)
    r = Image.new('RGBA', (s, s), (0, 0, 0, 0)); r.paste(i, (0, 0), m); r.save(out / 'ic_launcher_round.png')
    f = s * 108 // 48
    mask.resize((f, f), Image.LANCZOS).save(out / 'ic_launcher_foreground.png')
(RES / 'values/ic_launcher_background.xml').write_text(
    f'<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">{BG}</color>\n</resources>\n')
# 스플래시: 어두운 바탕 + 가운데 아이콘
for p in RES.glob('drawable*/splash.png'):
    w, h = Image.open(p).size
    sp = Image.new('RGB', (w, h), '#0F131C')
    s = min(w, h) // 4
    sp.paste(icon.resize((s, s), Image.LANCZOS).convert('RGB'), ((w - s) // 2, (h - s) // 2))
    sp.save(p)
# 알림 아이콘(흰 음표, 벡터)
(RES / 'drawable/ic_stat_icon.xml').write_text('''<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp" android:height="24dp" android:viewportWidth="24" android:viewportHeight="24">
  <path android:fillColor="#FFFFFFFF" android:pathData="M9,4.5L19,2.5V15.5A3,3 0,1 1,17 12.7V6.3L11,7.5V17.5A3,3 0,1 1,9 14.7Z"/>
</vector>
''')
print('아이콘·스플래시 완료')
