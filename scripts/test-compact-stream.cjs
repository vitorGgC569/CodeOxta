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

for (const downloading of [false, true])
  test(
    downloading
      ? "Compact shows transfer progress, ETA and separate timings"
      : "Compact strips host-only blocks and streams before the next SSE frame",
    { timeout: 10000 },
    async (t) => {
      let request, release;
      let polls = -1;
      const server = http.createServer(async (req, res) => {
        let body = "";
        for await (const data of req) body += data;
        res.setHeader("Content-Type", "application/json");
        if (req.url === "/api/models/prepare") {
          polls = 0;
          return res.end("{}");
        }
        if (req.url === "/api/status")
          return res.end(
            JSON.stringify({
              status: "ok",
              service: manifest.service,
              api_version: manifest.api,
              version: manifest.version,
              phase: "ready",
              active_model: "oxta-compact",
              ...(downloading &&
                (polls < 0
                  ? { phase: "idle", active_model: null }
                  : polls === 0
                    ? {
                        phase: "downloading",
                        message: "Baixando 2.3% · 27/1172 MiB · 25 MiB/s · ~0 min 46 s",
                        downloaded_mb: 27,
                        progress_pct: 2.3,
                        transfer: { stage: "download", connections: 4 },
                      }
                    : {
                        transfer: {
                          stage: "ready",
                          download_ms: 43000,
                          verification_ms: 800,
                          loading_ms: 1500,
                          conversion_ms: 0,
                        },
                      })),
              max_ctx: 32768,
            }),
          );
        if (req.url === "/api/context/budget")
          return res.end(
            JSON.stringify({
              status: "ok",
              prompt_tokens: 80,
              max_ctx: 32768,
              remaining_tokens: 32688,
            }),
          );
        if (req.url !== "/v1/chat/completions") return res.end("{}");
        request = JSON.parse(body);
        res.setHeader("Content-Type", "text/event-stream");
        const frame = (content) =>
          "data: " + JSON.stringify({ choices: [{ delta: { content } }] }) + "\n\n";
        release = () => res.end(frame("! Como posso ajudar? lixo") + "data: [DONE]\n\n");
        res.write(frame("Opa"));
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
      send(1, "session/new", { cwd: root, mcpServers: [] });
      const { sessionId, models, configOptions } = (await next()).result;
      const variants = [
        "OXTA Native",
        "OXTA Reasoning",
        "OXTA Standard",
        "OXTA Compact",
        "OXTA Classic",
        "OXTA Plus",
        "OXTA Atlas",
        "OXTA Image Small",
        "OXTA Image Medium",
        "OXTA Image Large",
        "OXTA Image Native",
      ];
      assert.deepEqual(
        models.availableModels.map((entry) => entry.name),
        variants,
      );
      assert.deepEqual(
        configOptions.find((option) => option.id === "model").options,
        models.availableModels.map(({ modelId, name }) => ({ value: modelId, name })),
      );
      send(2, "session/set_config_option", { sessionId, configId: "model", value: "oxta-compact" });
      await next();
      send(3, "session/set_config_option", { sessionId, configId: "thinking", value: "xhigh" });
      await next();
      send(4, "session/prompt", {
        sessionId,
        prompt: [
          {
            type: "text",
            text: "<user_request>\nOpa\n</user_request>\n\n<t3_code_instructions>\ninternal\n</t3_code_instructions>",
          },
          {
            type: "text",
            text: "<runtime_info>In case you're asked: you are running in T3 Code through the oxtainfer harness.</runtime_info>\n\n<pull_request_linking>notes</pull_request_linking>\nUse `t3_feedback` only when the user asks you to send T3 feedback.",
          },
        ],
      });
      if (downloading) {
        const progress = (await next()).params.update;
        polls = 1;
        assert.equal(progress.sessionUpdate, "agent_thought_chunk");
        assert.match(progress.content.text, /2.3%.*25 MiB\/s.*46 s.*4 conexões/);
        const ready = (await next()).params.update.content.text;
        assert.match(ready, /Download 43.0 s.*Verificação 0.8 s.*Carga 1.5 s/);
        assert.doesNotMatch(ready, /Conversão/);
      }
      const early = (await next()).params.update;
      assert.equal(early.sessionUpdate, "agent_message_chunk");
      assert.equal(early.content.text, "Opa");
      assert.equal(request.messages.at(-1).content, "Opa");
      assert.equal(request.max_tokens, 32);
      assert.equal(request.enable_thinking, false);
      assert.equal(request.reasoning_effort, "off");
      assert.equal(request.tools, undefined);
      release();
      assert.equal((await next()).params.update.content.text, "! Como posso ajudar?");
      assert.equal((await next()).result.stopReason, "end_turn");
    },
  );
