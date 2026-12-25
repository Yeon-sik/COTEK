# COTEK 배포판과 SOMA 개발 계정

같은 코드에서 개인용과 Public을 만든다. 메모·일정·할 일·프로젝트는 COTEK이 소유한다. 수면 원본과 지표는 LATO가 소유한다. 앱별 데이터 공유는 로그인과 별도로 결정한다.

| 항목 | 개인용 | Public |
|---|---|---|
| 앱 ID | com.yeonsik.note 유지 | com.yeonsik.cotek |
| Windows 실행 파일 | Yeonsik_Note.exe | COTEK_Public.exe |
| 기본 기능 | 로컬 메모, 할 일, 일정, 프로젝트, 워크스트림 | 동일 |
| 프로젝트 상세 | 데스크톱 별도 창과 모바일 화면 | 모든 플랫폼에서 앱 내부 화면 |
| 개인 연결 | 기존 Supabase 동기화, GitHub, Markdown 저장소, DB 편집기 유지 | 전용 코드와 호출 권한 제외, Supabase SDK 제외 |
| 타 앱 정보 | 기존에 연결한 읽기 경로 유지 | 건강·재무 연결 화면 숨김 |
| SOMA ID | 개발 옵션 사용 시 계정 만들기, 로그인, 본인 확인, 로그아웃 | 동일 |

## 동작과 데이터 경계

- 기본 저장소와 설정은 앱 ID별로 나뉜다. 같은 기기에 서로 다른 ID로 설치할 수 있다. 설치된 개인용을 업데이트하려면 기존 서명과 앱 ID가 일치해야 한다. 서명이 다르면 원본을 삭제하지 않는다.
- 개발용 SOMA ID는 설정에서 사용한다. TERON·LATO의 개발용 계정과 같은 발급자를 사용한다. 테스트 전용 @example.test 주소와 12자 이상, UTF-8 72바이트 이하의 별도 비밀번호를 사용한다. 운영 비밀번호를 입력하지 않는다.
- 서버는 기존 개발용 Foundation을 사용한다. 주소는 앱 내부에서 127.0.0.1 포트 58421로 고정하고 외부 프록시와 리디렉션을 따르지 않는다. 토큰은 네이티브 메모리에만 15분간 유지한다. 앱 프로세스를 종료하면 클라이언트 세션이 사라진다. 트레이로 숨기면 프로세스는 유지된다.
- SOMA ID는 계정 확인용이다. 로그인해도 기기 기록의 소유자나 기존 Supabase 바인딩은 변하지 않는다. 로그아웃해도 기기 기록은 남는다. 같은 설치 안에서 여러 사람의 로컬 기록을 분리하는 보안 경계로 사용할 수 없다. 기기 기록 이전이나 Public 클라우드 동기화는 실행하지 않는다.
- 운영용 공통 로그인에는 HTTPS 발급자, 지속 세션과 철회, 앱별 권한, 계정별 저장 공간, 이전 동의와 복원 검증이 추가로 필요하다. 이 빌드는 내부 확인용이다.

## 빌드

Node.js와 npm, Rust, 플랫폼 도구를 준비한 뒤 개인용은 저장소 루트에서 빌드한다. Public은 별도 생성 디렉터리에서 빌드한다. 생성된 디렉터리는 배포하지 않는다. 바이너리만 전달한다. Public을 다시 만들 때도 새 출력 디렉터리를 권한다.

```powershell
npm ci
$public = node scripts/stage-public.mjs
Push-Location $public
npm ci
Pop-Location
```

아래 명령은 선택한 에디션의 루트에서 실행한다. 개발용 로그인이 필요할 때에만 빌드 전에 환경변수를 지정한다. 비활성 빌드는 환경변수를 해제하고 다시 빌드한다.

```powershell
$env:COTEK_SOMA_LOCAL = "1"
npm run build:windows -- --no-bundle
node scripts/verify-edition.mjs windows personal
npm run setup:android -- --ci
npm run build:android
node scripts/verify-edition.mjs android personal
```

