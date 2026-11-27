// Copies the learning core and the frozen units into supabase/functions/_shared so Edge Functions compute
// progress with exactly the same code as the app. Run after changing either file: node scripts/sync-shared.mjs
// (tests/shared-copy.test.js fails if the copies are out of date.)
import { copyFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
for (const f of ["core.js", "units.js"]) {
  copyFileSync(path.join(root, "public/app", f), path.join(root, "supabase/functions/_shared", f));
  console.log("copied", f);
}
// the parent phrases (coaching line) are shown in the app too, in the parent's language
copyFileSync(path.join(root, "supabase/functions/_shared/report.mjs"), path.join(root, "public/app/report.mjs"));
console.log("copied report.mjs to public/app");
