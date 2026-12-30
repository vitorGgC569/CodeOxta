import { expect, it, vi } from "vite-plus/test";
import { render } from "../../../test/render";
import "../../index.css";
import { OxtaMediaPreview, isOxtaMedia } from "./OxtaMediaPreview";

it("renders live media progress without invented percentages and supports cancellation", async () => {
  const stop = vi.fn();
  const image = {
    oxtaMedia: 1,
    media: "image",
    label: "OXTA Image Medium",
    stage: "Verificando pesos",
  } as const;
  expect(isOxtaMedia(image)).toBe(true);
  expect(isOxtaMedia({ ...image, step: 9, steps: 2 })).toBe(false);
  expect(isOxtaMedia({ ...image, width: 0 })).toBe(false);
  await using screen = await render(
    <div style={{ width: 320 }}>
      <OxtaMediaPreview preview={image} onInterrupt={stop} />
    </div>,
    { router: false },
  );
  expect(screen.container.querySelector('[role="progressbar"]')).toBeNull();
  await screen.getByRole("button", { name: "Interromper geração" }).click();
  expect(stop).toHaveBeenCalledOnce();
  expect(screen.container.querySelector("section")!.scrollWidth).toBeLessThanOrEqual(320);
});

it("shows per-step numbers and preserves the media aspect", async () => {
  await using screen = await render(
    <div className="dark bg-background p-4" style={{ width: 504 }}>
      <OxtaMediaPreview
        preview={{
          oxtaMedia: 1,
          media: "image",
          label: "OXTA Image Medium",
          stage: "Gerando 512 × 512 · 8/20",
          step: 8,
          steps: 20,
          width: 512,
          height: 512,
        }}
        onInterrupt={() => {}}
      />
      <OxtaMediaPreview
        preview={{
          oxtaMedia: 1,
          media: "video",
          label: "OXTA Video Medium",
          stage: "Trecho 2/6 · Decodificando vídeo",
          step: 3,
          steps: 3,
          width: 512,
          height: 288,
          seconds: 30,
        }}
        onInterrupt={() => {}}
      />
    </div>,
    { router: false },
  );
  await expect.element(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "8");
  const [image, video] = screen.container.querySelectorAll("[data-oxta-pending-media]");
  expect(image!.clientWidth).toBe(image!.clientHeight);
  expect(video!.clientWidth / video!.clientHeight).toBeCloseTo(16 / 9, 2);
});
