const extensions = new Map(
  Object.entries({
    html: "html",
    htm: "html",
    javascript: "js",
    js: "js",
    typescript: "ts",
    ts: "ts",
    tsx: "tsx",
    jsx: "jsx",
    python: "py",
    py: "py",
    rust: "rs",
    css: "css",
    json: "json",
    markdown: "md",
    md: "md",
    yaml: "yaml",
    sql: "sql",
    xml: "xml",
    c: "c",
    cpp: "cpp",
    java: "java",
    go: "go",
  }),
);

type SaveWindow = Window & {
  oxtaSaveCode?: (name: string, code: string) => Promise<boolean>;
  showSaveFilePicker?: (options: { suggestedName: string }) => Promise<FileSystemFileHandle>;
};

export async function saveCode(code: string, language: string) {
  const host = window as SaveWindow;
  const ext = extensions.get(language.toLowerCase()) ?? "txt";
  const name = ext === "html" ? "index.html" : "codigo." + ext;
  if (host.oxtaSaveCode) return (await host.oxtaSaveCode(name, code)) ? "saved" : "idle";
  if (host.showSaveFilePicker) {
    const handle = await host.showSaveFilePicker({ suggestedName: name });
    const stream = await handle.createWritable();
    try {
      await stream.write(code);
      await stream.close();
    } catch (error) {
      await stream.abort().catch(() => undefined);
      throw error;
    }
    const data = new Uint8Array(await (await handle.getFile()).arrayBuffer());
    const source = new TextEncoder().encode(code);
    if (data.length !== source.length || data.some((byte, i) => source[i] !== byte))
      throw new Error("Falha ao verificar o arquivo.");
    return "saved";
  }
  const link = document.createElement("a");
  const url = URL.createObjectURL(new Blob([code], { type: "text/plain;charset=utf-8" }));
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
  return "download";
}
