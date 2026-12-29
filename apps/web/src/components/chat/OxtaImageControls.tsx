import { useGT } from "gt-react";
import { useId } from "react";

export const imageDefaults = { imageSize: "auto", imageSteps: "20", customSteps: false };
export type ImageSettings = typeof imageDefaults;

const presets = ["10", "20", "30"];
export function validImageSteps(raw: string) {
  return /^[1-9][0-9]{0,2}$/.test(raw) && Number(raw) <= 500;
}

export function restoreImageSettings(
  options?: ReadonlyArray<{ readonly id: string; readonly value: string | boolean }>,
): ImageSettings {
  const result = { ...imageDefaults };
  for (const { id, value } of options ?? []) {
    if (typeof value !== "string") continue;
    if (id === "imageSize" && ["auto", "512", "1024"].includes(value)) result.imageSize = value;
    if (id === "imageSteps" && validImageSteps(value)) {
      result.imageSteps = value;
      result.customSteps = !presets.includes(value);
    }
  }
  return result;
}

export function OxtaImageControls({
  value,
  onChange,
  disabled,
}: {
  value: ImageSettings;
  onChange: (options: ImageSettings) => void;
  disabled: boolean;
}) {
  const id = useId();
  const gt = useGT();
  const control =
    "rounded-md border border-border bg-transparent px-2 py-1 text-foreground outline-none focus-visible:ring-inset focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60";
  return (
    <fieldset
      disabled={disabled}
      aria-label={gt`Geração de imagem`}
      className="mx-3 mt-2 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border/60 pb-2 text-xs text-muted-foreground"
    >
      <label className="flex items-center gap-1.5">
        {gt`Tamanho`}
        <select
          className={control}
          value={value.imageSize}
          aria-description={gt`Automático usa 1024 com pelo menos 6 GiB de VRAM livre em placa dedicada. Caso contrário, tenta 512.`}
          onChange={(e) => onChange({ ...value, imageSize: e.target.value })}
        >
          <option value="auto">{gt`Automático`}</option>
          <option value="512">512 × 512</option>
          <option value="1024">1024 × 1024</option>
        </select>
      </label>
      <label className="flex items-center gap-1.5">
        {gt`Qualidade`}
        <select
          className={control}
          value={value.customSteps ? "custom" : value.imageSteps}
          onChange={(e) => {
            const customSteps = e.target.value === "custom";
            onChange({
              ...value,
              customSteps,
              imageSteps: customSteps ? value.imageSteps : e.target.value,
            });
          }}
        >
          <option value="10">{gt`Rápida · 10`}</option>
          <option value="20">{gt`Padrão · 20`}</option>
          <option value="30">{gt`Detalhada · 30`}</option>
          <option value="custom">{gt`Personalizada`}</option>
        </select>
      </label>
      {value.customSteps && (
        <>
          <label className="flex items-center gap-1.5">
            {gt`Passos`}
            <input
              type="text"
              inputMode="numeric"
              autoComplete="off"
              className={control + " w-16 tabular-nums aria-invalid:border-destructive"}
              aria-describedby={id}
              aria-invalid={!validImageSteps(value.imageSteps)}
              value={value.imageSteps}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => onChange({ ...value, imageSteps: e.target.value.trim() })}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Enter") e.preventDefault();
              }}
            />
          </label>
          <span
            id={id}
            role="status"
            className={
              validImageSteps(value.imageSteps) ? "basis-full" : "basis-full text-destructive"
            }
          >
            {validImageSteps(value.imageSteps)
              ? gt`A qualidade personalizada pode demorar mais. Quanto mais passos, maior o tempo de geração.`
              : gt`Informe um número inteiro de 1 a 500 passos.`}
          </span>
        </>
      )}
      <span>{gt`OXTA Image 2.1 · Pesquisa não comercial`}</span>
    </fieldset>
  );
}
