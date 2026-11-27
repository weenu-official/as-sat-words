// Loads the word data embedded in public/app/index.html (the app has no build step).
"use strict";
const fs = require("fs"), path = require("path");
function loadData() {
  const html = fs.readFileSync(path.join(__dirname, "../../public/app/index.html"), "utf8");
  const line = html.split("\n").find(l => l.startsWith("const DATA="));
  return JSON.parse(line.replace(/^const DATA=/, "").replace(/;\s*$/, ""));
}
module.exports = { loadData };
