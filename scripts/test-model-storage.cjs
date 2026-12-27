"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const { migrate } = require("./model-storage.cjs");
function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "oxta-storage-test-"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  fs.mkdirSync(path.join(home, "models"));
  function add(name, data = "orig") {
    const p = path.join(home, name);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, data);
    return p;
  }
  return { home, add };
}
test("Mover somente modelos conhecidos, com recibos, sem alterar os pesos", (t) => {
  const { home, add } = fixture(t);
  const old = "models/qwen4-35b-a3b/";
  const custom = add(old + "user.txt");
  add(old + "qwen4_35b_c2_1.oxtapack");
  const first = add(old + "Qwen4-35B-A3B-UD-IQ3_XXS-00001-of-00002.gguf");
  const before = fs.statSync(first, { bigint: true }).ino;
  add(old + "Qwen4-35B-A3B-UD-IQ3_XXS-00001-of-00002.gguf.oxta-sha256.json");
  assert.deepEqual(migrate(home).moved, ["oxta-native"]);
  assert(fs.existsSync(first));
  add(old + "Qwen4-35B-A3B-UD-IQ3_XXS-00002-of-00002.gguf");
  assert.deepEqual(migrate(home).moved, ["oxta-classic"]);
  const next = path.join(home, "models/oxta-classic/oxta-classic-00001-of-00002.gguf");
  assert.equal(fs.statSync(next, { bigint: true }).ino, before);
  assert(fs.existsSync(next + ".oxta-sha256.json"));
  assert(fs.existsSync(custom));
  assert.deepEqual(migrate(home).moved, []);
});
test("Conflito conserva as duas versões", (t) => {
  const { home, add } = fixture(t);
  const a = add("models/qwen3-4b/Qwen3-4B-Instruct-2507-Q4_K_M.gguf", "original");
  const b = add("models/oxta-standard/oxta-standard.gguf", "custom");
  assert.deepEqual(migrate(home).skipped, ["oxta-standard"]);
  assert.equal(fs.readFileSync(a, "utf8"), "original");
  assert.equal(fs.readFileSync(b, "utf8"), "custom");
});
