"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");
const { once } = require("node:events");
const { setTimeout: delay } = require("node:timers/promises");
const test = require("node:test");
const root = path.resolve(process.argv[2] || path.join(__dirname, ".."));
const bin = path.join(root, "bin");
const verifier = path.join(root, "packages/provider-oxtainfer/src/server/verify-engine.cjs");
const { verifyEngine, checkDaemon } = require(verifier);

test("signed runtime, rejected tampering and wrong service", (t) => {
  const m = verifyEngine(bin);
  assert.equal(spawnSync(process.execPath, [verifier, bin, "--package"]).status, 0);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "codeoxta-test-"));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const ok = { version: m.version, service: m.service, status: "ok", api_version: m.api };
  checkDaemon(ok, m);
  for (const key of Object.keys(ok)) assert.throws(() => checkDaemon({ ...ok, [key]: "wrong" }, m));
  for (const name of [m.file, "oxtainfer.json", "oxtainfer.sig"]) {
    fs.cpSync(bin, tmp, { recursive: true });
    const p = path.join(tmp, name);
    const data = fs.readFileSync(p);
    data[0] = data[0] === 65 ? 66 : 65;
    fs.writeFileSync(p, data);
    assert.throws(() => verifyEngine(tmp));
  }
  fs.cpSync(bin, tmp, { recursive: true });
  fs.writeFileSync(path.join(tmp, "unexpected.txt"), "invalid");
  assert.notEqual(spawnSync(process.execPath, [verifier, tmp, "--package"]).status, 0);
});

test(
  "Windows runtime exposes the local API without downloading a model",
  { skip: os.platform() !== "win32", timeout: 30000 },
  async (t) => {
    const m = verifyEngine(bin);
    const exe = path.join(bin, m.file);
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "codeoxta-api-"));
    t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
    const settings = { windowsHide: true, cwd: tmp, env: { ...process.env, LOCALAPPDATA: tmp } };
    const server = require("node:net").createServer().listen(0, "127.0.0.1");
    await once(server, "listening");
    const { port } = server.address();
    await new Promise((resolve) => server.close(resolve));
    const child = spawn(exe, ["daemon", "--port", String(port)], settings);
    try {
      const request = (route, options) =>
        fetch("http://127.0.0.1:" + port + route, {
          signal: AbortSignal.timeout(4000),
          ...options,
        });
      let status;
      for (let i = 0; i < 60; i++) {
        assert.equal(child.exitCode, null);
        status = await request("/api/status").catch(() => null);
        if (status) break;
        await delay(100);
      }
      assert.ok(status?.ok);
      const data = await status.json();
      checkDaemon(data, m);
      assert.equal(data.active_model, null);
      if (["0.1.19", "0.1.20", "0.1.21", "0.1.22", "0.1.23", "0.1.24"].includes(m.version)) {
        assert.equal(data.failed_model, null);
        for (const key of [
          "network_bytes",
          "resumed_bytes",
          "connections",
          "peak_connections",
          "download_ms",
          "verification_ms",
          "conversion_ms",
          "loading_ms",
        ])
          assert.equal(data.transfer[key], 0, key);
        assert.equal(data.transfer.eta_seconds, null);
      }
      const models = await (await request("/v1/models")).json();
      if (m.version === "0.1.17") {
        assert.ok(models.data.some((x) => x.id === "qwen4-35b-a3b"));
      } else {
        const report = await (await request("/api/diagnostics")).json();
        const catalog = await (await request("/api/models")).json();
        assert.equal(report.engine_version, data.version);
        const ids = models.data.map((x) => x.id).sort();
        assert.equal(new Set(ids).size, 7);
        assert.ok(ids.every((id) => id.startsWith("oxta-")));
        assert.deepEqual(report.profile.models.map((x) => x.model_id).sort(), ids);
        assert.deepEqual(catalog.models.map((x) => x.id).sort(), ids);
        assert.doesNotMatch(JSON.stringify([data, models, report, catalog]), /qwen|glimmer/i);
      }
      assert.ok((await request("/api/hardware")).ok);
      assert.ok((await request("/api/models/unload", { method: "POST" })).ok);
      assert.equal(child.exitCode, null);
    } finally {
      if (child.exitCode === null && child.kill()) await once(child, "exit");
    }
  },
);
