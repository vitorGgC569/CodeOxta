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

test(
  "Standard isolates sessions, validates siblings and reuses only complete HTML on explicit save",
  { timeout: 15000 },
  async (t) => {
    const fs = require("node:fs"),
      os = require("node:os");
    const first = fs.mkdtempSync(path.join(os.tmpdir(), "save-block-"));
    t.after(() => fs.rmSync(first, { recursive: true, force: true }));
    const attempts = new Map();
    let pressure = false;
    const prompts = [];
    const calls = [],
      clears = [];
    const html = '<!doctype html>\n<html lang="pt-BR"><body>ação 🍇</body></html>\n';
    const server = http.createServer(async (req, res) => {
      let body = "";
      for await (const part of req) body += part;
      res.setHeader("Content-Type", "application/json");
      if (req.url === "/api/status")
        return res.end(
          JSON.stringify({
            status: "ok",
            service: manifest.service,
            version: manifest.version,
            api_version: manifest.api,
            phase: "ready",
            active_model: "oxta-standard",
            max_ctx: 8192,
          }),
        );
      if (req.url === "/api/context/budget" && pressure && body.length > 5000)
        return res.end(
          JSON.stringify({ exact: true, prompt_tokens: 8120, max_ctx: 8192, remaining_tokens: 56 }),
        );
      if (req.url === "/api/context/budget")
        return res.end(
          JSON.stringify({
            exact: true,
            status: "ok",
            prompt_tokens: 120,
            max_ctx: 8192,
            remaining_tokens: 8056,
          }),
        );
      if (req.url === "/api/sessions/clear")
        clears.push([req.headers["x-oxta-owner"], JSON.parse(body).session_id]);
      if (req.url !== "/v1/chat/completions") return res.end("{}");
      const data = JSON.parse(body);
      prompts.push(data.messages);
      calls.push([req.headers["x-oxta-owner"], data.session_id, data.oxta_structured_tools]);
      const input = data.messages.at(-1).content?.startsWith("A gravação não aconteceu.")
        ? data.messages.at(-2).content
        : data.messages.at(-1).content;
      if (input?.startsWith("Crie retry")) {
        const file = input.split(" ")[1];
        const n = (attempts.get(file) || 0) + 1;
        attempts.set(file, n);
        res.setHeader("Content-Type", "text/event-stream");
        const frame = (packet) => res.write("data: " + JSON.stringify(packet) + "\n\n");
        if (n === 1 || file === "retrybroken.html") {
          const part =
            '<tool_call>{"name":"write_file","arguments":{"path":"' +
            file +
            '","content":"<html></html>}}</tool_call>';
          frame({
            choices: [],
            oxta_delta: {
              phase: "tool_call",
              tool_fragment: part,
              tool_bytes_buffered: Buffer.byteLength(part),
              elapsed_ms: 1000,
              confirmed_tokens_total: 44,
            },
          });
          frame({
            choices: [
              {
                delta: {
                  content:
                    "\n\n[OxtaInfer] JSON da ferramenta inválido na linha 1, coluna 142. Nenhuma ferramenta foi executada.",
                },
                finish_reason: null,
              },
            ],
          });
          frame({
            choices: [{ delta: {}, finish_reason: file === "retrylimit.html" ? "length" : "stop" }],
          });
          return res.end(file === "retrydisconnect.html" ? "" : "data: [DONE]\n\n");
        }
        assert.deepEqual(
          data.tools.map((t) => t.function.name),
          ["write_file"],
        );
        const path = file === "retrychange.html" ? "different.html" : file;
        frame({
          choices: [
            {
              delta: {
                tool_calls: [
                  {
                    index: 0,
                    function: {
                      name: "write_file",
                      arguments: JSON.stringify({ path, content: html }),
                    },
                  },
                ],
              },
              finish_reason: "tool_calls",
            },
          ],
        });
        return res.end("data: [DONE]\n\n");
      }
      let delta = { content: "```html\n" + html + "```\n" };
      if (input === "Mostre o CSS cortado")
        delta = { content: "```css\n.banner{" + " color:red;".repeat(900) + "\n.finalXYZ{" };
      if (data.messages.at(-1).role === "tool") delta = { content: "OK" };
      const invalid = input.includes("dois arquivos");
      if (invalid)
        delta = {
          tool_calls: ["one.txt", "../two.txt"].map((path, index) => ({
            index,
            function: { name: "write_file", arguments: JSON.stringify({ path, content: "no" }) },
          })),
        };
      res.setHeader("Content-Type", "text/event-stream");
      res.end(
        "data: " +
          JSON.stringify({
            choices: [
              {
                delta,
                finish_reason: invalid
                  ? "tool_calls"
                  : input.includes("cortado")
                    ? "length"
                    : "stop",
              },
            ],
          }) +
          "\n\ndata: [DONE]\n\n",
      );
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

    let id = 0;
    async function rpc(method, params) {
      send(++id, method, params);
      let text = "";
      for (;;) {
        const e = await next();
        if (e.id === id) return { ...e.result, text };
        if (e.params.update.sessionUpdate === "agent_message_chunk")
          text += e.params.update.content.text;
      }
    }
    const open = async () => {
      const { sessionId } = await rpc("session/new", { cwd: first, mcpServers: [] });
      await rpc("session/set_model", { sessionId, modelId: "oxta-standard" });
      return sessionId;
    };
    const prompt = (sessionId, text) =>
      rpc("session/prompt", { sessionId, prompt: [{ type: "text", text }] });
    const s = await open();
    await prompt(s, "Mostre o HTML do projeto.");
    const dest = path.join(first, "index.html");
    fs.writeFileSync(dest, "original");
    await prompt(s, "Salve esse HTML como index.html");
    assert.equal(fs.readFileSync(dest, "utf8"), "original");
    const result = await prompt(s, "Salve o HTML anterior como novo.html");
    assert.equal(calls.length, 1);
    assert.match(result.text, /Arquivo verificado/);
    assert.equal(fs.readFileSync(path.join(first, "novo.html"), "utf8"), html);
    assert.equal(calls[0][2], true);
    assert.ok(calls[0][0] && calls[0][1]);
    await prompt(s, "Mostre o HTML cortado do projeto.");
    await prompt(s, "Salve o HTML como parcial.html");
    assert.equal(calls.length, 3);
    assert.equal(fs.existsSync(path.join(first, "parcial.html")), false);
    assert.equal(calls[1][1], calls[0][1]);
    const s2 = await open();
    const invalid = await prompt(s2, "Crie dois arquivos na pasta.");
    assert.match(invalid.text, /inválidos/);
    assert.equal(fs.existsSync(path.join(first, "one.txt")), false);
    assert.notEqual(calls[3][1], calls[0][1]);
    await rpc("session/close", { sessionId: s });
    assert.deepEqual(clears, [calls[0].slice(0, 2)]);
    for (const [file, n] of [
      ["retry.html", 2],
      ["retrychange.html", 2],
      ["retrylimit.html", 1],
      ["retrydisconnect.html", 1],
      ["retrybroken.html", 2],
    ]) {
      await prompt(await open(), "Crie " + file);
      assert.equal(attempts.get(file), n, file);
      assert.equal(fs.existsSync(path.join(first, file)), file === "retry.html");
    }
    assert.equal(fs.existsSync(path.join(first, "different.html")), false);
    assert.equal(fs.readFileSync(path.join(first, "retry.html"), "utf8"), html);
    const reloaded = "restored";
    const load = await rpc("session/load", { sessionId: reloaded, cwd: first, mcpServers: [] });
    assert.equal(load._meta?.oxtaNeedsHistory, true);
    await rpc("session/set_model", { sessionId: reloaded, modelId: "oxta-standard" });
    const history = [
      { role: "user", content: "Crie uma landing page de hortifruti" },
      { role: "assistant", content: "<main>abacaxi</main>" },
      { role: "tool", content: "não reproduza a ferramenta" },
    ];
    const resume = () =>
      rpc("session/prompt", {
        sessionId: reloaded,
        prompt: [{ type: "text", text: "Continue" }],
        _meta: { oxtaHistory: history },
      });
    await resume();
    assert.deepEqual(prompts.at(-1).slice(1, 3), history.slice(0, 2));
    assert.equal(prompts.at(-1).length, 4);
    await resume();
    assert.equal(prompts.at(-1).filter((m) => m.content.includes("abacaxi")).length, 1);
    const empty = await open();
    const count = prompts.length;
    assert.match((await prompt(empty, "continue")).text, /histórico|contexto/i);
    assert.equal(prompts.length, count);
    const cut = await prompt(empty, "Mostre o CSS cortado");
    assert.equal(cut.stopReason, "max_tokens");
    assert.equal(cut._meta?.oxtaCanContinue, true);
    assert.match(cut.text, /\x60\x60\x60\n\n\*\*Limite/);
    const again = "cold-after-length";
    await rpc("session/load", { sessionId: again, cwd: first, mcpServers: [] });
    await rpc("session/set_model", { sessionId: again, modelId: "oxta-standard" });
    await rpc("session/prompt", {
      sessionId: again,
      prompt: [{ type: "text", text: "Continue" }],
      _meta: {
        oxtaHistory: [
          { role: "user", content: "Mostre o CSS cortado" },
          { role: "assistant", content: cut.text },
        ],
      },
    });
    assert.ok(prompts.at(-1)[2].content.endsWith(".finalXYZ{"));
    assert.ok(!prompts.at(-1)[2].content.includes("Limite desta resposta"));
    pressure = true;
    await prompt(empty, "continue");
    const tail = prompts.at(-1);
    assert.equal(tail[1].content, "Mostre o CSS cortado");
    assert.ok(tail[2].content.endsWith(".finalXYZ{"));
    assert.ok(tail[2].content.length < 4800);
    assert.equal(tail.length, 4);
    await prompt(empty, "Compactar e continuar");
    assert.equal(prompts.at(-1)[1].content, "Mostre o CSS cortado");
  },
);
