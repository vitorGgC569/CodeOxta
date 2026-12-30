"use strict";
// Offline release boundary. Never derive the trust pins from a candidate build.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const root = path.resolve(__dirname, "..");
const manifest = "PUBLIC-SHA256.json";
const pins = require("./public-media.sha256.json");
const names =
  /(?:^|\/)(?:RESEARCH_ONLY|local-edit-v1|enabled-v1|media-lab|video-lab|video-photo\.exe|image-edit\.exe|.*\.(?:gguf|safetensors))(?:\/|$)/i;
const restricted =
  /local-edit-v1|vision\.gguf|video-photo\.exe|image-edit\.exe|media-lab|video-lab|oxta-video-(edit|studio)|oxta-image-(large|native)|--(?:image|edit)-stdin|\blocalLab\b|\breferenceBytes\b|Validacao_Midia_2|RESEARCH_ONLY/i;
function check(ok, msg) {
  if (!ok) throw Error("Public bloqueado — " + msg);
}
function digest(bytes) {
  return crypto.createHash("sha256").update(bytes).digest("hex");
}
function hashFile(file) {
  const fd = fs.openSync(file, "r");
  const h = crypto.createHash("sha256"),
    buf = Buffer.allocUnsafe(256 * 1024);
  try {
    for (let n; (n = fs.readSync(fd, buf, 0, buf.length, null));) h.update(buf.subarray(0, n));
    return h.digest("hex");
  } finally {
    fs.closeSync(fd);
  }
}
function git(...args) {
  return execFileSync("git", args, { cwd: root, maxBuffer: 128 * 1024 * 1024 });
}
function inspect(name, body) {
  check(!names.test(name), name);
  if (body !== undefined) check(!restricted.test(body), "código Research em " + name);
}
function source(rev) {
  const read = (file) =>
    rev ? git("show", rev + ":" + file) : fs.readFileSync(path.join(root, file));
  if (!rev) {
    for (const marker of ["RESEARCH_ONLY", "packages/provider-oxtainfer/src/server/local-edit-v1"])
      check(!fs.existsSync(path.join(root, marker)), marker);
  }
  const paths = (
    rev
      ? git("ls-tree", "-rz", "--name-only", rev)
      : git("ls-files", "-co", "--exclude-standard", "-z")
  )
    .toString()
    .split("\0")
    .filter(Boolean);
  const required = new Set(Object.keys(pins.source));
  for (const file of paths) {
    inspect(file);
    if (/\.(exe|dll)$/i.test(file)) check(required.has(file), "binário inesperado " + file);
    if (required.has(file)) {
      check(digest(read(file)) === pins.source[file], "SHA-256 divergente " + file);
      required.delete(file);
    }
  }
  check(!required.size, "ausente " + [...required].join(", "));
  {
    // Read the incoming tree, including private content later removed by another commit.
    const { spawnSync } = require("node:child_process");
    const pattern = restricted.source.replaceAll("(?:", "(");
    const result = spawnSync(
      "git",
      [
        "grep",
        "-ilI",
        "-E",
        ...(rev ? [] : ["--untracked"]),
        pattern,
        ...(rev ? [rev] : []),
        "--",
        "*.cjs",
        "*.mjs",
        "*.js",
        "*.ts",
        "*.tsx",
        "*.html",
        "*.ps1",
        "*.rs",
        "*.py",
        ":(exclude)*.test.*",
        ":(exclude)*.spec.*",
        ":(exclude).repos/**",
        ":(exclude)scripts/public-media.cjs",
        ":(exclude)scripts/package-image.ps1",
        ":(exclude)scripts/test-public-media.cjs",
        ":(exclude)scripts/test-image.cjs",
      ],
      { cwd: root, encoding: "utf8" },
    );
    check(result.status === 1, result.stderr || result.stdout || "inspeção Git");
  }
  if (rev)
    check(
      read("scripts/public-media.sha256.json").equals(
        fs.readFileSync(path.join(__dirname, "public-media.sha256.json")),
      ),
      "pins diferentes na revisão",
    );
}
function inventory(dir) {
  const files = new Map();
  function walk(name) {
    const full = path.join(dir, name);
    const stat = fs.lstatSync(full);
    check(!stat.isSymbolicLink(), "link " + name);
    inspect(name);
    if (stat.isDirectory()) {
      for (const child of fs.readdirSync(full).sort()) walk(name ? name + "/" + child : child);
    } else {
      check(stat.isFile(), name);
      files.set(name, full);
    }
  }
  walk("");
  return files;
}
function payload(dir, seal = false) {
  const files = inventory(dir);
  const hashes = Object.create(null);
  let client = false,
    server = false;
  const dlls = ["msvcp140.dll", "vcruntime140.dll", "vcruntime140_1.dll", "vcomp140.dll"];
  const extra = new Set(
    [
      "LICENSE-OXTA-Image.txt",
      "Notice.txt",
      "OXTA_IMAGE_LOCAL.md",
      ...dlls.map((n) => "bin/" + n),
    ].map((n) => "image/" + n),
  );
  for (const [name, file] of files) {
    if (name === manifest) continue;
    check(!/\.(?:zip|asar|7z|rar|tar|tgz|msi|nsis|ps1|py)$/i.test(name), name);
    if (/\.dll$/i.test(name))
      check(
        Object.hasOwn(pins.payload, name) ||
          extra.has(name) ||
          /^voice\/(?:msvcp140|vcruntime140(?:_1)?|vcomp140|whisper|ggml(?:-[\w-]+)?)\.dll$/.test(
            name,
          ) ||
          /^node_modules\/(?:node-pty\/.+\/conpty\.dll|@ff-labs\/fff-bin-win32-x64\/fff_c\.dll)$/.test(
            name,
          ),
        name,
      );
    if (/^(image|packages)\//i.test(name))
      check(
        Object.hasOwn(pins.payload, name) ||
          extra.has(name) ||
          /^image\/runtime\/[\w.-]+\.txt$/.test(name),
        name,
      );
    if (/\.(exe|com|scr)$/i.test(name))
      check(
        Object.hasOwn(pins.payload, name) ||
          ["runtime/node.exe", "voice/whisper-cli.exe"].includes(name) ||
          /^node_modules\/node-pty\/(?:(?:build\/Release|prebuilds\/win32-(?:arm64|x64))\/conpty|third_party\/conpty\/[0-9.]+\/win10-(?:arm64|x64))\/OpenConsole\.exe$/.test(
            name,
          ),
        name,
      );
    if (/\.(?:[cm]?[jt]sx?|html?|json|bat|ps1|map|txt|md)$/i.test(name)) {
      const body = fs.readFileSync(file, "utf8");
      inspect(name, body);
      if (/^apps\/server\/dist\/.+\.[cm]?js$/.test(name)) {
        if (name.startsWith("apps/server/dist/client/"))
          client ||= body.includes("oxta-media-public-v1");
        else server ||= body.includes("OXTA_PUBLIC_TEXT_ONLY");
      }
    }
    hashes[name] = hashFile(file);
  }
  for (const [name, expected] of Object.entries(pins.payload))
    check(hashes[name] === expected, "ausente ou alterado " + name);
  for (const lib of dlls)
    check(hashes["voice/" + lib] && hashes["image/bin/" + lib] === hashes["voice/" + lib], lib);
  check(
    client &&
      server &&
      hashes["apps/server/dist/bin.mjs"] &&
      hashes["apps/server/dist/client/index.html"],
    "cliente ou servidor desatualizado",
  );
  const receipt = JSON.stringify({ profile: "public-text-only-v1", files: hashes }, null, 2) + "\n";
  const out = path.join(dir, manifest);
  if (seal) fs.writeFileSync(out, receipt, { flag: "wx" });
  else check(fs.readFileSync(out, "utf8") === receipt, "inventário divergente");
  return digest(receipt);
}
function prePush(input) {
  const seen = new Set();
  for (const row of input.split(/\r?\n/).filter(Boolean)) {
    const [ref, local, , remote] = row.split(" ");
    check(
      [local, remote].every((x) => /^[a-f0-9]{40}$/.test(x)),
      "ref inválida",
    );
    if (/^0+$/.test(local)) continue;
    const tip = git("rev-parse", "--verify", local + "^{commit}")
      .toString()
      .trim();
    const revisions = git(
      "rev-list",
      tip,
      ...(/^0+$/.test(remote) ? ["--not", "--remotes=origin"] : ["^" + remote]),
    )
      .toString()
      .trim()
      .split(/\s+/);
    for (const rev of [tip, ...revisions]) {
      if (!rev || seen.has(rev)) continue;
      console.log("Public", ref, rev);
      source(rev);
      seen.add(rev);
    }
  }
}
module.exports = { payload, inspect, inventory, source, prePush };
if (require.main === module) {
  try {
    const [mode, target] = process.argv.slice(2);
    if (mode === "--pre-push") prePush(fs.readFileSync(0, "utf8"));
    else if (mode === "--source") source();
    else if (mode === "--seal" || mode === "--payload")
      console.log(payload(path.resolve(target), mode === "--seal"));
    else throw Error("Expected --source, --pre-push, --seal DIR or --payload DIR");
    console.log("PUBLIC_MEDIA_OK", mode);
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
