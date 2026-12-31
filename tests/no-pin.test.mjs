// The parent PIN was removed (owner 2026-12-31). No "Forgot PIN" either: the parent area simply opens.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const app = readFileSync(new URL("../public/app/index.html", import.meta.url), "utf8");
const guard = readFileSync(new URL("../public/app/guardian.js", import.meta.url), "utf8");

test("P1 no PIN screen, PIN create/change, or forgot-PIN flow in the app", () => {
  for (const re of [/renderParentGate/, /PINASK/, /parent_gate/, /id="pin"/, /pinGo/, /pinReset/, /pinAsk/, /Change PIN/, /forgot\s*pin/i, /parent PIN/i])
    assert.doesNotMatch(app + guard, re);
  assert.match(app, /id="famOpen"><span>Family settings<\/span>/);
});

test("P2 the app never reads or writes profiles.parent_pin (the column and old values stay in the DB)", () => {
  const uses = app.match(/parent_pin/g) || [];
  assert.equal(uses.length, 1, "only the line that drops it from the loaded profile");
  assert.match(app, /delete data\.parent_pin;/);
  assert.doesNotMatch(app, /settings\.pin|pin:"parent_pin"|old\.pin/);
});

test("P3 paid accounts open the parent view directly; Exit goes back to Settings; the guardian box before paying stays", () => {
  assert.match(app, /if\(tab==="parent"\)\{if\(S\)\{S=null\}if\(paid\(\)\)PARENT=true;if\(PARENT\)renderParent\(\);else\{renderParentShop\(\);backToMe\(\)\}return\}/);
  assert.match(app, /getElementById\("exitP"\)\.onclick=\(\)=>\{PARENT=false;goTab\("progress"\)\}/);
  assert.match(app, /id="guardianOk"/);
});
