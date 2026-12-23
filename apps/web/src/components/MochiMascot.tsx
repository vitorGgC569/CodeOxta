import { useState } from "react";

import { cn } from "~/lib/utils";

export type MochiState =
  | "icon"
  | "idle"
  | "ready"
  | "listening"
  | "inferring"
  | "thinking"
  | "responding"
  | "error"
  | "sleeping";

const MOCHI_ASSET_BY_STATE: Readonly<Record<MochiState, string>> = {
  icon: "/mochi/mochi-logo.svg",
  idle: "/mochi/mochi_parado_respirando.gif",
  ready: "/mochi/mochi_pronto.gif",
  listening: "/mochi/mochi_ouvindo.gif",
  inferring: "/mochi/mochi_inferindo.gif",
  thinking: "/mochi/mochi_pensando.gif",
  responding: "/mochi/mochi_respondendo.gif",
  error: "/mochi/mochi_erro.gif",
  sleeping: "/mochi/mochi_dormindo.gif",
};

export function MochiMascot({
  state = "idle",
  hoverState,
  className,
  alt = "",
}: {
  readonly state?: MochiState | undefined;
  readonly hoverState?: MochiState | undefined;
  readonly className?: string | undefined;
  readonly alt?: string | undefined;
}) {
  const [hovered, setHovered] = useState(false);
  const activeState = hovered && hoverState ? hoverState : state;
  return (
    <img
      src={MOCHI_ASSET_BY_STATE[activeState]}
      alt={alt}
      aria-hidden={alt === "" ? true : undefined}
      draggable={false}
      decoding="async"
      onPointerEnter={hoverState ? () => setHovered(true) : undefined}
      onPointerLeave={hoverState ? () => setHovered(false) : undefined}
      className={cn("select-none object-contain", className)}
    />
  );
}
