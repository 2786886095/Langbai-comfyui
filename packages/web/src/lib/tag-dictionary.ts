export interface TagEntry {
  en: string;
  zh: string;
  category: 'quality' | 'lighting' | 'camera' | 'style' | 'subject' | 'environment' | 'negative';
}

export const BUILTIN_TAG_DICTIONARY: TagEntry[] = [
  // Quality & Detail
  { en: 'masterpiece', zh: '杰作 / 最高画质', category: 'quality' },
  { en: 'best quality', zh: '最佳质量', category: 'quality' },
  { en: 'ultra detailed', zh: '极致细节', category: 'quality' },
  { en: 'photorealistic', zh: '照片级真实', category: 'quality' },
  { en: 'hyperrealistic', zh: '超写实', category: 'quality' },
  { en: '8k uhd', zh: '8K 超高清', category: 'quality' },
  { en: 'crisp micro-texture', zh: '清晰微纹理', category: 'quality' },
  { en: 'sharp focus', zh: '清晰对焦', category: 'quality' },
  { en: 'intricate details', zh: '精致复杂细节', category: 'quality' },
  { en: 'raw photo', zh: '原片质感', category: 'quality' },

  // Lighting
  { en: 'soft directional studio daylight', zh: '柔和棚拍自然光', category: 'lighting' },
  { en: 'cinematic lighting', zh: '电影级布光', category: 'lighting' },
  { en: 'volumetric lighting', zh: '体积光 / 丁达尔光', category: 'lighting' },
  { en: 'rim lighting', zh: '轮廓光 / 边缘光', category: 'lighting' },
  { en: 'golden hour sunlight', zh: '黄金时刻暖阳', category: 'lighting' },
  { en: 'Rembrandt lighting', zh: '伦勃朗光', category: 'lighting' },
  { en: 'soft diffused window light', zh: '柔和窗光', category: 'lighting' },
  { en: 'chiaroscuro', zh: '明暗强烈对比', category: 'lighting' },
  { en: 'backlit', zh: '逆光', category: 'lighting' },
  { en: 'neon reflections', zh: '霓虹反光', category: 'lighting' },
  { en: 'overcast soft light', zh: '阴天柔光', category: 'lighting' },
  { en: 'dramatic shadows', zh: '戏剧性阴影', category: 'lighting' },

  // Camera & Composition
  { en: 'Hasselblad medium format', zh: '哈苏中画幅', category: 'camera' },
  { en: '85mm portrait lens', zh: '85mm 人像镜头', category: 'camera' },
  { en: '35mm documentary lens', zh: '35mm 纪实镜头', category: 'camera' },
  { en: '50mm f/1.4', zh: '50mm 大光圈虚化', category: 'camera' },
  { en: '24mm wide angle', zh: '24mm 广角镜头', category: 'camera' },
  { en: 'macro close-up', zh: '微距特写', category: 'camera' },
  { en: 'shallow depth of field', zh: '浅景深背景虚化', category: 'camera' },
  { en: 'soft bokeh', zh: '柔美焦外光斑', category: 'camera' },
  { en: 'cowboy shot', zh: '七分身镜头', category: 'camera' },
  { en: 'upper body', zh: '上半身特写', category: 'camera' },
  { en: 'full body', zh: '全身照', category: 'camera' },
  { en: 'dutch angle', zh: '倾斜构图', category: 'camera' },
  { en: 'symmetrical composition', zh: '对称构图', category: 'camera' },
  { en: 'rule of thirds', zh: '三分法构图', category: 'camera' },
  { en: 'minimalist negative space', zh: '极简大留白', category: 'camera' },
  { en: 'from above', zh: '俯拍视角', category: 'camera' },
  { en: 'from below', zh: '仰拍视角', category: 'camera' },

  // Style & Medium
  { en: 'editorial magazine photography', zh: '杂志大片摄影', category: 'style' },
  { en: 'industrial product photography', zh: '工业产品摄影', category: 'style' },
  { en: 'Architectural Digest style', zh: '安邸建筑摄影风', category: 'style' },
  { en: 'Kodak Portra 400', zh: '柯达 Portra 胶片色调', category: 'style' },
  { en: 'subtle film grain', zh: '细腻胶片颗粒', category: 'style' },
  { en: 'anime cel shading', zh: '日系赛璐璐平涂', category: 'style' },
  { en: 'impasto oil painting', zh: '厚涂油画笔触', category: 'style' },
  { en: 'watercolor illustration', zh: '水彩插画', category: 'style' },
  { en: 'ink wash painting', zh: '水墨国风', category: 'style' },
  { en: '3d octane render', zh: 'OC 3D 渲染', category: 'style' },
  { en: 'minimalist studio', zh: '极简棚拍', category: 'style' },

  // Subject & Attributes
  { en: '1girl', zh: '单个女孩', category: 'subject' },
  { en: '1boy', zh: '单个男孩', category: 'subject' },
  { en: 'solo', zh: '单人', category: 'subject' },
  { en: 'silver hair', zh: '银发', category: 'subject' },
  { en: 'long black hair', zh: '黑色长发', category: 'subject' },
  { en: 'short bob hair', zh: '短波波头', category: 'subject' },
  { en: 'looking at viewer', zh: '直视镜头', category: 'subject' },
  { en: 'gentle smile', zh: '温柔微笑', category: 'subject' },
  { en: 'serene expression', zh: '沉静神情', category: 'subject' },
  { en: 'tailored wool coat', zh: '剪裁羊毛大衣', category: 'subject' },
  { en: 'minimalist linen shirt', zh: '极简亚麻衬衫', category: 'subject' },
  { en: 'brushed anodized aluminum', zh: '拉丝阳极氧化铝', category: 'subject' },
  { en: 'travertine stone', zh: '天然洞石材质', category: 'subject' },

  // Environment
  { en: 'neutral gray backdrop', zh: '中性灰摄影背景', category: 'environment' },
  { en: 'concrete studio interior', zh: '清水混凝土室内', category: 'environment' },
  { en: 'warm oak wood interior', zh: '温润橡木室内', category: 'environment' },
  { en: 'rainy city street at night', zh: '雨夜城市街道', category: 'environment' },
  { en: 'sunlit glass pavilion', zh: '阳光玻璃展亭', category: 'environment' },
  { en: 'misty mountain lake', zh: '薄雾山湖', category: 'environment' },

  // Negative Tags
  { en: 'lowres', zh: '低分辨率', category: 'negative' },
  { en: 'blurry', zh: '模糊', category: 'negative' },
  { en: 'bad anatomy', zh: '人体结构异常', category: 'negative' },
  { en: 'extra fingers', zh: '多余手指', category: 'negative' },
  { en: 'deformed hands', zh: '手部畸形', category: 'negative' },
  { en: 'watermark', zh: '水印', category: 'negative' },
  { en: 'text', zh: '杂乱文字', category: 'negative' },
  { en: 'jpeg artifacts', zh: 'JPEG 压缩噪点', category: 'negative' },
  { en: 'oversaturated', zh: '过饱和', category: 'negative' },
  { en: 'plastic skin', zh: '塑料感皮肤', category: 'negative' },
  { en: 'worst quality', zh: '最差质量', category: 'negative' },
  { en: 'mutated', zh: '畸变', category: 'negative' },
];

export function searchTagDictionary(query: string, isNegative = false, limit = 8): TagEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const scored = BUILTIN_TAG_DICTIONARY.filter((item) => {
    const match = item.en.toLowerCase().includes(q) || item.zh.toLowerCase().includes(q);
    if (!match) return false;
    return isNegative ? true : item.category !== 'negative';
  }).sort((a, b) => {
    const aStarts = a.en.toLowerCase().startsWith(q) || a.zh.startsWith(q) ? 0 : 1;
    const bStarts = b.en.toLowerCase().startsWith(q) || b.zh.startsWith(q) ? 0 : 1;
    return aStarts - bStarts;
  });
  return scored.slice(0, limit);
}
