"use strict";

const fs = require("node:fs");
const path = require("node:path");

exports.default = async function afterPack(context) {
  const src = path.resolve(
    __dirname,
    "..",
    "..",
    "dist-friend",
    "CodeOxta-Portable",
    "node_modules",
  );
  const dst = path.join(context.appOutDir, "resources", "payload", "node_modules");
  if (!fs.existsSync(src)) {
    throw new Error(`afterPack: missing source node_modules at ${src}`);
  }
  fs.rmSync(dst, { recursive: true, force: true });
  fs.cpSync(src, dst, { recursive: true, dereference: true });
  console.log(`  • afterPack: copied runtime node_modules -> ${dst}`);
};
