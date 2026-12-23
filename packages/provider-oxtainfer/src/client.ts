/**
 * OxtaInfer client definition: settings form, label, and Mochi glyph.
 * Browser- and React Native-safe.
 *
 * @module provider-oxtainfer/client
 */
import { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import { defineProviderClient } from "@t3tools/provider-core/client";

import { OxtaInferSettings } from "./settings.ts";

export const oxtainferClient = defineProviderClient({
  driverKind: ProviderDriverKind.make("oxtainfer"),
  label: "OxtaInfer",
  featured: true,
  settingsSchema: OxtaInferSettings,
  icon: {
    viewBox: "0 0 24 24",
    fill: { light: "#0F0F0F", dark: "#F5F5F5" },
    paths: [
      {
        d: "M12.9 1.6l-2.6 4.4h2.1l-1 3.2 3.3-4.6h-2.1l1.2-3h-.9Z",
      },
      {
        d: "M12 8.2c-3.9 0-6.7 2.8-6.7 6.8v2.2c0 1.4.8 2.4 2 2.4.8 0 1.4-.4 1.9-1 .4.7 1.1 1.2 2 1.2.9 0 1.6-.5 2-1.2.5.6 1.1 1 1.9 1 1.2 0 2-1 2-2.4V15c0-4-2.8-6.8-6.7-6.8h.6Zm-2.5 7.4a1.15 1.15 0 1 1 0-2.3 1.15 1.15 0 0 1 0 2.3Zm5 0a1.15 1.15 0 1 1 0-2.3 1.15 1.15 0 0 1 0 2.3Z",
      },
    ],
  },
});
