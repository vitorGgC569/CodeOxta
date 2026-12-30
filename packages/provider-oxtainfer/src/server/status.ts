import * as NodeURL from "node:url";
import * as NodeOS from "node:os";
import type { ServerProviderModel } from "@t3tools/contracts/server";
import { hardwareAdvice, readSpeeds, type Advice, type MachineProfile } from "./recommendations.ts";
import type { OxtaInferSettings } from "../settings.ts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { createModelCapabilities } from "@t3tools/shared/model";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as Path from "effect/Path";

import {
  OXTAINFER_DEFAULT_CATALOG,
  OXTAINFER_DEFAULT_DAEMON_URL,
  OXTAINFER_DRIVER_KIND,
  OXTAINFER_SUPPORTED_RUNTIME_MODES,
  OXTAINFER_THINKING_OPTION,
} from "./constants.ts";
import {
  buildServerProvider,
  type ProviderProbeResult,
  providerModelsFromSettings,
  type ServerProviderDraft,
} from "@t3tools/provider-core/server/snapshotProbe";

const OXTAINFER_MODEL_CAPABILITIES = createModelCapabilities({
  optionDescriptors: [OXTAINFER_THINKING_OPTION],
});

const DIRECT_CAPABILITIES = createModelCapabilities({ optionDescriptors: [] });
const capabilitiesFor = (id: string) =>
  id.startsWith("oxta-video-") ||
  id.startsWith("oxta-image-") ||
  ["oxta-compact", "qwen3-4b", "muse-glimmer-1.5-30b"].includes(id)
    ? DIRECT_CAPABILITIES
    : OXTAINFER_MODEL_CAPABILITIES;

const oxtaPresentation = {
  displayName: "OxtaInfer",
  showInteractionModeToggle: false,
  supportedRuntimeModes: OXTAINFER_SUPPORTED_RUNTIME_MODES,
};

const daemonProbeTimeout = Duration.millis(1500);

const listBundledOxtaBinaryCandidates = (input: {
  readonly path: Path.Path;
  readonly platform: NodeJS.Platform;
  readonly environment: NodeJS.ProcessEnv;
  readonly workingDirectory: string;
}): ReadonlyArray<string> => {
  const here = NodeURL.fileURLToPath(new URL(".", import.meta.url));
  const exeName = input.platform === "win32" ? "oxtainfer-cli.exe" : "oxtainfer-cli";
  const candidates: Array<string> = [];
  const runtime = input.environment.CODEOXTA_ENGINE_DIR?.trim();
  if (runtime) candidates.push(input.path.resolve(runtime, exeName));
  const appRoot = input.environment.OXTAINFER_APP_ROOT?.trim();
  if (appRoot) {
    candidates.push(input.path.resolve(appRoot, "bin", exeName));
  }
  candidates.push(
    // Bundled server: apps/server/dist -> repo root is 3 levels up (../.. is apps/)
    input.path.resolve(here, "../../..", "bin", exeName),
    // Source dev mode: packages/provider-oxtainfer/src/server -> repo root is 4 levels up
    input.path.resolve(here, "../../../..", "bin", exeName),
    // Fallback relative to current working directory
    input.path.resolve(input.workingDirectory, "bin", exeName),
    // Alternative dist nesting (just in case)
    input.path.resolve(here, "../..", "bin", exeName),
  );
  return candidates;
};

export const resolveOxtaBinaryPath = Effect.fn("resolveOxtaBinaryPath")(function* (
  settings: Pick<OxtaInferSettings, "binaryPath">,
) {
  const configured = settings.binaryPath?.trim();
  if (configured && configured.length > 0) {
    return configured;
  }
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const platform = yield* HostProcess.Platform;
  const environment = yield* HostProcess.Environment;
  const workingDirectory = yield* HostProcess.WorkingDirectory;
  const candidates = listBundledOxtaBinaryCandidates({
    path,
    platform,
    environment,
    workingDirectory,
  });
  for (const candidate of candidates) {
    const exists = yield* fileSystem.exists(candidate).pipe(Effect.orElseSucceed(() => false));
    if (exists) {
      return candidate;
    }
  }
  return candidates[0]!;
});

export function normalizeDaemonUrl(url: string | undefined, envUrl?: string | undefined): string {
  const configured = (url ?? "").trim();
  const fromEnv = (envUrl ?? "").trim();
  const base =
    configured.length > 0 && configured !== OXTAINFER_DEFAULT_DAEMON_URL
      ? configured
      : fromEnv.length > 0
        ? fromEnv
        : configured.length > 0
          ? configured
          : OXTAINFER_DEFAULT_DAEMON_URL;
  return base.replace(/\/+$/, "");
}

