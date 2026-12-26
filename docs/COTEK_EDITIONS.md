# COTEK 배포판과 SOMA 로그인

같은 코드에서 개인용과 Public을 만든다. 메모·일정·할 일·프로젝트는 COTEK이 소유한다. 수면 원본과 지표는 LATO가 소유한다. 앱별 데이터 공유는 로그인과 별도로 결정한다.

| 항목 | 개인용 | Public |
|---|---|---|
| 앱 ID | com.yeonsik.note 유지 | com.yeonsik.cotek |
| Windows 실행 파일 | Yeonsik_Note.exe | COTEK_Public.exe |
| 기본 기능 | 로컬 메모, 할 일, 일정, 프로젝트, 워크스트림 | 동일 |
| 프로젝트 상세 | 데스크톱 별도 창과 모바일 화면 | 모든 플랫폼에서 앱 내부 화면 |
| 개인 연결 | 기존 Supabase 동기화, GitHub, Markdown 저장소, DB 편집기 유지 | 전용 코드와 호출 권한 제외, Supabase SDK 제외 |
| 타 앱 정보 | 기존에 연결한 읽기 경로 유지 | 건강·재무 연결 화면 숨김 |
| SOMA 계정 | 연결 빌드에서 초대 코드(베타) 또는 이메일 인증(정식 출시)으로 가입, 계정별 동기화, 이 기기 또는 전체 로그아웃 | 동일 |

로그인과 가입의 적용 규격은 [SOMA Auth UI v1.1](soma/README.md)이다. 두 에디션은 같은 화면과 계정 규칙을 사용하며 설치별 기기 기록과 세션을 분리한다.

## 두 에디션으로 같은 기록 사용하기

SOMA 연결 빌드의 첫 화면은 세션 확인 후 **SOMA 로그인**이다. 활성 세션이 있으면 그 계정의 작업 공간을 연다. 닫기와 **아이디 없이 사용**은 모두 기기 기록을 연다. 로그인·이메일 가입·초대 가입 도중에도 사용할 수 있으며, 서버 계정과 아이디가 필요 없다. 앱을 완전히 종료하면 다음 실행 때 다시 로그인 화면이 열린다.

**아이디 없이 사용**으로 작성한 기기 기록은 이 설치에만 저장한다. 나중에 SOMA에 로그인해도 계정으로 옮기지 않는다. 연결된 Personal에서도 기존 Supabase 자동 연결 및 업로드를 멈추고 저장된 설정과 기존 대기열을 유지한다. 같은 프로필을 구버전 동기화 빌드에서 다시 열면 이전에 대기 중이던 항목의 최신 내용이 전송될 수 있다. 로컬 유지가 필요하면 해당 프로필을 구버전 동기화 빌드에서 열지 않는다.

1. 로그인 화면에서 **계정 만들기**를 연다. 기기 기록에서는 상단 **SOMA 로그인** 또는 설정의 **SOMA 계정**으로 다시 들어간다. 새 비밀번호는 12자 이상, UTF-8 기준 72바이트 이하다. 가입 방법은 서버 설정이 정한다. 베타에서는 관리자가 발급한 일회용 초대 코드만 받는다. 정식 출시 후에는 이메일 인증만 받는다. 앱은 서버가 허용한 양식을 표시하고, 확인할 수 없으면 초대 양식을 표시한다. 두 방법을 모두 허용할 때만 고르는 버튼이 나온다.
   - **이메일로 가입**에서 인증 코드를 요청하고 10분 안에 같은 앱에서 숫자 6자리와 새 비밀번호를 입력한다. 코드가 맞으면 가입된다.
   - **초대 코드로 가입**에서는 영문 소문자로 시작하는 4~32자 아이디, 일회용 초대 코드 64자리와 비밀번호를 입력한다. 아이디는 영문 소문자, 숫자, 밑줄과 붙임표를 허용한다. 이메일을 비워도 가입할 수 있다.
   - 초대 계정은 아이디로 로그인한다. **계정 관리**에서 가입 때 적은 이메일을 확인하거나 새로 입력한 뒤 메일로 받은 코드를 확인한다. 인증 후 같은 계정에 아이디와 이메일 모두 사용 가능하다. 이미 가입한 주소의 기록은 합치지 않는다. 발송 서비스에 장애가 있어도 초대 가입과 아이디 로그인은 사용할 수 있다.
2. **SOMA**가 표시된 공간 안에서 메모, 일정, 할 일을 만들고 **저장**을 누른다. 일정의 날짜와 시간은 한국 시간 기준이다. 할 일에는 마감일과 완료 상태를 저장한다.
3. 저장하면 먼저 해당 계정의 기기 파일에 기록한다. 서버 연결이 끊기면 저장 대기 건수가 표시된다. 계정 공간을 보고 있는 동안 25초마다 변경을 확인한다. 연결 복구와 화면 복귀 때도 다시 확인한다. 즉시 확인하려면 **동기화**를 누른다.
4. 양쪽에서 같은 버전을 고치면 두 내용을 먼저 확인한다. **내 사본도 보관**은 이 기기의 편집본을 새 기록으로 저장하고 서버 기록을 유지한다. **내 편집 버리기**는 해당 항목의 미반영 편집을 버린다.
5. **기기 기록**으로 돌아가면 이전 메모와 로컬 기능을 사용할 수 있다. 기존 계정과 게스트 자료를 SOMA에 자동으로 연결하거나 전송하지 않는다. 프로젝트, 반복 규칙, 첨부 파일, GitHub, 다른 제품의 기록은 이번 동기화 대상에서 제외한다.

