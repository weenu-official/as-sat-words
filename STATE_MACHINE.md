# STATE_MACHINE.md — 단어 학습 상태

구현: `public/app/core.js` 의 `transition()` 한 곳. 다른 코드는 단어 상태를 바꾸지 않는다 (절대 규칙 4·5).
승인: 2026-11-28 (오너). 테스트: `tests/progress.test.js` B1~B9, `tests/migration.test.js`.

## 원칙
- 진행도는 **추가만 가능한 이벤트 로그**(`public.learning_events`)다. 현재 상태는 로그를 처음부터 다시 적용해서 계산한다. 같은 로그는 언제나 같은 상태를 만든다.
- 상태를 바꾸는 것은 **응답(answer)** 과 **마이그레이션(migrated)** 뿐이다. 카드 보기, Learn it, Next, Enter, 세션 종료, 화면 이동, 시간 경과, 진행 위치는 상태를 바꾸지 않는다.
- 모든 이벤트는 `from_state`, `to_state`, `reason`을 함께 저장한다.
- 날짜는 학생 프로필의 IANA 시간대 기준(`local_day`)으로 기록한다.

## 상태
| 상태 | 뜻 | "배운 단어"로 셈 |
|---|---|---|
| `new` | 아직 한 번도 답하지 않음 (봤거나 "알고 있음"을 눌렀어도 여기) | 아니요 |
| `learning` | 답한 적이 있지만 아직 굳지 않음 | 아니요 (시작한 단어) |
| `review` | 서로 다른 날 2번 맞힘, 또는 "알고 있음" 후 확인 문제 정답 | **예** |
| `mastered` | 서로 다른 날 4번 맞혔고, 첫 정답일과 마지막 정답일이 7일 이상 떨어짐 | **예** |

보조 표시
- `claimed`: "I know this"를 눌렀지만 아직 확인 전.
- `needsCheck`: 옛 기록에서 옮겨 왔는데 응답으로 확인되지 않은 단어. 다음 학습에서 확인 문제로 나온다.
- `correctDays`: 마지막 오답 이후 정답을 맞힌 **서로 다른 날짜** 목록. 같은 날 여러 번 맞혀도 하루로 센다.

## 전이표
| 이벤트 | 조건 | 전이 | reason |
|---|---|---|---|
| `seen` (Learn it, 카드 보기) | — | 변화 없음 | `seen_no_answer` |
| `claim_known` (I know this) | `new` | 변화 없음, `claimed` 표시, 오늘 확인 문제 예약 | `claimed_known_unverified` |
| `answer` 정답 | `new` + `claimed` | → `review` | `claim_verified` |
| `answer` 정답 | `new` + 유닛 테스트에서 처음 본 단어 | → `review` (Test out) | `known_in_unit_test` |
| `answer` 정답 | `new` | → `learning` | `first_correct` |
| `answer` 정답 | `learning`, 정답일 ≥ 2 | → `review` | `correct_on_2_days` |
| `answer` 정답 | `review`, 정답일 ≥ 4 그리고 간격 ≥ 7일 | → `mastered` | `correct_on_4_days_over_7` |
| `answer` 정답 | `needsCheck` 단어, 상태 유지 | 변화 없음, 표시 해제 | `check_passed` |
| `answer` 오답 | `new` | → `learning` | `first_answer_wrong` |
| `answer` 오답 | `learning`·`review`·`mastered` | → `learning`, 정답일 초기화, 내일 복습 | `wrong_answer_demotes` |
| `migrated` | 옛 기록 변환 (아래) | 지정 상태 | `migrated_progress[_needs_check]` |
| `round_start` | 두 번 확인 후 | 모든 단어 `new`, 이전 이벤트는 보관 | `new_round` |

## 복습 일정 (상태와 별개, 상태를 바꾸지 않음)
- `learning`: 다음 날
- `review`: 정답일 2개 → 2일 뒤, 3개 → 4일 뒤, 4개 이상 → 7일 뒤
- `mastered`: 30일 뒤
- `seen`·`claimed`·`needsCheck`: 오늘 (확인 문제)
- 오답: 다음 날

## 유닛 (절대 규칙 6)
- 유닛 구성은 `public/app/units.js`에 고정되어 있다. 콘텐츠 순서가 바뀌어도 바뀌지 않는다.
- **유닛 테스트 가능(ready):** 소속 10단어 모두 한 번 이상 답함.
- **유닛 완료(complete):** 소속 10단어 모두 `review` 이상.
- **별:** 유닛 테스트 점수(8/9/10점 → 별 1/2/3). 업적일 뿐 단어 상태를 바꾸지 않는다.

## 옛 기록 변환 (`legacyToEvents`)
id는 `migr1:<user>:<key>`로 결정적이라, 서버 스크립트와 앱이 둘 다 실행해도 한 번만 저장된다.

| 옛 기록 | 새 상태 | needsCheck |
|---|---|---|
| 응답 0회 (Learn it만) | `new` (봤음) | 예 |
| 응답 0회 + "I know this" | `new` (`claimed`) | 예 |
| "I know this" 후 응답, 단계 0 (오답) | `learning` | 아니요 |
| "I know this" 후 응답, 단계 1 이상 | `review` | 예 |
| 응답 있음, 단계 5 이상 | `mastered` | 아니요 |
| 응답 있음, 단계 3~4 | `review` | 아니요 |
| 응답 있음, 단계 0~2 | `learning` | 아니요 |
| 로그인 없이 기기에 저장된 체험 기록 | 위와 같음 | **모두 예** |

날짜별 학습량, 유닛 별, Perfect run 횟수도 그대로 옮긴다(`legacy_day`, `legacy_stars`, `legacy_stats`).
