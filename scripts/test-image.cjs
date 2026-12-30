const test = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const crypto = require("node:crypto");
const http = require("node:http");
const readline = require("node:readline");
const { once } = require("node:events");
const folder = path.join(__dirname, "../packages/provider-oxtainfer/src/server");
const image = import("../packages/provider-oxtainfer/src/server/oxta-image.mjs");
const sha = (bytes) => crypto.createHash("sha256").update(bytes).digest("hex");

async function temp(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "oxta-img-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
}

test("strict image ids and controls", async () => {
  const { imageOptions, isImage } = await image;
  assert.ok(
    isImage("oxta-image-small") &&
      isImage("oxta-image-medium") &&
      isImage("oxta-image-large") &&
      isImage("oxta-image-native"),
  );
  assert.equal(isImage("oxta-image-pro"), false);
  assert.equal(isImage("oxta-video-medium"), false);
  assert.deepEqual(imageOptions({ imageSeed: "42" }), { imageSize: "auto", imageSteps: "20" });
  for (const imageSteps of ["1", "10", "20", "30", "50", "500"])
    assert.equal(imageOptions({ imageSteps }).imageSteps, imageSteps);
  for (const malformed of [
    { imageSize: "2048" },
    ...["", 0, 50, true, "0", "501", "001", "3.1", "-1", "1e2"].map((imageSteps) => ({
      imageSteps,
    })),
  ])
    assert.throws(() => imageOptions(malformed));
});

