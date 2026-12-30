# 개발 환경

## 준비

- Node.js 24, `openssl` 명령(테스트용)
- Windows 설치 파일을 만들 때: Docker

```bash
git clone https://github.com/zardkim/ilo-manager.git
cd ilo-manager
npm ci
```

## 명령

| 명령 | 하는 일 |
|---|---|
| `npm run dev` | 개발 실행 |
| `npm run check` | 타입 검사, 테스트, 빌드 |
| `npm run help-shots` | 도움말 스크린샷 다시 찍기. 예시 데이터만 사용. 먼저 빌드하고, 찍은 뒤 다시 빌드 |
| `npm run dist:win` | Windows 설치 파일 만들기(Linux + Docker) |
| `npx electron-builder --mac --universal` | Mac용 dmg 만들기(Mac에서 `npm run build` 뒤에) |

## 사용 기술

Electron, TypeScript, Vue 3, vue-i18n, electron-vite, vitest, electron-builder, `node:sqlite`

## 폴더

| 폴더 | 내용 |
|---|---|
| `src/main` | iLO 통신, 저장, 업데이트, 콘솔 창 |
| `src/preload` | 화면에 허용한 함수 |
| `src/renderer` | 화면(Vue)과 도움말 스크린샷 |
| `src/shared` | 공통 타입, 오류 코드 |
| `src/locales` | 한국어와 영어 문구 |
| `tests` | 테스트. 모의 iLO 사용 |
| `scripts` | 빌드, 업데이트 서명, 도움말 스크린샷 |

## 규칙

- 화면 문구는 코드에 쓰지 않고 `ko.json`과 `en.json`에 함께 넣습니다. 빠지면 테스트가 실패합니다.
- 새 오류 코드는 `src/shared/types.ts`와 두 언어 파일에 넣습니다.
- 전원, 로그 지우기 같은 변경 작업은 모의 iLO로 시험합니다. 실제 장비로 시험할 때는 서버 사용자와 시간을 정합니다.

## 참여

- 버그와 제안은 Issues에 올려 주세요. 이 저장소의 `main`은 릴리스할 때마다 원본에서 내보냅니다. 받아들인 Pull Request는
  원본에 먼저 반영한 뒤 다음 릴리스에 포함합니다.
- 직접 빌드해 배포할 때는 `src/main/updater.ts`의 주소와 공개 키를 본인 것으로 바꾸세요. 그대로 두면 이 저장소의
  업데이트를 받습니다.