계정 관리는 우측 조절 아이콘에서 연다. 이 기기에서 로그아웃하면 다른 설치의 로그인은 유지된다. 모든 기기 로그아웃은 같은 사용자의 서버 세션을 일괄 철회한다. 네트워크가 끊겨 철회에 실패하면 앱이 알려준다. 앱 종료 또는 12시간 만료 후 다시 로그인한다. 트레이에 숨기면 프로세스가 유지된다. 로그인에 인터넷이 필요하다.

작업 대기열과 사본은 앱 설치·서버·계정별로 나뉜다. 로그아웃은 파일을 지우지 않는다. 같은 계정으로 로그인하면 다시 보인다. 운영체제 프로필을 공유하는 사람에게서 파일 자체를 보호하는 암호화 기능은 없다. 비밀번호 자동 복구 기능도 아직 없다.

## 동작과 데이터 경계

- 기본 저장소와 설정은 앱 ID별로 나뉜다. 같은 기기에 서로 다른 ID로 설치할 수 있다. 설치된 개인용을 업데이트하려면 기존 서명과 앱 ID가 일치해야 한다. 서명이 다르면 원본을 삭제하지 않는다.
- 상용 서버에 연결할 빌드에는 `COTEK_SOMA_PROJECT_REF`만 지정한다. 네이티브 코드가 HTTPS 목적지를 고정하고 세션을 프로세스 메모리에 보관한다. 화면은 현재 로그인에서만 유효한 핸들로 저장소와 업무 명령을 호출한다. 서버 키와 DB 연결 문자열을 앱에 넣지 않는다.

### 로컬 Foundation 개발 모드

- 설정의 개발용 계정은 TERON·LATO의 로컬 개발 환경과 같은 발급자를 사용한다. 테스트용 @example.test 주소와 12자 이상, UTF-8 72바이트 이하의 별도 비밀번호를 사용한다. 운영 비밀번호를 입력하지 않는다.
- 서버는 기존 개발용 Foundation을 사용한다. 주소는 앱 내부에서 127.0.0.1 포트 58421로 고정하고 외부 프록시와 리디렉션을 따르지 않는다. 토큰은 네이티브 메모리에만 15분간 유지한다. 앱 프로세스를 종료하면 클라이언트 세션이 사라진다. 트레이로 숨기면 프로세스는 유지된다.
- 개발용 계정은 신원 확인용이다. 상용 계정으로 사용할 수 없고 SOMA 업무 기록도 전송하지 않는다.

## 빌드

Node.js와 npm, Rust, 플랫폼 도구를 준비한 뒤 개인용은 저장소 루트에서 빌드한다. Public은 별도 생성 디렉터리에서 빌드한다. 생성된 디렉터리는 배포하지 않는다. 바이너리만 전달한다. Public을 다시 만들 때도 새 출력 디렉터리를 권한다.

```powershell
npm ci
$public = node scripts/stage-public.mjs
Push-Location $public
npm ci
Pop-Location
```

### SOMA 연결 빌드

선택한 에디션의 루트에서 실행한다. 빌드 전에 운영자가 확인한 20자리 프로젝트 참조값을 지정한다. 공개 저장소, WebView 환경변수, 예시 파일에 실제 값을 기록하지 않는다. 배포판이나 작업 폴더가 바뀔 때 이전의 `CARGO_TARGET_DIR`을 재사용하면 Android 생성 코드 및 권한 파일이 섞일 수 있다. 새 Public 디렉터리를 사용하고 기본 대상 경로를 유지한다.

```powershell
$env:COTEK_SOMA_LOCAL = $null
$env:CARGO_TARGET_DIR = $null
$env:COTEK_SOMA_PROJECT_REF = Read-Host "SOMA project ref"
npm run build:windows -- --no-bundle
node scripts/verify-edition.mjs windows personal src-tauri/target/release/Yeonsik_Note.exe
npm run setup:android -- --ci
npm run build:android
node scripts/verify-edition.mjs android personal src-tauri/gen/android/app/src/main/jniLibs/arm64-v8a/libyeonsik_note_lib.so
```

Public에서는 검사 인자를 `public`으로, Windows 파일명을 `COTEK_Public.exe`로 지정한다. 생성된 권한 목록에 개인 명령이 섞이면 빌드가 중단된다. 처음부터 새로운 폴더에 Public을 준비한다. iOS는 아래 명령의 개발 옵션 대신 `COTEK_SOMA_PROJECT_REF`를 내보내고 앱을 빌드한다. 연결 항목을 모두 해제하면 기기 전용으로 빌드할 수 있다.

