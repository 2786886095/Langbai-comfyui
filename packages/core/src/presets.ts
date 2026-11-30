import { WorkflowRecord } from './types.js';

export const PRESET_WORKFLOWS: WorkflowRecord[] = [
  {
    id: 'wf-flux-studio',
    name: 'Flux.1 Dev — 商业人像与产品摄影',
    description: '标准高质量文生图工作流，内置 DetailDaemon 细节增强插件节点，零连线开箱即用。',
    tags: ['Flux', 'Photography', 'Plugin-Ready'],
    createdAt: Date.now() - 86400000 * 3,
    updatedAt: Date.now() - 3600000,
    sourceFormat: 'api',
    pinnedParamIds: [
      '6.text',
      '12.unet_name',
      '27.width',
      '27.height',
      '31.steps',
      '31.seed',
      '35.guidance',
    ],
    prompt: {
      '12': {
        class_type: 'UNETLoader',
        inputs: {
          unet_name: 'flux1-dev-fp8.safetensors',
          weight_dtype: 'fp8_e4m3fn',
        },
        _meta: { title: 'Flux 主模型 (UNET)' },
      },
      '11': {
        class_type: 'DualCLIPLoader',
        inputs: {
          clip_name1: 't5xxl_fp8_e4m3fn.safetensors',
          clip_name2: 'clip_l.safetensors',
          type: 'flux',
        },
        _meta: { title: 'Dual CLIP 编码器' },
      },
      '10': {
        class_type: 'VAELoader',
        inputs: {
          vae_name: 'ae.safetensors',
        },
        _meta: { title: 'VAE 解码器' },
      },
      '6': {
        class_type: 'CLIPTextEncode',
        inputs: {
          text: 'minimalist industrial product photography of brushed anodized aluminum headphones on travertine stone, soft directional studio daylight, Hasselblad medium format, crisp micro-texture, neutral gray backdrop',
          clip: ['11', 0],
        },
        _meta: { title: '正向提示词 (Positive)' },
      },
      '35': {
        class_type: 'FluxGuidance',
        inputs: {
          guidance: 3.5,
          conditioning: ['6', 0],
        },
        _meta: { title: 'Flux 引导强度' },
      },
      '27': {
        class_type: 'EmptySD3LatentImage',
        inputs: {
          width: 1024,
          height: 1024,
          batch_size: 1,
        },
        _meta: { title: '画布尺寸' },
      },
      '31': {
        class_type: 'KSampler',
        inputs: {
          seed: 4208891234,
          steps: 24,
          cfg: 1.0,
          sampler_name: 'euler',
          scheduler: 'simple',
          denoise: 1.0,
          model: ['12', 0],
          positive: ['35', 0],
          negative: ['6', 0],
          latent_image: ['27', 0],
        },
        _meta: { title: '核心采样器' },
      },
      '8': {
        class_type: 'VAEDecode',
        inputs: {
          samples: ['31', 0],
          vae: ['10', 0],
        },
        _meta: { title: 'VAE 解码' },
      },
      '40': {
        class_type: 'DetailDaemonSamplerNode',
        inputs: {
          detail_amount: 0.25,
          start_percent: 0.15,
          end_percent: 0.85,
          enable_hdr_boost: true,
          image: ['8', 0],
        },
        _meta: { title: 'DetailDaemon 细节增强 (第三方插件)' },
      },
      '9': {
        class_type: 'SaveImage',
        inputs: {
          filename_prefix: 'Langbai_Flux',
          images: ['40', 0],
        },
        _meta: { title: '保存成品' },
      },
    },
  },
  {
    id: 'wf-sdxl-lora',
    name: 'SDXL + LoRA + FaceDetailer 精修流',
    description: '经典 SDXL 双提示词 + LoRA 挂载 + ImpactPack 面部修复自定义节点，完美示范插件折叠与置顶。',
    tags: ['SDXL', 'LoRA', 'ImpactPack'],
    createdAt: Date.now() - 86400000 * 2,
    updatedAt: Date.now() - 7200000,
    sourceFormat: 'api',
    pinnedParamIds: [
      '6.text',
      '7.text',
      '4.ckpt_name',
      '14.lora_name',
      '5.width',
      '5.height',
      '3.steps',
      '3.cfg',
    ],
    prompt: {
      '4': {
        class_type: 'CheckpointLoaderSimple',
        inputs: {
          ckpt_name: 'juggernautXL_v9Rdphoto2Lightning.safetensors',
        },
        _meta: { title: 'SDXL 主模型' },
      },
      '14': {
        class_type: 'LoraLoader',
        inputs: {
          lora_name: 'editorial_film_grain_v2.safetensors',
          strength_model: 0.75,
          strength_clip: 0.75,
          model: ['4', 0],
          clip: ['4', 1],
        },
        _meta: { title: '胶片质感 LoRA' },
      },
      '6': {
        class_type: 'CLIPTextEncode',
        inputs: {
          text: 'editorial portrait photography, natural window light, quiet concrete studio interior, 50mm f/1.8, subtle Kodak Portra color grading, clean composition',
          clip: ['14', 1],
        },
        _meta: { title: '正向提示词 (Positive)' },
      },
      '7': {
        class_type: 'CLIPTextEncode',
        inputs: {
          text: 'lowres, bad anatomy, blurry, watermark, text, extra fingers, deformed',
          clip: ['14', 1],
        },
        _meta: { title: '负向提示词 (Negative)' },
      },
      '5': {
        class_type: 'EmptyLatentImage',
        inputs: {
          width: 896,
          height: 1152,
          batch_size: 1,
        },
        _meta: { title: '画布尺寸' },
      },
      '3': {
        class_type: 'KSampler',
        inputs: {
          seed: 981726354,
          steps: 28,
          cfg: 6.5,
          sampler_name: 'dpmpp_2m_sde',
          scheduler: 'karras',
          denoise: 1.0,
          model: ['14', 0],
          positive: ['6', 0],
          negative: ['7', 0],
          latent_image: ['5', 0],
        },
        _meta: { title: 'KSampler 采样器' },
      },
      '8': {
        class_type: 'VAEDecode',
        inputs: {
          samples: ['3', 0],
          vae: ['4', 2],
        },
        _meta: { title: 'VAE 解码' },
      },
      '22': {
        class_type: 'FaceDetailer',
        inputs: {
          guide_size: 512,
          bbox_threshold: 0.5,
          feather: 5,
          cycle: 1,
          wildcard: '',
          image: ['8', 0],
        },
        _meta: { title: 'ImpactPack 面部精修' },
      },
      '9': {
        class_type: 'SaveImage',
        inputs: {
          filename_prefix: 'Langbai_SDXL',
          images: ['22', 0],
        },
        _meta: { title: '保存成品' },
      },
    },
  },
  {
    id: 'wf-img2img-controlnet',
    name: '参考图重绘 + ControlNet 线稿控图',
    description: '支持拖拽参考图直接生成，自动暴露重绘幅度与 ControlNet 权重。',
    tags: ['Img2Img', 'ControlNet', 'Media'],
    createdAt: Date.now() - 86400000,
    updatedAt: Date.now() - 1800000,
    sourceFormat: 'api',
    pinnedParamIds: ['1.image', '6.text', '3.denoise', '15.strength', '3.steps'],
    prompt: {
      '1': {
        class_type: 'LoadImage',
        inputs: {
          image: 'reference_sketch.png',
        },
        _meta: { title: '参考图 / 线稿输入' },
      },
      '4': {
        class_type: 'CheckpointLoaderSimple',
        inputs: {
          ckpt_name: 'dreamshaperXL_v21TurboDPMSDE.safetensors',
        },
        _meta: { title: '主模型' },
      },
      '6': {
        class_type: 'CLIPTextEncode',
        inputs: {
          text: 'minimalist architectural interior, warm oak wood, diffused morning sunlight, Architectural Digest style, photorealistic',
          clip: ['4', 1],
        },
        _meta: { title: '正向提示词 (Positive)' },
      },
      '7': {
        class_type: 'CLIPTextEncode',
        inputs: {
          text: 'cluttered, low quality, cartoon, oversaturated, distorted geometry',
          clip: ['4', 1],
        },
        _meta: { title: '负向提示词 (Negative)' },
      },
      '15': {
        class_type: 'ControlNetApplyAdvanced',
        inputs: {
          strength: 0.8,
          start_percent: 0.0,
          end_percent: 0.85,
          positive: ['6', 0],
          negative: ['7', 0],
          image: ['1', 0],
        },
        _meta: { title: 'ControlNet 约束' },
      },
      '2': {
        class_type: 'VAEEncode',
        inputs: {
          pixels: ['1', 0],
          vae: ['4', 2],
        },
        _meta: { title: '图像编码' },
      },
      '3': {
        class_type: 'KSampler',
        inputs: {
          seed: 314159265,
          steps: 20,
          cfg: 5.5,
          sampler_name: 'dpmpp_sde',
          scheduler: 'karras',
          denoise: 0.65,
          model: ['4', 0],
          positive: ['15', 0],
          negative: ['15', 1],
          latent_image: ['2', 0],
        },
        _meta: { title: '重绘采样器' },
      },
      '8': {
        class_type: 'VAEDecode',
        inputs: {
          samples: ['3', 0],
          vae: ['4', 2],
        },
        _meta: { title: 'VAE 解码' },
      },
      '9': {
        class_type: 'SaveImage',
        inputs: {
          filename_prefix: 'Langbai_ControlNet',
          images: ['8', 0],
        },
        _meta: { title: '保存成品' },
      },
    },
  },
];
