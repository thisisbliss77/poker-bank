// Builds the GitHub Pages files into a temp folder and serves them on localhost for the browser tests.
"use strict";
const { execFileSync } = require("child_process");
const fs = require("fs"), os = require("os"), path = require("path"), http = require("http");

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".webmanifest": "application/manifest+json", ".png": "image/png" };
async function serve() {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "poker-bank-"));
  execFileSync("sh", [path.join(__dirname, "..", "..", "scripts", "make-iphone.sh"), process.env.POKER_BANK_SRC || path.join(__dirname, "..", "..", "src", "poker-bank.html"), out], { stdio: "pipe" });
  const server = http.createServer((req, res) => {
    const name = decodeURIComponent(new URL(req.url, "http://x").pathname).replace(/^\/+/, "") || "index.html";
    const file = path.join(out, path.basename(name));
    if (!fs.existsSync(file)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${server.address().port}/`, close: () => { server.close(); fs.rmSync(out, { recursive: true, force: true }); } };
}
module.exports = { serve };
