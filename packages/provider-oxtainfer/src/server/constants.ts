import type { ProviderOptionDescriptor } from "@t3tools/contracts/model";
import type { OrchestrationV2ProviderCapabilities } from "@t3tools/contracts/orchestrationV2";
import { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import type { RuntimeMode } from "@t3tools/contracts/providerPolicy";
import { AcpProviderCapabilities } from "@t3tools/provider-acp/server/capabilities";

export const OXTAINFER_DRIVER_KIND = ProviderDriverKind.make("oxtainfer");
export const OXTAINFER_DEFAULT_MODEL_SLUG = "qwen4-35b-a3b";
export const OXTAINFER_DEFAULT_DAEMON_URL = "http://127.0.0.1:8080";
export const OXTAINFER_THINKING_CONFIG_ID = "thinking";

export interface OxtaCatalogEntry {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly isDefault: boolean;
}

export const OXTAINFER_DEFAULT_CATALOG: ReadonlyArray<OxtaCatalogEntry> = [
  {
    id: "qwen4-35b-a3b",
    label: "Qwen4-35B-A3B (Padrão · OxtaInfer)",
    description: "MoE 35B ativo 3B · UD-IQ3_XXS · 0 host spill",
    isDefault: true,
  },
  {
    id: "qwen3-4b",
    label: "Qwen3-4B (Ultra-Rápido 100% VRAM)",
    description: "Denso 4B Q4_K_M · cabe inteiro na GTX 970 (2,33 GiB)",
    isDefault: false,
  },
  {
    id: "qwen3-8b",
    label: "Qwen3-8B (Rápido · Denso IQ3_XXS)",
    description: "Denso 8B compacto · ótimo equilíbrio qualidade/velocidade",
    isDefault: false,
  },
  {
    id: "muse-glimmer-1.5-30b",
    label: "Muse-Glimmer-1.5-30B (Denso)",
    description: "Denso 30B SWA+NoPE · motor Universal v3",
    isDefault: false,
  },
];

export const OXTAINFER_THINKING_OPTION: ProviderOptionDescriptor = {
  id: OXTAINFER_THINKING_CONFIG_ID,
  label: "Thinking",
  type: "select",
  options: [
    { id: "off", label: "Off", isDefault: true },
    { id: "low", label: "Low" },
    { id: "high", label: "High" },
    { id: "xhigh", label: "XHigh" },
  ],
};

export const OXTAINFER_SUPPORTED_RUNTIME_MODES = [
  "approval-required",
  "auto",
  "full-access",
] as const satisfies ReadonlyArray<RuntimeMode>;

export const OxtaInferProviderCapabilities = {
  ...AcpProviderCapabilities,
  sessions: {
    ...AcpProviderCapabilities.sessions,
    supportsModelSwitchInSession: true,
  },
  tools: {
    ...AcpProviderCapabilities.tools,
    supportsMcpTools: false,
  },
  subagents: {
    ...AcpProviderCapabilities.subagents,
    supportsSubagents: false,
    emitsSubagentLifecycle: false,
  },
} satisfies OrchestrationV2ProviderCapabilities;
