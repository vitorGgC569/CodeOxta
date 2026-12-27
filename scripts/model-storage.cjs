"use strict";
const fs = require("node:fs");
const path = require("node:path");

// Migrate only known filenames. Never merge incomplete shard sets, overwrite a
// destination or recursively remove a directory. Keep legacy layouts usable.
function migrate(root) {
  const models = path.join(root, "models");
  const moved = [];
  const skipped = [];
  function plain(dir) {
    try {
      const st = fs.lstatSync(dir);
      return st.isDirectory() && !st.isSymbolicLink();
    } catch {
      return false;
    }
  }
  if (!plain(root) || !plain(models)) return { moved, skipped };
  function group(source, variant, pairs) {
    if (!plain(source)) return;
    const dest = path.join(models, variant);
    if (!pairs.every(([name]) => fs.existsSync(path.join(source, name)))) return;
    const files = [];
    for (const [old, name] of pairs) {
      const extras = old.endsWith(".gguf") ? ["", ".oxta-sha256.json"] : [""];
      for (const extra of extras) {
        const from = path.join(source, old + extra);
        const to = path.join(dest, name + extra);
        if (extra && !fs.existsSync(from)) continue;
        const info = fs.lstatSync(from);
        if (!info.isFile() || info.isSymbolicLink() || fs.existsSync(to)) {
          skipped.push(variant);
          return;
        }
        files.push([from, to]);
      }
    }
    if (!fs.existsSync(dest)) fs.mkdirSync(dest);
    if (!plain(dest)) {
      skipped.push(variant);
      return;
    }
    // Publish all links first. A lock or unsupported volume leaves the sources intact.
    const created = [];
    try {
      for (const [from, to] of files) {
        fs.linkSync(from, to);
        created.push(to);
      }
    } catch {
      for (const to of created) fs.unlinkSync(to);
      skipped.push(variant);
      return;
    }
    for (const [from] of files) {
      try {
        fs.unlinkSync(from);
      } catch {
        skipped.push(variant);
      }
    }
    moved.push(variant);
    try {
      fs.rmdirSync(source);
    } catch {
      /* Keep unknown files. */
    }
  }
  const big = path.join(models, "qwen4-35b-a3b");
  group(big, "oxta-native", [["qwen4_35b_c2_1.oxtapack", "oxta-native.oxtapack"]]);
  group(
    big,
    "oxta-classic",
    ["00001", "00002"].map((i) => [
      "Qwen4-35B-A3B-UD-IQ3_XXS-" + i + "-of-00002.gguf",
      "oxta-classic-" + i + "-of-00002.gguf",
    ]),
  );
  for (const [id, file, variant] of [
    ["qwen3-4b", "Qwen3-4B-Instruct-2507-Q4_K_M.gguf", "oxta-standard"],
    ["qwen3-8b", "Qwen3-8B-Q4_K_M.gguf", "oxta-plus"],
    ["muse-glimmer-1.5-30b", "Muse-Glimmer-1.5-30B-UD-IQ3_XXS.gguf", "oxta-atlas"],
  ])
    group(path.join(models, id), variant, [[file, variant + ".gguf"]]);

  return { moved, skipped };
}
module.exports = { migrate };
if (require.main === module && process.env.LOCALAPPDATA) {
  try {
    migrate(path.join(process.env.LOCALAPPDATA, "OxtaInfer"));
  } catch {
    console.warn("OXTA · Algumas pastas permaneceram no formato anterior.");
  }
}