interface DaemonModelEntry {
  readonly arch_supported?: boolean;
  readonly device_supported?: boolean;
  readonly negotiated_max_ctx?: number;
  readonly id: string;
  readonly label?: string;
  readonly is_default?: boolean;
  readonly installed?: boolean;
  readonly active?: boolean;
  readonly phase?: string;
}

const catalogEntry = (id: string) =>
  OXTAINFER_DEFAULT_CATALOG.find((entry) => entry.id === id || entry.publicId === id);

const buildModels = (
  settings: OxtaInferSettings,
  liveModels?: ReadonlyArray<DaemonModelEntry>,
): ReadonlyArray<ServerProviderModel> => {
  const baseEntries =
    liveModels && liveModels.length > 0
      ? liveModels
          .filter((m) => !m.id.startsWith("oxta-video-") && !m.id.startsWith("oxta-image-"))
          .map((m) => {
            const fallback = catalogEntry(m.id);
            const slug = fallback?.id ?? m.id;
            const baseLabel = fallback?.label ?? m.label ?? m.id;
            return {
              slug,
              name: baseLabel,
              isCustom: false,
              isDefault: m.is_default === true || fallback?.isDefault === true,
              capabilities: capabilitiesFor(slug),
            };
          })
      : OXTAINFER_DEFAULT_CATALOG.map((m) => ({
          slug: m.id,
          name: m.label,
          isCustom: false,
          isDefault: m.isDefault,
          capabilities: capabilitiesFor(m.id),
        }));

  // The text daemon only advertises models it can prepare itself.
  for (const image of OXTAINFER_DEFAULT_CATALOG.filter((m) => m.id.startsWith("oxta-image-"))) {
    if (!baseEntries.some((m) => m.slug === image.id)) {
      baseEntries.push({
        slug: image.id,
        name: image.label,
        isDefault: false,
        isCustom: false,
        capabilities: DIRECT_CAPABILITIES,
      });
    }
  }
  return providerModelsFromSettings(
    baseEntries,
    settings.customModels,
    OXTAINFER_MODEL_CAPABILITIES,
  ).filter((m) => !m.isCustom || !/^oxta-(image|video)-/i.test(m.slug));
};

const snapshot = (
  settings: OxtaInferSettings,
  checkedAt: string,
  probe: ProviderProbeResult,
  liveModels?: ReadonlyArray<DaemonModelEntry>,
  advice: ReadonlyMap<string, Advice> = new Map(),
): ServerProviderDraft => ({
  ...buildServerProvider({
    driver: OXTAINFER_DRIVER_KIND,
    presentation: oxtaPresentation,
    enabled: settings.enabled,
    checkedAt,
    models: buildModels(settings, liveModels).map((model) => {
      const hint = advice.get(catalogEntry(model.slug)?.publicId ?? model.slug);
      return !model.isCustom && hint ? { ...model, ...hint } : model;
    }),
    probe,
  }),
  supportsTextGeneration: false,
});

export const buildInitialOxtaInferProviderSnapshot = (
  settings: OxtaInferSettings,
): Effect.Effect<ServerProviderDraft> =>
  Effect.map(DateTime.now, (now) =>
    snapshot(settings, DateTime.formatIso(now), {
      installed: true,
      version: null,
      status: settings.enabled ? "ready" : "warning",
      auth: { status: "authenticated", label: "Local GPU · OxtaInfer" },
      ...(settings.enabled ? {} : { message: "OxtaInfer is disabled in CodeOxta settings." }),
    }),
  );

const fetchDaemonJson = Effect.fn("fetchDaemonJson")(
  function* <T>(url: string) {
    const httpClient = yield* HttpClient.HttpClient;
    const response = yield* httpClient.execute(HttpClientRequest.get(url));
    if (response.status < 200 || response.status >= 300) {
      return undefined;
    }
    return (yield* response.json) as T;
  },
  Effect.timeout(daemonProbeTimeout),
  Effect.orElseSucceed(() => undefined),
);

interface DaemonStatus {
  readonly phase?: string;
  readonly active_model?: string | null;
  readonly adapter_name?: string;
  readonly vram_allocated_mib?: number;
  readonly service?: string;
  readonly api_version?: number;
  readonly version?: string;
  readonly transfer?: { readonly stage?: string };
  readonly progress_pct?: number;
  readonly mb_per_s?: number;
  readonly message?: string;
}

