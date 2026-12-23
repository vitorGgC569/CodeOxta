# CodeOxta (OxtaInfer Local)

Interface gráfica de programação (fork de `t3code`) totalmente autocontida e configurada para rodar **exclusivamente** sobre o motor local **OxtaInfer** (Rust + Vulkan, zero Python/PyTorch, zero `llama.cpp`, zero Ollama, zero nuvem).

## Instalador e Executável Padrão Windows (Recomendado)

Para enviar ao seu amigo (sem `.bat`, sem janela de terminal e sem precisar instalar Node.js, Python, Git ou Rust):

- **Instalador (Assistente Windows NSIS em Português):** `dist-installer\CodeOxta-Setup-1.2.1-x64.exe`
  - Instala sem exigir administrador (`%LOCALAPPDATA%\Programs\CodeOxta`), cria atalho na Área de Trabalho e Menu Iniciar e inclui desinstalador padrão no Windows.
- **Executável direto:** `dist-installer\win-unpacked\CodeOxta.exe`
  - Usa `app.disableHardwareAcceleration()` (aceleração gráfica da interface desativada), sobe automaticamente o daemon OxtaInfer + servidor local em segundo plano (sem console preto) e faz **auto-pareamento transparente** (zero token manual).
  - Menu nativo **OxtaInfer** integrado: _Diagnóstico de Hardware (`doctor`)_, _Status do Motor (GPU / VRAM)_, _Preparar / Baixar Qwen4-35B-A3B_ e _Liberar VRAM_.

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
cd CodeOxta
node apps\server\dist\bin.mjs serve --host 127.0.0.1 --port 3773
```

Acesse **`http://127.0.0.1:3773`**. O daemon `bin\oxtainfer-cli.exe daemon` sobe automaticamente em `http://127.0.0.1:8080` (com log em `%LOCALAPPDATA%\OxtaInfer\daemon.log`).

## Diagnóstico de Hardware (`doctor`)

Para conferir GPU, memória e modelos instalados, execute

```bat
bin\oxtainfer-cli.exe doctor
```

## Modelos disponíveis no seletor único Oxta

| ID                     | Nome                         | Tamanho   | Observação                                              |
| ---------------------- | ---------------------------- | --------- | ------------------------------------------------------- |
| `qwen4-35b-a3b`        | **Qwen4-35B-A3B (Padrão)**   | 26,76 GiB | MoE 35B ativo 3B (`UD-IQ3_XXS`, 2 shards)               |
| `qwen3-4b`             | **Qwen3-4B (Compacto)**      | 2,33 GiB  | Denso 4B `Q4_K_M` · opção de menor tamanho              |
| `qwen3-8b`             | Qwen3-8B (Rápido · Denso)    | 3,18 GiB  | Denso 8B `UD-IQ3_XXS` · equilíbrio qualidade/velocidade |
| `muse-glimmer-1.5-30b` | Muse-Glimmer-1.5-30B (Denso) | 12,22 GiB | Denso 30B SWA+NoPE · motor Universal v3                 |

Ao escolher qualquer modelo ainda não baixado, o CodeOxta entra em **"Preparando modelo..."**, faz download retomável (`curl.exe -L -C - --retry 4`) com validação do cabeçalho `GGUF`, progresso (`%`, `MB` e `MB/s`), libera a VRAM do modelo anterior e prepara o modelo selecionado.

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

## Distribuição do motor

### Atualizações no Windows

Na edição desktop 1.2.2 ou mais recente, abra **CodeOxta → Motor local e atualizações**. A edição estável acompanha releases aprovadas. A edição experimental acompanha as prévias e inclui um motor ainda em validação. A escolha do canal fica salva neste usuário. Em uma instalação que já inclui uma prévia, escolher o canal estável aguarda uma aprovação igual ou mais recente. Para trocar imediatamente, instale a edição estável completa.

O aplicativo consulta as releases deste repositório e verifica a assinatura do canal, a versão, o tamanho e o SHA-256. O novo motor entra na próxima abertura, sem interromper uma conversa. Se a primeira inicialização falhar, o aplicativo volta à versão anterior e pausa as atualizações. A mesma opção de reversão fica disponível no menu após atualizar. Use **Retomar atualizações** para sair da pausa.

O instalador completo e o ZIP portátil acompanham cada release. A versão portátil e versões anteriores a 1.2.2 exigem atualização manual do aplicativo. Os modelos locais permanecem separados. A atualização automática cobre o motor na edição desktop. Para atualizar a interface, use **Verificar Atualizações** e execute o instalador.

A branch `experimental` recebe prévias do motor. A `main` distribui somente versões aprovadas. O pacote e sua assinatura são públicos. Para testar o fluxo de atualização, execute `node scripts/test-updates.cjs`. Para incluir a troca real de versão, informe o caminho de uma pasta com os três arquivos de uma prévia assinada mais recente como primeiro argumento.

CodeOxta é público e utiliza o OxtaInfer como dependência binária. Este repositório não requer acesso privado ou submódulos. O pacote contém o executável, o manifesto de versão e sua assinatura em `bin/`. A assinatura verifica o manifesto e o SHA-256 identifica o executável. Mantenha os três arquivos juntos.

Para verificar uma instalação a partir do código com Node.js 22 ou posterior, execute

```powershell
node packages/provider-oxtainfer/src/server/verify-engine.cjs bin --package
node scripts/test-engine.cjs
```

O serviço local oferece a API 1 em `127.0.0.1:8080`. Consulte `GET /api/status` para conferir versão e disponibilidade e `GET /v1/models` para listar modelos. O chat usa `POST /v1/chat/completions`. Se a porta estiver ocupada por um serviço incompatível, encerre a instância anterior antes de iniciar o aplicativo.

Na atualização, substitua o pacote completo, confira a assinatura e teste o serviço. Para reverter, restaure a versão anterior completa. O cliente precisa de uma CPU x86-64-v3 e driver Vulkan compatível. A capacidade depende da memória disponível, do modelo e do tamanho da conversa.

## Como gerar o pacote portátil

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\package-friend-portable.ps1
```

O servidor e o cliente web devem estar compilados antes do empacotamento. Confira o pacote com `node scripts/test-engine.cjs dist-friend/CodeOxta-Portable`.

O pacote pronto ficará em `dist-friend\CodeOxta-Portable-Win64.zip`.
