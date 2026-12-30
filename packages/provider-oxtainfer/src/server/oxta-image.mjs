// Windows public text-to-image worker. The text daemon and its signed artifacts are independent.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as NodeReadline from "node:readline";
import * as NodeURL from "node:url";

import { assets, nativeAssets, notice } from "./image-sources.mjs";

const bundled = NodeURL.fileURLToPath(new URL("../../../../image/", import.meta.url));
const releaseHash = "65bd0204c7635a6a6cfafd542219bea228b466b0130be514a3c91719510d3baa";
const variants = new Map([
  ["oxta-image-small", "small"],
  ["oxta-image-medium", "medium"],
  ["oxta-image-large", "large"],
  ["oxta-image-native", "native"],
]);
export const isImage = (model) => variants.has(model);
class ImageFailure extends Error {}
function check(ok, message) {
  if (!ok) throw new ImageFailure(message);
}
export function imageOptions(input = {}) {
  const { imageSize = "auto", imageSteps = "20" } = input;
  check(["auto", "512", "1024"].includes(imageSize), "Revise o tamanho da imagem.");
  check(
    typeof imageSteps === "string" &&
      /^[1-9][0-9]{0,2}$/.test(imageSteps) &&
      Number(imageSteps) <= 500,
    "Informe um número inteiro de 1 a 500 passos.",
  );
  return { imageSize, imageSteps };
}
async function exists(file) {
  try {
    return await NodeFSP.stat(file);
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
}
async function hash(file, signal) {
  const h = NodeCrypto.createHash("sha256");
  for await (const part of NodeFS.createReadStream(file, { signal })) h.update(part);
  return h.digest("hex");
}

// Keep incomplete transfers under a separate name, even across restarts.
export async function acquire(file, asset, signal, report) {
  const partial = file + ".part";
  const ready = await exists(file);
  if (ready) {
    check(ready.size === asset.bytes, "Arquivo local incompleto. Verifique os pesos de imagem.");
    // OxtaInfer checks every weight again under a read lease before starting Vulkan.
    if (file.endsWith(".txt"))
      check((await hash(file, signal)) === asset.sha256, "Licença local inválida.");
    return;
  }
  let n = (await exists(partial))?.size ?? 0;
  check(n <= asset.bytes, "Download parcial inválido.");
  const space = await NodeFSP.statfs(NodePath.dirname(file));
  check(
    space.bavail * space.bsize >= asset.bytes - n + 64 * 1024 * 1024,
    "Falta espaço em disco para os pesos da imagem.",
  );
  if (n < asset.bytes) {
    const idle = new AbortController();
    let timer;
    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(() => idle.abort(), 120000);
    };
    reset();
    try {
      const res = await fetch(asset.url, {
        signal: AbortSignal.any([signal, idle.signal]),
        headers: {
          "Accept-Encoding": "identity",
          ...(n ? { Range: "bytes=" + n + "-" } : {}),
        },
      });
      if (res.status === 200) n = 0;
      else
        check(
          res.status === 206 &&
            res.headers.get("content-range") ===
              "bytes " + n + "-" + (asset.bytes - 1) + "/" + asset.bytes,
          "Falha ao retomar o download. Tente novamente.",
        );
      const stream = await NodeFSP.open(partial, n ? "a" : "w");
      try {
        for await (const chunk of res.body) {
          reset();
          n += chunk.length;
          check(n <= asset.bytes, "Download maior que o esperado.");
          await stream.writeFile(chunk);
          report(n, asset.bytes);
        }
        await stream.sync();
      } finally {
        await stream.close();
      }
    } finally {
      clearTimeout(timer);
      idle.abort();
    }
  }
  check(n === asset.bytes, "Download incompleto. Envie novamente para retomar.");
  if ((await hash(partial, signal)) !== asset.sha256) {
    await NodeFSP.unlink(partial);
    throw new ImageFailure(
      "A verificação do download falhou. Envie novamente para baixar uma cópia íntegra.",
    );
  }
  signal.throwIfAborted();
  await NodeFSP.rename(partial, file);
}

export async function lock(home) {
  const file = NodePath.join(home, "generation.lock");
  for (let i = 0; i < 2; i++) {
    try {
      await NodeFSP.writeFile(file, String(process.pid), { flag: "wx" });
      return async () => {
        await NodeFSP.unlink(file);
      };
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
      const pid = Number(await NodeFSP.readFile(file, "utf8"));
      if (Number.isSafeInteger(pid) && pid > 0) {
        try {
          process.kill(pid, 0);
        } catch (err) {
          if (err.code === "ESRCH") {
            await NodeFSP.unlink(file);
            continue;
          }
        }
      }
      break;
    }
  }
  throw new ImageFailure("Já há uma imagem em processamento. Aguarde a conclusão.");
}

