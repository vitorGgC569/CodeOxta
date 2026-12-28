import {
  formatStreamTokenRate,
  recordStreamTokenProgress,
} from "@t3tools/client-runtime/stream-token-rate";
import { createContext, use } from "react";
import { tickTextContent } from "~/lib/tickTextContent";
import { cn } from "~/lib/utils";

// null keeps estimation for other providers. An empty value waits for real data.
export const ConfirmedStreamContext = createContext<string | null>(null);

export function StreamTokenRateBadge({
  trackKey,
  text,
  active,
  className,
}: {
  readonly trackKey: string;
  readonly text: string;
  readonly active: boolean;
  readonly className?: string | undefined;
}) {
  const confirmed = use(ConfirmedStreamContext);
  const style = cn(
    "shrink-0 font-mono text-2xs font-normal text-muted-foreground/65 tabular-nums empty:hidden",
    className,
  );
  if (confirmed !== null) {
    return active && confirmed ? (
      <span className={style} aria-live="off">
        {confirmed}
      </span>
    ) : null;
  }
  return (
    <span
      ref={tickTextContent((nowMs) => {
        recordStreamTokenProgress(trackKey, text, nowMs);
        const estimate = formatStreamTokenRate(trackKey, nowMs);
        return estimate ? "≈ " + estimate : "";
      }, active)}
      className={style}
      aria-live="off"
    />
  );
}
