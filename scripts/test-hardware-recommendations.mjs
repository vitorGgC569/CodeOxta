import * as NodeAssert from "node:assert/strict";
import * as NodeTest from "node:test";
import {
  hardwareAdvice,
  decodeSpeed,
  readSpeeds,
} from "../packages/provider-oxtainfer/src/server/recommendations.ts";

function recommendationRanks(...args) {
  const ranks = new Map();
  for (const [id, advice] of hardwareAdvice(...args)) {
    if (advice.hardwareRank) ranks.set(id, advice.hardwareRank);
  }
  return ranks;
}

const models = ["oxta-native", "oxta-plus", "oxta-standard", "oxta-compact"].map((id) => ({
  id,
  device_supported: true,
  arch_supported: true,
  negotiated_max_ctx: 4096,
}));
const gpu = {
  name: "AMD Radeon RX 7600",
  device_type: "discrete",
  supports_fp16: true,
  vram_total_mib: 8176,
  vram_free_mib: 5400,
};
const hw = { ram_total_mib: 31853, ram_available_mib: 16085, avx2: true, adapters: [gpu] };
const rank = (device, ram = 16085) =>
  recommendationRanks({ ...hw, ram_available_mib: ram, adapters: [{ ...gpu, ...device }] }, models);

NodeTest.test("separates shared graphics memory from discrete memory", () => {
  const shared = { ...gpu, name: "Integrated", device_type: "integrated", vram_free_mib: 8100 };
  const hybrid = { ...hw, adapters: [shared, gpu] };
  NodeAssert.deepEqual(
    [...recommendationRanks(hybrid, models)],
    [
      ["oxta-standard", 1],
      ["oxta-compact", 2],
      ["oxta-image-medium", 1],
      ["oxta-image-small", 2],
    ],
  );
  NodeAssert.equal(recommendationRanks(hybrid, models, shared.name).size, 0);
});
NodeTest.test("respects reduced memory and the worker's adapter restriction", () => {
  const card = { name: "NVIDIA GeForce GTX 1660 Ti", vram_total_mib: 6180 };
  NodeAssert.equal(rank({ ...card, vram_free_mib: 1595 }).size, 0);
  NodeAssert.deepEqual(
    [...rank({ ...card, vram_free_mib: 3150 }).keys()],
    ["oxta-compact", "oxta-image-small"],
  );
  NodeAssert.equal(rank(card).get("oxta-standard"), 1);
  NodeAssert.equal(rank({}, 5000).has("oxta-image-small"), false);
});
NodeTest.test("more headroom can raise the language tier", () => {
  NodeAssert.equal(rank({ vram_free_mib: 6900 }).get("oxta-plus"), 1);
  NodeAssert.equal(rank({ vram_free_mib: 6900 }, 26000).get("oxta-native"), 1);
});
NodeTest.test("does not promote an unsupported or zero-context entry", () => {
  for (const override of [
    { device_supported: false },
    { arch_supported: false },
    { negotiated_max_ctx: 0 },
  ]) {
    const catalog = models.map((m) => (m.id === "oxta-standard" ? { ...m, ...override } : m));
    NodeAssert.equal(recommendationRanks(hw, catalog).get("oxta-compact"), 1);
  }
});
NodeTest.test("missing or invalid measurements produce no badges", () => {
  for (const profile of [
    undefined,
    {},
    { ...hw, avx2: false },
    { ...hw, ram_available_mib: -1 },
    { ...hw, adapters: [null] },
  ])
    NodeAssert.equal(recommendationRanks(profile, models).size, 0);
  for (const vram_free_mib of [0, NaN, 9000]) NodeAssert.equal(rank({ vram_free_mib }).size, 0);
});

NodeTest.test("hardware estimates never claim measured speed or ignore incompatibility", () => {
  const rows = hardwareAdvice(hw, [
    ...models,
    ...["oxta-atlas", "oxta-classic", "oxta-reasoning"].map((id) => ({ ...models[0], id })),
  ]);
  NodeAssert.equal(rows.size, 11);
  NodeAssert.equal(rows.get("oxta-image-large").hardwareHint.level, "fits");
  NodeAssert.equal(rows.get("oxta-image-large").hardwareRank, undefined);
  NodeAssert.equal(rows.get("oxta-image-native").hardwareHint.level, "limited");
  NodeAssert.equal(rows.get("oxta-image-native").hardwareRank, undefined);
  NodeAssert.equal(rows.get("oxta-image-medium").hardwareRank, 1);
  NodeAssert.equal(rows.get("oxta-image-small").hardwareRank, 2);
  NodeAssert.equal(rows.get("oxta-plus").hardwareHint.level, "limited");
  NodeAssert.equal(rows.get("oxta-standard").hardwareHint.level, "fits");
  NodeAssert.match(rows.get("oxta-native").hardwareHint.detail, /RAM/);
  NodeAssert.equal(rows.get("oxta-atlas").hardwareRank, undefined);
  NodeAssert.equal(
    hardwareAdvice(hw, [{ ...models[2], device_supported: false }]).get("oxta-standard")
      .hardwareHint.level,
    "unavailable",
  );
  NodeAssert.equal(hardwareAdvice(hw, models, "wrong GPU").size, 0);
});
NodeTest.test("measured slow models yield the recommendation, even when active", () => {
  for (const [rate, level] of [
    [4.85, "verySlow"],
    [5, "slow"],
    [9.99, "slow"],
    [10, "normal"],
    [25, "fast"],
  ]) {
    const result = hardwareAdvice(
      hw,
      models.map((m) => ({ ...m, active: true })),
      gpu.name,
      new Map([["oxta-native", { rate, count: 3 }]]),
    );
    const native = result.get("oxta-native");
    NodeAssert.equal(native.hardwareHint.level, level);
    NodeAssert.match(native.hardwareHint.detail, /Mediana de 3/);
    NodeAssert.equal(native.hardwareRank, rate < 10 ? undefined : 1);
    if (rate < 10) {
      NodeAssert.equal(result.get("oxta-plus").hardwareRank, 1);
      const low = hardwareAdvice(
        hw,
        models,
        gpu.name,
        new Map([["oxta-native", { rate, count: 3 }]]),
      );
      NodeAssert.equal(low.get("oxta-native").hardwareHint.level, level);
      NodeAssert.match(low.get("oxta-native").hardwareHint.detail, /RAM.*Mediana/);
    }
  }
});
NodeTest.test("stale, malformed or unrelated timings do not leak into estimates", async () => {
  const now = Date.now();
  const raw = JSON.stringify({
    key: "x",
    samples: [
      { at: now, rate: 10 },
      { at: now, rate: 12 },
      { at: now, rate: 800 },
      { at: 1, rate: 1 },
      { at: now, rate: -2 },
    ],
  });
  NodeAssert.deepEqual(decodeSpeed(raw, "x", now), { rate: 12, count: 3 });
  NodeAssert.equal(decodeSpeed(raw, "y", now), undefined);
  NodeAssert.equal(decodeSpeed(raw, "x", now + 8 * 86400000), undefined);
  NodeAssert.equal(decodeSpeed("{", "x", now), undefined);
  NodeAssert.equal((await readSpeeds(undefined, "url", "version", "gpu")).size, 0);
});