async function run(exe, home, variant, args, signal, progress, runtime) {
  signal.throwIfAborted();
  const child = NodeChildProcess.spawn(
    exe,
    [
      "image",
      "--home",
      home,
      "--variant",
      variant,
      ...(runtime ? ["--runtime-dir", runtime, "--adapter", "auto"] : []),
      ...args,
    ],
    {
      cwd: home,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      shell: false,
    },
  );
  let stdout = "",
    side = "",
    low = false,
    bad = false,
    detail = {},
    last = Date.now(),
    stage = "Verificando pesos";
  const abort = () => child.kill();
  signal.addEventListener("abort", abort, { once: true });
  const heartbeat = setInterval(() => {
    if (Date.now() - last >= 20000) progress(stage + " · em andamento", detail);
  }, 25000);
  const update = (text, data) => {
    detail = { ...detail, ...data };
    stage = text;
    last = Date.now();
    progress(text, detail);
  };
  try {
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (part) => {
      stdout += part;
      if (stdout.length > 65536) abort();
    });
    const lines = NodeReadline.createInterface({ input: child.stderr });
    lines.on("line", (line) => {
      if (signal.aborted) return;
      if (/insufficient VRAM|out of memory|allocat.*failed|VK_ERROR_OUT_OF/i.test(line)) low = true;
      if (/mismatch|wrong file size|wrong tensor|incorrect hash/i.test(line)) bad = true;
      const size = /^resolution (\d+)x(\d+)$/.exec(line);
      if (size) {
        side = size[1] + " × " + size[2];
        update("Preparando " + side, { width: Number(size[1]), height: Number(size[2]) });
      }
      const sample = /^sampling (\d+)\/(\d+)$/.exec(line);
      if (sample)
        update(
          sample[1] === sample[2]
            ? "Finalizando PNG"
            : "Gerando " + side + " · " + sample[1] + "/" + sample[2],
          { step: Number(sample[1]), steps: Number(sample[2]) },
        );
    });
    const code = await new Promise((resolve, reject) => {
      child.once("error", reject);
      child.once("close", resolve);
    });
    signal.throwIfAborted();
    check(
      !low || code === 0,
      "VRAM insuficiente. Libere memória da placa de vídeo ou tente 512 × 512.",
    );
    check(
      !bad || code === 0,
      "Falha na integridade dos arquivos locais. Verifique os pesos e o motor.",
    );
    check(
      code === 0,
      "Falha no OXTA Image 2.1. Confira o Vulkan, os arquivos locais e a memória disponível.",
    );
    return JSON.parse(stdout);
  } finally {
    clearInterval(heartbeat);
    signal.removeEventListener("abort", abort);
  }
}

export function requireTextOnly(input) {
  const allowed = ["model", "cwd", "prompt", "options", "signal", "progress", "seconds"];
  if (
    Object.keys(input).some((k) => !allowed.includes(k)) ||
    typeof input.prompt !== "string" ||
    (input.options != null &&
      (typeof input.options !== "object" ||
        Array.isArray(input.options) ||
        Object.keys(input.options).some((k) => !["imageSize", "imageSteps"].includes(k))))
  ) {
    throw new Error("Geração apenas por texto. Remova os anexos.");
  }
}

