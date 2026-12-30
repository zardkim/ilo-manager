# iLO 4 참고

MicroServer Gen8, iLO 4 2.82에서 직접 확인한 내용입니다(2026-12-29). 다른 장비에서는 다를 수 있습니다.

## 조회

- `OData-Version` 헤더를 보내면 팬 속도 같은 옛 항목이 빠집니다. `/rest/v1`에는 보내지 않습니다.
- 로그는 `/rest/v1/…/Entries?page=n`이 내용을 30건씩 함께 줍니다.
- 온도 센서의 위치는 `Oem.Hp.LocationXmm`, `LocationYmm`에 0~15의 격자값으로 나옵니다. `y=0`이 서버 앞쪽입니다.
- 프로세서 최대 속도는 REST 값(4800 MHz)이 실제와 달라 RIBCL 값을 씁니다.
- 이 장비는 스토리지, 소비 전력, 서버 OS의 소프트웨어 정보를 주지 않습니다.

## RIBCL(XML)

- 세션이 없어 요청마다 비밀번호를 보냅니다. 정해 둔 명령에만 씁니다.
- XML 필수 문자(`< > & " '`)의 문자 참조만 해석합니다. 다른 기호까지 숫자 참조로 바꾸면 로그인이 거부됩니다.

## 부팅

- 한 번만 부팅: `Systems/1`에 `BootSourceOverrideTarget`과 `Enabled: Once`를 PATCH합니다.
- 취소는 `BootSourceOverrideTarget: None`만 보냅니다. `Disabled`를 함께 보내면 400 오류가 납니다.
- 계속 유지되는 순서는 RIBCL `GET_PERSISTENT_BOOT`, `SET_PERSISTENT_BOOT`로만 다룹니다.
- 이 장비는 레거시 전용이라 UEFI 항목이 없습니다.

## 가상 미디어

- 라이선스가 필요합니다. 없으면 `LicenseKeyRequired`로 거부합니다.
- 닿지 않는 주소를 넣어도 성공으로 답합니다.
- 연결 직후에는 이미지를 읽지 않았습니다(37초 동안 요청 0건). 그래서 앱은 iLO가 읽은 양을 표시합니다.

## 아직 확인하지 못한 것

- 가상 이미지로 실제 부팅
- 한 번만 부팅과 바꾼 부팅 순서가 실제 재시작에 적용되는지
- 실제 장비에서 로그 지우기
- Mac에서 원격 콘솔과 가상 미디어