test("downloads resume, reject a false range and fail closed on corruption", async (t) => {
  const { acquire } = await image;
  const cwd = await temp(t),
    file = path.join(cwd, "weight"),
    payload = Buffer.from("0123456789");
  let requests = 0,
    wrong = false;
  const server = http.createServer((req, res) => {
    requests++;
    if (req.headers.range === "bytes=4-") {
      res.writeHead(206, { "Content-Range": wrong ? "bytes 5-9/10" : "bytes 4-9/10" });
      res.end(payload.subarray(4));
    } else res.end(payload);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const asset = {
    url: "http://127.0.0.1:" + server.address().port,
    sha256: sha(payload),
    bytes: 10,
  };
  const signal = new AbortController().signal;
  await fs.writeFile(file + ".part", payload.subarray(0, 4));
  wrong = true;
  await assert.rejects(
    acquire(file, asset, signal, () => {}),
    /retomar/,
  );
  wrong = false;
  await acquire(file, asset, signal, () => {});
  assert.deepEqual(await fs.readFile(file), payload);
  await acquire(file, asset, signal, () => {});
  assert.equal(requests, 2);
  await assert.rejects(
    acquire(file + "-bad", { ...asset, sha256: "0".repeat(64) }, signal, () => {}),
    /verificação/,
  );
  await assert.rejects(fs.stat(file + "-bad"));
  await assert.rejects(acquire(file + "-abort", asset, AbortSignal.abort(), () => {}));
  await assert.rejects(fs.stat(file + "-abort"));
});

async function start(t, cwd, live = false) {
  let bridge =
    live && process.env.OXTA_IMAGE_PACKAGE
      ? path.join(process.env.OXTA_IMAGE_PACKAGE, "packages/provider-oxtainfer/src/server")
      : folder;
  if (!live) {
    bridge = path.join(cwd, "packages/provider-oxtainfer/src/server");
    await fs.mkdir(bridge, { recursive: true });
    for (const file of [
      "oxta-image.mjs",
      "image-sources.mjs",
      "oxtainfer-acp-agent.mjs",
      "verify-engine.cjs",
    ])
      await fs.copyFile(path.join(folder, file), path.join(bridge, file));
    const lab = path.join(cwd, "OxtaInfer", "media-lab");
    await fs.mkdir(lab, { recursive: true });
    await fs.writeFile(path.join(lab, "enabled-v1"), "test");
    await fs.writeFile(path.join(bridge, "local-edit-v1"), "test");
  }
  const p = spawn(process.execPath, [path.join(bridge, "oxtainfer-acp-agent.mjs")], {
    cwd: live ? bridge : folder,
    windowsHide: true,
    env: {
      ...process.env,
      CODEOXTA_VIDEO_LAB: "1",
      LOCALAPPDATA: live ? process.env.LOCALAPPDATA : cwd,
      OXTAINFER_DAEMON_URL: "http://127.0.0.1:1",
    },
  });
  t.after(async () => {
    if (p.exitCode === null && p.signalCode === null) {
      const done = once(p, "close");
      p.kill();
      await done;
    }
  });
  const lines = readline.createInterface({ input: p.stdout })[Symbol.asyncIterator]();
  let id = 0;
  const send = (message) => p.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n");
  async function call(method, params = {}, onEvent = () => {}) {
    send({ method, id: ++id, params });
    const events = [];
    while (true) {
      const line = await lines.next();
      assert.equal(line.done, false);
      assert.doesNotMatch(line.value, /qwen[ _-]?image/i);
      const msg = JSON.parse(line.value);
      if (msg.id === id) {
        if (msg.error) throw Error(msg.error.message);
        return { events, ...msg.result };
      }
      const update = msg.params.update;
      events.push(update);
      onEvent(update);
    }
  }
  await call("initialize", { protocolVersion: 1 });
  const { sessionId, models } = await call("session/new", { cwd, mcpServers: [] });
  const ids = models.availableModels
    .map((m) => m.modelId)
    .filter((id) => /^oxta-(image|video)-/.test(id));
  assert.deepEqual(ids.sort(), [
    "oxta-image-large",
    "oxta-image-medium",
    "oxta-image-native",
    "oxta-image-small",
  ]);
  const set = (configId, value) =>
    call("session/set_config_option", { sessionId, configId, value });
  const prompt = (text, progress) =>
    call("session/prompt", { sessionId, prompt: [{ type: "text", text }] }, progress);
  const cancel = () => send({ method: "session/cancel", params: { sessionId } });
  return { call, set, prompt, sessionId, cancel };
}

test(
  "ACP exposes both images, rejects bad input, missing engine and cancellation",
  { timeout: 15000 },
  async (t) => {
    const cwd = await temp(t);
    const { call, sessionId, set, prompt, cancel } = await start(t, cwd, false);
    await set("model", "oxta-image-small");
    await assert.rejects(set("oxtaImage", '{"imageSize":"4096"}'), /Revise/);
    await assert.rejects(prompt("a".repeat(2049)), /2048/);
    await assert.rejects(prompt("um barco"), /instalado/);
    await set("model", "oxta-image-medium");
    const lab = path.join(cwd, "image");
    await fs.mkdir(path.join(lab, "runtime"), { recursive: true });
    await fs.mkdir(path.join(lab, "bin"));
    await fs.writeFile(path.join(lab, "runtime/stable-diffusion.dll"), "fixture");
    await fs.writeFile(path.join(lab, "bin/oxta-image.exe"), Buffer.alloc(4 * 1024 * 1024));
    await assert.rejects(prompt("barco"), /versão/);
    assert.equal(
      (
        await prompt("barco", (e) => {
          if (e.sessionUpdate === "tool_call") cancel();
        })
      ).stopReason,
      "cancelled",
    );
    assert.ok(!(await fs.readdir(cwd)).some((x) => x.endsWith(".png")));
    await call("session/close", { sessionId });
  },
);

test(
  "live RX 7600 ACP random PNG and cancellation",
  { skip: !process.env.OXTA_IMAGE_VALIDATION_DIR, timeout: 1800000 },
  async (t) => {
    const base = process.env.OXTA_IMAGE_VALIDATION_DIR;
    const cwd = await fs.mkdtemp(path.join(base, "acp-"));
    const { set, prompt, cancel, call, sessionId } = await start(t, cwd, true);
    const text =
      "A small charming blue ceramic octopus sculpture on an oak desk beside a bright yellow lemon. Sunlight from a window, handmade glaze, warm cream background, editorial product photography, detailed, square composition.";
    await set("model", "oxta-image-small");
    await set("oxtaImage", JSON.stringify({ imageSize: "512", imageSteps: "500" }));
    let cancelledAt;
    const cancelled = await prompt(text, (e) => {
      if (e.title?.startsWith("Gerando ") && e.title.endsWith(" · 1/500")) {
        cancelledAt = e.title;
        cancel();
      }
    });
    assert.equal(cancelled.stopReason, "cancelled");
    assert.ok(cancelledAt);
    console.log("Cancelled after step 1", cancelledAt);
    const side = process.env.OXTA_IMAGE_VALIDATION_SIDE ?? "512";
    assert.ok(["512", "1024"].includes(side));
    assert.equal((await fs.readdir(cwd)).length, 0);
    for (const variant of ["small", "medium"]) {
      const model = "oxta-image-" + variant;
      await set("model", model);
      await set("oxtaImage", JSON.stringify({ imageSize: side, imageSteps: "3" }));
      const result = await prompt(text, (e) => {
        if (e.title) console.log(model, e.title);
      });
      assert.equal(result.stopReason, "end_turn");
      assert.ok(result.events.some((e) => e.title?.endsWith(" · 1/3")));
      const events = result.events;
      assert.equal(new Set(events.filter((e) => e.toolCallId).map((e) => e.toolCallId)).size, 1);
      const reply = events.at(-1).content.text;
      assert.equal(reply.split("\n\n")[1], side + " × " + side);
      assert.doesNotMatch(reply, /Seed|passos/);
      assert.equal((reply.match(/\.png/g) ?? []).length, 1);
      const name = /!\[OXTA Image \w+\]\(\.\/(oxta-image-[\w-]+\.png)\)/.exec(
        events.at(-1).content.text,
      )[1];
      assert.ok(name.startsWith(model));
      assert.doesNotMatch(reply, /qwen/i);
      const data = await fs.readFile(path.join(cwd, name));
      assert.equal(data.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
      assert.equal(data.readUInt32BE(16), Number(side));
      assert.equal(data.readUInt32BE(20), Number(side));
      console.log("PASS", name, sha(data));
    }
    await call("session/close", { sessionId });
  },
);

test("Public rejects non-text parts with both legacy markers present", async (t) => {
  const cwd = await temp(t);
  const { sessionId, set, call, prompt } = await start(t, cwd);
  for (const id of [
    "oxta-video-small",
    "oxta-video-medium",
    "oxta-video-edit",
    "oxta-video-studio",
  ])
    await assert.rejects(set("model", id), /desconhecido/);
  for (const id of [
    "oxta-image-small",
    "oxta-image-medium",
    "oxta-image-large",
    "oxta-image-native",
  ]) {
    await set("model", id);
    await assert.rejects(set("oxtaVideoInput", "local.webm"), /indisponível/);
    const text = { type: "text", text: "barco" };
    for (const item of [
      "image",
      "audio",
      "resource",
      "resource_link",
      "file",
      "video",
      "unknown",
      "text",
    ]) {
      await assert.rejects(
        call("session/prompt", {
          sessionId,
          prompt: [text, { type: item, data: "AA==", text: "file:///x" }],
        }),
        /apenas por texto/,
      );
    }
    await assert.rejects(
      call("session/prompt", { sessionId, prompt: [text], attachments: [{}] }),
      /apenas por texto/,
    );
    await assert.rejects(prompt("barco"), /instalado|Windows/);
  }
});
test("workers reject references even when called directly", async () => {
  const { generateImage } = await image;
  for (const extra of [
    { reference: Buffer.from("x") },
    { file: "a" },
    { attachments: [{}] },
    { options: { videoInput: "a" } },
  ])
    await assert.rejects(generateImage({ prompt: "a", ...extra }), /apenas por texto/);
});
