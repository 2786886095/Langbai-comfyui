import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

export interface PromptCodexBook {
  id: string;
  title: string;
  sourceUrl: string;
  adult: boolean;
}

export interface PromptCodexEntry {
  id: string;
  bookId: string;
  section: string;
  category: string;
  title: string;
  prompt: string;
  adult: boolean;
  sourceUrl: string;
}

export interface PromptCodexSnapshot {
  schemaVersion: 1;
  generatedAt: string;
  sourceSite: string;
  books: PromptCodexBook[];
  entries: PromptCodexEntry[];
  source: 'cache' | 'live' | 'builtin';
}

export const PROMPT_CODEX_BOOKS: PromptCodexBook[] = [
  {
    id: 'regular',
    title: '所长常规提示词个人法典',
    sourceUrl: 'https://nai4.top/%E6%B3%95%E5%85%B8/%E6%89%80%E9%95%BF%E5%B8%B8%E8%A7%84novalai%E4%B8%AA%E4%BA%BA%E6%B3%95%E5%85%B8/',
    adult: false,
  },
  {
    id: 'adult-upper',
    title: '所长进阶个人法典 (上)',
    sourceUrl: 'https://nai4.top/%E6%B3%95%E5%85%B8/%E6%89%80%E9%95%BF%E8%89%B2%E8%89%B2novalai%E4%B8%AA%E4%BA%BA%E6%B3%95%E5%85%B8%E4%B8%8A/',
    adult: true,
  },
  {
    id: 'adult-lower',
    title: '所长进阶个人法典 (下)',
    sourceUrl: 'https://nai4.top/%E6%B3%95%E5%85%B8/%E6%89%80%E9%95%BF%E8%89%B2%E8%89%B2novalai%E4%B8%AA%E4%BA%BA%E6%B3%95%E5%85%B8%E4%B8%8B/',
    adult: true,
  },
];