### 개발용 빌드

개발 계정 검증에만 아래 옵션을 사용한다. 상용 대상과 동시에 활성화할 수 없다.

```powershell
$env:COTEK_SOMA_PROJECT_REF = $null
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
unset COTEK_SOMA_PROJECT_REF
export COTEK_SOMA_LOCAL=1
npm run setup:ios -- --ci
bash scripts/ios-simulator-smoke.sh
node scripts/verify-edition.mjs ios public
```

로그인 검증은 시뮬레이터의 루프백에서 개발 서버가 실제로 접근 가능할 때 수행한다. iPhone의 루프백은 iPhone 자체를 가리킨다. 외부 네트워크에 개발용 인증 서버를 공개하지 않는다.

### iOS의 계정 기능 검증

`COTEK SOMA iOS` 워크플로는 두 에디션을 각각 새 iPhone 시뮬레이터에 설치한다. macOS에서 직접 실행할 때는 해당 에디션 폴더에서 `npm ci`와 `npm run setup:ios -- --ci` 후 아래 명령을 사용한다. 개인용은 `EDITION=personal`로 바꾼다.

```bash
unset COTEK_SOMA_LOCAL
export EDITION=public SOMA_SIMULATOR_ONLY=1 COTEK_SOMA_PROJECT_REF=somaofflinebuildtest
bash scripts/ios-smoke-fixtures/soma-smoke.sh
```

테스트 전용 프로젝트 이름, iOS 시뮬레이터와 디버그 빌드가 모두 일치해야 로컬 HTTPS 서버를 사용한다. 시험마다 생성한 인증서로만 연결한다. 운영 계정과 비밀키는 사용하지 않는다. XCTest에서 실제 앱 화면을 조작하고 네이티브 저장과 세션 명령을 거쳐 이메일 인증 요청, 틀린 코드 거절, 가입, 수신, 기록 작성, 완료, 로그아웃, 재로그인, 삭제를 확인한다. 이어서 초대 계정의 첫 조회, 이메일 연결 및 로그아웃을 확인한다. 서버 응답은 시험용이므로 실제 Supabase 통신 및 실기기 검증과 구분한다.

## DB 편집기 허용 프로젝트

관리 PAT는 소유자의 모든 프로젝트에 닿는다. 그래서 개인용 DB 편집기는 빌드할 때 지정한 프로젝트만 연다. 지정하지 않으면 모든 프로젝트를 거부한다.

```powershell
$env:COTEK_DB_EDITOR_PROJECTS = "테스트-프로젝트-ref"
npm run build:windows -- --no-bundle
```

- 여러 개는 쉼표로 구분한다. 와일드카드와 잘못된 값은 무시한다.
- 목록 밖의 프로젝트는 네이티브 코드가 요청을 보내기 전에 거절하고 목록에도 표시하지 않는다. 화면, 저장된 PAT, 실행 시 환경변수로 목록을 넓힐 수 없다.
- 이 빌드의 SOMA 프로젝트는 허용 목록에 잘못 포함돼도 접근을 거부한다. 상용 DB 작업에는 별도 관리 신원과 승인 경로를 사용한다.
- 이 제한은 앱의 편집기에만 적용된다. PAT 자체의 권한은 줄지 않으므로 PAT를 다른 도구에 공유하지 않는다.

## 회귀 검증

- 개인용 소스에서 npm run typecheck와 npm test를 실행한다. Rust는 cargo test --locked --manifest-path src-tauri/Cargo.toml --lib로 확인한다.
- 두 에디션의 배포용 프런트엔드가 만들어지면 scripts/verify-edition.mjs로 호출 코드와 권한, 플랫폼 ID를 확인한다.
- Windows는 scripts/windows-smoke.ps1에 -Binary와 -Edition personal 또는 public을 전달한다. 새 테스트 폴더에서 생성, 재시작, 복구, 손상된 체크포인트 방어와 편집을 검사한다. 추가로 -CheckSoma를 지정하면 환경변수 SOMA_TEST_ACCOUNTS에서 로컬 합성 계정 파일 경로를 읽는다. 실제 계정 파일을 사용하거나 저장소에 넣지 않는다.
- Android는 새 에뮬레이터에 한해 scripts/android-smoke.sh를 실행한다. ANDROID_SERIAL, COTEK_EDITION, 필요시 COTEK_TEST_APK 및 COTEK_TEST_ABI를 지정한다. SOMA_TEST_ACCOUNTS가 있으면 계정 검사를 추가한다. 실제 기기에 설치하는 스크립트로 사용하지 않는다.
- Foundation 개발 저장소에서 python -B check_cotek.py로 세 앱의 동일 ID, 다른 앱 토큰 거부, 로그아웃 범위를 검사한다. 기존 데이터베이스가 준비돼 있어야 한다. 검사를 위해 마이그레이션을 수행하지 않는다.
