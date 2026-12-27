"use strict";

const { app, BrowserWindow, Menu, dialog, shell, ipcMain } = require("electron");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const https = require("node:https");
const os = require("node:os");
const path = require("node:path");

const pkg = require("./package.json");
const voice = require("./voice.cjs");
const APP_VERSION = String(pkg.version || "1.2.5");
const GITHUB_REPO = "vitorGgC569/CodeOxta";
const RELEASES_API_URL = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`;
const RELEASES_PAGE_URL = `https://github.com/${GITHUB_REPO}/releases/latest`;

// Keep the UI lightweight on devices with limited graphics memory.
app.disableHardwareAcceleration();

function getArgValue(name) {
  const prefix = `${name}=`;
  const idx = process.argv.indexOf(name);
  if (idx !== -1 && idx + 1 < process.argv.length) return process.argv[idx + 1];
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : undefined;
}

const SMOKE_TEST = process.argv.includes("--smoke-test");
const SERVER_PORT = Number(getArgValue("--smoke-port") || process.env.CODEOXTA_PORT || "3773");
const EXPLICIT_SMOKE_BASE_DIR = getArgValue("--smoke-base-dir");
// Always isolate --smoke-test in a temp directory so it can never migrate ~/.t3/userdata.
const AUTO_SMOKE_BASE_DIR =
  SMOKE_TEST && !EXPLICIT_SMOKE_BASE_DIR
    ? fs.mkdtempSync(path.join(os.tmpdir(), "codeoxta-smoke-"))
    : undefined;
const SMOKE_BASE_DIR = EXPLICIT_SMOKE_BASE_DIR || AUTO_SMOKE_BASE_DIR;
const DAEMON_URL = (process.env.OXTAINFER_DAEMON_URL || "http://127.0.0.1:8080").replace(
  /\/+$/,
  "",
);

let DAEMON_HOST = "127.0.0.1";
let DAEMON_PORT = "8080";
try {
  const u = new URL(DAEMON_URL);
  if (u.hostname) DAEMON_HOST = u.hostname;
  if (u.port) DAEMON_PORT = u.port;
} catch {}

if (!SMOKE_TEST) {
  const gotLock = app.requestSingleInstanceLock();
  if (!gotLock) {
    app.quit();
    process.exit(0);
  }
}

const PAYLOAD_ROOT = app.isPackaged
  ? path.join(process.resourcesPath, "payload")
  : path.resolve(__dirname, "..", "dist-friend", "CodeOxta-Portable");

const NODE_EXE = path.join(PAYLOAD_ROOT, "runtime", "node.exe");
let OXTA_BIN = path.join(PAYLOAD_ROOT, "bin", "oxtainfer-cli.exe");
const SERVER_ENTRY = path.join(PAYLOAD_ROOT, "apps", "server", "dist", "bin.mjs");
const LOCAL_OXTA_DIR = path.join(
  process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"),
  "OxtaInfer",
);
const MODELS_DIR = path.join(LOCAL_OXTA_DIR, "models");
const DAEMON_LOG = path.join(LOCAL_OXTA_DIR, "daemon.log");
let engineUpdates;

let splashWin = null;
let mainWin = null;
let serverProc = null;
let daemonProc = null;
let startedDaemon = false;
let currentAppUrl = `http://127.0.0.1:${SERVER_PORT}`;
let isQuitting = false;
let isUpdatingApp = false;

function httpGetJson(url, timeoutMs = 2000) {
  return new Promise((resolve) => {
    const req = http.get(url, { timeout: timeoutMs }, (res) => {
      let data = "";
      res.setEncoding("utf8");
      res.on("data", (c) => (data += c));
      res.on("end", () => {
        try {
          resolve({
            ok: res.statusCode >= 200 && res.statusCode < 300,
            status: res.statusCode,
            json: JSON.parse(data),
          });
        } catch {
          resolve({ ok: false, status: res.statusCode, raw: data });
        }
      });
    });
    req.on("error", () => resolve({ ok: false }));
    req.on("timeout", () => {
      req.destroy();
      resolve({ ok: false });
    });
  });
}

function httpPostJson(url, bodyObj, timeoutMs = 5000) {
  return new Promise((resolve) => {
    const body = JSON.stringify(bodyObj || {});
    const req = http.request(
      url,
      {
        method: "POST",
        timeout: timeoutMs,
        headers: {
          "content-type": "application/json",
          "content-length": Buffer.byteLength(body),
        },
      },
      (res) => {
        let data = "";
        res.setEncoding("utf8");
        res.on("data", (c) => (data += c));
        res.on("end", () => {
          try {
            resolve({
              ok: res.statusCode >= 200 && res.statusCode < 300,
              status: res.statusCode,
              json: JSON.parse(data),
            });
          } catch {
            resolve({
              ok: res.statusCode >= 200 && res.statusCode < 300,
              status: res.statusCode,
              raw: data,
            });
          }
        });
      },
    );
    req.on("error", (err) => resolve({ ok: false, error: err.message }));
    req.on("timeout", () => {
      req.destroy();
      resolve({ ok: false, error: "timeout" });
    });
    req.write(body);
    req.end();
  });
}

