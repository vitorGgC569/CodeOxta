# OXTA Image no chat local

OXTA Image 2.1 para pesquisa e avaliação não comerciais no Windows x64. O instalador e o ZIP já incluem o motor de imagem separado do motor de texto, além das bibliotecas Vulkan. Consulte a licença e o aviso de atribuição incluídos em `image` antes do primeiro uso.

## Gerar uma imagem

1. No seletor principal, escolha **OXTA Image Small**, **OXTA Image Medium**, **OXTA Image Large** ou **OXTA Image Native**. Para salvar direto em um projeto, escolha a pasta antes de enviar.
2. Descreva a imagem em texto, até 2.048 bytes em UTF-8. A geração aceita um pedido por vez. Cada pedido usa a descrição atual, sem enviar o histórico de texto nem anexos ao modelo.
3. Se quiser uma primeira prévia, selecione **512 × 512** e **Rápida · 10**. A opção **Padrão · 20** foi usada na validação. **Detalhada · 30** executa mais passos, sem garantia de melhoria.
4. Em **Qualidade → Personalizada**, informe de 1 a 500 passos inteiros. Valores altos podem demorar bastante. Cada pedido recebe uma seed aleatória interna. A resposta exibe a imagem, a resolução e o botão de download.
5. Clique na imagem para ampliar ou em **Baixar PNG** para salvar uma cópia. Sem projeto, a imagem fica na pasta temporária da conversa. **Parar** interrompe a geração em curso. Para voltar ao chat, escolha uma variante de texto.

O tamanho automático escolhe 1024 × 1024 quando a GPU dedicada reporta pelo menos 6 GiB livres. Nos outros casos tenta 512 × 512. A admissão continua sujeita ao orçamento de VRAM. Se a memória estiver ocupada, libere espaço ou escolha explicitamente 512. Small e Medium compartilham o codificador e o decodificador; Large usa codificador Q8 e difusão Q8; Native usa os pesos originais em Safetensors (BF16 + VAE FP32). Todas as variantes nesta versão geram apenas a partir de texto, sem anexos nem edição por referência.

## Preparação e validação

O CodeOxta verifica o executável de imagem e o motor valida as bibliotecas e os pesos por SHA-256. Os dados ficam em `%LOCALAPPDATA%\OxtaInfer\image-lab\weights` (e `%LOCALAPPDATA%\OxtaInfer\image-lab\native` para Native). O primeiro pedido precisa de internet para baixar o modelo com retomada. Reserve cerca de 8,38 GiB para Small, 9,34 GiB para Medium, 12,29 GiB para ambos, 15,86 GiB para Large ou 30,84 GiB para Native, além de espaço para os índices e as imagens. Os prompts de imagem são processados no computador.

A seleção automática escolhe entre dispositivos Vulkan detectados, priorizando GPU dedicada e memória livre. A validação física desta versão foi feita na AMD Radeon RX 7600. As outras placas ainda precisam de confirmação.

O empacotamento usa `packaging/image/oxta-image.exe`. É possível indicar uma cópia idêntica em `CODEOXTA_IMAGE_EXE` e um ZIP Vulkan local em `CODEOXTA_IMAGE_RUNTIME_ZIP`. O script de empacotamento confere os hashes e recusa arquivos incompatíveis. O pacote não inclui pesos. Para testar o pacote, indique a pasta do ZIP extraído em `OXTA_IMAGE_PACKAGE`.

Para verificar o adaptador sem GPU, rode `node --test scripts/test-image.cjs` sem as variáveis de validação. Para a prova integrada, indique uma pasta local de testes existente. O teste inicia 500 passos em 512, cancela no primeiro passo, exige pasta vazia e confere a resposta e as dimensões dos PNGs das duas variantes com 3 passos. Os testes determinísticos com seed fixa continuam disponíveis na CLI de pesquisa por `tools/validate_image_catalog.py`. Execute uma resolução por vez.

```powershell
$env:OXTA_IMAGE_VALIDATION_DIR = "$env:LOCALAPPDATA\OxtaInfer\image-lab\catalog-test"
$env:OXTA_IMAGE_VALIDATION_SIDE = "512"
node --test scripts/test-image.cjs
```