function decodeHtml(value: string): string {
  return value
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\r/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function classifyCategory(section: string, title: string, adult: boolean): string {
  const v = `${section} ${title}`.toLowerCase();
  if (/画师|artist|绘师|作者/.test(v)) return 'artist';
  if (/服装|服饰|衣|袜|鞋|饰品|装扮/.test(v)) return 'clothing';
  if (/光|影|色|氛围|滤镜|lighting|color/.test(v)) return 'lighting';
  if (/背景|场景|地点|环境|室内|室外/.test(v)) return 'scene';
  if (/构图|镜头|视角|姿势|动作|手势|pose|angle/.test(v)) return 'composition';
  if (/表情|脸|眼|嘴|头发|角色|人物/.test(v)) return 'character';
  if (/风格|画风|媒介|笔触|质感|style/.test(v)) return 'style';
  return adult ? 'adult-other' : 'other';
}

function parseCodexBookHtml(book: PromptCodexBook, html: string): PromptCodexEntry[] {
  const entries: PromptCodexEntry[] = [];
  let currentSection = '默认章节';
  // Match headings (h2/h3) and code blocks or table rows
  const tokenRegex = /<(h2|h3)[^>]*>([\s\S]*?)<\/\1>|<tr[^>]*>([\s\S]*?)<\/tr>|<pre[^>]*><code[^>]*>([\s\S]*?)<\/code><\/pre>/gi;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = tokenRegex.exec(html)) !== null) {
    if (match[1]) {
      const heading = decodeHtml(match[2] ?? '').replace(/^[#\s]+/, '');
      if (heading && heading.length <= 80) currentSection = heading;
    } else if (match[3]) {
      const cells = [...match[3].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((m) => decodeHtml(m[1] ?? ''));
      if (cells.length >= 2) {
        const title = cells[0].trim();
        const prompt = cells[1].trim();
        if (title && prompt && prompt.length >= 3 && !/^提示词|prompt|tag$/i.test(prompt)) {
          idx += 1;
          entries.push({
            id: `${book.id}-${idx}`,
            bookId: book.id,
            section: currentSection,
            category: classifyCategory(currentSection, title, book.adult),
            title,
            prompt,
            adult: book.adult,
            sourceUrl: book.sourceUrl,
          });
        }
      }
    } else if (match[4]) {
      const prompt = decodeHtml(match[4]);
      if (prompt.length >= 6 && prompt.length <= 1200) {
        idx += 1;
        entries.push({
          id: `${book.id}-code-${idx}`,
          bookId: book.id,
          section: currentSection,
          category: classifyCategory(currentSection, currentSection, book.adult),
          title: `${currentSection} #${idx}`,
          prompt,
          adult: book.adult,
          sourceUrl: book.sourceUrl,
        });
      }
    }
  }
  return entries;
}

const BUILTIN_ENTRIES: PromptCodexEntry[] = [
  { id: 'builtin-1', bookId: 'regular', section: '画质与通用起手', category: 'style', title: '日系精致插画起手', prompt: 'masterpiece, best quality, ultra-detailed, finely detailed eyes, clean lineart, vibrant colors', adult: false, sourceUrl: 'https://nai4.top/' },
  { id: 'builtin-2', bookId: 'regular', section: '画质与通用起手', category: 'style', title: '厚涂电影感质感', prompt: 'impasto, painterly, rich texture, dramatic chiaroscuro, atmospheric perspective, cinematic composition', adult: false, sourceUrl: 'https://nai4.top/' },
  { id: 'builtin-3', bookId: 'regular', section: '画质与通用起手', category: 'style', title: '透明水彩通透感', prompt: 'watercolor (medium), translucent colors, soft edges, delicate brushwork, paper texture, light and airy', adult: false, sourceUrl: 'https://nai4.top/' },
  { id: 'builtin-4', bookId: 'regular', section: '光影与氛围', category: 'lighting', title: '黄金时刻逆光轮廓光', prompt: 'golden hour, warm sunlight, backlighting, rim light, lens flare, floating dust motes, soft shadows', adult: false, sourceUrl: 'https://nai4.top/' },
  { id: 'builtin-5', bookId: 'regular', section: '光影与氛围', category: 'lighting', title: '丁达尔效应林间光束', prompt: 'volumetric lighting, god rays, dappled sunlight, sunbeams through trees, serene atmosphere', adult: false, sourceUrl: 'https://nai4.top/' },
  { id: 'builtin-6', bookId: 'regular', section: '光影与氛围', category: 'lighting', title: '雨夜霓虹冷暖对比', prompt: 'cyberpunk night, neon lights, wet pavement reflections, rain, cyan and magenta lighting, moody shadows', adult: false, sourceUrl: 'https://nai4.top/' },
  { id: 'builtin-7', bookId: 'regular', section: '镜头与构图', category: 'composition', title: '浅景深特写人像', prompt: 'close-up, portrait, shallow depth of field, bokeh, sharp focus on eyes, rule of thirds', adult: false, sourceUrl: 'https://nai4.top/' },
  { id: 'builtin-8', bookId: 'regular', section: '镜头与构图', category: 'composition', title: '低角度动态仰拍', prompt: 'from below, low angle, dynamic angle, foreshortening, dramatic perspective, windblown hair', adult: false, sourceUrl: 'https://nai4.top/' },
  { id: 'builtin-9', bookId: 'regular', section: '镜头与构图', category: 'composition', title: '俯视环境大远景', prompt: 'from above, high angle, wide shot, establishing shot, vast scenery, tiny figure in landscape', adult: false, sourceUrl: 'https://nai4.top/' },
  { id: 'builtin-10', bookId: 'regular', section: '服饰与细节', category: 'clothing', title: '欧式哥特蕾丝礼服', prompt: 'gothic lolita dress, intricate black lace, satin ribbons, frills, silver brooch, layered skirt', adult: false, sourceUrl: 'https://nai4.top/' },
  { id: 'builtin-11', bookId: 'regular', section: '服饰与细节', category: 'clothing', title: '清冷国风汉服纱衣', prompt: 'hanfu, flowing silk sleeves, translucent gauze, delicate embroidery, jade pendant, hairpins', adult: false, sourceUrl: 'https://nai4.top/' },
  { id: 'builtin-12', bookId: 'regular', section: '场景与背景', category: 'scene', title: '黄昏海边电车站', prompt: 'seaside train station, sunset sky, orange clouds, ocean horizon, railway tracks, nostalgic atmosphere', adult: false, sourceUrl: 'https://nai4.top/' },
];

export class PromptCodexManager {
  private readonly cachePath: string;

  constructor(dataDir: string) {
    this.cachePath = path.join(dataDir, 'prompt-codex-v1.json');
  }

  load(): PromptCodexSnapshot {
    try {
      if (fs.existsSync(this.cachePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.cachePath, 'utf-8')) as PromptCodexSnapshot;
        if (parsed && Array.isArray(parsed.entries) && parsed.entries.length > 0) {
          return { ...parsed, source: 'cache' };
        }
      }
    } catch {
      // fallback to builtin
    }
    return {
      schemaVersion: 1,
      generatedAt: '2026-11-26T00:00:00.000Z',
      sourceSite: 'https://nai4.top/',
      books: PROMPT_CODEX_BOOKS,
      entries: BUILTIN_ENTRIES,
      source: 'builtin',
    };
  }

  async updateFromWeb(): Promise<PromptCodexSnapshot> {
    const allEntries: PromptCodexEntry[] = [];
    for (const book of PROMPT_CODEX_BOOKS) {
      try {
        const res = await fetch(book.sourceUrl, {
          headers: { 'User-Agent': 'Langbai-ComfyUI-Workbench/1.0 Prompt-Codex' },
          signal: AbortSignal.timeout(30_000),
        });
        if (!res.ok) continue;
        const html = await res.text();
        allEntries.push(...parseCodexBookHtml(book, html));
      } catch {
        // continue with remaining books
      }
    }

    if (allEntries.length === 0) {
      throw new Error('无法从 nai4.top 拉取法典页面，请检查网络或代理后重试');
    }

    const snapshot: PromptCodexSnapshot = {
      schemaVersion: 1,
      generatedAt: new Date().toISOString(),
      sourceSite: 'https://nai4.top/',
      books: PROMPT_CODEX_BOOKS,
      entries: allEntries,
      source: 'live',
    };
    await fsp.writeFile(this.cachePath, JSON.stringify(snapshot, null, 2), 'utf-8');
    return snapshot;
  }
}