function httpCheckReady(url, timeoutMs = 1500) {
  return new Promise((resolve) => {
    const req = http.get(url, { timeout: timeoutMs }, (res) => {
      res.resume();
      resolve(res.statusCode >= 200 && res.statusCode < 400);
    });
    req.on("error", () => resolve(false));
    req.on("timeout", () => {
      req.destroy();
      resolve(false);
    });
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function updateSplash(text, pct) {
  if (!splashWin || splashWin.isDestroyed()) return;
  const safeText = JSON.stringify(String(text || ""));
  const safePct = Number(pct || 30);
  splashWin.webContents
    .executeJavaScript(`window.__setOxtaStatus && window.__setOxtaStatus(${safeText}, ${safePct})`)
    .catch(() => {});
}

function ensureLocalDirs() {
  try {
    fs.mkdirSync(MODELS_DIR, { recursive: true });
  } catch {}
}

async function ensureDaemonStarted() {
  if (SMOKE_TEST) return;
  const { verifyEngine, checkDaemon } = require(
    path.join(PAYLOAD_ROOT, "packages", "provider-oxtainfer", "src", "server", "verify-engine.cjs"),
  );
  const manifest = verifyEngine(path.dirname(OXTA_BIN));
  const alive = await httpGetJson(`${DAEMON_URL}/api/status`, 1200);
  if (alive.ok) return checkDaemon(alive.json, manifest);
  if (!fs.existsSync(OXTA_BIN)) {
    throw new Error(`Motor OxtaInfer nao encontrado em:\n${OXTA_BIN}`);
  }
  ensureLocalDirs();
  const [major, minor, patch] = manifest.version.split(".").map(Number);
  if (major > 0 || minor > 1 || (minor === 1 && patch >= 16)) {
    try {
      require(path.join(PAYLOAD_ROOT, "model-storage.cjs")).migrate(LOCAL_OXTA_DIR);
    } catch {
      console.warn("OXTA · Algumas pastas permaneceram no formato anterior.");
    }
  }
  let outFd = "ignore";
  try {
    outFd = fs.openSync(DAEMON_LOG, "a");
  } catch {}
  daemonProc = childProcess.spawn(
    OXTA_BIN,
    ["daemon", "--host", DAEMON_HOST, "--port", String(DAEMON_PORT)],
    {
      cwd: PAYLOAD_ROOT,
      windowsHide: true,
      stdio: ["ignore", outFd, outFd],
      env: { ...process.env, OXTAINFER_APP_ROOT: PAYLOAD_ROOT },
    },
  );
  if (typeof outFd === "number") {
    try {
      fs.closeSync(outFd);
    } catch {}
  }
  startedDaemon = true;
  const child = daemonProc;
  child.on("exit", () => {
    if (daemonProc === child) daemonProc = null;
  });
  child.on("error", () => {
    if (daemonProc === child) daemonProc = null;
  });

  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline && !isQuitting) {
    if (!daemonProc) throw new Error("Motor encerrado durante a inicialização.");
    const check = await httpGetJson(`${DAEMON_URL}/api/status`, 1000);
    if (check.ok) return checkDaemon(check.json, manifest);
    await sleep(300);
  }
  throw new Error("OxtaInfer nao iniciou em 15 segundos.");
}

// The PC always owns the same server and data directory. Only its client
// listener may opt into the upstream LAN policy. The inference daemon stays local.
const pairingPreference = () => path.join(app.getPath("userData"), "private-network.json");
function privateNetworkEnabled() {
  if (SMOKE_TEST) return false;
  try {
    return JSON.parse(fs.readFileSync(pairingPreference(), "utf8")).enabled === true;
  } catch {
    return false;
  }
}
function desktopPairingUrl(raw) {
  const url = new URL(raw);
  if (
    url.protocol !== "http:" ||
    url.port !== String(SERVER_PORT) ||
    url.pathname !== "/pair" ||
    !new URLSearchParams(url.hash.slice(1)).has("token")
  )
    return null;
  // Never navigate Electron to the advertised LAN origin with the host credential.
  return `http://127.0.0.1:${SERVER_PORT}/pair${url.hash}`;
}
async function changePrivateNetwork() {
  if (!serverProc) {
    await dialog.showMessageBox(mainWin, {
      message:
        "O servidor atual foi iniciado fora do aplicativo. Altere o acesso no servidor central.",
    });
    return;
  }
  const enable = !privateNetworkEnabled();
  const answer = await dialog.showMessageBox(mainWin, {
    type: "question",
    title: "CodeOxta · Celular",
    message: enable
      ? "Ativar acesso pela rede privada e reiniciar?"
      : "Desativar o acesso pela rede e reiniciar?",
    detail:
      (enable
        ? "Use apenas uma rede de confiança. A conexão local usa HTTP sem criptografia. Um dispositivo pareado pode executar tarefas neste PC. Depois de reiniciar, abra Celular → Parear dispositivo e escaneie o QR no T3 Code."
        : "Para remover também a autorização de um celular, revogue o acesso em Dispositivos vinculados.") +
      "\n\nConclua as tarefas em andamento antes de reiniciar.",
    buttons: ["Cancelar", "Reiniciar agora"],
    defaultId: 0,
    cancelId: 0,
  });
  if (answer.response !== 1) return;
  fs.writeFileSync(pairingPreference(), JSON.stringify({ enabled: enable }), { flush: true });
  app.relaunch();
  app.quit();
}
function openMobileSettings(pair) {
  if (!mainWin || mainWin.isDestroyed()) return;
  const target = new URL("/settings/access", `http://127.0.0.1:${SERVER_PORT}`);
  if (pair) target.hash = "create-pairing-link";
  void mainWin
    .loadURL(target.href)
    .catch(() => dialog.showErrorBox("CodeOxta", "Não foi possível abrir os dispositivos."));
}

async function startCodeOxtaServer() {
  if (!fs.existsSync(NODE_EXE)) {
    throw new Error(`Runtime Node.js nao encontrado em:\n${NODE_EXE}`);
  }
  if (!fs.existsSync(SERVER_ENTRY)) {
    throw new Error(`Servidor CodeOxta nao encontrado em:\n${SERVER_ENTRY}`);
  }

  const alreadyUp = !SMOKE_TEST && (await httpCheckReady(`http://127.0.0.1:${SERVER_PORT}/`, 1000));
  if (alreadyUp) {
    return `http://127.0.0.1:${SERVER_PORT}`;
  }

  const args = [
    SERVER_ENTRY,
    "serve",
    ...(privateNetworkEnabled() ? ["--mode", "web", "--lan"] : ["--host", "127.0.0.1"]),
    "--port",
    String(SERVER_PORT),
    "--no-browser",
  ];
  if (SMOKE_BASE_DIR) {
    fs.mkdirSync(SMOKE_BASE_DIR, { recursive: true });
    args.push("--base-dir", SMOKE_BASE_DIR);
  }

  let capturedPairingUrl = null;
  let stderrTail = "";
  const serverEnv = { ...process.env };
  // An explicit host would override the private-network filter in serve --lan.
  delete serverEnv.T3CODE_HOST;
  serverProc = childProcess.spawn(NODE_EXE, args, {
    cwd: PAYLOAD_ROOT,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...serverEnv,
      OXTAINFER_APP_ROOT: PAYLOAD_ROOT,
      CODEOXTA_ENGINE_DIR: path.dirname(OXTA_BIN),
      OXTAINFER_DAEMON_URL: DAEMON_URL,
    },
  });

  require("node:readline")
    .createInterface({ input: serverProc.stdout })
    .on("line", (line) => {
      const match = /pairing\s*url:\s*(http:\/\/\S+)/i.exec(line);
      if (match && !capturedPairingUrl) {
        try {
          capturedPairingUrl = desktopPairingUrl(match[1]);
        } catch {}
      }
    });
  serverProc.stderr.on("data", (chunk) => {
    stderrTail = (stderrTail + chunk.toString("utf8")).slice(-2000);
  });
  let exitCode = null;
  serverProc.on("exit", (code) => {
    exitCode = code;
    serverProc = null;
  });

  const deadline = Date.now() + 35_000;
  while (Date.now() < deadline && !isQuitting) {
    if (exitCode !== null) {
      throw new Error(
        `Servidor CodeOxta encerrou prematuramente (codigo ${exitCode}).\n${stderrTail.replace(/token=[^\s]+/gi, "token=[privado]")}`,
      );
    }
    const ready = await httpCheckReady(`http://127.0.0.1:${SERVER_PORT}/`, 1000);
    if (ready) {
      // Wait up to 3s for stdout "Pairing URL: ..." line to flush right after listening.
      const pairWait = Date.now() + 3000;
      while (!capturedPairingUrl && Date.now() < pairWait) {
        await sleep(150);
      }
      return capturedPairingUrl || `http://127.0.0.1:${SERVER_PORT}`;
    }
    await sleep(300);
  }
  throw new Error(
    `Tempo esgotado aguardando servidor CodeOxta em http://127.0.0.1:${SERVER_PORT}.`,
  );
}

function runDoctorDialog() {
  if (!fs.existsSync(OXTA_BIN)) {
    dialog.showErrorBox("OxtaInfer Doctor", `Binario nao encontrado:\n${OXTA_BIN}`);
    return;
  }
  try {
    require(
      path.join(
        PAYLOAD_ROOT,
        "packages",
        "provider-oxtainfer",
        "src",
        "server",
        "verify-engine.cjs",
      ),
    ).verifyEngine(path.dirname(OXTA_BIN));
  } catch (err) {
    dialog.showErrorBox("OxtaInfer", err.message);
    return;
  }
  childProcess.execFile(
    OXTA_BIN,
    ["doctor"],
    { windowsHide: true, timeout: 15_000 },
    (err, stdout, stderr) => {
      const output =
        [stdout, stderr].filter(Boolean).join("\n").trim() || (err ? err.message : "Sem saida.");
      dialog.showMessageBox(mainWin || undefined, {
        type: err ? "warning" : "info",
        title: "OxtaInfer - Diagnostico de Hardware",
        message: "Diagnostico do Motor OxtaInfer (x86-64-v3)",
        detail: output,
        buttons: ["OK"],
      });
    },
  );
}

const modelLabels = new Map([
  ["qwen4-35b-a3b", "OXTA Native"],
  ["oxta-reasoning", "OXTA Reasoning"],
  ["qwen3-4b", "OXTA Standard"],
  ["oxta-compact", "OXTA Compact"],
  ["qwen4-35b-gguf", "OXTA Classic"],
  ["qwen3-8b", "OXTA Plus"],
  ["muse-glimmer-1.5-30b", "OXTA Atlas"],
]);
for (const label of Array.from(modelLabels.values())) {
  modelLabels.set(label.toLowerCase().replace(" ", "-"), label);
}

async function showStatusDialog() {
  const [st, hw] = await Promise.all([
    httpGetJson(`${DAEMON_URL}/api/status`, 2500),
    httpGetJson(`${DAEMON_URL}/api/hardware`, 2500),
  ]);
  if (!st.ok) {
    dialog.showMessageBox(mainWin || undefined, {
      type: "warning",
      title: "OxtaInfer - Status",
      message: "Daemon OxtaInfer nao esta respondendo.",
      detail: `URL: ${DAEMON_URL}\nVerifique o log em:\n${DAEMON_LOG}`,
    });
    return;
  }
  const s = st.json || {};
  const activeLabel = s.active_model
    ? (modelLabels.get(s.active_model) ?? "OXTA")
    : "(nenhum carregado)";
  const h = (hw.ok && hw.json) || {};
  const lines = [
    `Fase: ${s.phase || "?"}`,
    ...(s.transfer?.stage
      ? [
          s.message,
          `Conexões ativas: ${s.transfer.connections} · Pico: ${s.transfer.peak_connections} · Retomados: ${(s.transfer.resumed_bytes / 1048576).toFixed(1)} MiB`,
          [
            ["Download", s.transfer.download_ms],
            ["Verificação", s.transfer.verification_ms],
            ["Conversão", s.transfer.conversion_ms],
            ["Carga", s.transfer.loading_ms],
          ]
            .map(([name, ms]) => `${name} ${ms ? (ms / 1000).toFixed(2) + " s" : "—"}`)
            .join(" · "),
        ]
      : []),
    `Modelo ativo: ${activeLabel}`,
    `GPU: ${s.adapter_name || "(aguardando carga)"}`,
    `VRAM alocada: ${typeof s.vram_allocated_mib === "number" ? s.vram_allocated_mib.toFixed(0) : "0"} MiB`,
    `CPU: ${h.logical_threads ?? "?"} threads logicas`,
    `Ultima velocidade: ${typeof s.last_decode_tok_per_s === "number" ? s.last_decode_tok_per_s.toFixed(2) : "0.00"} tok/s`,
    `Requisicoes: ${s.total_requests ?? 0}`,
    `Pasta de modelos: ${s.models_dir || MODELS_DIR}`,
  ];
  dialog.showMessageBox(mainWin || undefined, {
    type: "info",
    title: "OxtaInfer - Status do Motor",
    message: s.message || "OxtaInfer Daemon ativo",
    detail: lines.join("\n"),
  });
}

async function prepareQwen4() {
  const res = await httpPostJson(`${DAEMON_URL}/api/models/prepare`, { model: "qwen4-35b-a3b" });
  dialog.showMessageBox(mainWin || undefined, {
    type: res.ok ? "info" : "warning",
    title: "OxtaInfer - OXTA Native",
    message: res.ok
      ? "Preparacao de OXTA Native iniciada."
      : "Nao foi possivel iniciar a preparacao do modelo.",
    detail:
      res.json?.message ||
      res.error ||
      "Acompanhe o progresso pelo Status do Motor ou enviando uma mensagem.",
  });
}

async function unloadModel() {
  const res = await httpPostJson(`${DAEMON_URL}/api/models/unload`, {});
  dialog.showMessageBox(mainWin || undefined, {
    type: res.ok ? "info" : "warning",
    title: "OxtaInfer - Liberar VRAM",
    message: res.ok ? "VRAM liberada com sucesso." : "Falha ao liberar VRAM.",
    detail: res.json?.message || res.error || "",
  });
}

function compareSemver(a, b) {
  const pa = String(a || "")
    .replace(/^v/i, "")
    .split("-")[0]
    .split(".")
    .map((n) => Number.parseInt(n, 10) || 0);
  const pb = String(b || "")
    .replace(/^v/i, "")
    .split("-")[0]
    .split(".")
    .map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    const da = pa[i] || 0;
    const db = pb[i] || 0;
    if (da > db) return 1;
    if (da < db) return -1;
  }
  return 0;
}

