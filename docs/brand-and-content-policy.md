# 브랜드·콘텐츠 정책 (A's Saturday)

결정일: 2026-12-23 (소유자). 이 문서는 앱, 웹, 이메일, 스토어 문구를 쓸 때의 기준이다. 바꿀 때는 소유자 승인을 받는다.

## (a) 결정 요약

1. **문제풀이는 하지 않는다.** 이 앱은 어휘 학습 앱이다. SAT 기출, 공식 문제은행(question bank), 모의고사(practice test), Bluebook 문제를 옮기거나 흉내 낸 문제풀이 기능은 범위에서 제외한다. 별도 "문제풀이 앱"이나 Reading·Grammar·Math 시리즈 계획도 이 결정으로 보류한다(다시 열려면 저작권 검토부터).
   - 유지하는 것: 직접 쓴 단어별 지문 문제("Passage practice", 1,350개, `public/app/satq.js`), 문맥 퀴즈, 예문 10개. 모두 자체 창작이며 실제 시험 문항이 아니다.
   - 내부 식별자(문제 유형 `sat`, 파일명 `satq.js`, 저장소 키 `as-sat-*`)는 저장된 학습 기록과 호환되도록 그대로 둔다. 사용자에게 보이는 이름만 바꾼다.
2. **서비스 이름을 "A's Saturday"로 바꾼다.** College Board 상표 가이드라인은 제품명·도메인·메타데이터·소셜 계정에 SAT를 넣는 것을 허용하지 않는다. 기존 "A's" 로고와 마스코트 A는 그대로 쓴다.

## (b) 브랜드와 콘텐츠 원칙

| 항목 | 내용 |
|---|---|
| 이름 | **A's Saturday** (한국어 화면에서도 영문 표기. 한글 음역 금지, 특히 "에이즈"는 다른 뜻으로 읽히므로 절대 쓰지 않음) |
| 부제 | Vocabulary Booster |
| 슬로건 | EN: Learn with friends. Cheer from parents. Free Saturday. / KO: 친구와 함께 배우고, 부모님이 응원하고, 토요일은 자유. |
| 스토리 | EN: Study on weekdays, enjoy a free Saturday. / KO: 주중에 단어를 끝내고, 토요일은 마음껏. |
| 부모 기능 | "Cheer" (응원). 감시나 모니터링 표현을 쓰지 않는다. |
| 단계 이름 | Essential 350 · Challenge 300 · Advanced 450. "Basic"은 쓰지 않는다. |
| 학생 크레딧 | 함께 만든 두 학생의 이름(Aina, Evon)은 쓸 수 있다(소유자 2026-12-23). 성(姓), 학교, 나이, 사진은 쓰지 않는다. |
| 콘텐츠 | 정의, 예문, 지문 문제는 모두 자체 창작(CLAUDE.md 규칙 10). 공식 시험 자료를 출처나 근거로 내세우지 않는다. |

## (c) 상표 사용 규칙

1. SAT는 **설명 문장 한 곳**에만 쓴다. 문장은 고정한다.
   - EN: `Vocabulary practice for students preparing for the SAT® exam.`
   - KO: `SAT® 시험을 준비하는 학생을 위한 단어 학습입니다.`
   - ZH: `为准备SAT®考试的学生提供的词汇练习。`
2. SAT가 나오는 모든 페이지에는 비제휴 고지를 둔다.
   - EN: `SAT® is a trademark registered by the College Board, which is not affiliated with, and does not endorse, this product.`
   - KO(약관): `SAT®는 College Board의 등록 상표이며, College Board는 이 서비스와 제휴하지 않았고 이 서비스를 보증하지 않습니다.`
3. 다음에는 SAT를 쓰지 않는다: 제품명, 부제, 앱 이름, 번들 ID, 도메인(신규), `<title>`, meta description, og/twitter 태그, 아이콘과 이미지(마스코트의 책 표지 포함), 이메일 발신자 이름과 제목, 알림 제목, 스토어 앱 이름과 부제, 소셜 계정 이름. "A's SAT", "Official", "Digital SAT style" 같은 표현도 쓰지 않는다.
4. 현재 SAT가 남아 있는 위치(2026-12-23)
   - `public/index.html` FAQ "Who is it for?" 답변: 설명 문장(EN/KO/ZH)과 하단 고지.
   - `public/legal/terms.html` 제11조(지식재산권과 라이선스)와 영문 8항(Content and licenses): 비제휴 고지.
   - 사용자에게 보이지 않는 내부 이름: 저장소 키 `as-sat-*`, 문제 유형 `sat`, `satq.js`, 저장소 이름 `as-sat-words`, 도메인 `sat.weenu.com`.
   - `tests/brand.test.mjs`가 이 범위를 지키는지 검사한다.

