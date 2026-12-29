import * as NodeURL from "node:url";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { resolveSelfInvocation, type SelfInvocation } from "@t3tools/shared/nodeRuntime";
import type { OxtaInferSettings } from "../settings.ts";
import type * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import type * as Scope from "effect/Scope";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as EffectAcpErrors from "effect-acp/errors";

import type * as McpProviderSessions from "@t3tools/provider-core/server/McpProviderSessions";
import type * as ProviderHost from "@t3tools/provider-core/server/ProviderHost";
import { makeAcpNativeLoggerFactory } from "@t3tools/provider-acp/server/nativeLogging";
import * as AcpSessionRuntime from "@t3tools/provider-acp/server/AcpSessionRuntime";
import { acpPermissionDisposition } from "@t3tools/provider-acp/server/clientPolicy";
import { makeProviderFailure } from "@t3tools/provider-core/server/failure";
import { mergeProviderInstanceEnvironment } from "@t3tools/provider-core/server/instanceEnvironment";
import * as ProviderEventLoggers from "@t3tools/provider-core/server/ProviderEventLoggers";
import type * as IdAllocator from "@t3tools/provider-core/server/IdAllocator";
import {
  ProviderAdapterDriverCreateError,
  type ProviderAdapterDriver,
  type ProviderAdapterDriverCreateInput,
} from "@t3tools/provider-core/server/adapterDriver";
import {
  makeAcpAdapter,
  type AcpAdapterFlavor,
  type AcpAdapterRuntimeInput,
} from "@t3tools/provider-acp/server/adapter";

import {
  OXTAINFER_DEFAULT_MODEL_SLUG,
  OXTAINFER_DRIVER_KIND,
  OxtaInferProviderCapabilities,
} from "./constants.ts";
import { normalizeDaemonUrl } from "./status.ts";

export { OXTAINFER_DRIVER_KIND } from "./constants.ts";

const resolveAgentScriptPath = Effect.fn("OxtaInferAdapter.resolveAgentScriptPath")(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const hostEnvironment = yield* HostProcess.Environment;
  const workingDirectory = yield* HostProcess.WorkingDirectory;
  const here = NodeURL.fileURLToPath(new URL(".", import.meta.url));
  const rel = "packages/provider-oxtainfer/src/server/oxtainfer-acp-agent.mjs";
  const candidates: Array<string> = [];
  const appRoot = hostEnvironment.OXTAINFER_APP_ROOT?.trim();
  if (appRoot) {
    candidates.push(path.resolve(appRoot, rel));
  }
  candidates.push(
    path.resolve(here, "oxtainfer-acp-agent.mjs"),
    // Bundled server: apps/server/dist -> repo root is 3 levels up
    path.resolve(here, "../../..", rel),
    path.resolve(workingDirectory, rel),
    path.resolve(here, "../../../..", rel),
  );
  for (const candidate of candidates) {
    const exists = yield* fileSystem.exists(candidate).pipe(Effect.orElseSucceed(() => false));
    if (exists) return candidate;
  }
  return candidates[0]!;
});

export interface OxtaInferAdapterOptions {
  readonly instanceId: Parameters<typeof makeAcpAdapter>[0]["instanceId"];
  readonly settings: OxtaInferSettings;
  readonly environment: NodeJS.ProcessEnv;
  readonly executablePath: string;
  readonly agentScriptPath: string;
  readonly resolvedBinaryPath: string;
  readonly selfInvocation: SelfInvocation;
  readonly nativeLogging?: Parameters<typeof makeAcpAdapter>[0]["nativeLogging"];
}

function makeOxtaInferAcpRuntime(
  input: AcpAdapterRuntimeInput,
  options: OxtaInferAdapterOptions,
): Effect.Effect<
  AcpSessionRuntime.AcpSessionRuntime["Service"],
  EffectAcpErrors.AcpError,
  ChildProcessSpawner.ChildProcessSpawner | Scope.Scope
> {
  const { runtimePolicy: _runtimePolicy, processEnvironment, ...runtimeOptions } = input;
  const daemonUrl = normalizeDaemonUrl(
    options.settings.daemonUrl,
    processEnvironment?.OXTAINFER_DAEMON_URL ?? options.environment.OXTAINFER_DAEMON_URL,
  );
  return Layer.build(
    AcpSessionRuntime.layer({
      ...runtimeOptions,
      spawn: {
        command: options.executablePath,
        args: [options.agentScriptPath],
        cwd: input.cwd,
        env: {
          ...options.environment,
          ...processEnvironment,
          ELECTRON_RUN_AS_NODE: "1",
          OXTAINFER_DAEMON_URL: daemonUrl,
          OXTAINFER_BINARY_PATH: options.resolvedBinaryPath,
        },
      },
      cancelBehavior: "wait-for-prompt",
    }),
  ).pipe(
    Effect.flatMap((context) =>
      Effect.service(AcpSessionRuntime.AcpSessionRuntime).pipe(Effect.provide(context)),
    ),
  );
}

