"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const repo = "vitorGgC569/CodeOxta";
const versionRE = /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/;
const files = ["oxtainfer.json", "oxtainfer.sig", "oxtainfer-cli.exe"];

function compare(a, b) {
  if (!versionRE.test(a) || !versionRE.test(b)) throw new Error("Versão inválida");
  const left = a.split(".").map(Number);
  const right = b.split(".").map(Number);
  return left[0] - right[0] || left[1] - right[1] || left[2] - right[2];
}

async function get(url, limit) {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(45000),
    headers: { "User-Agent": "CodeOxta-Updater" },
  });
  if (!res.ok || !res.url.startsWith("https://"))
    throw new Error("Falha no download (" + res.status + ")");
  const chunks = [];
  let bytes = 0;
  for await (const chunk of res.body) {
    bytes += chunk.length;
    if (bytes > limit) throw new Error("Pacote acima do limite");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function updater(dir, bundled, verify, request = get) {
  const statePath = path.join(dir, "state.json");
  const read = () =>
    fs.existsSync(statePath) ? JSON.parse(fs.readFileSync(statePath, "utf8")) : {};
  function save(state) {
    fs.mkdirSync(dir, { recursive: true });
    const tmp = path.join(dir, randomUUID() + ".tmp");
    fs.writeFileSync(tmp, JSON.stringify(state), { flag: "wx", flush: true });
    fs.renameSync(tmp, statePath);
  }
  function resolve(id) {
    if (!id) return bundled;
    if (!/^[a-f0-9-]{36}$/.test(id)) throw new Error("Pacote desconhecido");
    return path.join(dir, id);
  }
  function inspect(id) {
    const data = verify(resolve(id));
    if (id && !["experimental", "stable"].includes(data.channel)) throw new Error("Canal inválido");
    return data;
  }
  function settings() {
    const s = read();
    return {
      channel: s.channel || inspect(null).channel || "stable",
      paused: !!s.paused,
      previous: s.previous !== undefined,
      pending: !!s.pending,
    };
  }
  function configure(channel, paused = false) {
    if (!["experimental", "stable"].includes(channel)) throw new Error("Canal inválido");
    const s = read();
    const active = inspect(s.active);
    const changed = channel !== settings().channel;
    if (changed) delete s.pending;
    if (
      channel === "stable" &&
      active.channel === "experimental" &&
      inspect(null).channel !== "experimental"
    ) {
      s.active = null;
      delete s.previous;
    }
    save({ ...s, channel, paused });
  }
  function rollback() {
    const s = read();
    if (s.previous === undefined) throw new Error("Sem versão anterior");
    inspect(s.previous);
    save({ channel: s.channel, active: s.previous, paused: true });
  }
  function boot() {
    let s;
    try {
      s = read();
      if (s.trial) {
        rollback();
        s = read();
      }
      if (s.pending && !s.paused) {
        if (inspect(s.pending).channel !== settings().channel) throw new Error("Canal inesperado");
        s.previous = s.active || null;
        s.active = s.pending;
        delete s.pending;
        s.trial = true;
        save(s);
      }
      const current = inspect(s.active);
      if (s.active && !s.paused && compare(inspect(null).version, current.version) > 0) {
        save({ channel: s.channel });
        return bundled;
      }
      return resolve(s.active);
    } catch {
      inspect(null);
      save({ paused: true });
      return bundled;
    }
  }
  function confirm() {
    const s = read();
    if (s.trial) save({ ...s, trial: false });
  }
  function failed() {
    if (!read().trial) return false;
    rollback();
    return true;
  }
  async function check() {
    const before = read();
    const { channel, paused, pending } = settings();
    if (paused || pending || before.trial) return false;
    const url = "https://api.github.com/repos/" + repo + "/releases";
    const preview = channel === "experimental";
    const data = JSON.parse(
      (await request(url + (preview ? "?per_page=30" : "/latest"), 2 * 1024 * 1024)).toString(),
    );
    const release = preview
      ? data.find((r) => r.prerelease && /^engine-preview-\d+\.\d+\.\d+$/.test(r.tag_name))
      : data;
    if (
      !release ||
      release.draft ||
      !!release.prerelease !== preview ||
      !/^(engine-preview-|v)\d+\.\d+\.\d+$/.test(release.tag_name)
    )
      return false;
    if (!files.every((f) => release.assets.some((a) => a.name === f))) return false;
    const id = randomUUID();
    const target = resolve(id);
    const prefix = "https://github.com/" + repo + "/releases/download/" + release.tag_name + "/";
    fs.mkdirSync(target, { recursive: true });
    try {
      for (const file of files) {
        const body = await request(prefix + file, file.endsWith(".exe") ? 64 * 1024 * 1024 : 16384);
        fs.writeFileSync(path.join(target, file), body, { flag: "wx" });
        if (file === "oxtainfer.sig") {
          const m = verify(target, { manifestOnly: true });
          if (
            m.channel !== channel ||
            (preview && release.tag_name !== "engine-preview-" + m.version)
          )
            throw new Error("Canal ou versão inválidos");
          const active = inspect(before.active);
          const promotion =
            channel === "stable" && active.channel === "experimental" && m.sha256 === active.sha256;
          if (
            compare(m.version, active.version) < 0 ||
            (m.version === active.version && !promotion)
          )
            return false;
        }
      }
      inspect(id);
      if (JSON.stringify(read()) !== JSON.stringify(before)) return false;
      save({ ...before, channel, pending: id });
      return true;
    } finally {
      if (read().pending !== id) fs.rmSync(target, { recursive: true, force: true });
    }
  }
  return { boot, settings, configure, check, confirm, failed, rollback };
}
module.exports = { updater };