## (d) 남은 확인 사항 (소유자)

| 항목 | 내용 |
|---|---|
| KIPRIS 검색 | "A's Saturday", "Saturday" 관련 한국 상표 등록 여부(제9류 앱, 제41류 교육). 미국은 USPTO에서도 확인. |
| 상표 출원 | 검색 결과가 깨끗하면 "A's Saturday" 출원 검토. |
| 도메인 | `sat.weenu.com`은 SAT로 읽힐 수 있다. 새 도메인(예: saturday.weenu.com) 결정 후 이전. 하드코딩 위치는 아래 목록. |
| 변호사 검토 | 설명 문장과 고지 문구, 앱 스토어 설명, 기존 "Digital SAT" 표현을 쓴 과거 홍보물. |
| 약관 공지 | 서비스명 변경을 약관·개인정보처리방침에 반영했다. 회원에게 변경 공지(파일럿 안내 메일에 포함). |
| Paddle | 대시보드의 상품 이름 3개와 결제 화면 표시 이름 변경, 도메인 변경 시 승인 도메인 추가. |
| Supabase | 인증 이메일 템플릿 2개(`supabase/templates/`)를 대시보드에 다시 붙여 넣기, SMTP 발신자 이름을 "A's Saturday"로. |
| 스토어 | 번들 ID `com.weenu.saturday`로 Apple·Google·RevenueCat 등록. `docs/store/` 문구와 스크린샷은 새 이름으로 다시 만들어야 함. |

### 도메인 하드코딩 위치 (변경 시 함께 수정)
- `supabase/functions/notify/index.ts` 의 `SITE`
- `public/app/native.js` (앱 안 링크를 웹으로 보내는 기준 주소)
- `functions/cal/[token].js` 의 `origin` 기본값과 UID
- `functions/reminder.ics.js` 의 UID
- `public/index.html` 의 og:url, og:image, twitter:image
- `public/support.html`, `public/credits.html` 의 안내 문구
- 대시보드: Supabase Auth Site URL·Redirect URLs, Paddle 승인 도메인, Cloudflare Pages 사용자 도메인

## Logo and app icon (decided 2026-12-28, replaces the earlier "C Notebook" serif icon)
- **Logo: 08 Index tab.** A yellow index tab (#F2C230) with "A's" in Jost ExtraBold, attached to a paper strip (#FFFDF8) with a yellow top edge and "Saturday" in Jost Medium. Ink #24211F.
- Variants: two-tier (default), one-line (headers, email), dark background, and **tab only** ("A's" on the yellow tab) for 32 px and below.
- App icon: the two-tier logo on notebook paper (#F5EFE1, blue ruled lines, red margin line). Favicons use the tab-only mark.
- Files: master `docs/brand/app-icon-1024.png`, small mark `docs/brand/app-icon-small-1024.png`, transparent logo `docs/brand/logo-index-tab.png`. Native sources `assets/icon-only.png`, `icon-foreground.png`, `icon-background.png`; run `node_modules/.bin/capacitor-assets generate`, then revert its manifest, XML and Contents.json side effects and delete the root `icons/` folder it creates.
- Font: Jost (SIL Open Font License; commercial and trademark use allowed). Before filing, convert the letters to outlines and file "yellow tab + A's + Saturday" as one composite (figurative + word) mark. "Saturday" alone conflicts with existing Korean filings (e.g. a published "Saturday" mark in class 09). Get a figurative similarity search (classes 09, 41, 16) first.

## Decoration (notebook styling)
- **Label-maker tape** (former logo option 04) is a decoration, not a logo: ink tape with cream uppercase letters (cream tape for locked or past items). At most one per screen, only on screen titles, unit, week and stamp positions. Never on study cards.
- **Paper-cut character** (8 poses) and **paper stickers** (10, replacing emoji) appear only at the start and end of the day, on Saturday and for cheers. Never on study screens. At most about three decorations per screen.
- **Minimal only (decided 2026-12-28).** One style for everyone (no Full/Minimal switch): no handwriting fonts in the UI, the character has dash eyes and no smile, blush or waving, and there is no pink (the heart sticker is kraft and is used only for cheers from parents). Stickers lean on check, flame, bolt, star and trophy. The character appears only on the Done and Saturday screens and on empty states; there is none on Today, Words or Team.
- Character and sticker source: `docs/brand/papercut-kit.js`. Reference: `docs/mockups/brand-kit-v2.html` (v1 is superseded).
