const MAX_TRACKED_STREAMS = 64;
const SAMPLE_RETENTION_MS = 4_000;
const RATE_WINDOW_MS = 3_500;
const MIN_WINDOW_SPAN_MS = 500;
const MIN_SAMPLE_INTERVAL_MS = 200;
const MIN_CUMULATIVE_ELAPSED_S = 0.25;

interface TokenSample {
  atMs: number;
  tokens: number;
}

interface StreamTokenState {
  firstTokenAtMs: number;
  tokens: number;
  samples: TokenSample[];
}

export interface StreamTokenRate {
  readonly tokens: number;
  readonly tokensPerSecond: number;
}

const streamStates = new Map<string, StreamTokenState>();

const STATUS_LINE_RE =
  /^(?:Preparando modelo |Modelo pronto(?: em modo compatível)?:|Preparando [\w.-]+ \([\d.,]+ KB\))/i;

function stripStatusLines(text: string): string {
  return text
    .split(/\r?\n/)
    .filter((line) => !STATUS_LINE_RE.test(line.trimStart()))
    .join("\n");
}

export function estimateTokenCount(text: string): number {
  const len = stripStatusLines(text).trim().length;
  return len === 0 ? 0 : Math.max(1, Math.round(len / 3.8));
}

function pruneSamples(samples: TokenSample[], nowMs: number): void {
  const cutoff = nowMs - SAMPLE_RETENTION_MS;
  while (samples.length > 1 && samples[0]!.atMs < cutoff) {
    samples.shift();
  }
}

export function recordStreamTokenProgress(key: string, text: string, nowMs: number): void {
  const tokens = estimateTokenCount(text);
  if (tokens === 0) {
    return;
  }

  let state = streamStates.get(key);
  if (!state) {
    if (streamStates.size >= MAX_TRACKED_STREAMS) {
      const oldestKey = streamStates.keys().next().value;
      if (oldestKey !== undefined) {
        streamStates.delete(oldestKey);
      }
    }
    state = {
      firstTokenAtMs: nowMs,
      tokens,
      samples: [{ atMs: nowMs, tokens }],
    };
    streamStates.set(key, state);
    return;
  }

  // Refresh insertion order for FIFO/LRU eviction.
  streamStates.delete(key);
  streamStates.set(key, state);

  if (tokens < state.tokens) {
    state.firstTokenAtMs = nowMs;
    state.tokens = tokens;
    state.samples = [{ atMs: nowMs, tokens }];
    return;
  }

  if (tokens > state.tokens) {
    state.tokens = tokens;
    const last = state.samples[state.samples.length - 1];
    if (last && nowMs - last.atMs < MIN_SAMPLE_INTERVAL_MS) {
      last.atMs = nowMs;
      last.tokens = tokens;
    } else {
      state.samples.push({ atMs: nowMs, tokens });
    }
  }

  pruneSamples(state.samples, nowMs);
}

export function computeStreamTokenRate(key: string, nowMs: number): StreamTokenRate | null {
  const state = streamStates.get(key);
  if (!state || state.tokens === 0) {
    return null;
  }

  const windowStart = nowMs - RATE_WINDOW_MS;
  let anchor: TokenSample | undefined;
  for (const sample of state.samples) {
    if (sample.atMs >= windowStart) {
      anchor = sample;
      break;
    }
  }
  const latest = state.samples[state.samples.length - 1];
  if (anchor && latest) {
    const spanMs = latest.atMs - anchor.atMs;
    const deltaTokens = latest.tokens - anchor.tokens;
    if (spanMs >= MIN_WINDOW_SPAN_MS && deltaTokens >= 2) {
      const tps = deltaTokens / (spanMs / 1_000);
      if (Number.isFinite(tps) && tps > 0) {
        return { tokens: state.tokens, tokensPerSecond: tps };
      }
    }
  }

  const elapsedSeconds = Math.max(MIN_CUMULATIVE_ELAPSED_S, (nowMs - state.firstTokenAtMs) / 1_000);
  const cumulativeTps = state.tokens / elapsedSeconds;
  if (!Number.isFinite(cumulativeTps) || cumulativeTps <= 0) {
    return null;
  }
  return { tokens: state.tokens, tokensPerSecond: cumulativeTps };
}

export function formatStreamTokenRate(key: string, nowMs: number): string {
  const rate = computeStreamTokenRate(key, nowMs);
  if (!rate) {
    return "";
  }
  const rateStr =
    rate.tokensPerSecond < 100
      ? rate.tokensPerSecond.toFixed(1)
      : String(Math.round(rate.tokensPerSecond));
  return `${rateStr} tok/s · ${rate.tokens} tok`;
}

export function formatConfirmedStream(
  sample:
    | {
        readonly count: number;
        readonly windowTokens: number;
        readonly windowMs: number;
        readonly runId?: string | undefined;
      }
    | undefined,
  runId: string | null,
): string {
  if (!runId || sample?.runId !== runId || !sample.count) return "";
  const total = sample.count + " tok";
  if (sample.windowMs < 500 || !sample.windowTokens) return total;
  return ((sample.windowTokens * 1000) / sample.windowMs).toFixed(1) + " tok/s · " + total;
}

export function clearStreamTokenProgress(key: string): void {
  streamStates.delete(key);
}
