"use strict";
const path = require("node:path");
const fs = require("node:fs");
const crypto = require("node:crypto");
const { spawn } = require("node:child_process");
const { createInterface } = require("node:readline");
const bytes = 147951465;
const sha = "60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe";
let active;
function stop() {
  active?.abort();
  active = undefined;
}
async function valid(file) {
  if (!fs.existsSync(file) || fs.statSync(file).size !== bytes) return false;
  const hash = crypto.createHash("sha256");
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest("hex") === sha;
}
async function prepare(root, signal, engine, report = () => {}) {
  const dir = path.join(root, "OxtaInfer", "models", "oxta-voz");
  fs.mkdirSync(dir, { recursive: true });
  const dest = path.join(dir, "oxta-voz.bin");
  if (await valid(dest)) return dest;
  signal.throwIfAborted();
  await new Promise((resolve, reject) => {
    const child = spawn(engine, ["fetch-voice"], {
      signal,
      windowsHide: true,
      env: { ...process.env, LOCALAPPDATA: root },
      stdio: ["ignore", "pipe", "ignore"],
    });
    const lines = createInterface({ input: child.stdout });
    lines.on("line", (line) => {
      try {
        const { message } = JSON.parse(line);
        if (!signal.aborted && typeof message === "string" && message) report(message);
      } catch {
        /* Ignore non-progress lines from older engines. */
      }
    });
    child.once("error", reject);
    child.once("close", (code) => (code === 0 ? resolve() : reject(Error("download"))));
  });
  signal.throwIfAborted();
  if (!(await valid(dest))) throw Error("hash");
  return dest;
}
function decode(bin, model, wave, signal, lang = "pt") {
  return new Promise((resolve, reject) => {
    const p = spawn(
      path.join(bin, "whisper-cli.exe"),
      ["-m", model, "-l", lang, "-nt", "-np", "-f", "-", "-otxt", "-of", "-", "-t", "4"],
      { cwd: bin, windowsHide: true, signal, timeout: 90000, stdio: ["pipe", "pipe", "ignore"] },
    );
    let out = "";
    p.stdout.setEncoding("utf8").on("data", (s) => {
      out += s;
    });
    p.on("error", reject);
    p.stdin.on("error", reject);
    p.on("close", (code) => (code === 0 ? resolve(out.trim()) : reject(Error("decode"))));
    p.stdin.end(wave);
  });
}
function bind(win, url, engine) {
  const { ipcMain } = require("electron");
  const origin = new URL(url).origin;
  const wc = win.webContents;
  const bin = path.join(process.resourcesPath, "payload", "voice");
  let model,
    busy = false;
  ipcMain.removeHandler("oxta-voice");
  ipcMain.handle("oxta-voice", async (event, action, wave) => {
    if (
      wc.isDestroyed() ||
      event.sender !== wc ||
      event.senderFrame !== wc.mainFrame ||
      !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin) ||
      new URL(wc.getURL()).origin !== origin
    )
      return null;
    if (action === "stop") {
      stop();
      model = null;
      return true;
    }
    if (action === "prepare") {
      stop();
      const run = (active = new AbortController());
      model = null;
      const file = await prepare(process.env.LOCALAPPDATA, run.signal, engine, (message) => {
        if (active === run && !wc.isDestroyed() && new URL(wc.getURL()).origin === origin)
          wc.send("oxta-voice-progress", message);
      });
      if (active !== run) return false;
      model = file;
      return true;
    }
    if (
      action !== "decode" ||
      !active ||
      !model ||
      busy ||
      !(wave instanceof Uint8Array) ||
      wave.length < 44 ||
      wave.length > 32000 * 31
    )
      return null;
    busy = true;
    try {
      return await decode(bin, model, wave, active.signal);
    } finally {
      busy = false;
    }
  });
  wc.on("did-start-navigation", (_e, _url, inPage, main) => {
    if (main && !inPage) stop();
  });
  wc.once("destroyed", stop);
}
module.exports = { configured: true, bind, stop, prepare, decode };
