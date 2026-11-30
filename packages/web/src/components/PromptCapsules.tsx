import React, { useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';

interface CapsuleItem {
  label: string;
  tag: string;
}

interface CapsuleCategory {
  id: string;
  label: string;
  items: CapsuleItem[];
}

const POSITIVE_CATEGORIES: CapsuleCategory[] = [
  {
    id: 'lighting',
    label: '光影',
    items: [
      { label: '自然柔光', tag: 'soft directional studio daylight, natural shadows' },
      { label: '轮廓逆光', tag: 'subtle rim lighting, backlit edges, volumetric haze' },
      { label: '黄金时刻', tag: 'golden hour warm sunlight, long gentle shadows' },
      { label: '伦勃朗光', tag: 'Rembrandt chiaroscuro portrait lighting' },
    ],
  },
  {
    id: 'camera',
    label: '镜头',
    items: [
      { label: '中画幅 85mm', tag: 'Hasselblad medium format, 85mm lens, shallow depth of field' },
      { label: '35mm 纪实', tag: '35mm documentary street lens, crisp focus' },
      { label: '微距特写', tag: 'macro close-up photography, fine micro-texture' },
      { label: '建筑广角', tag: '24mm tilt-shift architectural lens, clean vertical lines' },
    ],
  },
  {
    id: 'material',
    label: '材质',
    items: [
      { label: '拉丝金属', tag: 'brushed anodized aluminum texture, specular highlights' },
      { label: '洞石肌理', tag: 'natural travertine stone surface, matte mineral grain' },
      { label: '胶片颗粒', tag: 'Kodak Portra 400 subtle film grain, organic color rendition' },
      { label: '织物细节', tag: 'fine woven linen fabric texture, tactile folds' },
    ],
  },
  {
    id: 'composition',
    label: '构图',
    items: [
      { label: '极简留白', tag: 'minimalist composition, generous negative space, balanced framing' },
      { label: '对称几何', tag: 'symmetrical architectural framing, clean geometric lines' },
      { label: '杂志大片', tag: 'editorial magazine photography, clean neutral backdrop' },
    ],
  },
];

const NEGATIVE_CATEGORIES: CapsuleCategory[] = [
  {
    id: 'quality',
    label: '画质防崩',
    items: [
      { label: '通用低质排除', tag: 'lowres, blurry, jpeg artifacts, worst quality, low quality' },
      { label: '去水印文字', tag: 'watermark, signature, text, logo, username, border' },
      { label: '防过曝塑料感', tag: 'oversaturated, plastic skin, over-sharpened, harsh HDR' },
    ],
  },
  {
    id: 'anatomy',
    label: '结构防畸形',
    items: [
      { label: '手部/人体修正', tag: 'bad anatomy, extra fingers, fused fingers, deformed hands' },
      { label: '透视防扭曲', tag: 'distorted perspective, warped geometry, asymmetric' },
    ],
  },
];

interface PromptCapsulesProps {
  isNegative: boolean;
  onAppendTag: (tag: string) => void;
}

/**
 * Two-level categorized Prompt Inspiration Capsules (borrowed from novelai-image-desktop):
 * Browse by category -> sub-tags, or search across the full pack and return to the
 * previous category immediately upon clearing the search query.
 */
export const PromptCapsules: React.FC<PromptCapsulesProps> = ({ isNegative, onAppendTag }) => {
  const categories = isNegative ? NEGATIVE_CATEGORIES : POSITIVE_CATEGORIES;
  const [activeCatId, setActiveCatId] = useState(categories[0].id);
  const [query, setQuery] = useState('');

  const displayedItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q) {
      return categories.flatMap((c) =>
        c.items.filter(
          (i) => i.label.toLowerCase().includes(q) || i.tag.toLowerCase().includes(q)
        )
      );
    }
    return categories.find((c) => c.id === activeCatId)?.items ?? categories[0].items;
  }, [categories, activeCatId, query]);

  return (
    <div className="rounded-md border border-zinc-300 dark:border-obsidian-700 bg-zinc-50 dark:bg-obsidian-950 p-2 space-y-2">
      {/* Level 1: Category tabs + Search */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap gap-1">
          {categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => {
                setActiveCatId(cat.id);
                setQuery('');
              }}
              className={`rounded px-2 py-0.5 text-[11px] transition-colors ${
                !query && activeCatId === cat.id
                  ? 'bg-blue-500/15 text-blue-600 dark:text-blue-300 font-medium'
                  : 'text-zinc-600 dark:text-[#B4B8C4] hover:bg-zinc-200 dark:hover:bg-obsidian-800'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        <div className="relative w-28">
          <Search className="w-3 h-3 text-zinc-400 absolute left-2 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜全库..."
            className="w-full rounded border border-zinc-300 dark:border-obsidian-700 bg-white dark:bg-obsidian-850 pl-6 pr-5 py-0.5 text-[11px] focus:border-blue-500 focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600"
            >
              <X className="w-2.5 h-2.5" />
            </button>
          )}
        </div>
      </div>

      {/* Level 2: Clickable tag pills */}
      <div className="flex flex-wrap gap-1.5">
        {displayedItems.length === 0 ? (
          <span className="text-[11px] text-zinc-500 dark:text-[#9AA1B2] px-1">无匹配词条</span>
        ) : (
          displayedItems.map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={() => onAppendTag(item.tag)}
              title={item.tag}
              className="rounded border border-zinc-300 dark:border-obsidian-700 bg-white dark:bg-obsidian-850 px-2 py-0.5 text-[11px] text-zinc-800 dark:text-[#E5E8F0] hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-300 transition-colors"
            >
              + {item.label}
            </button>
          ))
        )}
      </div>
    </div>
  );
};
