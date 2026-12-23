import {
  formatStreamTokenRate,
  recordStreamTokenProgress,
} from "@t3tools/client-runtime/stream-token-rate";
import { tickTextContent } from "~/lib/tickTextContent";
import { cn } from "~/lib/utils";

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
  return (
    <span
      ref={tickTextContent((nowMs) => {
        recordStreamTokenProgress(trackKey, text, nowMs);
        return formatStreamTokenRate(trackKey, nowMs);
      }, active)}
      className={cn(
        "shrink-0 font-mono text-2xs font-normal text-muted-foreground/65 tabular-nums empty:hidden",
        className,
      )}
      aria-live="off"
    />
  );
}
