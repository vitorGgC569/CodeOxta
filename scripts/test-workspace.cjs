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
  "Workspace follows the selected PC directory, returns verified paths and rejects silent redirects",
  { timeout: 10000 },
  async (t) => {
    const fs = require("node:fs");
    const os = require("node:os");
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "codeoxta-test-"));
    const first = path.join(tmp, "scratch"),
      folder = path.join(tmp, "pasta de teste");
    fs.mkdirSync(first);
    fs.mkdirSync(folder);
    t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
    let request,
      n = 0;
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
      const delta =
        n++ === 0
          ? {
              tool_calls: [
                {
                  index: 0,
                  id: "write1",
                  type: "function",
                  function: {
                    name: "write_file",
                    arguments: JSON.stringify({
                      path: "notas.txt",
                      content: "Poema em português.",
                    }),
                  },
                },
              ],
            }
          : { content: "Pronto." };
      res.end(
        "data: " +
          JSON.stringify({
            choices: [
              {
                delta,
                finish_reason: delta.tool_calls ? "tool_calls" : n === 3 ? "length" : "stop",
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
    send(1, "session/new", { cwd: first, mcpServers: [] });
    const { sessionId } = (await next()).result;
    const prompt = async (id, text) => {
      send(id, "session/prompt", { sessionId, prompt: [{ type: "text", text }] });
      let response = "",
        usage = false;
      for (let i = 0; i < 35; i++) {
        const e = await next();
        if (e.params?.update?.sessionUpdate === "usage_update") {
          assert.equal(e.params.update.size, 32768);
          assert.equal(e.params.update.used, 80);
          usage = true;
        }
        if (e.id === id) {
          if (id >= 8) assert.ok(usage);
          assert.equal(e.result.stopReason, id === 8 ? "max_tokens" : "end_turn");
          return response;
        }
        if (e.params.update.sessionUpdate === "agent_message_chunk")
          response += e.params.update.content.text;
      }
      assert.fail("too many events");
    };
    assert.ok((await prompt(2, "E onde é o seu workspace atual?")).includes(first));
    const text = "Escreva um poema em txt nessa pasta:\n\n" + folder + "\n\nCrie notas.txt";
    assert.ok((await prompt(3, text)).includes("Não gravei"));
    assert.equal(n, 0);
    assert.equal(fs.readdirSync(first).length, 0);
    send(4, "session/resume", { cwd: folder, sessionId, mcpServers: [] });
    assert.equal((await next()).id, 4);
    assert.ok((await prompt(5, "Qual é o seu workspace atual?")).includes(folder));
    const answer = await prompt(6, text);
    const target = path.join(folder, "notas.txt");
    assert.ok(answer.includes(target));
    assert.equal(fs.readFileSync(target, "utf8"), "Poema em português.");
    assert.equal(fs.readdirSync(first).length, 0);
    assert.ok(request.messages[0].content.includes(JSON.stringify(folder)));
    assert.ok(request.messages.at(-1).content.includes(target));
    assert.ok((await prompt(7, "Salve em " + path.join(first, "fora.txt"))).includes("Não gravei"));
    assert.equal(n, 2);
    assert.match(await prompt(8, "Descreva o poema"), /Limite desta resposta/);
    assert.match(await prompt(9, "Compactar e continuar"), /Contexto reduzido/);
    assert.equal(request.messages[1].content, "Descreva o poema");
    assert.equal(request.messages[2].content, "Pronto.");
    assert.match(request.messages[3].content, /Continue o pedido/);
    assert.equal(request.messages.length, 4);
  },
);
