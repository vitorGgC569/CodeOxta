import { Suspense } from "react";
import { expect, it, vi } from "vite-plus/test";

import { render } from "../../../test/render";
import "../../index.css";

import { ensureClientSettingsHydrated } from "../../hooks/useSettings";
import { MarkdownCodeBlock, SuspenseShikiCodeBlock } from "./MarkdownCodeBlock";

it("copies a fenced command without the fence's closing newline", async () => {
  await ensureClientSettingsHydrated();
  await using screen = await render(
    <MarkdownCodeBlock
      code={"sudo pacman -S patchelf\n"}
      language="bash"
      fenceTitle={null}
      theme="light"
      isStreaming={false}
    >
      <pre>
        <code>sudo pacman -S patchelf</code>
      </pre>
    </MarkdownCodeBlock>,
    { router: false }, // The code block reads no route state.
  );
  using write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
  await screen.getByRole("button", { name: "Copy code" }).click();
  await vi.waitFor(() => expect(write).toHaveBeenCalledWith("sudo pacman -S patchelf"));
});

it("keeps line breaks and completed lines' DOM while streaming", async () => {
  const block = (code: string) => (
    <Suspense>
      <SuspenseShikiCodeBlock
        // oxlint-disable-next-line shadcn/no-unknown-classes -- the Markdown fence class that names the language
        className="language-ts"
        code={code}
        themeName="pierre-light"
        isStreaming
      />
    </Suspense>
  );
  await using screen = await render(block("const a = 1;\nconst b = 2;"), { router: false });
  const code = () => screen.container.querySelector(".chat-markdown-shiki code");
  await vi.waitFor(() => expect(code()?.textContent).toBe("const a = 1;\nconst b = 2;"));
  const firstLine = code()?.querySelector(".line");

  await screen.rerender(block("const a = 1;\nconst b = 2;\nconst c = 3;"));
  expect(code()?.textContent).toBe("const a = 1;\nconst b = 2;\nconst c = 3;");
  expect(code()?.querySelector(".line")).toBe(firstLine);
});

it("only previews an opted-in HTML snapshot and restores its source", async () => {
  await ensureClientSettingsHydrated();
  const code = '<!doctype html><button onclick="this.textContent=1">Add</button>';
  const block = (value: string, streaming = false, language = "html") => (
    <MarkdownCodeBlock
      code={value}
      language={language}
      fenceTitle={null}
      theme="light"
      isStreaming={streaming}
    >
      <pre>{value}</pre>
    </MarkdownCodeBlock>
  );
  await using screen = await render(block(code, true), { router: false });
  const preview = screen.getByRole("button", { name: "Preview", exact: true });
  expect(preview.query()).toBeNull();
  await screen.rerender(block(code));
  expect(screen.container.querySelector("iframe")).toBeNull();
  await preview.click();
  const frame = screen.container.querySelector("iframe");
  expect(frame?.getAttribute("sandbox")).toBe("allow-scripts");
  expect(frame?.srcdoc).toContain("default-src 'none'");
  expect(frame?.srcdoc).toContain("&lt;button");
  using write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
  await screen.getByRole("button", { name: "Copy code" }).click();
  await vi.waitFor(() => expect(write).toHaveBeenCalledWith(code));
  await screen.getByRole("button", { name: "Code", exact: true }).click();
  expect(screen.container.querySelector("pre")?.textContent).toBe(code);
  await preview.click();
  await screen.rerender(block(code + "<p>Updated</p>"));
  expect(screen.container.querySelector("iframe")).toBeNull();
  await screen.rerender(block(code, false, "js"));
  expect(preview.query()).toBeNull();
});

it("saves the exact completed code only on explicit action", async () => {
  await ensureClientSettingsHydrated();
  const code = "<!doctype html>\n<html>ação 🍊</html>\n";
  const save = vi.fn().mockResolvedValue(true);
  vi.stubGlobal("oxtaSaveCode", save);
  try {
    await using screen = await render(
      <MarkdownCodeBlock
        code={code}
        language="html"
        fenceTitle="../other.html"
        theme="light"
        isStreaming={false}
      >
        <pre>{code}</pre>
      </MarkdownCodeBlock>,
      { router: false },
    );
    expect(save).not.toHaveBeenCalled();
    await screen.getByRole("button", { name: "Salvar como" }).click();
    await vi.waitFor(() => expect(save).toHaveBeenCalledWith("index.html", code));
  } finally {
    vi.unstubAllGlobals();
  }
});
