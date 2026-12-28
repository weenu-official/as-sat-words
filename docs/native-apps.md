# A's Saturday 아이폰·안드로이드 앱

2026-12-21 시작. 웹앱(`public/app/`)을 그대로 앱에 넣는 방식(Capacitor)이라, 기능과 진행도는 웹과 같은 계정·같은 DB를 씁니다.

## 구조
| 항목 | 내용 |
|---|---|
| 앱 ID | `com.weenu.saturday` (iOS·Android 같음) |
| 앱 이름 | A's Saturday |
| 웹 파일 | `node scripts/build-native.mjs` → `native-www/` → `npx cap sync` |
| 네이티브 프로젝트 | `android/`, `ios/` (Capacitor 9) |
| 아이콘·시작 화면 | `assets/` 원본(마스코트 원화) → `npx capacitor-assets generate` |
| 앱 전용 코드 | `public/app/native.js` (웹에서는 아무 일도 하지 않음) |
| 클라우드 빌드 | `.github/workflows/native-apps.yml` (Android APK, iOS 시뮬레이터 빌드) |

## 앱에서 달라지는 점 (스토어 규칙)
- **결제:** Apple·Google 앱 내 결제만 씁니다(RevenueCat 경유). Paddle 결제창, 웹 가격, "웹사이트에서 사세요" 문구, 무료 코드 입력칸은 앱에서 숨깁니다.
- **무료 코드:** 웹(sat.weenu.com)에서 받은 이용 권한은 같은 이메일로 로그인하면 앱에서도 열립니다.
- **구매 복원:** 설정·부모 화면에 "Restore purchases" 버튼이 있습니다(Apple 필수).
- **환불:** 앱에서 산 것은 Apple / Google이 환불합니다. 환불되면 RevenueCat이 알려 주고 이용 기간을 되돌립니다.
- **알림:** 매일 정해진 시간에 기기 알림을 보냅니다(서버 없이 기기에서).
- **계정 삭제:** Settings 탭 > Account > Delete my account (Apple·Google 필수). 웹에도 같이 생깁니다.
- **신고·숨기기:** 팀·리그에서 다른 학생 닉네임 옆 ⋯ 버튼(Apple 1.2, Google UGC 정책 필수). 신고는 `ugc_reports` 표에 쌓이고, 사장님이 대시보드에서 확인합니다.
- **화면:** 휴대폰은 세로 고정, 아이패드·갤럭시탭은 회전 가능. 900px 이상이면 오늘 화면이 2단, 가로 태블릿은 왼쪽 탭 막대.

## 상품 (세 스토어에서 같은 ID로 만듭니다)
| 종류 | 상품 ID | 형태 | 웹 가격(참고) |
|---|---|---|---|
| 650단어 1년 | `asat_program_1y` | Apple: 비갱신형 구독(Non-Renewing Subscription) / Google: 일회성 인앱 상품 | 39,000원 |
| Advanced 450 추가 +1년 | `asat_advanced_1y` | 같음 | 39,000원 |
| 1,100단어 2년 | `asat_bundle_2y` | 같음 | 79,000원 |

스토어 가격은 정해진 가격 단계 중에서 고릅니다. 수수료(소규모 사업자 15%)를 감안해 앱 가격을 정할지 사장님이 정하세요.

## 사장님이 할 일 (순서대로)
1. **D-U-N-S 번호**: Apple·Google 모두 회사 명의 가입에 필요합니다. 없으면 Apple의 D-U-N-S 조회 페이지에서 무료 신청(한국은 보통 1~2주).
2. **Apple Developer Program** 가입(주식회사 위누 명의, 연 $99).
3. **Google Play Console** 가입(조직 계정, 1회 $25). 신규 개인 계정과 달리 조직 계정은 "테스터 12명 14일" 조건이 없습니다.
4. **RevenueCat** 가입(무료, 월 매출 $2,500까지 수수료 없음) → 프로젝트에 iOS 앱·Android 앱 추가 → 공개 SDK 키(appl_…, goog_…)를 저에게 알려 주시면 `public/config.js`의 `iap`에 넣습니다(공개 키라 저장소에 넣어도 됩니다).
5. App Store Connect·Play Console에서 위 표의 상품 3개 등록, RevenueCat에 연결.
6. RevenueCat > Integrations > Webhooks: URL `https://hlwqsddmuoxmhvhoqrwo.supabase.co/functions/v1/revenuecat-webhook`, Authorization 값은 사장님이 정한 긴 비밀 문자열. 같은 값을 사장님 터미널에서 `RC_WEBHOOK_AUTH` 비밀로 저장(Read-Host, 채팅에 붙여 넣지 않기).
7. 서명용 키: Android 업로드 키와 Apple 인증서는 클라우드 빌드(GitHub Actions) 비밀값으로 넣습니다. 그때 단계별로 안내합니다.

## 배포할 서버 변경 (사장님 승인 후)
- 마이그레이션 `20261223000000_app_store.sql` (신고 표, 계정 삭제 기록. 추가만 함)
- 함수 `delete-account`(JWT 확인), `revenuecat-webhook`(`--no-verify-jwt`)
- 비밀: `RC_WEBHOOK_AUTH`, `RC_PRODUCT_PROGRAM=asat_program_1y`, `RC_PRODUCT_ADVANCED=asat_advanced_1y`, `RC_PRODUCT_BUNDLE=asat_bundle_2y`, `RC_ALLOW_SANDBOX=true`(Apple 심사관은 샌드박스로 결제해 봅니다)

## 심사 전에 확인할 것
- 개인정보처리방침·약관에 앱 결제(Apple/Google), RevenueCat(결제 처리 위탁), 신고 기능, 계정 삭제를 넣어야 합니다.
- 연령 등급: 학생 14세 이상. 다른 학생 닉네임이 보이므로 "사용자 생성 콘텐츠"에 해당한다고 답합니다.
- Apple 심사용 데모 계정: 이메일 코드 로그인이라 심사관이 코드를 받을 수 없습니다. 심사용 계정을 하나 만들고, 그 계정은 고정 코드로 로그인되게 Supabase에서 설정해야 합니다(별도 작업).
- 스크린샷: 6.9" iPhone, 13" iPad, Android 휴대폰·7"·10" 태블릿.
