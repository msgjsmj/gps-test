# 휴대폰 미리보기 준비

2026-10-26

휴대폰에서 위치·방향 기능을 체험하기 위한 임시 HTTPS 연결을 준비했다. 아직 외부 링크는 발급되지 않았다.

## 준비된 서버

`python3 tools/serve-mobile.py`로 `127.0.0.1:8011`에서 실행한다. 앱 첫 화면, `src`의 JS/CSS, `data`의 JSON, `assets`의 이미지·폰트만 제공한다. 파일 목록은 제공하지 않는다.

로컬 HTTP 검증 결과:

- `/`, `/src/app.js`, `/data/deoksugung.json`, `/assets/buildings/junghwamun.jpg`: 200, `Cache-Control: no-store`
- `/.git/config`, `/docs/source-inventory-2026-10-26.json`, `/PROJECT.md`, `/tools/serve-mobile.py`, `/.env`, `/src/`: 404

기존 Mac 미리보기 `localhost:8010` 서버는 그대로 유지한다.

## 외부 연결 상태

Cloudflare 임시 터널을 통해 위 전용 서버를 HTTPS 주소로 연결하려 했으나 자동 승인 검토가 거부했다. 앱의 HTML·JS·CSS·장소 설명·사진을 Cloudflare를 통해 외부로 제공하는 것에 대한 명시적 사용자 승인이 필요하다는 이유다. 외부 연결은 시작하지 않았다.

승인 후에는 임시 주소를 발급하고 외부 접속·앱 자원 로딩·비공개 경로 차단을 다시 확인한다. 이 주소는 링크를 아는 사람이 접속할 수 있고, Mac과 서버·터널이 켜져 있어야 한다. 재시작하면 주소가 달라질 수 있으며 방문 기록은 주소별로 나뉜다. GitHub 업로드·Pages 배포는 이 방식에 포함되지 않는다.
