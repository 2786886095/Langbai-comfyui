import { WorkflowRecord } from './types.js';

export const PRESET_WORKFLOWS: WorkflowRecord[] = [
  {
    id: 'wf-anima-studio',
    name: 'Anima (Qwen 2B · Cosmos) — 二次元高精度插画',
    description: 'Anima 主力二次元文生图工作流：Qwen 2B 文本编码 + Cosmos VAE，高细节人物与精准标签响应。',
    tags: ['Anima', 'Anime', 'Qwen', '主力'],
    createdAt: Date.now() - 86400000 * 5,
    updatedAt: Date.now() - 1000,
    sourceFormat: 'api',
    pinnedParamIds: [
      '6.text',
      '7.text',
      '12.unet_name',
      '27.width',
      '27.height',
      '31.steps',
      '31.cfg',
      '31.seed',
    ],
    prompt: {
      '12': {
        class_type: 'UNETLoader',
        inputs: {
          unet_name: 'anima-preview.safetensors',
          weight_dtype: 'default',
        },
        _meta: { title: 'Anima 主模型 (UNET)' },
      },
      '11': {
        class_type: 'CLIPLoader',
        inputs: {
          clip_name: 'qwen_3_06b_base.safetensors',
          type: 'qwen_image',
        },
        _meta: { title: 'Qwen 文本编码器' },
      },
      '10': {
        class_type: 'VAELoader',
        inputs: {
          vae_name: 'qwen_image_vae.safetensors',
        },
        _meta: { title: 'Cosmos VAE 解码器' },
      },
      '6': {
        class_type: 'CLIPTextEncode',
        inputs: {
          text: 'masterpiece, best quality, 1girl, solo, silver hair, blue eyes, white dress, sunlit conservatory, floating petals, delicate lineart, soft backlighting',
          clip: ['11', 0],
        },
        _meta: { title: '正向提示词 (Positive)' },
      },
      '7': {
        class_type: 'CLIPTextEncode',
        inputs: {
          text: 'worst quality, low quality, bad anatomy, bad hands, blurry, watermark, text, extra fingers',
          clip: ['11', 0],
        },
        _meta: { title: '负向提示词 (Negative)' },
      },
      '27': {
        class_type: 'EmptySD3LatentImage',
        inputs: {
          width: 896,
          height: 1152,
          batch_size: 1,
        },
        _meta: { title: '画布尺寸' },
      },
      '31': {
        class_type: 'KSampler',
        inputs: {
          seed: 7812349012,
          steps: 28,
          cfg: 4.0,
          sampler_name: 'er_sde',
          scheduler: 'simple',
          denoise: 1.0,
          model: ['12', 0],
          positive: ['6', 0],
          negative: ['7', 0],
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
      '9': {
        class_type: 'SaveImage',
        inputs: {
          filename_prefix: 'Anima_Studio',
          images: ['8', 0],
        },
        _meta: { title: '保存成品' },
      },
    },
  },
  {
    id: 'wf-moss-studio',
    name: 'Moss — 高质感二次元与概念艺术',
    description: 'Moss 主力创作工作流：色彩通透、光影层次强，适合角色立绘与电影感插画。',
    tags: ['Moss', 'Anime', 'Concept', '主力'],
    createdAt: Date.now() - 86400000 * 4,
    updatedAt: Date.now() - 2000,
    sourceFormat: 'api',
    pinnedParamIds: [
      '6.text',
      '7.text',
      '12.unet_name',
      '27.width',
      '27.height',
      '31.steps',
      '31.cfg',
      '31.seed',
    ],
    prompt: {
      '12': {
        class_type: 'UNETLoader',
        inputs: {
          unet_name: 'moss-v1.safetensors',
          weight_dtype: 'default',
        },
        _meta: { title: 'Moss 主模型 (UNET)' },
      },
      '11': {
        class_type: 'CLIPLoader',
        inputs: {
          clip_name: 'qwen_3_06b_base.safetensors',
          type: 'qwen_image',
        },
        _meta: { title: '文本编码器 (CLIP)' },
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
          text: 'masterpiece, best quality, painterly concept art, 1girl standing on a misty cliff overlooking ancient ruins at twilight, dramatic volumetric clouds, rich atmosphere',
          clip: ['11', 0],
        },
        _meta: { title: '正向提示词 (Positive)' },
      },
      '7': {
        class_type: 'CLIPTextEncode',
        inputs: {
          text: 'lowres, bad anatomy, bad hands, worst quality, low quality, blurry, watermark, signature',
          clip: ['11', 0],
        },
        _meta: { title: '负向提示词 (Negative)' },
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
          seed: 5521098341,
          steps: 26,
          cfg: 4.5,
          sampler_name: 'euler',
          scheduler: 'simple',
          denoise: 1.0,
          model: ['12', 0],
          positive: ['6', 0],
          negative: ['7', 0],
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
      '9': {
        class_type: 'SaveImage',
        inputs: {
          filename_prefix: 'Moss_Studio',
          images: ['8', 0],
        },
        _meta: { title: '保存成品' },
      },
    },
  },
  {
    id: 'wf-krea2-studio',
    name: 'Krea 2 (FLUX.1 Krea Dev) — 超真实写实人像与光影',
    description: 'FLUX.1 Krea Dev 主力写实工作流：告别 AI 塑料肌理，自然胶片光影与真实镜头质感。',
    tags: ['Krea2', 'Flux', 'Photoreal', '主力'],
    createdAt: Date.now() - 86400000 * 3.5,
    updatedAt: Date.now() - 3000,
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
          unet_name: 'flux1-krea-dev_fp8_scaled.safetensors',
          weight_dtype: 'fp8_e4m3fn',
        },
        _meta: { title: 'Krea 2 主模型 (UNET)' },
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
          text: 'candid 35mm film portrait of a young woman by a rainy cafe window in Tokyo at dusk, natural skin texture, warm interior tungsten light contrasting with cool blue street reflections, Kodak Portra 400, shallow depth of field',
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
        _meta: { title: 'Krea 2 引导强度' },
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
          seed: 9034182765,
          steps: 28,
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
      '9': {
        class_type: 'SaveImage',
        inputs: {
          filename_prefix: 'Krea2_Studio',
          images: ['8', 0],
        },
        _meta: { title: '保存成品' },
      },
    },
  },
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
      '9': {
        class_type: 'SaveImage',
        inputs: {
          filename_prefix: 'Langbai_Flux',
          images: ['8', 0],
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
      '21': {
        class_type: 'UltralyticsDetectorProvider',
        inputs: {
          model_name: 'bbox/face_yolov8m.pt',
        },
        _meta: { title: '人脸检测模型 (Ultralytics)' },
      },
      '22': {
        class_type: 'FaceDetailer',
        inputs: {
          guide_size: 512,
          guide_size_for: true,
          max_size: 1024,
          seed: 981726354,
          steps: 20,
          cfg: 6.5,
          sampler_name: 'dpmpp_2m_sde',
          scheduler: 'karras',
          denoise: 0.45,
          feather: 5,
          noise_mask: true,
          force_inpaint: true,
          bbox_threshold: 0.5,
          bbox_dilation: 10,
          bbox_crop_factor: 3.0,
          sam_detection_hint: 'center-1',
          sam_dilation: 0,
          sam_threshold: 0.93,
          sam_bbox_expansion: 0,
          sam_mask_hint_threshold: 0.7,
          sam_mask_hint_use_negative: 'False',
          drop_size: 10,
          wildcard: '',
          cycle: 1,
          image: ['8', 0],
          model: ['14', 0],
          clip: ['14', 1],
          vae: ['4', 2],
          positive: ['6', 0],
          negative: ['7', 0],
          bbox_detector: ['21', 0],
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
      '14': {
        class_type: 'ControlNetLoader',
        inputs: {
          control_net_name: 'diffusers_xl_canny_full.safetensors',
        },
        _meta: { title: 'ControlNet 模型' },
      },
      '15': {
        class_type: 'ControlNetApplyAdvanced',
        inputs: {
          strength: 0.8,
          start_percent: 0.0,
          end_percent: 0.85,
          positive: ['6', 0],
          negative: ['7', 0],
          control_net: ['14', 0],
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