export async function generateImage(input) {
  requireTextOnly(input);
  const { model, cwd, prompt, options, signal, progress } = input;
  check(isImage(model), "Modelo de imagem desconhecido.");
  const variant = variants.get(model);
  const { imageSize, imageSteps } = imageOptions(options);
  check(
    typeof prompt === "string" &&
      prompt.trim() &&
      !prompt.includes("\0") &&
      Buffer.byteLength(prompt) <= 2048,
    "Descreva a imagem em até 2048 bytes de texto.",
  );
  check(
    // oxlint-disable-next-line t3code/no-global-process-runtime -- standalone Node worker
    process.platform === "win32" && process.env.LOCALAPPDATA,
    "O laboratório de imagem requer Windows local.",
  );
  const home = NodePath.join(process.env.LOCALAPPDATA, "OxtaInfer", "image-lab");
  const weights = NodePath.join(home, "weights");
  const root = bundled;
  const exe = NodePath.join(root, "bin", "oxta-image.exe");
  const runtime = NodePath.join(root, "runtime");
  const seed = NodeCrypto.randomInt(0x100000000);
  const name = model + "-" + NodeCrypto.randomUUID() + ".png";
  const output = NodePath.join(cwd, name);
  let unlock, temp;
  try {
    progress("Verificando OXTA Image 2.1");
    check(
      (await exists(exe)) && (await exists(NodePath.join(runtime, "stable-diffusion.dll"))),
      "O módulo local de imagem ainda não está instalado neste computador.",
    );
    check((await hash(exe, signal)) === releaseHash, "A versão do motor de imagem não confere.");
    await NodeFSP.mkdir(home, { recursive: true });
    check((await exists(cwd))?.isDirectory(), "Escolha uma pasta de trabalho disponível.");
    unlock = await lock(home);
    await NodeFSP.mkdir(weights, { recursive: true });
    if (!(await exists(NodePath.join(weights, "LICENSE-OXTA-Image.txt")))) {
      progress("Baixando licença");
    }
    await acquire(
      NodePath.join(weights, "LICENSE-OXTA-Image.txt"),
      assets["LICENSE-OXTA-Image.txt"],
      signal,
      () => {},
    );
    if (!(await exists(NodePath.join(weights, "Notice.txt")))) {
      await NodeFSP.writeFile(NodePath.join(weights, "Notice.txt"), notice, { flag: "wx" });
    }
    let targetHome = home;
    if (variant === "native") {
      targetHome = NodePath.join(home, "native");
      for (const [relPath, asset] of Object.entries(nativeAssets)) {
        const dest = NodePath.join(targetHome, relPath);
        await NodeFSP.mkdir(NodePath.dirname(dest), { recursive: true });
        let last = -1;
        const label = relPath.startsWith("text_encoder/")
          ? "codificador"
          : relPath.startsWith("vae/")
            ? "decodificador"
            : "modelo";
        if (!(await exists(dest))) progress("Baixando " + label);
        await acquire(dest, asset, signal, (n, total) => {
          const pct = Math.floor((100 * n) / total);
          if (pct !== last) {
            progress("Baixando " + label + " · " + pct + "%", { download: pct });
            last = pct;
          }
        });
      }
    } else {
      const encoderFile = variant === "large" ? "encoder-q8.gguf" : "encoder.gguf";
      const encoderIndex = variant === "large" ? "encoder-q8.oxtapack" : "encoder.oxtapack";
      for (const file of [encoderFile, "vae.safetensors", variant + ".gguf"]) {
        const asset = assets[file];
        let last = -1;
        const label =
          file === encoderFile
            ? "codificador"
            : file === "vae.safetensors"
              ? "decodificador"
              : "modelo";
        if (!(await exists(NodePath.join(weights, file)))) progress("Baixando " + label);
        await acquire(NodePath.join(weights, file), asset, signal, (n, total) => {
          const pct = Math.floor((100 * n) / total);
          if (pct !== last) {
            progress("Baixando " + label + " · " + pct + "%", { download: pct });
            last = pct;
          }
        });
      }
      if (
        !(await exists(NodePath.join(weights, variant + ".oxtapack"))) ||
        !(await exists(NodePath.join(weights, encoderIndex)))
      ) {
        progress("Preparando índices locais");
        await run(exe, home, variant, ["--prepare"], signal, progress);
      }
    }
    progress("Verificando pesos");
    temp = NodePath.join(home, NodeCrypto.randomUUID() + ".png");
    const size =
      imageSize === "auto" ? ["--auto-size"] : ["--width", imageSize, "--height", imageSize];
    const r = await run(
      exe,
      targetHome,
      variant,
      [
        ...size,
        "--seed",
        String(seed),
        "--steps",
        imageSteps,
        "--prompt=" + prompt,
        "--output",
        temp,
      ],
      signal,
      progress,
      runtime,
    );
    const g = r.generation;
    check(
      r.model === "OXTA Image" &&
        r.version === "2.1" &&
        r.variant === variant &&
        g.seed === seed &&
        g.steps === Number(imageSteps) &&
        g.width === g.height &&
        [512, 1024].includes(g.width) &&
        (imageSize === "auto" || String(g.width) === imageSize) &&
        g.prompt_sha256 === NodeCrypto.createHash("sha256").update(prompt).digest("hex") &&
        (await hash(temp, signal)) === r.sha256,
      "O resultado não passou na verificação.",
    );
    signal.throwIfAborted();
    const file = await NodeFSP.open(output, "wx");
    try {
      try {
        await file.writeFile(await NodeFSP.readFile(temp), { signal });
        await file.sync();
        signal.throwIfAborted();
      } finally {
        await file.close();
      }
    } catch (error) {
      await NodeFSP.unlink(output).catch(() => {});
      throw error;
    }
    return { name, side: g.width, height: g.height };
  } catch (e) {
    if (signal.aborted) throw signal.reason;
    if (e instanceof ImageFailure) throw e;
    throw new ImageFailure(
      e.code === "ENOSPC"
        ? "Disco cheio. Libere espaço e tente novamente."
        : e.code === "EACCES"
          ? "Sem acesso à pasta de trabalho. Escolha outra pasta."
          : "Falha ao preparar a imagem. Confira a conexão, a pasta e os arquivos do laboratório.",
    );
  } finally {
    if (temp) await NodeFSP.unlink(temp).catch(() => {});
    if (unlock) await unlock();
  }
}
