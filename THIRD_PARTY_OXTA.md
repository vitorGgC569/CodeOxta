# Componentes externos

OXTA Compact usa Qwen/Qwen3-0.6B-Base, revisão da87bfb608c14b7cf20ba1ce41287e8de496c0cd. A distribuição converte os pesos para OxtaPack e aplica folding. O tokenizador original é fornecido junto com o pacote. A [licença Apache-2.0](https://github.com/vitorGgC569/CodeOxta/releases/download/v1.2.23/OXTA-Compact-LICENSE.txt) acompanha os arquivos na página de download.

OXTA Voz usa [whisper.cpp](https://github.com/ggml-org/whisper.cpp/releases/tag/b5907) e os pesos multilíngues [Whisper base](https://huggingface.co/ggerganov/whisper.cpp). As licenças MIT do runtime e dos pesos acompanham o instalador na pasta voice. Dependências de execução do Visual C++ são da Microsoft.

As outras variantes baixam arquivos dos respectivos repositórios de origem. O armazenamento local e a apresentação no catálogo preservam os direitos dos autores originais.

OXTA Image 2.1 Small e Medium utilizam pesos externos congelados, fornecidos para pesquisa e avaliação não comerciais. Os pesos são baixados no primeiro uso. Consulte [as fontes e revisões](packages/provider-oxtainfer/src/server/image-sources.mjs). A licença de pesquisa e o aviso de atribuição são preservados no pacote e junto aos pesos. O motor usa [stable-diffusion.cpp 400a530](https://github.com/leejet/stable-diffusion.cpp/releases/tag/master-1352-400a530) com bibliotecas Vulkan. Os avisos dos componentes acompanham os binários em `image/runtime`.
