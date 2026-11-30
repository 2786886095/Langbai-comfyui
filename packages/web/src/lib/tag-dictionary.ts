export interface TagEntry {
  en: string;
  zh: string;
}

const CUSTOM_TAGS_STORAGE_KEY = 'langbai-custom-tag-pack';

let customTagsCache: TagEntry[] | null = null;

export function getCustomTagPack(): TagEntry[] {
  if (customTagsCache) return customTagsCache;
  try {
    const raw = localStorage.getItem(CUSTOM_TAGS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as TagEntry[];
      if (Array.isArray(parsed)) {
        customTagsCache = parsed;
        return parsed;
      }
    }
  } catch {
    // ignore
  }
  customTagsCache = [];
  return [];
}

export function importCustomTagPackFromText(filename: string, text: string): number {
  const entries: TagEntry[] = [];
  const lower = filename.toLowerCase();

  if (lower.endsWith('.json')) {
    const parsed = JSON.parse(text);
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (typeof item === 'string') {
          entries.push({ en: item.trim(), zh: '' });
        } else if (item && typeof item === 'object') {
          const en = String(item.en || item.tag || item.name || '').trim();
          const zh = String(item.zh || item.cn || item.translation || '').trim();
          if (en) entries.push({ en, zh });
        }
      }
    } else if (parsed && typeof parsed === 'object') {
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        if (k.trim()) entries.push({ en: k.trim(), zh: typeof v === 'string' ? v.trim() : '' });
      }
    }
  } else {
    // CSV / TXT: supports `tag,zh` or Danbooru `tag,category,count,aliases`
    const lines = text.split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const cols = trimmed.split(',');
      const en = (cols[0] || '').replace(/^"|"$/g, '').replace(/_/g, ' ').trim();
      if (!en) continue;
      // If 2nd col is non-numeric, treat as Chinese translation; otherwise check 4th col aliases
      const col1 = (cols[1] || '').replace(/^"|"$/g, '').trim();
      const zh = col1 && !/^\d+$/.test(col1) ? col1 : '';
      entries.push({ en, zh });
      if (entries.length >= 25000) break; // keep localStorage responsive
    }
  }

  customTagsCache = entries;
  try {
    localStorage.setItem(CUSTOM_TAGS_STORAGE_KEY, JSON.stringify(entries.slice(0, 15000)));
  } catch {
    // Keep full list in memory even if localStorage quota is exceeded
  }
  return entries.length;
}

export function clearCustomTagPack(): void {
  customTagsCache = [];
  localStorage.removeItem(CUSTOM_TAGS_STORAGE_KEY);
}

export function searchTagDictionary(query: string, limit = 8): TagEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const pool = getCustomTagPack();
  if (pool.length === 0) return [];

  const exactPrefix: TagEntry[] = [];
  const contains: TagEntry[] = [];

  for (const item of pool) {
    const enL = item.en.toLowerCase();
    const zhL = item.zh.toLowerCase();
    if (enL.startsWith(q) || (zhL && zhL.startsWith(q))) {
      exactPrefix.push(item);
      if (exactPrefix.length >= limit) break;
    } else if (enL.includes(q) || (zhL && zhL.includes(q))) {
      if (contains.length < limit) contains.push(item);
    }
  }

  return [...exactPrefix, ...contains].slice(0, limit);
}