function httpsGetJson(url, timeoutMs = 8000, redirects = 3) {
  return new Promise((resolve) => {
    const req = https.get(
      url,
      {
        timeout: timeoutMs,
        headers: {
          "User-Agent": `CodeOxta/${APP_VERSION}`,
          Accept: "application/vnd.github+json",
        },
      },
      (res) => {
        if (
          res.statusCode >= 300 &&
          res.statusCode < 400 &&
          res.headers.location &&
          redirects > 0
        ) {
          res.resume();
          resolve(httpsGetJson(res.headers.location, timeoutMs, redirects - 1));
          return;
        }
        let data = "";
        res.setEncoding("utf8");
        res.on("data", (c) => (data += c));
        res.on("end", () => {
          try {
            resolve({
              ok: res.statusCode >= 200 && res.statusCode < 300,
              status: res.statusCode,
              json: JSON.parse(data),
            });
          } catch {
            resolve({ ok: false, status: res.statusCode, raw: data });
          }
        });
      },
    );
    req.on("error", (err) => resolve({ ok: false, error: err.message }));
    req.on("timeout", () => {
      req.destroy();
      resolve({ ok: false, error: "timeout" });
    });
  });
}

// Electron can terminate a detached child on Windows before its first instruction.
// Use its relaunch helper so installation starts only after the app exits.
function scheduleDesktopUpdate(setup, version, digest) {
  const quote = (value) => "'" + value.replace(/'/g, "''") + "'";
  const powershell = path.join(
    process.env.SystemRoot,
    "System32",
    "WindowsPowerShell",
    "v1.0",
    "powershell.exe",
  );
  fs.accessSync(powershell);
  const script = path.join(path.dirname(setup), "install.ps1");
  const lines = [
    "$ErrorActionPreference = 'Stop'",
    "$log = Join-Path $PSScriptRoot 'install.log'",
    "$appExe = " + quote(process.execPath),
    "$setup = " + quote(setup),
    "$expected = " + quote(version),
    "try {",
    "  $target = [IO.Path]::GetDirectoryName($appExe)",
    "  [IO.File]::WriteAllText($log, 'Starting ' + $expected)",
    "  $hash = [Security.Cryptography.SHA256]::Create()",
    "  $stream = [IO.File]::OpenRead($setup)",
    "  try {",
    "    $actual = [BitConverter]::ToString($hash.ComputeHash($stream)).Replace('-', '')",
    "    if ($actual -ne " + quote(digest) + ") { throw 'Installer SHA-256 mismatch' }",
    '    $info = [Diagnostics.ProcessStartInfo]::new($setup, "/S /D=$target")',
    "    $info.WorkingDirectory = $PSScriptRoot",
    "    $info.UseShellExecute = $false",
    "    $info.CreateNoWindow = $true",
    "    $p = [Diagnostics.Process]::Start($info)",
    "  } finally { $stream.Dispose(); $hash.Dispose() }",
    "  $p.WaitForExit()",
    '  if ($p.ExitCode -ne 0) { throw "Installer exit code $($p.ExitCode)" }',
    "  $installed = [Diagnostics.FileVersionInfo]::GetVersionInfo($appExe).ProductVersion",
    '  if ($installed -ne $expected -and $installed -ne "$expected.0") { throw "Installed $installed instead of $expected" }',
    '  [IO.File]::AppendAllText($log, "`nInstalled $installed")',
    "  $info = [Diagnostics.ProcessStartInfo]::new($appExe)",
    "  $info.WorkingDirectory = $target",
    "  [void][Diagnostics.Process]::Start($info)",
    "  try { [IO.File]::Delete($setup); [IO.File]::Delete($PSCommandPath) } catch {}",
    "} catch {",
    '  [IO.File]::AppendAllText($log, "`n" + $_.Exception.Message)',
    "  [void][Reflection.Assembly]::LoadWithPartialName('PresentationFramework')",
    '  [void][System.Windows.MessageBox]::Show("Falha ao atualizar o CodeOxta. Consulte $log", "CodeOxta")',
    "  exit 1",
    "}",
  ];
  // Windows PowerShell 5.1 requires a BOM for non-ASCII paths.
  fs.writeFileSync(script, "\uFEFF" + lines.join("\r\n"), { flag: "wx", flush: true });
  app.relaunch({
    execPath: powershell,
    args: [
      "-NoProfile",
      "-NonInteractive",
      "-ExecutionPolicy",
      "Bypass",
      "-WindowStyle",
      "Hidden",
      "-File",
      script,
    ],
  });
}

function downloadFileWithProgress(url, destPath, onProgress, redirects = 5) {
  return new Promise((resolve, reject) => {
    if (!String(url).startsWith("https://")) {
      reject(new Error("URL de atualizacao precisa usar HTTPS."));
      return;
    }
    const partPath = `${destPath}.part`;
    let settled = false;
    let fileStream = null;

    const fail = (err) => {
      if (settled) return;
      settled = true;
      try {
        fileStream?.destroy();
      } catch {}
      try {
        if (fs.existsSync(partPath)) fs.unlinkSync(partPath);
      } catch {}
      reject(err);
    };

    const req = https.get(
      url,
      {
        headers: { "User-Agent": `CodeOxta/${APP_VERSION}` },
      },
      (res) => {
        if (
          res.statusCode >= 300 &&
          res.statusCode < 400 &&
          res.headers.location &&
          redirects > 0
        ) {
          res.resume();
          const nextUrl = new URL(res.headers.location, url).toString();
          if (!nextUrl.startsWith("https://")) {
            fail(new Error("Redirecionamento inseguro bloqueado."));
            return;
          }
          settled = true;
          resolve(downloadFileWithProgress(nextUrl, destPath, onProgress, redirects - 1));
          return;
        }
        if (res.statusCode < 200 || res.statusCode >= 300) {
          res.resume();
          fail(new Error(`Falha no download (HTTP ${res.statusCode}).`));
          return;
        }
        const totalBytes = Number(res.headers["content-length"]) || 0;
        let downloadedBytes = 0;
        try {
          fs.mkdirSync(path.dirname(destPath), { recursive: true });
          if (fs.existsSync(partPath)) fs.unlinkSync(partPath);
          fileStream = fs.createWriteStream(partPath);
        } catch (err) {
          fail(err);
          return;
        }
        res.on("data", (chunk) => {
          downloadedBytes += chunk.length;
          if (typeof onProgress === "function") {
            onProgress(downloadedBytes, totalBytes);
          }
        });
        res.on("error", fail);
        fileStream.on("error", fail);
        fileStream.on("finish", () => {
          if (settled) return;
          settled = true;
          fileStream.close((closeErr) => {
            if (closeErr) {
              try {
                if (fs.existsSync(partPath)) fs.unlinkSync(partPath);
              } catch {}
              reject(closeErr);
              return;
            }
            try {
              fs.renameSync(partPath, destPath);
              resolve(destPath);
            } catch (renameErr) {
              try {
                if (fs.existsSync(partPath)) fs.unlinkSync(partPath);
              } catch {}
              reject(renameErr);
            }
          });
        });
        res.pipe(fileStream);
      },
    );

    req.setTimeout(30_000, () => {
      req.destroy(new Error("Tempo esgotado durante o download da atualizacao."));
    });
    req.on("error", fail);
  });
}

async function downloadAndInstallUpdate(setupAsset, latestVer, releaseUrl) {
  const downloadUrl = setupAsset.browser_download_url || releaseUrl;
  // oxlint-disable-next-line t3code/no-global-process-runtime -- standalone Electron shell outside Effect runtime
  if (!app.isPackaged || process.platform !== "win32") {
    await shell.openExternal(downloadUrl);
    return;
  }
  if (isUpdatingApp) {
    dialog.showMessageBox(mainWin || undefined, {
      type: "info",
      title: "CodeOxta - Atualizacao",
      message: "O download da atualizacao ja esta em andamento.",
      buttons: ["OK"],
    });
    return;
  }
  const assetName = String(setupAsset.name || "");
  const digest = /^sha256:([a-f0-9]{64})$/i.exec(setupAsset.digest ?? "")?.[1];
  if (
    !digest ||
    !/^\d+\.\d+\.\d+$/.test(latestVer) ||
    assetName !== "CodeOxta-Setup-" + latestVer + "-x64.exe"
  ) {
    await shell.openExternal(releaseUrl);
    return;
  }

  let destPath;
  isUpdatingApp = true;
  let lastPct = -1;

  try {
    destPath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "CodeOxta-update-")), assetName);
    await downloadFileWithProgress(downloadUrl, destPath, (downloaded, total) => {
      if (!mainWin || mainWin.isDestroyed()) return;
      if (total > 0) {
        const ratio = Math.min(1, Math.max(0, downloaded / total));
        const pct = Math.floor(ratio * 100);
        if (pct !== lastPct) {
          lastPct = pct;
          mainWin.setProgressBar(ratio);
          mainWin.setTitle(`CodeOxta - Baixando v${latestVer} (${pct}%)`);
        }
      } else {
        mainWin.setProgressBar(2);
      }
    });

    const stat = fs.statSync(destPath);
    if (
      typeof setupAsset.size === "number" &&
      setupAsset.size > 0 &&
      stat.size !== setupAsset.size
    ) {
      throw new Error(
        `Tamanho inesperado do instalador (${stat.size} != ${setupAsset.size} bytes).`,
      );
    }
    const fd = fs.openSync(destPath, "r");
    const sig = Buffer.alloc(2);
    try {
      fs.readSync(fd, sig, 0, 2, 0);
    } finally {
      fs.closeSync(fd);
    }
    if (sig[0] !== 0x4d || sig[1] !== 0x5a) {
      throw new Error("Arquivo baixado nao e um executavel Windows valido.");
    }
  } catch (err) {
    try {
      if (destPath && fs.existsSync(destPath)) fs.unlinkSync(destPath);
    } catch {}
    const { response } = await dialog.showMessageBox(mainWin || undefined, {
      type: "warning",
      title: "CodeOxta - Falha na Atualizacao",
      message: "Nao foi possivel baixar a atualizacao automaticamente.",
      detail: err.message || String(err),
      buttons: ["Abrir no Navegador", "Fechar"],
      defaultId: 0,
    });
    if (response === 0) await shell.openExternal(releaseUrl);
    return;
  } finally {
    isUpdatingApp = false;
    if (mainWin && !mainWin.isDestroyed()) {
      mainWin.setProgressBar(-1);
      mainWin.setTitle("CodeOxta");
    }
  }

  const { response } = await dialog.showMessageBox(mainWin || undefined, {
    type: "info",
    title: "CodeOxta - Atualizacao Pronta",
    message: `CodeOxta v${latestVer} baixado e pronto para instalar.`,
    detail: "O CodeOxta sera fechado, atualizado automaticamente e reaberto em seguida.",
    buttons: ["Reiniciar e Atualizar", "Depois"],
    defaultId: 0,
    cancelId: 1,
  });
  if (response !== 0) {
    fs.rmSync(destPath, { force: true });
    return;
  }

  try {
    scheduleDesktopUpdate(destPath, latestVer, digest);
  } catch (error) {
    await dialog.showMessageBox(mainWin || undefined, {
      type: "error",
      title: "CodeOxta",
      message: "Não foi possível iniciar a atualização.",
      detail: String(error.message || error),
    });
    return;
  }

  isQuitting = true;
  cleanupChildren();
  app.exit(0);
}

