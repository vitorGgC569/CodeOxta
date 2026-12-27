import { useGT, T } from "gt-react";
import { useLayoutEffect, useRef, useState } from "react";
import { ChevronDownIcon, ChevronRightIcon, FileCode2Icon, SquareIcon } from "lucide-react";

interface Preview {
  oxtaPreview: 1;
  file: string;
  snippet: string;
  clipped: boolean;
  bytes: number;
  tokens: number;
  rate: number | null;
  remaining: number | null;
}

export function isOxtaPreview(value: unknown): value is Preview {
  if (typeof value !== "object" || value === null) return false;
  const p = value as Partial<Preview>;
  return (
    p.oxtaPreview === 1 &&
    typeof p.file === "string" &&
    typeof p.snippet === "string" &&
    typeof p.clipped === "boolean" &&
    Number.isFinite(p.tokens) &&
    Number.isFinite(p.bytes) &&
    (p.rate === null || Number.isFinite(p.rate)) &&
    (p.remaining === null || Number.isFinite(p.remaining))
  );
}

const number = new Intl.NumberFormat("pt-BR");
const decimal = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

export function OxtaWritePreview({
  preview,
  onInterrupt,
}: {
  preview: Preview;
  onInterrupt: (() => void) | null;
}) {
  const [expanded, setExpanded] = useState(true);
  const code = useRef<HTMLPreElement>(null);
  const follow = useRef(true);
  const gt = useGT();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Follow the DOM scroll height after the preview paints unless the user scrolled up.
  useLayoutEffect(() => {
    if (code.current && follow.current) code.current.scrollTop = code.current.scrollHeight;
  });

  const Arrow = expanded ? ChevronDownIcon : ChevronRightIcon;
  return (
    <section
      aria-label={gt`Prévia do código em geração`}
      className="min-w-0 overflow-hidden rounded-xl border border-border/70 bg-muted/25 text-xs"
    >
      <div className="flex items-center gap-2 px-3 py-2">
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
          aria-expanded={expanded}
          onClick={() => {
            follow.current = true;
            setExpanded(!expanded);
          }}
        >
          <Arrow className="size-3.5 shrink-0 text-muted-foreground" />
          <FileCode2Icon className="size-4 shrink-0 text-primary" />
          <bdi className="truncate font-medium">{preview.file || gt`Gerando código`}</bdi>
          <span className="shrink-0 text-muted-foreground">
            <T>Prévia</T>
          </span>
        </button>
        {onInterrupt && (
          <button
            type="button"
            onClick={onInterrupt}
            aria-label={gt`Interromper geração`}
            className="flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 hover:bg-destructive/10 hover:text-destructive"
          >
            <SquareIcon className="size-2.5 fill-current" /> <T>Parar</T>
          </button>
        )}
      </div>
      {expanded && (
        <pre
          ref={code}
          dir="ltr"
          tabIndex={0}
          aria-label={gt`Trecho mais recente, ainda não salvo`}
          onScroll={(e) => {
            const el = e.currentTarget;
            follow.current = el.scrollHeight - el.clientHeight - el.scrollTop < 24;
          }}
          className="m-0 max-h-60 overflow-auto border-y border-border/50 bg-background/80 px-4 py-3 font-mono text-xs leading-5 whitespace-pre-wrap [overflow-wrap:anywhere]"
        >
          {preview.clipped && <span className="text-muted-foreground">…{"\n"}</span>}
          <code>{preview.snippet}</code>
          <span
            aria-hidden
            className="inline-block h-3.5 w-1 translate-y-0.5 bg-primary motion-safe:animate-pulse"
          />
        </pre>
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-muted-foreground tabular-nums">
        <span>
          {preview.bytes < 1024
            ? preview.bytes + " B"
            : decimal.format(preview.bytes / 1024) + " KiB"}
        </span>
        <span aria-label={gt`Tokens confirmados pelo motor nesta resposta`}>
          {number.format(preview.tokens)} <T>tokens</T>
        </span>
        {preview.rate !== null && (
          <span aria-label={gt`Média do motor durante a geração da ferramenta`}>
            {decimal.format(preview.rate)} <T>tok/s</T>
          </span>
        )}
        {preview.remaining !== null && (
          <span className={preview.remaining <= 512 ? "text-destructive" : "ms-auto"}>
            <T>Contexto livre</T> · {number.format(preview.remaining)}
          </span>
        )}
      </div>
    </section>
  );
}
