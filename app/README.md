# 하루청음 (앱)

웹 사이트 `public/`(music.yoonjoosung.com)을 그대로 담은 iOS·Android 앱. Capacitor 7.

- `build_app.py`: `public/` → `www/` (폴더 주소를 `index.html`로, 서비스 워커 끔, 공유 주소는 실제 사이트로, `src/native.js`·`src/app.css` 주입)
- `src/native.js`: 앱에서만 켜지는 기능. 매일 연습 알림(기기 안 알림), 진동(iPhone 포함), 휴대폰 공유창, 안드로이드 뒤로 가기
- `tools/make_icons.py`: 아이콘·스플래시
- `tools/capserve.cjs` + `tools/apptest.cjs`: 앱 안 서버 흉내로 동작 시험
- 빌드: GitHub Actions `app-android.yml`이 APK를 만들어 Artifacts로 올림

웹 사이트를 고치면 앱도 다음 빌드 때 같이 바뀐다.