async function checkForUpdates({ interactive = false } = {}) {
  const res = await httpsGetJson(RELEASES_API_URL, 8000);
  if (!res.ok || !res.json || !res.json.tag_name) {
    if (interactive) {
      dialog
        .showMessageBox(mainWin || undefined, {
          type: "warning",
          title: "CodeOxta - Atualizacoes",
          message: "Nao foi possivel verificar atualizacoes agora.",
          detail: res.error || `HTTP ${res.status || "?"} ao consultar ${GITHUB_REPO}`,
          buttons: ["Abrir Releases", "OK"],
        })
        .then(({ response }) => {
          if (response === 0) shell.openExternal(RELEASES_PAGE_URL);
        });
    }
    return;
  }

  const latestTag = String(res.json.tag_name);
  const latestVer = latestTag.replace(/^v/i, "");
  if (compareSemver(latestVer, APP_VERSION) <= 0) {
    if (interactive) {
      dialog.showMessageBox(mainWin || undefined, {
        type: "info",
        title: "CodeOxta - Atualizacoes",
        message: "Voce ja esta na versao mais recente!",
        detail: `Versao instalada: v${APP_VERSION}\nRepositorio: https://github.com/${GITHUB_REPO}`,
        buttons: ["OK"],
      });
    }
    return;
  }

  const assets = Array.isArray(res.json.assets) ? res.json.assets : [];
  const setupAsset = assets.find(
    (a) => typeof a.name === "string" && /^CodeOxta-Setup-.*\.exe$/i.test(a.name),
  );
  const releaseUrl = res.json.html_url || RELEASES_PAGE_URL;
  const buttons = setupAsset
    ? ["Baixar e Instalar", "Ver no GitHub", "Depois"]
    : ["Ver no GitHub", "Depois"];

  const { response } = await dialog.showMessageBox(mainWin || undefined, {
    type: "info",
    title: "CodeOxta - Nova Atualizacao Disponivel",
    message: `CodeOxta v${latestVer} disponivel (atual: v${APP_VERSION})`,
    detail: `Uma nova versao foi publicada em ${GITHUB_REPO}.`,
    buttons,
    defaultId: 0,
  });

  if (setupAsset && response === 0) {
    await downloadAndInstallUpdate(setupAsset, latestVer, releaseUrl);
  } else if ((setupAsset && response === 1) || (!setupAsset && response === 0)) {
    await shell.openExternal(releaseUrl);
  }
}

