"use strict";
const { contextBridge, ipcRenderer } = require("electron");
const invoke = (action, data) => ipcRenderer.invoke("oxta-voice", action, data);
let activated = false,
  current = null;
let state = { phase: "idle", text: "", model: null, message: "Microfone desligado" };
const listeners = new Set();
ipcRenderer.on("oxta-voice-progress", (_event, message) => {
  if (current && !current.stopping && state.phase === "loading") update("loading", message);
});
window.addEventListener(
  "click",
  (event) => {
    if (event.isTrusted) {
      activated = true;
      setTimeout(() => {
        activated = false;
      }, 0);
    }
  },
  true,
);
function update(phase, message, text = state.text) {
  state = {
    phase,
    message,
    text,
    model: ["idle", "error"].includes(phase) ? null : "stream",
    loaded: phase === "listening",
    backend: "CPU",
  };
  for (const listener of listeners) listener(state);
  return state;
}
function closeInput(run) {
  run.input?.getTracks().forEach((t) => t.stop());
  if (run.processor) {
    run.processor.onaudioprocess = null;
    run.processor.disconnect();
  }
  if (run.ctx && run.ctx.state !== "closed") void run.ctx.close().catch(() => {});
}
function end(run, err) {
  if (current !== run) return state;
  current = null;
  closeInput(run);
  void invoke("stop").catch(() => {});
  return update(err ? "error" : "idle", err || "Microfone desligado");
}
function wave(samples) {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  bytes.set(new TextEncoder().encode("RIFF    WAVEfmt "));
  bytes.set(new TextEncoder().encode("data"), 36);
  for (const [offset, n] of [
    [4, bytes.length - 8],
    [16, 16],
    [24, 16000],
    [28, 32000],
    [40, bytes.length - 44],
  ])
    view.setUint32(offset, n, true);
  for (const [offset, n] of [
    [20, 1],
    [22, 1],
    [32, 2],
    [34, 16],
  ])
    view.setUint16(offset, n, true);
  for (let i = 0; i < samples.length; i++)
    view.setInt16(44 + 2 * i, Math.round(32767 * Math.max(-1, Math.min(1, samples[i]))), true);
  return bytes;
}
function flush(run) {
  const samples = run.samples;
  run.samples = [];
  run.quiet = 0;
  if (samples.length < 2400 || !samples.some((n) => Math.abs(n) > 0.008)) return;
  if (run.pending >= 4) {
    end(run, "Transcrição sobrecarregada. Tente uma frase menor.");
    return;
  }
  run.pending++;
  run.chain = run.chain
    .then(async () => {
      if (current !== run) return;
      const text = await invoke("decode", wave(samples));
      if (typeof text !== "string") throw Error();
      if (current === run && text)
        update(state.phase, state.message, (state.text + " " + text).trim());
    })
    .catch(() => end(run, "Não foi possível transcrever localmente."))
    .finally(() => {
      run.pending--;
    });
}
async function start() {
  if (current || !activated) return state;
  activated = false;
  const run = (current = { chain: Promise.resolve(), samples: [], quiet: 0, pending: 0 });
  update("loading", "OXTA Voz · Verificando pesos (141 MiB no primeiro uso)…", "");
  try {
    if (!(await invoke("prepare")) || current !== run) return state;
    update("ready", "Preparando microfone…");
    const input = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1 },
      video: false,
    });
    run.input = input;
    if (current !== run) {
      closeInput(run);
      return state;
    }
    const ctx = (run.ctx = new AudioContext({ sampleRate: 16000 }));
    const processor = (run.processor = ctx.createScriptProcessor(4096, 1, 1));
    const source = (run.source = ctx.createMediaStreamSource(input));
    processor.onaudioprocess = (event) => {
      if (current !== run || run.stopping) return;
      const data = event.inputBuffer.getChannelData(0);
      run.samples.push(...data);
      run.quiet = data.some((n) => Math.abs(n) > 0.015) ? 0 : run.quiet + 1;
      if (run.samples.length >= 24 * 16000 || (run.quiet >= 3 && run.samples.length > 32000))
        flush(run);
    };
    source.connect(processor);
    // Processor writes no output, keeping the monitor silent.
    processor.connect(ctx.destination);
    input.getAudioTracks()[0].onended = () => {
      if (!run.stopping) end(run, "O microfone foi desconectado.");
    };
    await ctx.resume();
    if (current === run && !run.stopping) update("listening", "Ouvindo");
  } catch {
    end(
      run,
      state.phase === "loading"
        ? "Não foi possível baixar ou verificar o OXTA Voz. Confira a conexão e tente de novo."
        : "Confira a permissão e o dispositivo de microfone do Windows.",
    );
  }
  return state;
}
async function stop() {
  const run = current;
  if (!run || run.stopping) return state;
  run.stopping = true;
  if (state.phase !== "listening") return end(run);
  closeInput(run);
  update("stopping", "Transcrevendo…");
  flush(run);
  await run.chain;
  if (current === run && !state.text) return end(run, "Nenhuma fala detectada.");
  return end(run);
}
if (process.isMainFrame)
  contextBridge.exposeInMainWorld("oxtaVoice", {
    action: (action, mode) =>
      action === "start" && mode === "stream"
        ? start()
        : action === "stop"
          ? stop()
          : Promise.resolve(state),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  });

// A trusted toolbar click may request a dialog, never choose a destination.
if (process.isMainFrame) {
  contextBridge.exposeInMainWorld("oxtaSaveCode", (name, code) => {
    if (!activated) return Promise.reject(new Error("Use o botão Salvar como."));
    activated = false;
    return ipcRenderer.invoke("oxta-save-code", name, code);
  });
}
