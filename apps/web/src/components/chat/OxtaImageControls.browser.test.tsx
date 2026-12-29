import { useState } from "react";
import { expect, it } from "vite-plus/test";
import { render } from "../../../test/render";
import "../../index.css";
import { OxtaImageControls, imageDefaults, restoreImageSettings } from "./OxtaImageControls";

it("restores custom steps and discards historical seeds", () => {
  expect(
    restoreImageSettings([
      { id: "imageSize", value: "512" },
      { id: "imageSteps", value: "500" },
      { id: "imageSeed", value: "0" },
    ]),
  ).toEqual({ imageSize: "512", imageSteps: "500", customSteps: true });
  expect(
    restoreImageSettings([
      { id: "imageSize", value: "2048" },
      { id: "imageSeed", value: "-5" },
      { id: "thinking", value: true },
    ]),
  ).toEqual(imageDefaults);
  expect(restoreImageSettings()).toEqual(imageDefaults);
});

function Harness() {
  const [value, set] = useState(imageDefaults);
  return (
    <div style={{ width: 320 }}>
      <OxtaImageControls value={value} onChange={set} disabled={false} />
      <output>{[value.imageSize, value.imageSteps, value.customSteps].join("/")}</output>
    </div>
  );
}

it("keeps custom steps in the quality selector on mobile", async () => {
  await using screen = await render(<Harness />, { router: false });
  const settings = () => screen.container.querySelector("output")?.textContent;
  expect(settings()).toBe("auto/20/false");
  expect(screen.container.querySelector("input")).toBeNull();
  await screen.getByRole("combobox", { name: "Tamanho" }).selectOptions("1024");
  const quality = screen.getByRole("combobox", { name: "Qualidade" });
  await quality.selectOptions("custom");
  const steps = screen.getByRole("textbox", { name: "Passos" });
  for (const raw of ["50", "500", "1", "10", "20", "30"]) {
    await steps.fill(raw);
    expect(settings()).toBe("1024/" + raw + "/true");
    expect(screen.container.textContent).toContain("pode demorar mais");
  }
  for (const raw of ["", "-1", "0", "501", "2.5", "1e2"]) {
    await steps.fill(raw);
    expect(screen.container.textContent).toContain("inteiro de 1 a 500");
  }
  const field = screen.container.querySelector("fieldset")!;
  expect(field.scrollWidth).toBeLessThanOrEqual(field.clientWidth);
  await quality.selectOptions("30");
  expect(settings()).toBe("1024/30/false");
  expect(screen.container.querySelector("input")).toBeNull();
  expect(screen.container.textContent).not.toContain("pode demorar mais");
});
