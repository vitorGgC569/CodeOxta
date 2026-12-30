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
  readonly publicId: string;
  readonly label: string;
  readonly description: string;
  readonly isDefault: boolean;
}

export const OXTAINFER_DEFAULT_CATALOG: ReadonlyArray<OxtaCatalogEntry> = [
  {
    id: "qwen4-35b-a3b",
    publicId: "oxta-native",
    label: "OXTA Native",
    description: "Inteligência principal · 26,77 GiB (OxtaPack C2.1 automático)",
    isDefault: true,
  },
  {
    id: "oxta-reasoning",
    publicId: "oxta-reasoning",
    label: "OXTA Reasoning",
    description: "Raciocínio complexo · mesmos pesos do Native (sem download extra)",
    isDefault: false,
  },
  {
    id: "qwen3-4b",
    publicId: "oxta-standard",
    label: "OXTA Standard",
    description: "Conversação e código cotidiano · 2,33 GiB (100% VRAM)",
    isDefault: false,
  },
  {
    id: "oxta-compact",
    publicId: "oxta-compact",
    label: "OXTA Compact",
    description: "Respostas rápidas e tarefas simples · 1,14 GiB",
    isDefault: false,
  },
  {
    id: "qwen4-35b-gguf",
    publicId: "oxta-classic",
    label: "OXTA Classic",
    description: "Alternativa conservadora · 26,76 GiB (A32 Exact)",
    isDefault: false,
  },
  {
    id: "qwen3-8b",
    publicId: "oxta-plus",
    label: "OXTA Plus",
    description: "Conversação e raciocínio · 4,68 GiB",
    isDefault: false,
  },
  {
    id: "muse-glimmer-1.5-30b",
    publicId: "oxta-atlas",
    label: "OXTA Atlas",
    description: "Modelo denso · 12,22 GiB",
    isDefault: false,
  },
  {
    id: "oxta-image-small",
    publicId: "oxta-image-small",
    label: "OXTA Image Small",
    description: "OXTA Image 2.1 · 8,38 GiB · pesquisa não comercial",
    isDefault: false,
  },
  {
    id: "oxta-image-medium",
    publicId: "oxta-image-medium",
    label: "OXTA Image Medium",
    description: "OXTA Image 2.1 · 9,34 GiB · pesquisa não comercial",
    isDefault: false,
  },
  {
    id: "oxta-image-large",
    publicId: "oxta-image-large",
    label: "OXTA Image Large",
    description: "OXTA Image 2.1 · 15,86 GiB · pesquisa não comercial",
    isDefault: false,
  },
  {
    id: "oxta-image-native",
    publicId: "oxta-image-native",
    label: "OXTA Image Native",
    description: "OXTA Image 2.1 · 30,84 GiB · pesquisa não comercial",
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
    supportsMcpTools: true,
  },
  subagents: {
    ...AcpProviderCapabilities.subagents,
    supportsSubagents: false,
    emitsSubagentLifecycle: false,
  },
} satisfies OrchestrationV2ProviderCapabilities;
