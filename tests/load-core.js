// Loads the app's core logic (between /*CORE-START*/ and /*CORE-END*/ in src/poker-bank.html) into a fresh
// sandbox, with no browser. Each call gets its own copy, so chip-set state never leaks between tests.
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");

const SOURCE = process.env.POKER_BANK_SRC || path.join(__dirname, "..", "src", "poker-bank.html");
const html = fs.readFileSync(SOURCE, "utf8");
const a = html.indexOf("/*CORE-START*/"), b = html.indexOf("/*CORE-END*/");
if (a < 0 || b < a) throw new Error(`CORE markers not found in ${SOURCE}`);
const code = html.slice(a, b);
const names = [...new Set([...code.matchAll(/^(?:const|let|class|function)\s+([A-Za-z_$][\w$]*)/gm)].map(m => m[1]))];
const script = new vm.Script(`${code}\n;globalThis.__core = { ${names.join(", ")} };`, { filename: "poker-bank-core.js" });

function loadCore() {
  const ctx = vm.createContext({ console });
  script.runInContext(ctx);
  return ctx.__core;
}
module.exports = { loadCore, SOURCE };
