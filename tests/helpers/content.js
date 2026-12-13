// Loads the app's word data (public/app/words.js = 650 program words, words-adv.js = Advanced 450; built from content/words.json).
"use strict";
function loadProgram() { return require("../../public/app/words.js"); }
function loadAdvanced() { return require("../../public/app/words-adv.js"); }
function loadData() { return loadProgram().concat(loadAdvanced()); }
module.exports = { loadData, loadProgram, loadAdvanced };
