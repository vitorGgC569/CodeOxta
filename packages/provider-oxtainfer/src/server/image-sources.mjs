// Source locations belong only to this installer. Never send them over ACP.
export const assets = {
  "medium.gguf": {
    bytes: 4199565024,
    sha256: "631d532e7ca71e8d90a87c71d3699761a812039d22e3370e87498d87754660fe",
    url: "https://huggingface.co/unsloth/Qwen-Image-2.1-GGUF/resolve/2c31ccd392b367a6637841a143813320a02dff55/qwen-image-2.1-Q4_K_M.gguf",
  },
  "small.gguf": {
    bytes: 3168290528,
    sha256: "f688e47c32c033aa8d059c6b7e27d668b2cef0f1dd3d667f97f544954d541238",
    url: "https://huggingface.co/unsloth/Qwen-Image-2.1-GGUF/resolve/2c31ccd392b367a6637841a143813320a02dff55/qwen-image-2.1-Q3_K_M.gguf",
  },
  "large.gguf": {
    bytes: 7640860384,
    sha256: "c0ed4b2ffd56cbe9c3df1e4a4098045256484ebe94ba5a7e4338d35ec046baa5",
    url: "https://huggingface.co/unsloth/Qwen-Image-2.1-GGUF/resolve/2c31ccd392b367a6637841a143813320a02dff55/qwen-image-2.1-Q8_0.gguf",
  },
  "encoder.gguf": {
    bytes: 5148699488,
    sha256: "e3d1a6e87c5cb31e054f2c3bc0dd82ffde052f613de5eef3665b7bd33c9b703e",
    url: "https://huggingface.co/unsloth/Qwen3-VL-8B-Instruct-GGUF/resolve/b93a7ee713758252c555be4210c00540df954dc2/Qwen3-VL-8B-Instruct-UD-Q4_K_XL.gguf",
  },
  "encoder-q8.gguf": {
    bytes: 8709520224,
    sha256: "cb8616bf6ed228982d9e47d7b72b42195342efa26044b0ee1873e61d9e78d3d7",
    url: "https://huggingface.co/unsloth/Qwen3-VL-8B-Instruct-GGUF/resolve/b93a7ee713758252c555be4210c00540df954dc2/Qwen3-VL-8B-Instruct-Q8_0.gguf",
  },
  "vae.safetensors": {
    bytes: 675508656,
    sha256: "71879ffd5321e6d10c3c87513e2b474b1252efa7f3dec2969214a9bf06a6dd5c",
    url: "https://huggingface.co/unsloth/Qwen-Image-2.1-FP8/resolve/bb21a8ba7f0371c19ad1f72c82a5e8fc10f39939/vae/qwen_image_2.1_vae_bf16.safetensors",
  },
  "LICENSE-OXTA-Image.txt": {
    url: "https://huggingface.co/Qwen/Qwen-Image-2.1/resolve/d26bb61231c349cf6b7896fa83353113880e1ba3/LICENSE",
    sha256: "8dc973f024ff95966bea25866efa443fd16776dcb1001e681e3d467ea572b28d",
    bytes: 7831,
  },
};
const nativeBase =
  "https://huggingface.co/Qwen/Qwen-Image-2.1/resolve/d26bb61231c349cf6b7896fa83353113880e1ba3/";
export const nativeAssets = {
  "text_encoder/model-00001-of-00004.safetensors": {
    bytes: 4998056552,
    sha256: "dde00291b5f7fb92013895310a3da0ddba78674df9f10d505d375243dc01fc6f",
    url: nativeBase + "text_encoder/model-00001-of-00004.safetensors",
  },
  "text_encoder/model-00002-of-00004.safetensors": {
    bytes: 4915962464,
    sha256: "9047faccc0a6d98496a52d55f27be1c94a9c259d1e283fbea0128d054a948d42",
    url: nativeBase + "text_encoder/model-00002-of-00004.safetensors",
  },
  "text_encoder/model-00003-of-00004.safetensors": {
    bytes: 4915962496,
    sha256: "8c54187654c0176b73ae73785bf791dc9a14c9df7fb4310083a09d42048cb57e",
    url: nativeBase + "text_encoder/model-00003-of-00004.safetensors",
  },
  "text_encoder/model-00004-of-00004.safetensors": {
    bytes: 2704357976,
    sha256: "5311532aaaeae3259eb6a7b2c600636be1159adf7ded35f53579f7d0e7d43cdd",
    url: nativeBase + "text_encoder/model-00004-of-00004.safetensors",
  },
  "text_encoder/model.safetensors.index.json": {
    bytes: 64699,
    sha256: "17ac30afe8c0d9a679910e37f8fadd75008fc19208628e7fa1ebb3d031d8c4b1",
    url: nativeBase + "text_encoder/model.safetensors.index.json",
  },
  "transformer/diffusion_pytorch_model-00001-of-00002.safetensors": {
    bytes: 9968332504,
    sha256: "9e6bc2d641e67bf277895ea8777141044a38f3edb7101bc469b2961dd7c36b4b",
    url: nativeBase + "transformer/diffusion_pytorch_model-00001-of-00002.safetensors",
  },
  "transformer/diffusion_pytorch_model-00002-of-00002.safetensors": {
    bytes: 4261951904,
    sha256: "3aaf234dcbe128530479735854a346b5e3e66283b7c11db56f836bbd1c13ebaa",
    url: nativeBase + "transformer/diffusion_pytorch_model-00002-of-00002.safetensors",
  },
  "transformer/model.safetensors.index.json": {
    bytes: 29035,
    sha256: "9c06ac0baaeee246005e689a5ea950bc5115f4abbb5096e404f215a1baa87368",
    url: nativeBase + "transformer/model.safetensors.index.json",
  },
  "vae/diffusion_pytorch_model.safetensors": {
    bytes: 1350989512,
    sha256: "a07a1b7c4ee2966a1b3bdc37de9b4f983d56937e46619f709a80b6e490675417",
    url: nativeBase + "vae/diffusion_pytorch_model.safetensors",
  },
};
export const notice =
  "Qwen is licensed under the Qwen RESEARCH LICENSE AGREEMENT, Copyright (c) 2026 Hangzhou Tongyi Laboratory Technology Co., Ltd. All Rights Reserved.\n";
