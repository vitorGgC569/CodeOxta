import { LoaderCircleIcon, MicIcon } from "lucide-react";
import { useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { useGT } from "gt-react";
type State = {
  model: "stream" | null;
  phase: "idle" | "loading" | "ready" | "listening" | "stopping" | "error";
  message: string;
  backend: string;
  text: string;
  loaded: boolean;
};
type Bridge = {
  action: (action: "start" | "stop" | "status", mode?: "stream") => Promise<State>;
  subscribe: (fn: (state: State) => void) => () => void;
};
const bridge =
  typeof window === "undefined" ? undefined : (window as Window & { oxtaVoice?: Bridge }).oxtaVoice;

export const hasOxtaVoice = Boolean(bridge);

export function OxtaVoice({
  busy,
  insert,
  onTranscribing,
}: {
  busy: boolean;
  insert: (text: string, options?: { ensureLeadingBoundary?: boolean }) => boolean;
  onTranscribing: (active: boolean) => void;
}) {
  const [state, setState] = useState<State>();
  const written = useRef("");
  const [error, setError] = useState("");
  const gt = useGT();
  const quick = useRef(false);
  const receive = useEffectEvent((next: State) => {
    setState(next);
    if (!quick.current) return;
    if (next.text && !error && next.text.startsWith(written.current)) {
      const delta = next.text.slice(written.current.length);
      if (
        delta &&
        !insert(delta, { ensureLeadingBoundary: !written.current && !/^\s/.test(delta) })
      ) {
        setError(gt`Não foi possível inserir a transcrição.`);
        void bridge?.action("stop");
      }
      written.current = next.text;
    }
    if (!next.model) {
      quick.current = false;
      onTranscribing(false);
      if (next.phase === "error") setError(next.message);
    }
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Bind the desktop microphone to this draft and release it when the user switches threads.
  useLayoutEffect(() => {
    if (!bridge) return;
    let alive = true;
    const unsubscribe = bridge.subscribe(receive);
    void bridge.action("status").then((next) => {
      if (alive && !quick.current) receive(next);
    });
    return () => {
      alive = false;
      unsubscribe();
      if (quick.current) {
        quick.current = false;
        onTranscribing(false);
        void bridge.action("stop");
      }
    };
  }, [onTranscribing]);
  if (!bridge || !state) return null;
  const recording = state.model === "stream";
  const listening = recording && state.phase === "listening";
  const micLabel = recording
    ? listening
      ? "OXTA Voz · Ouvindo · Clique para parar"
      : state.message + " · Clique para parar"
    : "OXTA Voz · Transcrever no prompt";
  const stop = () => {
    void bridge.action("stop").then(setState);
  };
  return (
    <>
      <button
        type="button"
        aria-label={micLabel}
        aria-pressed={recording}
        disabled={state.phase === "stopping" || (!recording && busy)}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          if (recording) {
            stop();
            return;
          }
          if (busy || quick.current) return;
          quick.current = true;
          onTranscribing(true);
          written.current = "";
          setError("");
          setState({
            ...state,
            model: "stream",
            phase: "loading",
            message: gt`Carregando transcrição`,
            text: "",
          });
          void bridge.action("start", "stream").then(setState);
        }}
        className={`relative inline-flex size-8 shrink-0 items-center justify-center rounded-full transition-colors disabled:opacity-50 ${recording ? "bg-primary/15 text-primary" : "text-muted-foreground hover:bg-accent hover:text-foreground"}`}
      >
        {recording &&
          (listening ? (
            <span
              aria-hidden
              className="absolute inset-0 rounded-full border border-current motion-safe:animate-pulse"
            />
          ) : (
            <LoaderCircleIcon
              aria-hidden
              className="absolute size-7 opacity-70 motion-safe:animate-spin"
            />
          ))}
        <MicIcon className="size-4" />
      </button>
      {recording && (
        <span
          className={
            listening
              ? "sr-only"
              : "absolute bottom-full right-0 z-10 mb-2 rounded-md border border-border bg-popover px-2 py-1 text-xs"
          }
          role="status"
        >
          {micLabel}
        </span>
      )}
      {error && (
        <span
          role="alert"
          className="absolute bottom-full right-0 mb-2 max-w-72 rounded-lg border border-border bg-popover px-3 py-2 text-xs text-destructive shadow-sm"
        >
          {error}
          <button type="button" className="ml-2 underline" onClick={() => setError("")}>
            {gt`Fechar`}
          </button>
        </span>
      )}
    </>
  );
}