async function engineMenu() {
  try {
    const { channel, paused, previous, pending } = engineUpdates.settings();
    const buttons = [
      paused ? "Retomar atualizações" : "Verificar agora",
      channel === "stable" ? "Usar experimental" : "Usar estável",
      "Fechar",
    ];
    if (previous) buttons.push("Voltar à versão anterior");
    const { response } = await dialog.showMessageBox(mainWin, {
      title: "OxtaInfer",
      message: "Motor local · " + (channel === "stable" ? "Estável" : "Experimental"),
      detail: pending
        ? "Atualização pronta para a próxima abertura."
        : paused
          ? "Atualizações pausadas."
          : "Atualizações entram na próxima abertura. Se a instalação já inclui uma prévia, o canal estável aguarda uma versão aprovada igual ou superior.",
      buttons,
      cancelId: 2,
      defaultId: 2,
    });
    if (response === 2) return;
    if (response === 3) engineUpdates.rollback();
    else if (response === 1)
      engineUpdates.configure(channel === "stable" ? "experimental" : "stable");
    else if (paused) engineUpdates.configure(channel);
    if (response !== 3) await engineUpdates.check();
    await dialog.showMessageBox(mainWin, {
      message:
        engineUpdates.settings().pending || response !== 0
          ? "Configuração salva. Feche e abra o CodeOxta para aplicar."
          : "Nenhuma atualização pendente.",
    });
  } catch (err) {
    dialog.showErrorBox("OxtaInfer", err.message);
  }
}

