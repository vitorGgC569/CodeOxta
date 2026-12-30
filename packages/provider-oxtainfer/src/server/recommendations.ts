// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-date -- shared with standalone Node tests outside Effect runtime
import type { ServerProviderModel } from "@t3tools/contracts/server";
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";

// Hints for interactive use, never an override of the user's model or a load guarantee.
export interface MachineProfile {
  readonly ram_total_mib?: number;
  readonly ram_available_mib?: number;
  readonly avx2?: boolean;
  readonly adapters?: ReadonlyArray<{
    readonly name: string;
    readonly device_type: string;
    readonly vram_total_mib: number;
    readonly vram_free_mib: number;
    readonly supports_fp16?: boolean;
  }>;
}

interface Candidate {
  readonly id: string;
  readonly device_supported?: boolean;
  readonly arch_supported?: boolean;
  readonly negotiated_max_ctx?: number;
  readonly active?: boolean;
}

function positive(x: unknown): x is number {
  return typeof x === "number" && Number.isFinite(x) && x > 0;
}

type Hint = NonNullable<ServerProviderModel["hardwareHint"]>;
export type Advice = Pick<ServerProviderModel, "hardwareHint" | "hardwareRank">;
type Speed = { rate: number; count: number };

export function decodeSpeed(raw: string, key: string, now: number): Speed | undefined {
  try {
    const saved = JSON.parse(raw);
    if (saved?.key !== key || !Array.isArray(saved.samples)) return;
    const rates: number[] = [];
    for (const s of saved.samples.slice(-5)) {
      if (
        positive(s?.at) &&
        now >= s.at &&
        now - s.at <= 7 * 86400000 &&
        positive(s.rate) &&
        s.rate <= 10000
      )
        rates.push(s.rate);
    }
    if (!rates.length) return;
    rates.sort((a, b) => a - b);
    const n = rates.length;
    return { rate: (rates[Math.floor((n - 1) / 2)]! + rates[Math.floor(n / 2)]!) / 2, count: n };
  } catch {
    return;
  }
}

// Rates are bound to the daemon endpoint, engine build and GPU, never to a conversation.
export async function readSpeeds(
  home: string | undefined,
  endpoint: string,
  version: string | undefined,
  gpu: string | undefined,
): Promise<Map<string, Speed>> {
  const rates = new Map<string, Speed>();
  if (!home || !gpu || !version) return rates;
  const key = NodeCrypto.createHash("sha256")
    .update(JSON.stringify([endpoint, version, gpu]))
    .digest("hex")
    .slice(0, 16);
  await Promise.all(
    textProfiles.map(async ([id]) => {
      const raw = await NodeFSP.readFile(
        NodePath.join(home, "CodeOxta", "model-rates", id + ".json"),
        "utf8",
      ).catch(() => "");
      const speed = decodeSpeed(raw, key, Date.now());
      if (speed) rates.set(id, speed);
    }),
  );
  return rates;
}

// Conservative targets for interactive use in MiB, not hard loading requirements.
// The last field is preference within the category. Specialty variants are opt-in.
const textProfiles = [
  ["oxta-native", 24576, 4096, 7680, 1],
  ["oxta-plus", 8192, 6144, 7680, 2],
  ["oxta-standard", 4096, 3200, 3840, 3],
  ["oxta-compact", 3072, 1920, 2048, 4],
  ["oxta-reasoning", 24576, 4096, 7680, 0],
  ["oxta-classic", 24576, 4096, 7680, 0],
  ["oxta-atlas", 16384, 4096, 7680, 0],
] as const;

function measured({ rate, count }: Speed): Hint {
  const summary = count === 1 ? "Última resposta medida" : "Mediana de " + count + " respostas";
  return {
    level: rate < 5 ? "verySlow" : rate < 10 ? "slow" : rate < 25 ? "normal" : "fast",
    detail:
      summary +
      " · " +
      rate.toLocaleString("pt-BR", { maximumFractionDigits: 2 }) +
      " tokens/s durante a geração de texto. Exclui a preparação e a leitura do pedido.",
  };
}