Public에서 검사할 때는 마지막 인자를 public으로 바꾼다. Android 기본 출력은 ARM64 디버그 APK다. 개발용 서버를 기기에 연결할 때는 대상 기기를 확인하고 USB 디버깅 상태에서 다음 명령을 쓴다.

```sh
adb -s DEVICE_SERIAL reverse tcp:58421 tcp:58421
```

iOS는 macOS, Xcode, XcodeGen과 iOS용 Rust 타깃이 필요하다. 저장소 루트에서 다음과 같이 Public을 만들 수 있다. 개인용은 저장소 루트에서 첫 두 줄을 생략하고 실행한다. 시뮬레이터 검증 스크립트는 저장소의 기존 iOS 27 도구 체인을 따른다. 실기기 설치에는 선택한 번들 ID의 유효한 서명이 필요하다.

```sh
public_dir=$(node scripts/stage-public.mjs)
cd "$public_dir"
npm ci
export COTEK_SOMA_LOCAL=1
npm run setup:ios -- --ci
bash scripts/ios-simulator-smoke.sh
node scripts/verify-edition.mjs ios public
```

로그인 검증은 시뮬레이터의 루프백에서 개발 서버가 실제로 접근 가능할 때 수행한다. iPhone의 루프백은 iPhone 자체를 가리킨다. 외부 네트워크에 개발용 인증 서버를 공개하지 않는다.

## DB 편집기 허용 프로젝트

관리 PAT는 소유자의 모든 프로젝트에 닿는다. 그래서 개인용 DB 편집기는 빌드할 때 지정한 프로젝트만 연다. 지정하지 않으면 모든 프로젝트를 거부한다.

```powershell
$env:COTEK_DB_EDITOR_PROJECTS = "테스트-프로젝트-ref"
npm run build:windows -- --no-bundle
```

- 여러 개는 쉼표로 구분한다. 와일드카드와 잘못된 값은 무시한다.
- 목록 밖의 프로젝트는 네이티브 코드가 요청을 보내기 전에 거절하고 목록에도 표시하지 않는다. 화면, 저장된 PAT, 실행 시 환경변수로 목록을 넓힐 수 없다.
- 실제 사용자 데이터가 있는 상용 프로젝트는 넣지 않는다. 상용 DB 작업은 별도 관리 신원과 승인 경로를 사용한다.
- 이 제한은 앱의 편집기에만 적용된다. PAT 자체의 권한은 줄지 않으므로 PAT를 다른 도구에 공유하지 않는다.

## 회귀 검증

- 개인용 소스에서 npm run typecheck와 npm test를 실행한다. Rust는 cargo test --locked --manifest-path src-tauri/Cargo.toml --lib로 확인한다.
- 두 에디션의 배포용 프런트엔드가 만들어지면 scripts/verify-edition.mjs로 호출 코드와 권한, 플랫폼 ID를 확인한다.
- Windows는 scripts/windows-smoke.ps1에 -Binary와 -Edition personal 또는 public을 전달한다. 새 테스트 폴더에서 생성, 재시작, 복구, 손상된 체크포인트 방어와 편집을 검사한다. 추가로 -CheckSoma를 지정하면 환경변수 SOMA_TEST_ACCOUNTS에서 로컬 합성 계정 파일 경로를 읽는다. 실제 계정 파일을 사용하거나 저장소에 넣지 않는다.
- Android는 새 에뮬레이터에 한해 scripts/android-smoke.sh를 실행한다. ANDROID_SERIAL, COTEK_EDITION, 필요시 COTEK_TEST_APK 및 COTEK_TEST_ABI를 지정한다. SOMA_TEST_ACCOUNTS가 있으면 계정 검사를 추가한다. 실제 기기에 설치하는 스크립트로 사용하지 않는다.
- Foundation 개발 저장소에서 python -B check_cotek.py로 세 앱의 동일 ID, 다른 앱 토큰 거부, 로그아웃 범위를 검사한다. 기존 데이터베이스가 준비돼 있어야 한다. 검사를 위해 마이그레이션을 수행하지 않는다.
