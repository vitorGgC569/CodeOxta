"use strict";
const test = require("node:test");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const assert = require("node:assert/strict");
const { updater } = require("../desktop-oxta/engine-updates.cjs");
const { verifyEngine } = require("../packages/provider-oxtainfer/src/server/verify-engine.cjs");
const bundled = path.join(__dirname, "../bin");

test("invalid manifest, interrupted download, channel isolation, restart and rollback", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "codeoxta-update-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const preview = process.argv[2];
  const stable = process.argv[3];
  let mode = "bad";
  const release = async (url) => {
    const beta = url.includes("?per_page");
    if (url.includes("/repos/")) {
      const item = {
        prerelease: beta,
        tag_name: beta ? "engine-preview-" + version : "v1.2.3",
        assets: fs.readdirSync(bundled).map((name) => ({ name })),
      };
      return Buffer.from(JSON.stringify(beta ? [item] : item));
    }
    const name = path.basename(url);
    if (mode === "interrupt" && name.endsWith(".exe")) throw new Error("interrupted");
    if (mode === "bad") return Buffer.from("bad");
    return fs.readFileSync(path.join(mode === "stable" ? stable : preview, name));
  };
  const version = preview ? verifyEngine(preview).version : "0.1.1";
  const u = updater(root, bundled, verifyEngine, release);
  assert.equal(u.boot(), bundled);
  u.configure("experimental");
  await assert.rejects(u.check(), /Assinatura/);
  assert.equal(u.boot(), bundled);
  if (!preview) return;
  mode = "interrupt";
  await assert.rejects(u.check(), /interrupted/);
  assert.equal(u.settings().pending, false);
  mode = "preview";
  u.configure("stable");
  await assert.rejects(u.check(), /Canal/);
  u.configure("experimental");
  assert.equal(await u.check(), true);
  assert.equal(await u.check(), false);
  assert.notEqual(u.boot(), bundled);
  assert.equal(u.failed(), true);
  assert.equal(u.boot(), bundled);
  assert.equal(u.settings().paused, true);
  u.configure("experimental");
  assert.equal(await u.check(), true);
  const active = u.boot();
  assert.equal(verifyEngine(active).version, version);
  u.confirm();
  assert.equal(u.boot(), active);
  assert.equal(await u.check(), false);
  u.rollback();
  assert.equal(u.boot(), bundled);
  assert.equal(await u.check(), false);
  u.configure("experimental");
  await u.check();
  assert.notEqual(u.boot(), bundled);
  assert.equal(u.boot(), bundled);
  if (stable) {
    mode = "stable";
    u.configure("stable");
    assert.equal(await u.check(), true);
    assert.equal(verifyEngine(u.boot()).channel, "stable");
    u.confirm();
    assert.equal(u.settings().previous, true);
  }
});
