# CodeOxta (OxtaInfer Local)

Interface gráfica de programação (fork de `t3code`) totalmente autocontida e configurada para rodar **exclusivamente** sobre o motor local **OxtaInfer** (Rust + Vulkan, zero Python/PyTorch, zero `llama.cpp`, zero Ollama, zero nuvem).

## Instalador e Executável Padrão Windows (Recomendado)

Para enviar ao seu amigo (sem `.bat`, sem janela de terminal e sem precisar instalar Node.js, Python, Git ou Rust):

- **Instalador (Assistente Windows NSIS em Português):** `dist-installer\CodeOxta-Setup-1.2.0-x64.exe`
  - Instala sem exigir administrador (`%LOCALAPPDATA%\Programs\CodeOxta`), cria atalho na Área de Trabalho e Menu Iniciar e inclui desinstalador padrão no Windows.
- **Executável direto:** `dist-installer\win-unpacked\CodeOxta.exe`
  - Usa `app.disableHardwareAcceleration()` (**0 MiB VRAM** gastos pela interface na GTX 970), sobe automaticamente o daemon OxtaInfer + servidor local em segundo plano (sem console preto) e faz **auto-pareamento transparente** (zero token manual).
  - Menu nativo **OxtaInfer** integrado: _Diagnóstico de Hardware (`doctor`)_, _Status do Motor (GPU / VRAM / Spill)_, _Preparar / Baixar Qwen4-35B-A3B_ e _Liberar VRAM_.

Para regenerar o instalador e o executável:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\build-windows-installer.ps1
```

## Como iniciar via terminal/script (1 clique opcional)

Execute:

```bat
Iniciar-CodeOxta.bat
```

Ou manualmente no terminal (produção compilada, porta `3773`):

```powershell
cd C:\Users\vitor\Desktop\CodeOxta
node apps\server\dist\bin.mjs serve --host 127.0.0.1 --port 3773
```

Acesse **`http://127.0.0.1:3773`**. O daemon `bin\oxtainfer-cli.exe daemon` sobe automaticamente em `http://127.0.0.1:8080` (com log em `%LOCALAPPDATA%\OxtaInfer\daemon.log`).

## Diagnóstico de Hardware (`doctor`)

Para verificar GPU Vulkan, VRAM total/livre, suporte AVX2, threads ótimos, ativação do modo seguro GTX 970 e status dos modelos instalados:

```bat
bin\oxtainfer-cli.exe doctor
```

## Modelos disponíveis no seletor único Oxta

| ID                     | Nome                                  | Tamanho   | Observação                                                 |
| ---------------------- | ------------------------------------- | --------- | ---------------------------------------------------------- |
| `qwen4-35b-a3b`        | **Qwen4-35B-A3B (Padrão)**            | 26,76 GiB | MoE 35B ativo 3B (`UD-IQ3_XXS`, 2 shards) · `0 host spill` |
| `qwen3-4b`             | **Qwen3-4B (Ultra-Rápido 100% VRAM)** | 2,33 GiB  | Denso 4B `Q4_K_M` · cabe inteiro na GTX 970 (3,5 GiB)      |
| `qwen3-8b`             | Qwen3-8B (Rápido · Denso)             | 3,18 GiB  | Denso 8B `UD-IQ3_XXS` · equilíbrio qualidade/velocidade    |
| `muse-glimmer-1.5-30b` | Muse-Glimmer-1.5-30B (Denso)          | 12,22 GiB | Denso 30B SWA+NoPE · motor Universal v3                    |

Ao escolher qualquer modelo ainda não baixado, o CodeOxta entra em **"Preparando modelo..."**, faz download retomável (`curl.exe -L -C - --retry 4`) com validação do cabeçalho `GGUF`, progresso (`%`, `MB` e `MB/s`), libera a VRAM do modelo anterior e carrega o novo com **`host_spill_bytes = 0`**.

## Thinking Mode

Seletor integrado alinhado ao template oficial do Qwen4: **`Off`**, **`Low`**, **`High`**, **`XHigh`**.

- `Off`: respostas diretas sem bloco `<think>` (mais rápido para código/edição).
- `Low / High / XHigh`: transmite raciocínio separado (`reasoning_content`) antes da resposta final (`content`).
- Modelos instruct não-thinking (como `qwen3-4b`) respondem direto no `content` com `0` tokens desperdiçados em `<think>`.

## Atualizações Automáticas

O app desktop verifica automaticamente novas releases em [`github.com/vitorGgC569/CodeOxta/releases`](https://github.com/vitorGgC569/CodeOxta/releases) (e manualmente pelo menu **CodeOxta → Verificar Atualizações...**).

## Estrutura autocontida do repositório

- `bin/oxtainfer-cli.exe` — binário portátil pré-compilado (`x86-64-v3`, sem AVX-512) embutido para execução plug-and-play.
- `packages/provider-oxtainfer/` — driver CodeOxta + bridge ACP v1 (`oxtainfer-acp-agent.mjs`) com ferramentas locais (`read_file` com `start_line`/`end_line`, `write_file`, `edit_file`, `list_files`, `grep`, `run_command`) e compactação automática de contexto.
- `scripts/package-friend-portable.ps1` — monta `dist-friend/CodeOxta-Portable/` e `dist-friend/CodeOxta-Portable-Win64.zip` com `runtime\node.exe` embutido (zero instalação necessária para o amigo!).
- `portable-kit/` — launchers standalone (`run_gtx970_friend.bat`, `run_rx7600.bat`, `LEIA-ME.txt`).

## Compatibilidade de Hardware

- **PC local (`Ryzen 5 8500G` + `RX 7600 8 GiB`):** detecta automaticamente os pesos existentes em `OXTA-Frontier\runs\qwen4_35b_a3b`, usa `8` threads e `SpecMode::Auto` adaptativo.
- **PC do amigo (`i7-13700KF` + `GTX 970 4 GiB` + `32 GB DDR5`):** roda nativamente sem AVX-512 (`x86-64-v3`), limita automaticamente a `8` threads (evitando contenção nos E-cores), ativa automaticamente o **Modo Seguro GTX 970** (`OXTAINFER_GPU_MOE_LAYERS=0` para Qwen4 -> `~2,66 GiB VRAM`, e teto `3250 MiB` para Universal -> abaixo do degrau de `3,5 GiB`) e baixa os GGUFs para `%LOCALAPPDATA%\OxtaInfer\models\`.

## Como gerar o pacote portátil para enviar ao amigo

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\package-friend-portable.ps1
```

O pacote pronto ficará em `dist-friend\CodeOxta-Portable-Win64.zip`.
