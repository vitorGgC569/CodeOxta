import type { ResolvedKeybindingsConfig } from "@t3tools/contracts/keybindings";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { useState } from "react";
import { createPortal } from "react-dom";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { OwnerWindowContext } from "../../lib/ownerWindow";
import { act, render } from "../../../test/render";
import { deriveProviderInstanceEntries } from "../../providerInstances";
import { PortalContainerContext } from "../ui/portal-container";
import { ProviderModelPicker } from "./ProviderModelPicker";

function Picker({
  keybindings = [],
  oxta = false,
  hideMedium = false,
}: {
  keybindings?: ResolvedKeybindingsConfig;
  oxta?: boolean;
  hideMedium?: boolean;
}) {
  const driver = oxta ? "oxtainfer" : "codex";
  const instanceId = ProviderInstanceId.make(driver);
  const [model, setModel] = useState("original");
  return (
    <>
      <output aria-label="Selected model">{model}</output>
      <ProviderModelPicker
        environmentId={null}
        activeInstanceId={instanceId}
        model={model}
        lockedProvider={null}
        instanceEntries={deriveProviderInstanceEntries([
          {
            instanceId,
            driver: ProviderDriverKind.make(driver),
            enabled: true,
            installed: true,
            version: null,
            status: "ready",
            auth: { status: "authenticated" },
            checkedAt: "2026-01-01T00:00:00.000Z",
            models: [],
            slashCommands: [],
            skills: [],
          },
        ])}
        keybindings={keybindings}
        modelOptionsByInstance={
          new Map([
            [
              instanceId,
              [
                {
                  slug: "original",
                  name: "Original model",
                  ...(oxta
                    ? {
                        hardwareHint: {
                          level: "verySlow" as const,
                          detail: "4,85 tokens/s medidos neste computador.",
                        },
                      }
                    : {}),
                },
                ...(oxta
                  ? [
                      { slug: "oxta-image-small", name: "OXTA Image Small", hardwareRank: 2 },
                      { slug: "oxta-image-large", name: "OXTA Image Large" },
                      { slug: "oxta-image-native", name: "OXTA Image Native" },
                    ]
                  : []),
                { slug: "target", name: "Target model", hardwareRank: 1 },
                ...(oxta
                  ? hideMedium
                    ? []
                    : [
                        {
                          slug: "oxta-image-medium",
                          name: "OXTA Image Medium",
                          hardwareRank: 1,
                        },
                      ]
                  : []),
              ],
            ],
          ])
        }
        settingLabel="Fallback model"
        onInstanceModelChange={(_, selected) => setModel(selected)}
      />
    </>
  );
}

it("pins one compatible model per category without switching the current model", async () => {
  await using screen = await render(<Picker oxta />);
  await page.getByRole("button", { name: "Fallback model: Original model" }).click();
  const first = () => page.getByRole("option").first().element().textContent;
  await expect.poll(first).toMatch(/Target model.*Recomendado/);
  await expect
    .element(page.getByText("Muito lento"))
    .toHaveAttribute("aria-label", "Muito lento. 4,85 tokens/s medidos neste computador.");
  await expect
    .element(screen.getByRole("status", { name: "Selected model" }))
    .toHaveTextContent("original");
  await page.getByRole("button", { name: /· Imagem$/ }).click();
  await expect.poll(first).toMatch(/Image Medium.*Recomendado/);
  expect(page.getByRole("option", { name: /Image Small/ }).element().textContent).not.toContain(
    "Recomendado",
  );
  await expect.element(page.getByRole("button", { name: /· Vídeo$/ })).not.toBeInTheDocument();
  await page.getByPlaceholder("Search models...").fill("Image Small");
  await expect.poll(first).toContain("Image Small");
  expect(first()).not.toContain("Recomendado");
});

it("promotes the next visible compatible model and preserves favorites", async () => {
  await using screen = await render(<Picker oxta hideMedium />);
  await page.getByRole("button", { name: "Fallback model: Original model" }).click();
  await page.getByRole("button", { name: /· Imagem$/ }).click();
  await expect
    .poll(() => page.getByRole("option").first().element().textContent)
    .toMatch(/Image Small.*Recomendado/);
  await page.getByRole("button", { name: "Favorites", exact: true }).click();
  await expect.element(page.getByText("Recomendado")).not.toBeInTheDocument();
  await expect
    .element(screen.getByRole("status", { name: "Selected model" }))
    .toHaveTextContent("original");
});

it("groups OXTA options without adding choices or changing keyboard search", async () => {
  await using screen = await render(<Picker oxta />);
  await page.getByRole("button", { name: "Fallback model: Original model" }).click();
  const search = page.getByPlaceholder("Search models...");
  await expect.element(page.getByText("Linguagem", { exact: true })).toBeVisible();
  await expect.element(page.getByRole("option", { name: /Target model/ })).toBeVisible();
  await expect.element(page.getByText("OXTA Image Medium")).not.toBeInTheDocument();
  await page.getByRole("button", { name: /· Imagem$/ }).click();
  await expect.element(page.getByRole("option", { name: /OXTA Image Small/ })).toBeVisible();
  await search.fill("Image Medium");
  await expect.element(page.getByText("Imagem", { exact: true })).not.toBeInTheDocument();
  await userEvent.keyboard("{Enter}");
  await expect
    .element(screen.getByRole("status", { name: "Selected model" }))
    .toHaveTextContent("oxta-image-medium");
});

