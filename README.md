# iLO Manager

**[한국어](#한국어) · [English](#english)**

![iLO Manager](src/renderer/src/help/overview-ko-light.webp)

## 한국어

HPE 서버의 iLO 4를 PC에서 관리하는 Windows·Mac용 무료 앱입니다. **내부 네트워크의 iLO에만** 연결하고 장비 정보를
외부로 보내지 않습니다. 인터넷은 사용자가 업데이트 확인을 누를 때만 씁니다. 화면은 한국어와 영어, 라이트와 다크 테마를 지원합니다.

### 주요 기능

- **상태 확인:** 서버 상태, 온도와 온도 지도, 팬, 프로세서, 메모리, 펌웨어, 네트워크
- **로그:** iLO 이벤트 로그와 통합 관리 로그(IML), CSV 저장
- **원격 콘솔:** 서버 화면을 보고 키보드로 조작
- **가상 미디어:** 내 PC의 ISO 이미지를 서버에 연결
- **부팅 순서:** 순서 변경, 다음 한 번만 부팅할 장치 선택
- **전원 제어:** 켜기, 정상 종료, 강제 종료, 재시작 (비밀번호를 다시 확인)
- **화면:** 접을 수 있는 사이드바, 그림이 있는 도움말

### 필요한 것

- iLO 4가 있는 HPE 서버 — MicroServer Gen8, iLO 4 2.82에서만 확인했습니다. iLO 5 이상은 시험하지 않았습니다.
- 서버와 같은 내부 네트워크에 있는 PC: Windows 10 이상(64비트) 또는 Mac(Apple Silicon, Intel)
- 가상 미디어를 쓰려면 iLO Advanced처럼 해당 기능이 포함된 iLO 라이선스가 필요합니다. 원격 콘솔도 서버 OS가 시작된
  뒤에는 라이선스가 필요할 수 있습니다.

### 설치

[Releases](https://github.com/zardkim/ilo-manager/releases/latest)에서 파일을 받습니다.

**Windows** — `iLO-Manager-Setup-버전.exe`

1. 받은 파일을 실행합니다.
2. "Windows의 PC 보호" 창이 나오면 **추가 정보 → 실행**을 누릅니다.

**Mac** — `iLO-Manager-버전.dmg`

1. dmg를 열고 iLO Manager를 **응용 프로그램** 폴더로 끌어 놓습니다.
2. Apple 인증서가 없는 앱이라 처음에는 열리지 않습니다. 한 번 열어 본 뒤 **시스템 설정 → 개인정보 보호 및 보안 →
   그래도 열기**를 누릅니다. 그래도 열리지 않으면 터미널에서 다음을 실행합니다.
   ```bash
   xattr -dr com.apple.quarantine "/Applications/iLO Manager.app"
   ```
3. 처음 연결할 때 로컬 네트워크 접근을 물으면 **허용**합니다. 허용해야 iLO에 연결됩니다.

### Mac에서 연결되지 않을 때

- **시스템 설정 → 개인정보 보호 및 보안 → 로컬 네트워크**에서 iLO Manager를 켜고 앱을 다시 엽니다.
- 목록에 iLO Manager가 없으면 앱이 1.7.3 이상인지 확인합니다. 1.7.2까지는 macOS가 묻지 않고 연결을 막을 수 있으니 새
  버전을 직접 받아 설치하세요.
- 새 버전인데도 묻는 창이 나오지 않으면 Mac을 다시 시작한 뒤 앱을 엽니다.

### 시작하기

1. 왼쪽 위 **+** 를 누르고 iLO의 IP 주소(예: `192.168.0.7`)를 입력합니다.
2. 인증서 지문을 확인하고 승인합니다.
3. iLO 계정과 비밀번호를 입력합니다.

자세한 사용법은 앱의 **도움말**에 있습니다.

### 업데이트

앱 왼쪽 아래의 **업데이트 확인**을 누르면 GitHub에서 새 버전을 찾습니다. 자동으로 확인하지는 않습니다. 장비 목록과
설정은 그대로 남습니다. 1.7.5 이하에서는 Releases에서 직접 받아 설치하세요.

### 문제 신고

[Issues](https://github.com/zardkim/ilo-manager/issues)에 올려 주세요. 보안 문제는 [SECURITY.md](SECURITY.md)를 따라 비공개로
알려 주세요. 전원 끄기, 부팅 순서 변경, 로그 지우기는 실제 서버에 바로 적용되니 주의해서 사용하세요.

### 라이선스

[MIT](LICENSE) © 2026 nuricom. 누구나 사용, 수정, 배포할 수 있으며 보증은 없습니다. 앱에 포함된 Electron, Vue 등은 각자의
라이선스를 따릅니다([THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt)).

HPE와 iLO는 Hewlett Packard Enterprise의 상표입니다. 이 앱은 HPE가 만들거나 보증한 제품이 아닙니다.

개발 문서: [개발 환경](docs/development.md) · [구조와 보안](docs/architecture.md) · [iLO 4 참고](docs/ilo-4-notes.md)

---

## English

iLO Manager is a free Windows and Mac app for managing HPE servers through iLO 4. It connects
**only to iLO on your local network** and sends no device data outside. It uses the internet only when you check
for updates. The app is available in Korean and English, with light and dark themes.

![Temperature map](src/renderer/src/help/temperatures-en-light.webp)

### Features

- **Status:** server health, temperatures with a map, fans, processor, memory, firmware and network
- **Logs:** iLO Event Log and Integrated Management Log, with CSV export
- **Remote console:** see the server's screen and use its keyboard
- **Virtual media:** connect an ISO image from your PC to the server
- **Boot order:** change the order, or choose a device for the next start only
- **Power control:** power on, shut down, force off and restart (asks for the password again)
- **Display:** a sidebar that folds, and help with pictures

### Requirements

- An HPE server with iLO 4 — tested only on a MicroServer Gen8 with iLO 4 2.82; not tested with iLO 5 or later
- A PC on the same local network: Windows 10 or later (64-bit), or a Mac (Apple silicon or Intel)
- Virtual media needs an iLO licence that includes it, such as iLO Advanced. The remote console may also need a licence
  once the server's operating system has started.

### Installation

Download the file from [Releases](https://github.com/zardkim/ilo-manager/releases/latest).

**Windows** — `iLO-Manager-Setup-<version>.exe`

1. Run the file.
2. If "Windows protected your PC" appears, choose **More info → Run anyway**.

**Mac** — `iLO-Manager-<version>.dmg`

1. Open the dmg and drag iLO Manager to the **Applications** folder.
2. The app has no Apple certificate, so macOS blocks it at first. Try to open it once, then choose **System Settings →
   Privacy & Security → Open Anyway**. If it still does not open, run this in Terminal:
   ```bash
   xattr -dr com.apple.quarantine "/Applications/iLO Manager.app"
   ```
3. When macOS asks about local network access on the first connection, choose **Allow**. The app cannot reach iLO
   without it.

### If the Mac app cannot connect

- Turn on iLO Manager in **System Settings → Privacy & Security → Local Network** and open the app again.
- If iLO Manager is not in that list, check that the app is version 1.7.3 or later. Up to 1.7.2, macOS could block the
  connection without asking; download the new version and install it by hand.
- If a new version still does not ask, restart the Mac and open the app.

### Getting started

1. Click **+** at the top left and enter the IP address of iLO, such as `192.168.0.7`.
2. Check the certificate fingerprint and approve it.
3. Enter your iLO user name and password.

See **Help** in the app for details.

### Updates

Choose **Check for updates** at the bottom left of the app to look for a new version on GitHub. The app never checks by
itself. Your devices and settings are kept. From 1.7.5 or earlier, download the new version from Releases.

### Reporting problems

Please open an [issue](https://github.com/zardkim/ilo-manager/issues). Report security problems privately, as described in
[SECURITY.md](SECURITY.md). Take care with power off, boot order and clearing logs: they act on the real server at once.

### Licence

[MIT](LICENSE) © 2026 nuricom. Anyone may use, change and share it; there is no warranty. Electron, Vue and other included
software keep their own licences ([THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt)).

HPE and iLO are trademarks of Hewlett Packard Enterprise. This app is not made or endorsed by HPE.

Developer documentation (Korean): [development](docs/development.md) · [architecture and security](docs/architecture.md) ·
[iLO 4 notes](docs/ilo-4-notes.md)
