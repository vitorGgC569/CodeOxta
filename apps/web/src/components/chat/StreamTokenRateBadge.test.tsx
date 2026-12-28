import { formatConfirmedStream } from "@t3tools/client-runtime/stream-token-rate";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vite-plus/test";
import { ConfirmedStreamContext, StreamTokenRateBadge } from "./StreamTokenRateBadge";

it("displays the run's confirmed output rate regardless of code density", () => {
  const render = (runId: string, text: string) =>
    renderToStaticMarkup(
      <ConfirmedStreamContext
        value={formatConfirmedStream(
          { count: 5000, windowTokens: 20, windowMs: 4000, runId: "current" },
          runId,
        )}
      >
        <StreamTokenRateBadge trackKey="html" text={text} active />
      </ConfirmedStreamContext>,
    );
  const html = render("current", "<div><span>olá</span></div>".repeat(400));
  expect(html).toContain("5.0 tok/s · 5000 tok");
  expect(html).not.toContain("≈");
  expect(render("current", "a")).toBe(html);
  expect(render("stale", "a")).toBe("");
});