export function hardwareAdvice(
  hw: MachineProfile | undefined,
  catalog: ReadonlyArray<Candidate>,
  adapterName?: string,
  rates: ReadonlyMap<string, Speed> = new Map(),
): ReadonlyMap<string, Advice> {
  const result = new Map<string, Advice>();
  const mark = (id: string, hardwareHint: Hint, rank = 0) =>
    result.set(id, rank ? { hardwareHint, hardwareRank: rank } : { hardwareHint });
  if (!hw || hw.avx2 !== true || !Array.isArray(hw.adapters)) return result;
  const ram = hw.ram_available_mib;
  if (!positive(hw.ram_total_mib) || !positive(ram) || ram > hw.ram_total_mib) return result;
  const gpu = hw.adapters.find(
    (a) =>
      a?.device_type === "discrete" &&
      typeof a.name === "string" &&
      (!adapterName || a.name === adapterName),
  );
  if (!gpu || gpu.supports_fp16 !== true) return result;
  const total = gpu.vram_total_mib;
  const free = gpu.vram_free_mib;
  if (!positive(total) || !positive(free) || free > total) return result;

  const estimate = (minRam: number, minFree: number, minTotal: number): Hint => {
    const low = ram < minRam || free < minFree || total < minTotal;
    const memory = ram < minRam ? "RAM" : "VRAM";
    const amount = (mib: number) => (mib / 1024).toFixed(1).replace(".", ",");
    return low
      ? {
          level: "limited",
          detail:
            memory +
            " abaixo da margem sugerida. Pode demorar ou falhar ao carregar. " +
            (ram < minRam
              ? amount(ram) + " GiB de RAM disponíveis, sugeridos " + amount(minRam)
              : total < minTotal
                ? amount(total) + " GiB de VRAM total, sugeridos " + amount(minTotal)
                : amount(free) + " GiB de VRAM livres, sugeridos " + amount(minFree)) +
            " GiB.",
        }
      : {
          level: "fits",
          detail: "Estimativa de memória favorável neste computador. Velocidade ainda não medida.",
        };
  };

  let eligible = 0;
  for (const [id, minRam, minFree, minTotal, rank] of textProfiles) {
    const row = catalog.find((m) => m.id === id);
    if (!row) continue;
    if (row.arch_supported === false) {
      mark(id, {
        level: "unsupported",
        detail: "O motor atual não oferece suporte a essa arquitetura.",
      });
      continue;
    }
    if (row.device_supported === false || row.negotiated_max_ctx === 0) {
      mark(id, {
        level: "unavailable",
        detail:
          "A calibração atual não liberou este modelo. Confira a memória disponível e a compatibilidade da GPU.",
      });
      continue;
    }
    if (
      row.device_supported !== true ||
      row.arch_supported !== true ||
      !positive(row.negotiated_max_ctx)
    )
      continue;
    const speed = rates.get(id);
    const budget =
      row.active === true
        ? { level: "fits" as const, detail: "Modelo carregado. Velocidade ainda não medida." }
        : estimate(minRam, minFree, minTotal);
    const hint = speed ? measured(speed) : budget;
    const slow = hint.level === "slow" || hint.level === "verySlow";
    if (budget.level === "limited") {
      mark(
        id,
        speed
          ? { level: slow ? hint.level : budget.level, detail: budget.detail + " " + hint.detail }
          : budget,
      );
    } else {
      mark(id, hint, slow || total < minTotal || !rank ? 0 : ++eligible);
    }
  }
  const media = (id: string, minRam: number, minFree: number, minTotal: number, rank: number) => {
    const hint = estimate(minRam, minFree, minTotal);
    mark(
      id,
      hint.level === "fits"
        ? {
            ...hint,
            detail:
              "Memória estimada suficiente. O tempo varia com a resolução e as configurações de geração.",
          }
        : hint,
      hint.level === "fits" ? rank : 0,
    );
  };
  const reserve = Math.max(768, Math.ceil(total / 10));
  media("oxta-image-medium", 10240, reserve + 3072, 7680, 1);
  media("oxta-image-small", 7168, reserve + 2048, 0, 2);
  media("oxta-image-large", 14336, reserve + 3072, 7680, 0);
  media("oxta-image-native", 17408, reserve + 3072, 7680, 0);
  return result;
}