function showAboutDialog() {
  dialog
    .showMessageBox(mainWin || undefined, {
      type: "info",
      title: "Sobre o CodeOxta",
      message: `CodeOxta v${APP_VERSION}`,
      detail: [
        "IDE de programacao local com motor nativo OxtaInfer (Rust + Vulkan).",
        `Repositorio: https://github.com/${GITHUB_REPO}`,
        "Zero nuvem · Zero Python · Execucao local.",
      ].join("\n"),
      buttons: ["Abrir GitHub", "OK"],
      defaultId: 1,
    })
    .then(({ response }) => {
      if (response === 0) shell.openExternal(`https://github.com/${GITHUB_REPO}`);
    });
}

function buildAppMenu() {
  const template = [
    {
      label: "CodeOxta",
      submenu: [
        {
          label: "Verificar Atualizações...",
          click: () => checkForUpdates({ interactive: true }),
        },
        { label: "Motor local e atualizações...", click: () => engineMenu() },
        {
          label: "Sobre o CodeOxta",
          click: showAboutDialog,
        },
        { type: "separator" },
        {
          label: "Recarregar",
          accelerator: "CmdOrCtrl+R",
          click: () => mainWin && mainWin.webContents.reload(),
        },
        {
          label: "Abrir no Navegador",
          click: () => shell.openExternal(`http://127.0.0.1:${SERVER_PORT}`),
        },
        { type: "separator" },
        {
          label: "Abrir Pasta de Modelos",
          click: () => {
            ensureLocalDirs();
            shell.openPath(MODELS_DIR);
          },
        },
        {
          label: "Abrir Log do Daemon",
          click: () => {
            ensureLocalDirs();
            if (!fs.existsSync(DAEMON_LOG)) fs.writeFileSync(DAEMON_LOG, "", "utf8");
            shell.openPath(DAEMON_LOG);
          },
        },
        { type: "separator" },
        { label: "Sair", accelerator: "Alt+F4", role: "quit" },
      ],
    },
    {
      label: "OxtaInfer",
      submenu: [
        { label: "Diagnostico de Hardware (doctor)", click: runDoctorDialog },
        { label: "Status do Motor (GPU / VRAM)", click: () => showStatusDialog() },
        { type: "separator" },
        { label: "Preparar / Baixar OXTA Native", click: () => prepareQwen4() },
        { label: "Liberar VRAM (Descarregar Modelo)", click: () => unloadModel() },
      ],
    },
    {
      label: "Celular",
      submenu: [
        {
          label: privateNetworkEnabled() ? "Desativar rede privada…" : "Ativar rede privada…",
          click: () =>
            changePrivateNetwork().catch(() =>
              dialog.showErrorBox("CodeOxta", "Falha ao salvar a preferência de rede."),
            ),
        },
        {
          label: "Parear dispositivo…",
          enabled: privateNetworkEnabled(),
          click: () => openMobileSettings(true),
        },
        { label: "Dispositivos vinculados…", click: () => openMobileSettings(false) },
        { type: "separator" },
        {
          label: "T3 Code para Android",
          click: () =>
            shell.openExternal("https://play.google.com/store/apps/details?id=com.t3tools.t3code"),
        },
        {
          label: "T3 Code para iPhone e iPad",
          click: () =>
            shell.openExternal(
              "https://apps.apple.com/us/app/t3-code-remote-claude-more/id6787819824",
            ),
        },
      ],
    },
    {
      label: "Editar",
      submenu: [
        { label: "Desfazer", role: "undo" },
        { label: "Refazer", role: "redo" },
        { type: "separator" },
        { label: "Recortar", role: "cut" },
        { label: "Copiar", role: "copy" },
        { label: "Colar", role: "paste" },
        { label: "Selecionar Tudo", role: "selectAll" },
      ],
    },
    {
      label: "Visualizar",
      submenu: [
        { label: "Aumentar Zoom", role: "zoomIn" },
        { label: "Reduzir Zoom", role: "zoomOut" },
        { label: "Zoom Padrao", role: "resetZoom" },
        { type: "separator" },
        { label: "Tela Cheia", role: "togglefullscreen" },
        { label: "Ferramentas de Desenvolvedor", role: "toggleDevTools" },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

const APP_ICON_PNG = path.join(__dirname, "assets", "mochi-icon.png");
const APP_ICON_ICO = path.join(__dirname, "assets", "mochi-icon.ico");
const APP_ICON = fs.existsSync(APP_ICON_PNG) ? APP_ICON_PNG : APP_ICON_ICO;

function createSplashWindow() {
  splashWin = new BrowserWindow({
    width: 420,
    height: 280,
    frame: false,
    resizable: false,
    backgroundColor: "#0b0b0d",
    icon: APP_ICON,
    alwaysOnTop: false,
    show: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  splashWin.loadFile(path.join(__dirname, "splash.html"));
}

function createMainWindow(targetUrl) {
  mainWin = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 960,
    minHeight: 620,
    title: "CodeOxta",
    backgroundColor: "#0b0b0d",
    icon: APP_ICON,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      ...(voice.configured ? { preload: path.join(__dirname, "voice-preload.cjs") } : {}),
    },
  });

  mainWin.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("http://127.0.0.1") || url.startsWith("http://localhost")) {
      return { action: "allow" };
    }
    shell.openExternal(url);
    return { action: "deny" };
  });

  mainWin.on("page-title-updated", (event) => {
    event.preventDefault();
    mainWin.setTitle("CodeOxta");
  });

  mainWin.once("ready-to-show", () => {
    if (splashWin && !splashWin.isDestroyed()) {
      splashWin.close();
      splashWin = null;
    }
    if (!SMOKE_TEST) {
      mainWin.show();
    }
  });

  mainWin.on("closed", () => {
    mainWin = null;
  });

  const owner = mainWin;
  const origin = new URL(targetUrl).origin;
  let savingCode = false;
  ipcMain.removeHandler("oxta-save-code");
  ipcMain.handle("oxta-save-code", async (event, name, code) => {
    if (
      owner.isDestroyed() ||
      event.sender !== owner.webContents ||
      event.senderFrame !== owner.webContents.mainFrame ||
      !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin) ||
      new URL(owner.webContents.getURL()).origin !== origin ||
      typeof code !== "string" ||
      !code.length ||
      Buffer.byteLength(code) > 16 * 1024 * 1024 ||
      typeof name !== "string" ||
      !/^[a-zA-Z0-9_-]{1,64}\.[a-z0-9]{1,12}$/.test(name) ||
      savingCode
    )
      throw new Error("Não foi possível abrir a janela de gravação.");
    savingCode = true;
    try {
      const { canceled, filePath } = await dialog.showSaveDialog(owner, {
        title: "Salvar como",
        defaultPath: name,
        properties: ["showOverwriteConfirmation"],
      });
      if (canceled || !filePath) return false;
      const bytes = Buffer.from(code, "utf8");
      const tmp = path.join(path.dirname(filePath), ".oxta-" + require("node:crypto").randomUUID());
      await fs.promises.writeFile(tmp, bytes, { flag: "wx" });
      try {
        await fs.promises.rename(tmp, filePath);
      } finally {
        await fs.promises.unlink(tmp).catch(() => {});
      }
      if (!(await fs.promises.readFile(filePath)).equals(bytes))
        throw new Error("O conteúdo gravado não confere.");
      return true;
    } finally {
      savingCode = false;
    }
  });
  voice.bind(mainWin, targetUrl, OXTA_BIN);
  mainWin.loadURL(targetUrl);

  if (SMOKE_TEST) {
    mainWin.webContents.on("did-finish-load", async () => {
      try {
        // Wait for pairing redirect + SPA hydration
        await sleep(3500);
        const info = await mainWin.webContents.executeJavaScript(
          `({ title: document.title, url: location.href, bodyLen: (document.body?.innerText || "").trim().length })`,
        );
        console.log(`CODE_OXTA_SMOKE_OK ${JSON.stringify(info)}`);
        isQuitting = true;
        cleanupChildren();
        app.exit(0);
      } catch (err) {
        console.error(`CODE_OXTA_SMOKE_FAIL ${err.message}`);
        isQuitting = true;
        cleanupChildren();
        app.exit(1);
      }
    });
  }
}

