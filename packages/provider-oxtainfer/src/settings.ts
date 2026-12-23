/**
 * OxtaInfer instance settings. Browser-safe schema shared by client and server.
 *
 * @module provider-oxtainfer/settings
 */
import { CustomModelSetting } from "@t3tools/contracts/model";
import { makeBinaryPathSetting, makeProviderSettingsSchema } from "@t3tools/contracts/settings";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

export const OxtaInferSettings = makeProviderSettingsSchema(
  {
    enabled: Schema.Boolean.pipe(
      Schema.withDecodingDefault(Effect.succeed(true)),
      Schema.annotateKey({ providerSettingsForm: { hidden: true } }),
    ),
    binaryPath: makeBinaryPathSetting("").pipe(
      Schema.annotateKey({
        title: "OxtaInfer binary path",
        description:
          "Optional override path to oxtainfer-cli.exe. Leave empty to use the bundled binary in CodeOxta/bin/oxtainfer-cli.exe.",
        providerSettingsForm: {
          placeholder: "bin/oxtainfer-cli.exe",
          clearWhenEmpty: "omit",
        },
      }),
    ),
    daemonUrl: Schema.String.pipe(
      Schema.withDecodingDefault(Effect.succeed("http://127.0.0.1:8080")),
      Schema.annotateKey({
        title: "OxtaInfer Daemon URL",
        description: "Local HTTP address of the OxtaInfer daemon.",
        providerSettingsForm: { placeholder: "http://127.0.0.1:8080" },
      }),
    ),
    customModels: Schema.Array(CustomModelSetting).pipe(
      Schema.withDecodingDefault(Effect.succeed([])),
      Schema.annotateKey({ providerSettingsForm: { hidden: true } }),
    ),
  },
  {
    order: ["binaryPath", "daemonUrl"],
  },
);
export type OxtaInferSettings = typeof OxtaInferSettings.Type;
