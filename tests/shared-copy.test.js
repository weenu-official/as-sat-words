// The Edge Functions use copies of the app's learning core; they must match the app exactly.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..");
test("S2 public/app/report.mjs matches supabase/functions/_shared/report.mjs (run node scripts/sync-shared.mjs)", () => {
  assert.equal(fs.readFileSync(path.join(root, "public/app/report.mjs"), "utf8"), fs.readFileSync(path.join(root, "supabase/functions/_shared/report.mjs"), "utf8"));
});
for (const f of ["core.js", "units.js"]) {
  test(`S1 supabase/functions/_shared/${f} matches public/app/${f} (run node scripts/sync-shared.mjs)`, () => {
    assert.equal(fs.readFileSync(path.join(root, "supabase/functions/_shared", f), "utf8"), fs.readFileSync(path.join(root, "public/app", f), "utf8"));
  });
}
