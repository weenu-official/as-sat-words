// The parent PIN goes away on 2027-01-07 (owner 2026-12-31): terms and privacy posted 2026-12-31 with 7 days' notice,
// and the app switches on CFG.pinFreeFrom. No "Forgot PIN" either: from that date the parent area simply opens.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = f => readFileSync(new URL("../" + f, import.meta.url), "utf8");
const app = read("public/app/index.html"), guard = read("public/app/guardian.js");

test("P1 the switch date is in config and matches the legal pages; no forgot-PIN flow exists", () => {
  assert.match(read("public/config.js"), /pinFreeFrom: "2027-01-07T00:00:00\+09:00"/);
  assert.match(app, /const NOPIN=\(\)=>!CFG\.pinFreeFrom\|\|Date\.now\(\)>=Date\.parse\(CFG\.pinFreeFrom\);/);
  assert.doesNotMatch(app + guard, /forgot\s*pin|reset (your )?pin/i);
  const t = read("public/legal/terms.html"), p = read("public/legal/privacy.html");
  for (const x of [t, p]) {
    assert.match(x, /Effective January 7, 2027 \(posted December 31, 2026/); assert.match(x, /시행일: 2027년 1월 7일 \(게시일: 2026년 12월 31일/); assert.match(x, /2027年1月7日/);
    assert.match(x, /the 4-digit parent PIN is removed/); assert.match(x, /4자리 부모 PIN을 없앱니다/); assert.match(x, /取消4位数家长 PIN/);
  }
  assert.doesNotMatch(t, /sit behind a 4-digit parent PIN|부모 PIN으로 가려집니다|受4位数家长 PIN 保护/);
  assert.doesNotMatch(p, /and the 4-digit parent PIN, if a parent enters them|부모 PIN\(4자리 숫자\)|和4位数字家长 PIN/);
});

test("P2 from the switch date every PIN path is off: gate, PIN copy, Change PIN, and reading profiles.parent_pin", () => {
  assert.match(app, /pin:NOPIN\(\)\?"":\(PROFILE\.parent_pin\|\|""\)/);
  assert.match(app, /if\(NOPIN\(\)\)delete data\.parent_pin;/);
  assert.match(app, /\.\.\.\(NOPIN\(\)\?\{\}:\{parent_pin:old\.pin\|\|""\}\)/);
  assert.match(app, /NOPIN\(\)\?\{\}:\{pin:state\.settings\.pin\}/);
  assert.match(app, /\$\{NOPIN\(\)\?"":`    <div class="actions" style="flex-wrap:wrap"><button class="btn ghost" id="pinReset">Change PIN/);
  assert.match(app, /\(!NOPIN\(\)&&\(paid\(\)\|\|PINASK\)\)\?renderParentGate\(\):renderParentShop\(\)/);
  assert.match(app, /if\(NOPIN\(\)&&paid\(\)\)PARENT=true;/);
  assert.match(app, /id="famOpen"><span>Family settings<\/span>/);
});

test("P3 Exit goes back to Settings; the parent-or-guardian box before paying stays", () => {
  assert.match(app, /getElementById\("exitP"\)\.onclick=\(\)=>\{PARENT=false;goTab\("progress"\)\}/);
  assert.match(app, /id="guardianOk"/);
});