function killChildSafe(proc) {
  if (!proc || proc.killed || !proc.pid) return;
  try {
    // oxlint-disable-next-line t3code/no-global-process-runtime -- standalone Electron shell outside Effect runtime
    if (process.platform === "win32") {
      childProcess.spawnSync("taskkill", ["/PID", String(proc.pid), "/T", "/F"], {
        windowsHide: true,
        stdio: "ignore",
      });
    } else {
      proc.kill("SIGTERM");
    }
  } catch {}
}

function cleanupChildren() {
  voice.stop();
  if (serverProc) {
    killChildSafe(serverProc);
    serverProc = null;
  }
  if (startedDaemon && daemonProc) {
    killChildSafe(daemonProc);
    daemonProc = null;
  }
  if (AUTO_SMOKE_BASE_DIR) {
    try {
      fs.rmSync(AUTO_SMOKE_BASE_DIR, { recursive: true, force: true });
    } catch {}
  }
}

app.on("second-instance", () => {
  if (mainWin) {
    if (mainWin.isMinimized()) mainWin.restore();
    mainWin.focus();
  }
});

app.on("before-quit", () => {
  isQuitting = true;
  cleanupChildren();
});

app.on("window-all-closed", () => {
  if (!isQuitting && splashWin) return;
  app.quit();
});

