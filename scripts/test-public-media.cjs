const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { createHash } = require("node:crypto");
const gate = require("./public-media.cjs");

test("Research files and code are forbidden at any depth", () => {
  for (const file of [
    "RESEARCH_ONLY",
    "media-lab/sub/asset.png",
    "video-lab/weights/a",
    "vision.gguf",
    "enabled-v1",
    "local-edit-v1",
    "image-edit.exe",
    "video-photo.exe",
    "w.SAFETENSORS",
  ])
    assert.throws(() => gate.inspect("apps/dist/sub/" + file), /Public bloqueado/);
  for (const text of [
    "localLab=true",
    "--image-stdin",
    "--edit-stdin",
    "oxta-video-edit",
    "oxta-video-studio",
    "vision.gguf",
  ])
    assert.throws(() => gate.inspect("a/b/c.mjs", text), /Public bloqueado/);
  assert.throws(
    () => gate.prePush("refs/heads/bad unknown refs/heads/bad unknown"),
    /ref inválida/,
  );
});

test("synthetic inventory requires current client, server, pins and exact tree", (t) => {
  // Tiny, isolated stand-ins. No compiled app or installer is created.
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "public-policy-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, "sample");
  function write(file, body = "stub") {
    const full = path.join(dir, file);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, body);
    return full;
  }
  const pinned = "image/bin/oxta-image.exe";
  const hash = createHash("sha256").update("stub").digest("hex");
  fs.copyFileSync(require.resolve("./public-media.cjs"), path.join(root, "policy.cjs"));
  fs.writeFileSync(
    path.join(root, "public-media.sha256.json"),
    JSON.stringify({ payload: { [pinned]: hash } }),
  );
  const { payload } = require(path.join(root, "policy.cjs"));
  write(pinned);
  for (const lib of ["msvcp140.dll", "vcruntime140.dll", "vcruntime140_1.dll", "vcomp140.dll"]) {
    write("image/bin/" + lib);
    write("voice/" + lib);
  }
  write("apps/server/dist/client/index.html");
  write("apps/server/dist/bin.mjs", "OXTA_PUBLIC_TEXT_ONLY");
  assert.throws(() => payload(dir, true), /desatualizado/);
  write("apps/server/dist/client/chunks/x.js", "oxta-media-public-v1");
  assert.equal(payload(dir, true), payload(dir));
  assert.throws(() => payload(dir, true), /EEXIST/);
  for (const [file, body, re] of [
    ["image/bin/unexpected.dll", "stub", /bloqueado/],
    ["node_modules/sub/nested/a.mjs", "video-photo.exe", /Research/],
    ["apps/server/dist/client/extra.js", "referenceBytes", /Research/],
    ["apps/server/dist/private.zip", "stub", /bloqueado/],
    ["extras/unexpected.dll", "stub", /bloqueado/],
    ["extras/renamed.exe", "stub", /bloqueado/],
    ["extra.txt", "changed", /inventário/],
  ]) {
    const f = write(file, body);
    assert.throws(() => payload(dir), re);
    fs.unlinkSync(f);
  }
  const link = path.join(dir, "link");
  // oxlint-disable-next-line t3code/no-global-process-runtime -- standalone Node test
  fs.symlinkSync(root, link, process.platform === "win32" ? "junction" : "dir");
  try {
    assert.throws(() => payload(dir), /link/);
  } finally {
    fs.unlinkSync(link);
  }
  write(pinned, "altered");
  assert.throws(() => payload(dir), /alterado/);
  write(pinned);
  fs.unlinkSync(path.join(dir, "apps/server/dist/client/index.html"));
  assert.throws(() => payload(dir), /desatualizado/);
});

test("Public media pins match both runtime paths and trusted binaries", () => {
  const pins = require("./public-media.sha256.json");
  for (const [name, sha] of Object.entries(pins.payload)) {
    if (name.startsWith("image/runtime/")) continue;
    const source = name.replace(
      /^image\/bin\/oxta-(image|video)\.exe$/,
      "packaging/$1/oxta-$1.exe",
    );
    assert.equal(pins.source[source], sha);
  }
  for (const mode of ["image"]) {
    const worker = fs.readFileSync(
      path.join(__dirname, "../packages/provider-oxtainfer/src/server/oxta-" + mode + ".mjs"),
      "utf8",
    );
    assert.ok(worker.includes(pins.payload["image/bin/oxta-" + mode + ".exe"]));
  }
});
