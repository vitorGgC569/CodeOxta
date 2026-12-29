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
    <img src="./.github/readme/codeoxta-hero.png" width="100%" alt="CodeOxta com OXTA Native e seleção da pasta de trabalho" />
  </a>
</p>

O **CodeOxta** reúne uma interface desktop rápida e um agente de programação com ferramentas locais (`read_file`, `write_file`, `edit_file`, `list_files`, `grep`, `run_command`) sobre o binário portátil **OxtaInfer** (`x86-64-v3`, Vulkan, sem AVX-512 e sem depender de Ollama, `llama.cpp`, Python ou PyTorch).

## Instalação (Windows 64-bit)

- **Instalador recomendado (NSIS em Português):** [Instalador mais recente](https://github.com/vitorGgC569/CodeOxta/releases/latest)
  - Instala sem exigir administrador (`%LOCALAPPDATA%\Programs\CodeOxta`), inclui Node.js + `oxtainfer-cli.exe` embutidos, cria atalhos e usa `app.disableHardwareAcceleration()` (aceleração gráfica da interface desativada).
- **Pacote portátil ZIP:** [`CodeOxta-Portable-Win64.zip`](https://github.com/vitorGgC569/CodeOxta/releases/latest)
  - Basta extrair e abrir `Iniciar-CodeOxta.bat` (ou `Diagnostico-Hardware.bat`).

Veja mais detalhes técnicos e comandos de build no [Guia PT-BR](./README_OXTA.md).

## Primeiro uso

Instale o aplicativo para Windows x64 em um computador com AVX2 e Vulkan. É preciso internet para obter os pesos no primeiro uso de cada variante. Os pesos de texto ficam em `%LOCALAPPDATA%\OxtaInfer\models` e os de imagem em `%LOCALAPPDATA%\OxtaInfer\image-lab\weights`. O instalador inclui o motor e o runtime de ditado, sem exigir Python nem credenciais pessoais.

Na versão 1.2.25, o motor confere a memória e o espaço livre na unidade dos modelos antes de baixar os pesos. Se faltar VRAM, feche aplicativos que usam a GPU ou escolha uma variante menor. O ditado usa a CPU e dispensa VRAM.

O download usa o curl do Windows e ajusta o paralelismo entre 2, 4 e 8 conexões conforme a velocidade medida. Arquivos pequenos e servidores sem suporte a intervalos podem usar uma conexão. Se a conexão cair, escolha o mesmo modelo novamente. Mantenha os arquivos temporários para aproveitar os trechos já salvos. Quando o servidor exige uma transferência única, pode ser necessário reiniciar esse arquivo.

Cada arquivo baixado passa por verificação SHA-256 integral. A estimativa de tempo cobre apenas a transferência. Consulte **OxtaInfer → Status do Motor (GPU / VRAM)** para ver os tempos de download, verificação, conversão e carga.

- OXTA Compact baixa cerca de 1,15 GiB para respostas curtas. Para trabalhar com arquivos, escolha Standard (2,33 GiB) ou Native.
- OXTA Native e Reasoning compartilham um download de 26,76 GiB. Com 30 GiB livres adicionais, o motor tenta preparar o OxtaPack local verificado. Essa primeira conversão pode levar vários minutos e mantém os originais. Sem espaço adicional, os pesos originais continuam utilizáveis.
- [OXTA Image 2.1](./docs/OXTA_IMAGE_LOCAL.md) permite gerar imagens a partir de texto para pesquisa e avaliação não comerciais. Small baixa cerca de 8,38 GiB e Medium, 9,34 GiB. O seletor oferece 512 ou 1024 pixels, tamanho automático e qualidade personalizável de 1 a 500 passos. Valores altos podem demorar bastante.
- OXTA Voz no instalador desktop baixa cerca de 141 MiB. Clique no microfone, aguarde o destaque e fale. Clique novamente para finalizar o ditado em português. A transcrição usa a CPU local. O ZIP abre a versão web, com controles de áudio próprios.
- Se uma resposta atingir seu limite, envie **Continue**. Para reduzir o contexto, use **Compactar e continuar**. A operação inicia outro turno com o pedido e os trechos recentes da sessão ativa. O histórico visível permanece disponível. Confira detalhes antigos antes de retomar uma tarefa extensa.

Consulte [componentes e licenças](./THIRD_PARTY_OXTA.md).

## Thinking Mode e Ferramentas Locais

- **Raciocínio** — escolha o nível disponível para a variante OXTA selecionada. Para receber uma resposta direta, use `Off`.
- **Indicador discreto de `tok/s`:** durante o _thinking_ e o streaming da resposta, um contador sutil (`tok/s · N tok`) exibe o ritmo real de geração (ignorando mensagens de preparo/carregamento do modelo).
- **Execução local.** O aplicativo consulta o estado do motor e informa a memória disponível.
- **Ferramentas locais ACP:** `read_file`, `write_file`, `edit_file`, `list_files`, `grep` e `run_command`, enviadas de forma compacta e condicional (dispensadas em saudações e conversas sem projeto para acelerar o primeiro token e evitar `<tool_call>` indevido).

## Atualizações Automáticas

O aplicativo desktop verifica automaticamente novas releases em [`github.com/vitorGgC569/CodeOxta/releases`](https://github.com/vitorGgC569/CodeOxta/releases) e permite checar manualmente em **CodeOxta → Verificar Atualizações...**.

O CodeOxta usa o [pacote assinado do motor local](./README_OXTA.md#distribuição-do-motor). A instalação pública dispensa credenciais e submódulos privados.