app.whenReady().then(async () => {
  buildAppMenu();
  if (!SMOKE_TEST) createSplashWindow();

  try {
    updateSplash("Iniciando motor OxtaInfer (GPU local)...", 30);
    if (!SMOKE_TEST) {
      const { verifyEngine } = require(
        path.join(
          PAYLOAD_ROOT,
          "packages",
          "provider-oxtainfer",
          "src",
          "server",
          "verify-engine.cjs",
        ),
      );
      engineUpdates = require("./engine-updates.cjs").updater(
        path.join(app.getPath("userData"), "engines"),
        path.dirname(OXTA_BIN),
        verifyEngine,
      );
      OXTA_BIN = path.join(engineUpdates.boot(), "oxtainfer-cli.exe");
      try {
        await ensureDaemonStarted();
      } catch (err) {
        if (!engineUpdates.failed()) throw err;
        cleanupChildren();
        OXTA_BIN = path.join(engineUpdates.boot(), "oxtainfer-cli.exe");
        await ensureDaemonStarted();
      }
    }

    updateSplash("Iniciando servidor CodeOxta...", 65);
    currentAppUrl = await startCodeOxtaServer();

    updateSplash("Abrindo interface CodeOxta...", 95);
    createMainWindow(currentAppUrl);
    if (!SMOKE_TEST) {
      engineUpdates.confirm();
      setTimeout(() => {
        engineUpdates
          .check()
          .then((ready) => {
            if (ready && !isQuitting)
              dialog.showMessageBox(mainWin, {
                message: "OxtaInfer atualizado. A nova versão será ativada na próxima abertura.",
              });
          })
          .catch(() => {});
        checkForUpdates({ interactive: false }).catch(() => {});
      }, 4500);
    }
  } catch (err) {
    if (SMOKE_TEST) {
      console.error(`CODE_OXTA_SMOKE_FAIL ${err.message}`);
      cleanupChildren();
      app.exit(1);
      return;
    }
    if (splashWin && !splashWin.isDestroyed()) splashWin.close();
    const errMsg = err && err.message ? err.message : String(err);
    if (/MigrationError/i.test(errMsg)) {
      const { response } = await dialog.showMessageBox({
        type: "error",
        title: "Erro ao iniciar CodeOxta",
        message: "O banco de dados local foi atualizado por uma versao mais nova do CodeOxta.",
        detail: errMsg,
        buttons: ["Atualizar CodeOxta agora", "Abrir Releases", "Fechar"],
        defaultId: 0,
        cancelId: 2,
      });
      if (response === 0) {
        await checkForUpdates({ interactive: true });
      } else if (response === 1) {
        await shell.openExternal(RELEASES_PAGE_URL);
      }
    } else {
      dialog.showErrorBox("Erro ao iniciar CodeOxta", errMsg);
    }
    isQuitting = true;
    cleanupChildren();
    app.quit();
  }
});
