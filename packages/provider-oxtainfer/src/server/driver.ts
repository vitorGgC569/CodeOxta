import { TextGenerationError } from "@t3tools/contracts/git";
import { OxtaInferSettings } from "../settings.ts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as HttpClient from "effect/http/HttpClient";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import { makeLazyProviderAdapter } from "@t3tools/provider-core/server/lazyAdapter";
import { acpSelectionTransition } from "@t3tools/provider-core/server/selectionTransition";
import type { OxtaInferAdapterDriverEnv } from "./adapter.ts";
import { ProviderDriverError } from "@t3tools/provider-core/server/errors";
import {
  buildInitialOxtaInferProviderSnapshot,
  checkOxtaInferProviderStatus,
  resolveOxtaBinaryPath,
} from "./status.ts";
import { makeManagedServerProvider } from "@t3tools/provider-core/server/managedProvider";
import { makeManualOnlyProviderMaintenanceCapabilities } from "@t3tools/provider-core/server/maintenanceResolver";
import {
  defaultProviderContinuationIdentity,
  type ProviderDriver,
  type ProviderInstance,
} from "@t3tools/provider-core/server/driver";
import { withInstanceIdentity } from "@t3tools/provider-core/server/instanceIdentity";
import { expandHomePath } from "@t3tools/provider-core/server/pathExpansion";
import {
  haveProviderSnapshotSettingsChanged,
  makeProviderSnapshotSettingsSource,
  type ProviderSnapshotSettings,
} from "@t3tools/provider-core/server/snapshotSettings";
import type { ProviderTextGeneration } from "@t3tools/provider-core/server/textGeneration";
import { OXTAINFER_DRIVER_KIND, OxtaInferProviderCapabilities } from "./constants.ts";

const decodeOxtaInferSettings = Schema.decodeSync(OxtaInferSettings);

const unsupportedTextGeneration: ProviderTextGeneration = (() => {
  const unsupported = (operation: string) =>
    Effect.fail(
      new TextGenerationError({
        operation,
        detail: "OxtaInfer does not provide background application text generation.",
      }),
    );
  return {
    generateCommitMessage: () => unsupported("generateCommitMessage"),
    generatePrContent: () => unsupported("generatePrContent"),
    generateBranchName: () => unsupported("generateBranchName"),
    generateThreadTitle: () => unsupported("generateThreadTitle"),
    generateReviewGuide: () => unsupported("generateReviewGuide"),
    generateTranscriptionPostProcessing: () => unsupported("generateTranscriptionPostProcessing"),
  };
})();

export type OxtaInferDriverEnv =
  | OxtaInferAdapterDriverEnv
  | FileSystem.FileSystem
  | HttpClient.HttpClient
  | Path.Path;

export const OxtaInferDriver: ProviderDriver<OxtaInferSettings, OxtaInferDriverEnv> = {
  driverKind: OXTAINFER_DRIVER_KIND,
  metadata: {
    displayName: "OxtaInfer",
    supportsMultipleInstances: false,
  },
  configSchema: OxtaInferSettings,
  defaultConfig: (): OxtaInferSettings => decodeOxtaInferSettings({}),
  create: Effect.fn("OxtaInferDriver.create")(function* ({
    instanceId,
    displayName,
    accentColor,
    environment,
    enabled,
    config,
  }) {
    const fileSystem = yield* FileSystem.FileSystem;
    const httpClient = yield* HttpClient.HttpClient;
    const path = yield* Path.Path;
    const homeDir = yield* HostProcess.HomeDirectory;
    const hostEnvironment = yield* HostProcess.Environment;
    const continuationIdentity = defaultProviderContinuationIdentity({
      driverKind: OXTAINFER_DRIVER_KIND,
      instanceId,
    });
    const stampIdentity = withInstanceIdentity({
      instanceId,
      driverKind: OXTAINFER_DRIVER_KIND,
      displayName: displayName ?? "OxtaInfer",
      accentColor,
      continuationGroupKey: continuationIdentity.continuationKey,
    });
    const effectiveConfig = {
      ...config,
      enabled,
      binaryPath: config.binaryPath ? expandHomePath(config.binaryPath, homeDir) : "",
    } satisfies OxtaInferSettings;
    const resolvedBinaryPath = yield* resolveOxtaBinaryPath(effectiveConfig);
    const snapshotSettings = yield* makeProviderSnapshotSettingsSource(effectiveConfig);
    const snapshot = yield* makeManagedServerProvider<ProviderSnapshotSettings<OxtaInferSettings>>({
      resolveMaintenance: () =>
        Effect.succeed(
          makeManualOnlyProviderMaintenanceCapabilities({
            provider: OXTAINFER_DRIVER_KIND,
            packageName: null,
          }),
        ),
      getSettings: snapshotSettings.getSettings,
      streamSettings: snapshotSettings.streamSettings,
      haveSettingsChanged: haveProviderSnapshotSettingsChanged,
      initialSnapshot: (settings) =>
        buildInitialOxtaInferProviderSnapshot(settings.provider).pipe(Effect.map(stampIdentity)),
      checkProvider: checkOxtaInferProviderStatus(
        effectiveConfig,
        hostEnvironment.OXTAINFER_DAEMON_URL,
      ).pipe(
        Effect.map(stampIdentity),
        Effect.provideService(FileSystem.FileSystem, fileSystem),
        Effect.provideService(HttpClient.HttpClient, httpClient),
        Effect.provideService(Path.Path, path),
      ),
    }).pipe(
      Effect.mapError(
        (cause) =>
          new ProviderDriverError({
            driver: OXTAINFER_DRIVER_KIND,
            instanceId,
            detail: "Failed to build the OxtaInfer provider snapshot.",
            cause,
          }),
      ),
    );

    const orchestrationAdapter = yield* makeLazyProviderAdapter({
      instanceId,
      driver: OXTAINFER_DRIVER_KIND,
      getCapabilities: () => Effect.succeed(OxtaInferProviderCapabilities),
      planSelectionTransition: (transition) => Effect.succeed(acpSelectionTransition(transition)),
      loadModule: () => import("./adapter.ts"),
      create: ({ makeOxtaInferAdapterDriver }) =>
        makeOxtaInferAdapterDriver(resolvedBinaryPath).create({
          instanceId,
          displayName,
          accentColor,
          environment,
          enabled,
          config: effectiveConfig,
        }),
    });

    return {
      instanceId,
      driverKind: OXTAINFER_DRIVER_KIND,
      continuationIdentity,
      displayName: displayName ?? "OxtaInfer",
      accentColor,
      enabled,
      snapshot,
      orchestrationAdapter,
      textGeneration: unsupportedTextGeneration,
    } satisfies ProviderInstance;
  }),
};
