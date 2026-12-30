"use strict";

const fs = require("node:fs");
const path = require("node:path");

exports.default = async function afterPack(context) {
  const src = path.join(process.env.CODEOXTA_PORTABLE_DIR, "node_modules");
  const dst = path.join(context.appOutDir, "resources", "payload", "node_modules");
  if (!fs.existsSync(src)) {
    throw new Error(`afterPack: missing source node_modules at ${src}`);
  }
  fs.rmSync(dst, { recursive: true, force: true });
  fs.cpSync(src, dst, { recursive: true, dereference: true });
  const gate = process.env.CODEOXTA_PUBLIC_GATE;
  const payload = path.dirname(dst);
  if (!gate || !process.env.CODEOXTA_PUBLIC_SEAL) throw Error("Missing Public verification");
  const hash = require(gate).payload(payload);
  if (hash !== process.env.CODEOXTA_PUBLIC_SEAL.toLowerCase())
    throw Error("Public payload changed");
  console.log(`  • afterPack: copied runtime node_modules -> ${dst}`);
};