function formatDaemonMessage(st: DaemonStatus | undefined): string | undefined {
  if (!st) return undefined;
  const label = st.active_model ? (catalogEntry(st.active_model)?.label ?? "OXTA") : "modelo";
  if (
    st.transfer?.stage &&
    st.message &&
    (st.phase === "downloading" || st.phase === "loading" || st.transfer.stage === "error")
  )
    return st.message;
  if (st.phase === "downloading") {
    const pct = typeof st.progress_pct === "number" ? st.progress_pct.toFixed(1) : "0.0";
    const speed = typeof st.mb_per_s === "number" ? st.mb_per_s.toFixed(1) : "0.0";
    return `Baixando ${label}: ${pct}% (${speed} MB/s)`;
  }
  if (st.phase === "loading") {
    return `Carregando ${label}...`;
  }
  if (st.phase === "ready" && st.active_model) {
    const vram = typeof st.vram_allocated_mib === "number" ? st.vram_allocated_mib.toFixed(0) : "?";
    const gpu = st.adapter_name ? `${st.adapter_name} · ` : "";
    return `${gpu}${label} pronto (${vram} MiB VRAM)`;
  }
  if (st.phase === "error" && st.message) {
    return st.message;
  }
  return undefined;
}

export const checkOxtaInferProviderStatus = Effect.fn("checkOxtaInferProviderStatus")(function* (
  settings: OxtaInferSettings,
  envDaemonUrl?: string | undefined,
): Effect.fn.Return<
  ServerProviderDraft,
  never,
  FileSystem.FileSystem | Path.Path | HttpClient.HttpClient
> {
  const checkedAt = DateTime.formatIso(yield* DateTime.now);
  if (!settings.enabled) {
    return snapshot(settings, checkedAt, {
      installed: false,
      version: null,
      status: "warning",
      auth: { status: "unknown" },
      message: "OxtaInfer is disabled in CodeOxta settings.",
    });
  }

  const fileSystem = yield* FileSystem.FileSystem;
  const binaryPath = yield* resolveOxtaBinaryPath(settings);
  const exists = yield* fileSystem.exists(binaryPath).pipe(Effect.orElseSucceed(() => false));
  const daemonUrl = normalizeDaemonUrl(settings.daemonUrl, envDaemonUrl);
  const [modelsPayload, liveStatus, hardware] = yield* Effect.all(
    [
      fetchDaemonJson<{ models?: ReadonlyArray<DaemonModelEntry> }>(`${daemonUrl}/api/models`),
      fetchDaemonJson<DaemonStatus>(`${daemonUrl}/api/status`),
      fetchDaemonJson<MachineProfile>(`${daemonUrl}/api/hardware`),
    ],
    { concurrency: "unbounded" },
  );
  const liveModels = Array.isArray(modelsPayload?.models) ? modelsPayload.models : undefined;

  if (liveStatus && (liveStatus.service !== "oxtainfer" || liveStatus.api_version !== 1)) {
    return snapshot(settings, checkedAt, {
      installed: exists,
      version: null,
      status: "error",
      auth: { status: "unknown" },
      message: "Serviço local incompatível. Confira a porta do OxtaInfer.",
    });
  }

  if (!exists && !liveModels) {
    return snapshot(settings, checkedAt, {
      installed: false,
      version: null,
      status: "error",
      auth: { status: "unknown" },
      message: `OxtaInfer binary not found at ${binaryPath}. Place oxtainfer-cli.exe in CodeOxta/bin/ or configure Binary Path.`,
    });
  }

  const environment = yield* HostProcess.Environment;
  // /api/hardware reports RAM at calibration time. Only the local Windows daemon
  // shares the server's live physical-memory reading.
  const localWindows =
    (yield* HostProcess.Platform) === "win32" &&
    /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i.test(daemonUrl);
  const machine =
    hardware && localWindows
      ? { ...hardware, ram_available_mib: Math.floor(NodeOS.freemem() / 1048576) }
      : hardware;
  const statusMessage = liveModels
    ? formatDaemonMessage(liveStatus)
    : "Pronto · daemon inicia automaticamente ao enviar mensagem.";
  const authLabel = liveStatus?.adapter_name
    ? `Local GPU · ${liveStatus.adapter_name}`
    : "Local GPU · OxtaInfer";

  return snapshot(
    settings,
    checkedAt,
    {
      installed: true,
      version: liveStatus?.version ?? null,
      status: "ready",
      auth: { status: "authenticated", label: authLabel },
      ...(statusMessage ? { message: statusMessage } : {}),
    },
    liveModels,
    hardwareAdvice(
      liveStatus ? machine : undefined,
      (liveModels ?? []).map((m) => ({ ...m, id: catalogEntry(m.id)?.publicId ?? m.id })),
      liveStatus?.adapter_name,
      yield* Effect.promise(() =>
        readSpeeds(
          environment.LOCALAPPDATA,
          daemonUrl,
          liveStatus?.version,
          liveStatus?.adapter_name ||
            (Array.isArray(hardware?.adapters)
              ? hardware.adapters.find((a) => a?.device_type === "discrete")?.name
              : undefined),
        ),
      ),
    ),
  );
});
