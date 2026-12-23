<p align="center">
  <a href="https://github.com/vitorGgC569/CodeOxta/releases/latest">
    <img src="./.github/readme/mochi-logo.svg" width="96" height="96" alt="CodeOxta logo" />
  </a>
</p>

<h1 align="center">CodeOxta</h1>

<p align="center">IDE local de programação sobre o motor nativo OxtaInfer (Rust + Vulkan) — zero nuvem, zero Python.</p>

<p align="center">
  <a href="https://github.com/vitorGgC569/CodeOxta/releases/latest"><strong>Download</strong></a> ·
  <a href="https://github.com/vitorGgC569/CodeOxta/releases">Releases</a> ·
  <a href="https://github.com/vitorGgC569/CodeOxta/issues">Issues</a> ·
  <a href="./README_OXTA.md">Guia PT-BR</a>
</p>

<p align="center">
  <a href="https://github.com/vitorGgC569/CodeOxta/releases/latest">
    <img src="./.github/readme/codeoxta-hero.png" width="100%" alt="CodeOxta running locally with Mochi mascot, 3 active chats, and Qwen3-4B generating a dark-mode HTML landing page" />
  </a>
</p>

O **CodeOxta** reúne uma interface desktop rápida e um agente de programação com ferramentas locais (`read_file`, `write_file`, `edit_file`, `list_files`, `grep`, `run_command`) sobre o binário portátil **OxtaInfer** (`x86-64-v3`, Vulkan, sem AVX-512 e sem depender de Ollama, `llama.cpp`, Python ou PyTorch).

## Instalação (Windows 64-bit)

- **Instalador recomendado (NSIS em Português):** [Instalador mais recente](https://github.com/vitorGgC569/CodeOxta/releases/latest)
  - Instala sem exigir administrador (`%LOCALAPPDATA%\Programs\CodeOxta`), inclui Node.js + `oxtainfer-cli.exe` embutidos, cria atalhos e usa `app.disableHardwareAcceleration()` (aceleração gráfica da interface desativada).
- **Pacote portátil ZIP:** [`CodeOxta-Portable-Win64.zip`](https://github.com/vitorGgC569/CodeOxta/releases/latest)
  - Basta extrair e abrir `Iniciar-CodeOxta.bat` (ou `Diagnostico-Hardware.bat`).

Veja mais detalhes técnicos e comandos de build no [Guia PT-BR](./README_OXTA.md).

## Modelos disponíveis no seletor único Oxta

| ID                     | Modelo                       | Tamanho   | Observação                                                      |
| ---------------------- | ---------------------------- | --------- | --------------------------------------------------------------- |
| `qwen4-35b-a3b`        | **Qwen4-35B-A3B (Padrão)**   | 26,76 GiB | MoE 35B ativo 3B (`UD-IQ3_XXS`, 2 shards)                       |
| `qwen3-4b`             | **Qwen3-4B (Compacto)**      | 2,33 GiB  | Denso 4B `Q4_K_M` · opção de menor tamanho                      |
| `qwen3-8b`             | Qwen3-8B (Rápido · Denso)    | 3,18 GiB  | Denso 8B `UD-IQ3_XXS` · equilíbrio entre qualidade e velocidade |
| `muse-glimmer-1.5-30b` | Muse-Glimmer-1.5-30B (Denso) | 12,22 GiB | Denso 30B SWA+NoPE · motor Universal v3                         |

Ao selecionar um modelo ainda não baixado, o CodeOxta faz download retomável com validação de cabeçalho `GGUF` em `%LOCALAPPDATA%\OxtaInfer\models\`.

## Thinking Mode e Ferramentas Locais

- **Thinking Mode (`Off` / `Low` / `High` / `XHigh`):** modelos _thinking_ (como `qwen4-35b-a3b`) separam o raciocínio (`Thought`) da resposta final; modelos _instruct_ não-thinking (como `qwen3-4b`) respondem direto fora do `Thought`, sem desperdiçar tokens.
- **Indicador discreto de `tok/s`:** durante o _thinking_ e o streaming da resposta, um contador sutil (`tok/s · N tok`) exibe o ritmo real de geração (ignorando mensagens de preparo/carregamento do modelo).
- **Execução local.** O aplicativo consulta o estado do motor e informa a memória disponível.
- **Ferramentas locais ACP:** `read_file`, `write_file`, `edit_file`, `list_files`, `grep` e `run_command`, enviadas de forma compacta e condicional (dispensadas em saudações e conversas sem projeto para acelerar o primeiro token e evitar `<tool_call>` indevido).

## Atualizações Automáticas

O aplicativo desktop verifica automaticamente novas releases em [`github.com/vitorGgC569/CodeOxta/releases`](https://github.com/vitorGgC569/CodeOxta/releases) e permite checar manualmente em **CodeOxta → Verificar Atualizações...**.

## Licença

O código-fonte deste repositório está sob a [Licença MIT](./LICENSE). O motor nativo OxtaInfer é distribuído apenas como binário compilado (`bin/oxtainfer-cli.exe`) para uso local.

---

<p align="center">
  <sub>Based on <a href="https://github.com/pingdotgg/t3code">T3 Code</a> (MIT License).</sub>
</p>

O CodeOxta usa o [pacote assinado do motor local](./README_OXTA.md#distribuição-do-motor). A instalação pública dispensa credenciais e submódulos privados.