const encodeImageSettings = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

const applyOxtaModelSelection = Effect.fn("OxtaInferAdapter.applyModelSelection")(
  function* (input: {
    readonly runtime: AcpSessionRuntime.AcpSessionRuntime["Service"];
    readonly modelSelection: {
      readonly model: string;
      readonly options?:
        | ReadonlyArray<{ readonly id: string; readonly value: string | boolean }>
        | undefined;
    };
  }) {
    const requested = input.modelSelection.model.trim() || OXTAINFER_DEFAULT_MODEL_SLUG;
    yield* input.runtime.setConfigOption("model", requested, { allowUnlistedValue: true });
    if (requested === "oxta-image-small" || requested === "oxta-image-medium") {
      const settings = Object.fromEntries(
        (input.modelSelection.options ?? [])
          .filter(({ id }) => id === "imageSize" || id === "imageSteps")
          .map(({ id, value }) => [id, value]),
      );
      yield* input.runtime.setConfigOption(
        "oxtaImage",
        yield* encodeImageSettings(settings).pipe(Effect.orDie),
        {
          allowUnlistedValue: true,
          resendCurrentValue: true,
        },
      );
    }
    return requested;
  },
);

const isAcpRequestError = Schema.is(EffectAcpErrors.AcpRequestError);

function makeOxtaInferAcpAdapterFlavor(options: OxtaInferAdapterOptions): AcpAdapterFlavor {
  return {
    driver: OXTAINFER_DRIVER_KIND,
    runtimeHarness: "oxtainfer",
    capabilities: OxtaInferProviderCapabilities,
    promptFailure: (cause) =>
      makeProviderFailure({
        cause,
        ...(isAcpRequestError(cause)
          ? {
              message: cause.errorMessage,
              code: String(cause.code),
              class: "provider_error" as const,
            }
          : { class: "provider_error" as const }),
      }),
    makeRuntime: (input) => makeOxtaInferAcpRuntime(input, options),
    ownedModelOptionIds: ["imageSize", "imageSteps", "imageSeed"],
    applyModelSelection: ({ runtime, modelSelection }) =>
      applyOxtaModelSelection({ runtime, modelSelection }),
    permissionDisposition: acpPermissionDisposition,
  };
}

export const makeOxtaInferAdapter = Effect.fn("makeOxtaInferAdapter")(function* (
  options: OxtaInferAdapterOptions,
) {
  return yield* makeAcpAdapter({
    instanceId: options.instanceId,
    flavor: makeOxtaInferAcpAdapterFlavor(options),
    selfInvocation: options.selfInvocation,
    ...(options.nativeLogging === undefined ? {} : { nativeLogging: options.nativeLogging }),
  });
});

export type OxtaInferAdapterDriverEnv =
  | ChildProcessSpawner.ChildProcessSpawner
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | IdAllocator.IdAllocatorV2
  | Path.Path
  | McpProviderSessions.McpProviderSessions
  | ProviderEventLoggers.ProviderEventLoggers
  | ProviderHost.ProviderHost;

export const makeOxtaInferAdapterDriver = (
  resolvedBinaryPath: string,
): ProviderAdapterDriver<OxtaInferSettings, OxtaInferAdapterDriverEnv> => ({
  create: Effect.fn("OxtaInferAdapterDriver.create")(
    function* (input: ProviderAdapterDriverCreateInput<OxtaInferSettings>) {
      const hostEnvironment = yield* HostProcess.Environment;
      const executablePath = yield* HostProcess.ExecutablePath;
      const agentScriptPath = yield* resolveAgentScriptPath();
      const selfInvocation = yield* resolveSelfInvocation();
      const providerEventLoggers = yield* ProviderEventLoggers.ProviderEventLoggers;
      const makeNativeLogger = yield* makeAcpNativeLoggerFactory();
      return yield* makeOxtaInferAdapter({
        instanceId: input.instanceId,
        settings: { ...input.config, enabled: input.enabled },
        environment: yield* mergeProviderInstanceEnvironment(input.environment, hostEnvironment),
        executablePath,
        agentScriptPath,
        resolvedBinaryPath,
        selfInvocation,
        nativeLogging: (threadId) =>
          makeNativeLogger({
            nativeEventLogger: providerEventLoggers.native,
            provider: OXTAINFER_DRIVER_KIND,
            threadId,
          }),
      });
    },
    (effect, input) =>
      effect.pipe(
        Effect.mapError(
          (cause) =>
            new ProviderAdapterDriverCreateError({
              driver: OXTAINFER_DRIVER_KIND,
              instanceId: input.instanceId,
              detail: "Failed to create the OxtaInfer ACP adapter.",
              cause,
            }),
        ),
      ),
  ),
});
