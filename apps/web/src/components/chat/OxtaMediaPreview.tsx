import { useGT, T } from "gt-react";
import { ImageIcon, ClapperboardIcon, SquareIcon } from "lucide-react";
import "./OxtaMediaPreview.css";

interface MediaProgress {
  oxtaMedia: 1;
  media: "image" | "video";
  stage: string;
  label: string;
  width?: number;
  height?: number;
  seconds?: number;
  step?: number;
  steps?: number;
  download?: number;
  part?: number;
  parts?: number;
}

export function isOxtaMedia(value: unknown): value is MediaProgress {
  if (!value || typeof value !== "object") return false;
  const p = value as Partial<MediaProgress>;
  return (
    p.oxtaMedia === 1 &&
    (p.media === "image" || p.media === "video") &&
    typeof p.label === "string" &&
    p.label.startsWith("OXTA ") &&
    p.label.length <= 48 &&
    typeof p.stage === "string" &&
    p.stage.length <= 160 &&
    [p.width, p.height, p.steps, p.seconds, p.parts, p.part].every(
      (n) => n === undefined || (Number.isInteger(n) && n > 0 && n <= 8192),
    ) &&
    (p.step === undefined ||
      (Number.isInteger(p.step) && !!p.steps && p.step >= 0 && p.step <= p.steps)) &&
    (p.download === undefined ||
      (Number.isInteger(p.download) && p.download >= 0 && p.download <= 100))
  );
}

export function OxtaMediaPreview({
  preview: p,
  onInterrupt,
}: {
  preview: MediaProgress;
  onInterrupt: (() => void) | null;
}) {
  const gt = useGT();
  const video = p.media === "video";
  const Icon = video ? ClapperboardIcon : ImageIcon;
  const ratio = p.width && p.height ? p.width / p.height : video ? 16 / 9 : 1;
  const sampling = p.step !== undefined && !!p.steps && p.step < p.steps;
  const track = sampling ? p.step : p.download;
  const title = video ? gt`Criando vídeo` : gt`Criando imagem`;
  return (
    <section
      aria-label={title}
      className="relative my-2 w-full overflow-hidden rounded-xl border border-border bg-muted/40 text-foreground"
      style={{ maxWidth: `min(30rem, ${30 * Math.max(0.55, ratio)}rem)` }}
    >
      <div
        aria-hidden="true"
        data-oxta-pending-media=""
        className="relative grid place-items-center overflow-hidden"
        style={{ aspectRatio: ratio, minHeight: "9rem", maxHeight: "30rem" }}
      >
        <span className="absolute start-3 top-3 rounded-full border border-white/10 bg-black/40 px-2.5 py-1 text-2xs font-medium text-white">
          {p.label}
          {video && p.seconds ? " · " + p.seconds + " s" : ""}
        </span>
        <div className="relative grid place-items-center gap-2 text-white">
          <Icon className="size-7" strokeWidth={1.5} />
          <span className="text-sm font-medium">{title}</span>
        </div>
      </div>
      <div className="relative flex min-h-12 items-center justify-between gap-2 px-3 py-2 text-xs">
        <span role="status" className="min-w-0 text-muted-foreground tabular-nums">
          {p.stage}
        </span>
        {onInterrupt && (
          <button
            type="button"
            className="flex shrink-0 items-center gap-1.5 rounded-full border border-border px-2.5 py-1.5 hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            aria-label={gt`Interromper geração`}
            onClick={onInterrupt}
          >
            <SquareIcon aria-hidden className="size-2 fill-current" />
            <T>Parar</T>
          </button>
        )}
        <div className="absolute inset-x-0 top-0 h-0.5 overflow-hidden bg-foreground/10">
          {track === undefined ? (
            <div aria-hidden data-oxta-pending-bar="" className="h-full w-1/3 bg-info" />
          ) : (
            <div
              role="progressbar"
              aria-label={sampling ? gt`Passos de geração` : gt`Download`}
              aria-valuemin={0}
              aria-valuemax={sampling ? p.steps : 100}
              aria-valuenow={track}
              className="h-full bg-info motion-safe:transition-[width]"
              style={{ width: `${(100 * track) / (sampling ? (p.steps ?? 1) : 100)}%` }}
            />
          )}
        </div>
      </div>
    </section>
  );
}
