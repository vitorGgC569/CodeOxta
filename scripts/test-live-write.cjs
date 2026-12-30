"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const http = require("node:http");
const { once } = require("node:events");
const path = require("node:path");
const { spawn } = require("node:child_process");
const readline = require("node:readline");
const root = path.resolve(__dirname, "..");
const manifest = require("../bin/oxtainfer.json");

const fs = require("node:fs");
const os = require("node:os");
for (const mode of ["json", "xml", "cancel", "length", "disconnect"]) {
  test("Live file preview / " + mode, { timeout: 10000 }, async (t) => {
    const first = fs.mkdtempSync(path.join(os.tmpdir(), "oxta-preview-"));
    t.after(() => fs.rmSync(first, { recursive: true, force: true }));
    const target = path.join(first, "index.html");
    const content = '<script>alert("ação!")</script>\n🚀';
    let request,
      n = 0,
      finish;
    const server = http.createServer(async (req, res) => {
      let body = "";
      for await (const data of req) body += data;
      res.setHeader("Content-Type", "application/json");
      if (req.url === "/api/status")
        return res.end(
          JSON.stringify({
            status: "ok",
            service: manifest.service,
            api_version: manifest.api,
            version: manifest.version,
            phase: "ready",
            active_model: "qwen4-35b-a3b",
            adapter_name: "Test GPU",
            max_ctx: 32768,
          }),
        );
      if (req.url === "/api/context/budget")
        return res.end(
          JSON.stringify({
            status: "ok",
            exact: true,
            prompt_tokens: 80,
            max_ctx: 32768,
            remaining_tokens: 32688,
          }),
        );
      if (req.url !== "/v1/chat/completions") return res.end("{}");
      request = JSON.parse(body);
      res.setHeader("Content-Type", "text/event-stream");

      const sendFrame = (payload) => res.write("data: " + JSON.stringify(payload) + "\n\n");
      if (n++) {
        sendFrame({
          choices: [{ delta: { content: "OK" }, finish_reason: "stop" }],
          oxta_stats: { gen_tokens: mode === "json" ? 65 : 64, decode_tok_per_s: 4.85 },
        });
        return res.end("data: [DONE]\n\n");
      }
      const fields = { path: "index.html", content };
      const pieces =
        mode === "xml"
          ? [
              "<tool_call>\n<function=write_file>\n<parameter=path>\nindex.html\n</parameter>\n<parameter=content>\n<script>",
              content.slice(8) + "\n</param",
              "eter>\n</function>\n</tool_call>",
            ]
          : [
              '<tool_call>{"name":"write_file","arguments":{"path":"index.html","content":"<script>alert(\\',
              '"a\\u00e',
              '7ão!\\")</script>\\n🚀"}}</tool_call>',
            ];
      let size = 0;
      for (const [i, part] of pieces.entries()) {
        size += Buffer.byteLength(part);
        sendFrame({
          choices: [{ delta: {}, finish_reason: null }],
          oxta_delta: {
            phase: "tool_call",
            tool_fragment: part,
            tool_bytes_buffered: size,
            confirmed_tokens_total: 10 + i * 6,
            elapsed_ms: 500 + i * 300,
          },
        });
      }
      finish = () => {
        sendFrame({
          choices: [
            {
              delta: {
                tool_calls: [
                  {
                    index: 0,
                    type: "function",
                    function: { name: "write_file", arguments: JSON.stringify(fields) },
                  },
                ],
              },
              finish_reason: mode === "length" ? "length" : "tool_calls",
            },
          ],
        });
        res.end(mode === "disconnect" ? "" : "data: [DONE]\n\n");
      };
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const child = spawn(
      process.execPath,
      [path.join(root, "packages/provider-oxtainfer/src/server/oxtainfer-acp-agent.mjs")],
      {
        windowsHide: true,
        stdio: ["pipe", "pipe", "inherit"],
        env: {
          ...process.env,
          LOCALAPPDATA: first,
          OXTAINFER_DAEMON_URL: "http://127.0.0.1:" + server.address().port,
          OXTAINFER_BINARY_PATH: path.join(root, "bin/oxtainfer-cli.exe"),
        },
      },
    );
    t.after(() => {
      child.kill();
      server.close();
      server.closeAllConnections();
    });
    const lines = readline.createInterface({ input: child.stdout })[Symbol.asyncIterator]();
    const send = (id, method, params) =>
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    const next = async () => {
      const result = await lines.next();
      assert.equal(result.done, false);
      const event = JSON.parse(result.value);
      assert.equal(event.error, undefined);
      return event;
    };
    send(1, "session/new", { cwd: first, mcpServers: [] });
    const { sessionId } = (await next()).result;

    send(2, "session/prompt", {
      sessionId,
      prompt: [{ type: "text", text: "Crie index.html na pasta de trabalho." }],
    });
    const updates = [];
    const counts = [];
    let answer = "",
      id,
      previews = 0;
    for (;;) {
      const e = await next();
      if (e.id === 2) {
        assert.equal(
          e.result.stopReason,
          mode === "cancel" ? "cancelled" : mode === "length" ? "max_tokens" : "end_turn",
        );
        break;
      }
      const u = e.params.update;
      if (u.sessionUpdate === "usage_update") counts.push(u._meta.oxtaConfirmed);
      if (u.sessionUpdate === "agent_message_chunk") answer += u.content.text;
      if (u.sessionUpdate === "agent_thought_chunk")
        assert.doesNotMatch(u.content.text, /Preparando (?:write_file|ferramenta)/);
      if (!u.toolCallId) continue;
      id ??= u.toolCallId;
      assert.equal(u.toolCallId, id);
      updates.push(u);
      const view = u.rawInput;
      if (view?.oxtaPreview === 1) {
        assert.equal(request.oxta_tool_preview, true);
        assert.equal(fs.existsSync(target), false);
        assert.equal(view.file, "index.html");
        assert.ok(content.startsWith(view.snippet), view.snippet);
        if (++previews === 3) {
          assert.equal(view.rate, 20);
          assert.equal(view.tokens, 22);
          assert.equal(view.remaining, 32666);
          assert.equal(view.snippet, content);
          if (mode === "cancel") send(null, "session/cancel", { sessionId });
          else finish();
        }
      }
    }
    const { readSpeeds } =
      await import("../packages/provider-oxtainfer/src/server/recommendations.ts");
    const endpoint = "http://127.0.0.1:" + server.address().port;
    const speeds = await readSpeeds(first, endpoint, manifest.version, "Test GPU");
    if (mode === "json") {
      assert.deepEqual([...speeds], [["oxta-native", { rate: 4.85, count: 1 }]]);
      assert.equal((await readSpeeds(first, endpoint, manifest.version, "Other GPU")).size, 0);
      const saved = JSON.parse(
        fs.readFileSync(path.join(first, "CodeOxta", "model-rates", "oxta-native.json"), "utf8"),
      );
      assert.deepEqual(Object.keys(saved.samples[0]).sort(), ["at", "rate"]);
    } else assert.equal(speeds.size, 0);
    assert.equal(previews, 3);
    assert.equal(updates.filter((u) => u.sessionUpdate === "tool_call").length, 1);
    if (mode === "json" || mode === "xml") {
      assert.equal(updates.at(-1).status, "completed");
      assert.ok(counts.includes(10) && counts.includes(22));
      assert.equal(fs.readFileSync(target, "utf8"), content);
      assert.match(answer, /file:\/\/\//);
    } else {
      assert.equal(updates.at(-1).status, "failed");
      assert.equal(fs.existsSync(target), false);
    }
  });
}
