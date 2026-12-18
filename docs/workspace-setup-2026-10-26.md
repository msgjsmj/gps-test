# 공유 GitHub 프로젝트 기반 설정

날짜: 2026-10-26, Asia/Seoul

## 원본과 저장 지점

- 현재 작업 폴더: `/Users/puhahasu/workspace/deoksoogoong`
- origin: `https://github.com/msgjsmj/gps-test.git`
- 내려받은 원본 `main`: `97f392f` (`docs: main takes changes only through pull requests (#1)`)
- 원본 태그 `v0.1`과 기존 커밋 이력을 함께 가져왔다.
- `origin/design/clear-blue-ui`도 확인했으나 이번 조회 시 `main`과 같은 커밋이었다.
- 현재 작업 브랜치: `work/local-design`
- 로컬 디자인 저장 커밋: `ef592a7`
- 로컬 디자인 기준 태그: `local-2026-10-26-design-baseline`
- 저장 작성자는 저장소 내부 설정 `Local Checkpoint <local@localhost>`를 사용했다. 전역 Git 설정은 바꾸지 않았다.

## 로컬 수정 인수

`/Users/puhahasu/Documents/Codex/2026-10-22/new-chat-6/gps-test-main`의 모든 소스 파일을 대조했다. GitHub 원본과 다른 파일은 `index.html`, `src/style.css`, `src/map-view.js`, `PROJECT.md` 네 개뿐이었다. 이 네 파일을 적용한 직후 원래 로컬 폴더의 41개 파일 전체와 바이트 단위 일치를 확인하고 첫 커밋을 만들었다. 기존 원본 폴더는 유지했다.

이후 README, 이 설정 기록, AGENTS, 실행 바로가기, 비공개 설정 제외 규칙을 작업 공간 설정으로 추가했다. 따라서 현재 전체 작업 폴더와 이전 ZIP 사본은 설정 문서·파일에서 의도적으로 다르며, 앱의 실행 소스는 같다.

조사 때 제안했던 `apps/gps-guide/` 하위 배치 대신 공유 저장소를 프로젝트 루트에 두었다. 이 프로젝트를 열면 곧바로 해당 Git 이력과 앱 소스를 기준으로 작업하기 위함이다. 다른 앱의 독립 Git 이력은 향후 이관 단계에서 별도로 보존한다.

## 실행과 복원

`덕수궁 미리보기.command` 또는 `python3 tools/serve.py . 8010`으로 실행한다. 기존 8000 포트는 다른 Python 서버가 사용 중이므로 종료하지 않았다. 새 서버는 `127.0.0.1:8010`으로만 열고 기존 no-store 서버를 그대로 사용한다.

첫 저장 지점에는 앱 소스·데이터·사진이 포함된다. 브라우저의 IndexedDB·localStorage 방문 기록은 포함되지 않는다. 기존 8000 주소와 새 8010 주소의 저장 공간도 별개다.

되돌리기 요청 시 현재 미저장 변경을 먼저 확인하고 보존한다. `reset --hard` 등으로 변경을 자동 삭제하지 않는다. 필요하면 태그를 기준으로 별도 브랜치에서 이전 화면을 확인한다.

GitHub 업로드·PR·merge·배포는 하지 않았다. 기존 공개 서비스의 화면은 이번 로컬 설정으로 바뀌지 않는다.

## 검증

- 새 작업 폴더에서 기존 `node --test` **43개 통과, 실패 0개**.
- 실행 바로가기의 `zsh -n` 문법 검사 통과 및 실행 권한 부여.
- `http://localhost:8010/`에서 시작 화면 → 지도 시뮬레이션 → 중화전 구역에서 3초 대기 → 사진·요약 자동 열림 확인.
- 상세 설명 펼치기 → 지도 복귀 → 방문 기록 1/9 → 기록에서 동일 설명 다시 열기 확인.
- 실행 화면: `docs/workspace-preview-2026-10-26.png`.
- 이 검증은 Mac 내장 브라우저에서 수행했다. 실제 휴대폰의 GPS·방향·권한 흐름을 검증한 것은 아니다.
- 브라우저에는 이 검증에서 만든 시뮬레이션 방문 기록 1건이 남아 있다. 실제 현장 방문 기록으로 해석하지 않는다.