it("reopens the image category and keeps favorites reachable", async () => {
  await using screen = await render(<Picker oxta />);
  await page.getByRole("button", { name: "Fallback model: Original model" }).click();
  await page.getByRole("button", { name: /· Imagem$/ }).click();
  await page.getByRole("option", { name: /OXTA Image Medium/ }).click();
  await expect
    .element(screen.getByRole("status", { name: "Selected model" }))
    .toHaveTextContent("oxta-image-medium");
  await page.getByRole("button", { name: "Fallback model: OXTA Image Medium" }).click();
  await expect
    .element(page.getByRole("button", { name: /· Imagem$/ }))
    .toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Favorites", exact: true }).click();
  await expect
    .element(page.getByRole("button", { name: "Favorites", exact: true }))
    .toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: /· Linguagem$/ }).click();
  await expect.element(page.getByRole("option", { name: /Target model/ })).toBeVisible();
});

it("keeps composition keys out of model selection and dismissal", async () => {
  await using screen = await render(<Picker />);
  await page.getByRole("button", { name: "Fallback model: Original model" }).click();
  const search = page.getByPlaceholder("Search models...");
  await search.fill("Target");
  await expect.element(page.getByRole("option", { name: /Target model/ })).toBeVisible();

  for (const nativeEvent of [{ isComposing: true }, { keyCode: 229 }]) {
    for (const key of ["Enter", "Escape"]) {
      const event = new KeyboardEvent("keydown", {
        key,
        ...nativeEvent,
        bubbles: true,
        cancelable: true,
      });
      await act(() => search.element().dispatchEvent(event));
      expect(event.defaultPrevented).toBe(false);
      await expect.element(search).toBeVisible();
      await expect
        .element(screen.getByRole("status", { name: "Selected model" }))
        .toHaveTextContent("original");
    }
  }

  await userEvent.keyboard("{Enter}");
  await expect.element(search).not.toBeInTheDocument();
  await expect
    .element(screen.getByRole("status", { name: "Selected model" }))
    .toHaveTextContent("target");
  await page.getByRole("button", { name: "Fallback model: Target model" }).click();
  await expect.element(search).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(search).not.toBeInTheDocument();
});

it("locks background scroll on the owning pop-out window instead of the main window", async () => {
  const popout = window.open("about:blank", "", "popup,width=640,height=480");
  if (popout === null) throw new Error("expected pop-out window to open");
  using _popout = { [Symbol.dispose]: () => popout.close() };

  await using _screen = await render(
    createPortal(
      <OwnerWindowContext value={popout}>
        <PortalContainerContext value={popout.document.body}>
          <Picker />
        </PortalContainerContext>
      </OwnerWindowContext>,
      popout.document.body,
    ),
  );

  const trigger = popout.document.querySelector<HTMLButtonElement>(
    'button[aria-label="Fallback model: Original model"]',
  );
  if (trigger === null) throw new Error("expected model picker trigger in pop-out");
  await act(() => trigger.click());
  const pickerContent = await vi.waitFor(() => {
    const node = popout.document.querySelector<HTMLElement>("[data-model-picker-content]");
    expect(node).not.toBeNull();
    return node!;
  });

  const PopoutWheelEvent = (popout as typeof window).WheelEvent;
  const wheel = (target: EventTarget, Wheel: typeof WheelEvent = PopoutWheelEvent) => {
    const event = new Wheel("wheel", { bubbles: true, cancelable: true, deltaY: 120 });
    target.dispatchEvent(event);
    return event.defaultPrevented;
  };

  expect(wheel(popout.document.body)).toBe(true);
  expect(popout.document.body.style.overflow).toBe("hidden");
  expect(wheel(pickerContent)).toBe(false);
  expect(wheel(document.body, WheelEvent)).toBe(false);
  expect(document.body.style.overflow).not.toBe("hidden");

  await act(() => trigger.click());
  await vi.waitFor(() =>
    expect(popout.document.querySelector("[data-model-picker-content]")).toBeNull(),
  );
  expect(wheel(popout.document.body)).toBe(false);
  expect(popout.document.body.style.overflow).toBe("");
});

it("exposes public image generation without video catalog", async () => {
  await using screen = await render(<Picker oxta />);
  await page.getByRole("button", { name: "Fallback model: Original model" }).click();
  await page.getByRole("button", { name: /· Imagem$/ }).click();
  for (const name of ["Small", "Medium", "Large", "Native"]) {
    await expect
      .element(page.getByRole("option", { name: new RegExp("OXTA Image " + name) }))
      .toBeVisible();
  }
  await expect.element(page.getByRole("button", { name: /· Vídeo$/ })).not.toBeInTheDocument();
  await page.getByRole("option", { name: /OXTA Image Medium/ }).click();
  await expect
    .element(screen.getByRole("status", { name: "Selected model" }))
    .toHaveTextContent("oxta-image-medium");
});
