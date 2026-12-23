"use strict";
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const key = crypto.createPublicKey({
  format: "jwk",
  key: {
    kty: "RSA",
    e: "AQAB",
    n: "zwgNBzWADkEkb3DbvubTgfbKxE-i-kZAb2ZP3CpCaMm0tfrFZ7xnkmHNLYHrGyMjLhTGfCNb0qQpaKUyTvFwXZqEEVAoOilhJzWmW5lPzbKFHLuSsUvV0UR4jSjqPjT5cRROLYBRiVshfnl32bVbgcp3WoEI89vxEdGvcd5WZDKqo_ABlz3JAXg8nIj52lfy3-pMWdjotoC-GxTZUU-CnKsR4Mizok03cpcxCiVjmE7iuQWl1leb316-pDTrUgu6FYh_tzZOHjtGUXQ7YFoMEGIAT-6ROvrUYJaDerIjcQ8gCigOYeSyjL1kQ-qhcLQj6zGE0nnZwdAmwwl4TMGtO_iewrafYZlYKHPrS45PdXQlqk-pbWyQkPc7YPINkdkwZmBMByqtZEkFux99VjCUKuMbE57y-TjHVheK0ECNuvZZeEaQ5PC_MJXILUp9Gvsfc0b8PAUN1IYZ8hW-A2lyDrCtZj3tuAZgaMs2NR8_Lejqg8OOy9Vsc5YY7QkTJ6PJ",
  },
});

function verifyEngine(binDir, { manifestOnly = false } = {}) {
  const raw = fs.readFileSync(path.join(binDir, "oxtainfer.json"));
  const signature = Buffer.from(
    fs.readFileSync(path.join(binDir, "oxtainfer.sig"), "ascii").trim(),
    "base64",
  );
  if (!crypto.verify("RSA-SHA256", raw, key, signature)) {
    throw new Error("Assinatura do manifesto OxtaInfer inválida.");
  }
  const manifest = JSON.parse(raw.toString("utf8"));
  if (
    manifest.service !== "oxtainfer" ||
    manifest.api !== 1 ||
    manifest.platform !== "win32-x64" ||
    manifest.file !== "oxtainfer-cli.exe" ||
    !/^\d+\.\d+\.\d+$/.test(manifest.version)
  ) {
    throw new Error("Versão do OxtaInfer incompatível.");
  }
  if (manifestOnly) return manifest;
  const data = fs.readFileSync(path.join(binDir, manifest.file));
  if (
    data.length !== manifest.bytes ||
    crypto.createHash("sha256").update(data).digest("hex") !== manifest.sha256
  ) {
    throw new Error("OxtaInfer alterado ou incompleto. Reinstale o pacote.");
  }
  return manifest;
}

function checkDaemon(status, manifest) {
  if (
    status?.status !== "ok" ||
    status.service !== manifest.service ||
    status.api_version !== manifest.api ||
    status.version !== manifest.version
  ) {
    throw new Error(
      "Serviço incompatível na porta configurada. Encerre a versão anterior do OxtaInfer.",
    );
  }
}

module.exports = { verifyEngine, checkDaemon };

if (require.main === module) {
  const binDir = process.argv[2];
  const manifest = verifyEngine(binDir);
  if (process.argv.includes("--package")) {
    const files = fs.readdirSync(binDir, { withFileTypes: true });
    const allowed = [manifest.file, "oxtainfer.json", "oxtainfer.sig"];
    if (
      files.length !== allowed.length ||
      files.some((f) => !f.isFile() || !allowed.includes(f.name))
    ) {
      throw new Error("Conteúdo inesperado em bin.");
    }
  }
  if (process.argv.includes("--ready")) {
    const { setTimeout: delay } = require("node:timers/promises");
    (async () => {
      const deadline = Date.now() + 20000;
      while (Date.now() < deadline) {
        const res = await fetch("http://127.0.0.1:8080/api/status", {
          signal: AbortSignal.timeout(1200),
        }).catch(() => null);
        if (res) {
          if (!res.ok) throw new Error("Porta 8080 ocupada.");
          checkDaemon(await res.json(), manifest);
          return;
        }
        await delay(250);
      }
      throw new Error("OxtaInfer não iniciou em 20 segundos.");
    })().catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    });
  }
}
