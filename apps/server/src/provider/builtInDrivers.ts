import { OxtaInferDriver, type OxtaInferDriverEnv } from "@t3tools/provider-oxtainfer/server";
import type { AnyProviderDriver } from "@t3tools/provider-core/server/driver";

export type BuiltInDriversEnv = OxtaInferDriverEnv;

export const BUILT_IN_DRIVERS: ReadonlyArray<AnyProviderDriver<BuiltInDriversEnv>> = [
  OxtaInferDriver,
];

export type BuiltInUsageReadersEnv = never;

export const BUILT_IN_USAGE_DRIVERS: ReadonlyArray<
  AnyProviderDriver<BuiltInDriversEnv, BuiltInUsageReadersEnv>
> = [];
