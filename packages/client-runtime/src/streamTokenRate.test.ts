import { describe, expect, it } from "vite-plus/test";
import {
  clearStreamTokenProgress,
  computeStreamTokenRate,
  estimateTokenCount,
  formatConfirmedStream,
  formatStreamTokenRate,
  recordStreamTokenProgress,
} from "./streamTokenRate.ts";

describe("streamTokenRate", () => {
  it("counts confirmed tokens only within the active run and sampled interval", () => {
    const sample = { runId: "r1", count: 5000, windowMs: 4000, windowTokens: 21 };
    expect(formatConfirmedStream(sample, "r1")).toBe("5.3 tok/s · 5000 tok");
    expect(formatConfirmedStream({ ...sample, windowMs: 0 }, "r1")).toBe("5000 tok");
    expect(formatConfirmedStream(sample, "r2")).toBe("");
    expect(formatConfirmedStream(undefined, "r1")).toBe("");
    expect(formatConfirmedStream(sample, null)).toBe("");
  });
  it("excludes legacy tool heartbeats from visible token estimates", () => {
    expect(
      estimateTokenCount("Preparando ferramenta (0.0 KB)...\nPreparando write_file (0.4 KB)...\n"),
    ).toBe(0);
  });

  it("returns empty string before any tokens arrive", () => {
    const key = "test-empty";
    clearStreamTokenProgress(key);
    recordStreamTokenProgress(key, "   ", 1_000);
    expect(estimateTokenCount("")).toBe(0);
    expect(estimateTokenCount("   ")).toBe(0);
    expect(computeStreamTokenRate(key, 1_000)).toBeNull();
    expect(formatStreamTokenRate(key, 1_000)).toBe("");
  });

  it("clamps first-token elapsed time to avoid Infinity/NaN", () => {
    const key = "test-first-token";
    clearStreamTokenProgress(key);
    recordStreamTokenProgress(key, "Olá", 5_000);
    const rate = computeStreamTokenRate(key, 5_000);
    expect(rate).not.toBeNull();
    expect(Number.isFinite(rate!.tokensPerSecond)).toBe(true);
    expect(rate!.tokens).toBe(1);
    expect(formatStreamTokenRate(key, 5_000)).toBe("4.0 tok/s · 1 tok");
    clearStreamTokenProgress(key);
  });

  it("smooths rate using the recent sliding window", () => {
    const key = "test-window";
    clearStreamTokenProgress(key);
    // Start slow: 10 tokens at t=0
    recordStreamTokenProgress(key, "a".repeat(38), 0);
    // Grow by 20 tokens over 1 second (20.0 tok/s)
    recordStreamTokenProgress(key, "a".repeat(76), 500);
    recordStreamTokenProgress(key, "a".repeat(114), 1_000);
    expect(formatStreamTokenRate(key, 1_000)).toBe("20.0 tok/s · 30 tok");
    // Advance well past slow start and speed up to 40 tokens/s
    recordStreamTokenProgress(key, "a".repeat(266), 5_000);
    recordStreamTokenProgress(key, "a".repeat(418), 6_000);
    expect(formatStreamTokenRate(key, 6_000)).toBe("40.0 tok/s · 110 tok");
    clearStreamTokenProgress(key);
  });

  it("ignores model-prep status lines when counting tokens", () => {
    const key = "test-status-lines";
    clearStreamTokenProgress(key);
    const prepText =
      "Preparando modelo Qwen4-35B-A3B (Padrão · OxtaInfer): carregando...\nModelo pronto: Qwen4-35B-A3B (4578 MiB VRAM)\n";
    recordStreamTokenProgress(key, prepText, 1_000);
    expect(estimateTokenCount(prepText)).toBe(0);
    expect(formatStreamTokenRate(key, 1_000)).toBe("");

    const withRealThought = `${prepText}17 * 23 = 391`;
    expect(estimateTokenCount(withRealThought)).toBe(estimateTokenCount("17 * 23 = 391"));
    recordStreamTokenProgress(key, withRealThought, 2_000);
    expect(formatStreamTokenRate(key, 2_000)).toContain("tok/s · 3 tok");
    clearStreamTokenProgress(key);
  });

  it("formats speeds >= 100 tok/s as integers", () => {
    const key = "test-fast";
    clearStreamTokenProgress(key);
    recordStreamTokenProgress(key, "a".repeat(38), 0);
    recordStreamTokenProgress(key, "a".repeat(456), 1_000);
    expect(formatStreamTokenRate(key, 1_000)).toBe("110 tok/s · 120 tok");
    clearStreamTokenProgress(key);
  });
});
