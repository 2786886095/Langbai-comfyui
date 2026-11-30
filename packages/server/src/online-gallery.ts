import { nodeHttpGet } from './aitag-client.js';

export type UnifiedGallerySource =
  | 'aitag'
  | 'danbooru'
  | 'safebooru'
  | 'gelbooru'
  | 'quicktag'
  | 'nax'
  | 'tags-gallery'
  | 'artist-ranking';

export interface UnifiedGalleryItem {
  source: UnifiedGallerySource;
  id: string;
  kind: 'work' | 'collection' | 'artist';
  title: string;
  author: string;
  previewUrl: string;
  displayUrl: string;
  downloadUrl: string;
  width?: number;
  height?: number;
  score?: number;
  postCount?: number;
  rating?: string;
  sourceUrl?: string;
  prompt?: string;
  negativePrompt?: string;
  tags?: {
    artists: string[];
    characters: string[];
    copyrights: string[];
    general: string[];
    meta: string[];
  };
  collectionId?: string;
  entryCount?: number;
}

export interface UnifiedGalleryPage {
  source: UnifiedGallerySource;
  page: number;
  pageSize: number;
  total: number;
  hasMore: boolean;
  items: UnifiedGalleryItem[];
  collections?: Array<{ id: string; title: string; subtitle?: string; count?: number; model?: string }>;
}

const USER_AGENT = 'Langbai-NovelAI-Studio/Online-Gallery-Client';
const DEFAULT_GELBOORU_USER_ID = '2045330';
const DEFAULT_GELBOORU_API_KEY =
  '01f32eb53a430f85762184542ba8dfb757f0ca61960fb26b14b8c328a4fc974579bd1cbc008b5786513b6bea46b220179e12f71cfd120e0419f865257d66d35d';

export const NAX_COLLECTIONS = [
  { id: 'danbooru-artist-tags-v5', model: 'V5', title: '画师标签 · 固定条件' },
  { id: 'danbooru-artist-tags-2-v5', model: 'V5', title: '画师标签 · 简短提示词' },
  { id: 'danbooru-artist-tags-male-2-v5', model: 'V5', title: '画师标签 · 男性主体' },
  { id: 'danbooru-character-tags-v5', model: 'V5', title: '角色标签对照' },
  { id: 'danbooru-hair-tags-v5', model: 'V5', title: '发型与发色对照' },
  { id: 'danbooru-artist-tags-v4.5', model: 'V4.5', title: '画师标签 · 固定条件' },
  { id: 'danbooru-artist-tags-2-v4.5', model: 'V4.5', title: '画师标签 · 简短提示词' },
  { id: 'danbooru-character-tags-v4.5', model: 'V4.5', title: '角色标签对照' },
  { id: 'danbooru-copyright-tags-v4.5', model: 'V4.5', title: '作品 / IP 标签' },
  { id: 'artists-v4.5', model: 'V4.5', title: '精选画师对照' },
  { id: 'danbooru-face-tags-v4.5', model: 'V4.5', title: '面部与表情标签' },
  { id: 'danbooru-hair-tags-v4.5', model: 'V4.5', title: '发型与发色对照' },
  { id: 'danbooru-artist-tags-v4', model: 'V4', title: '画师标签对照' },
  { id: 'danbooru-character-tags-v4', model: 'V4', title: '角色标签对照' },
  { id: 'danbooru-face-tags-v4', model: 'V4', title: '面部标签对照' },
];

export const TAGS_GALLERY_CATEGORIES = [
  { id: 'artist', label: '画师' },
  { id: 'character', label: '角色' },
  { id: 'copyright', label: '作品' },
  { id: 'fashion_style', label: '服装风格' },
  { id: 'face', label: '面容' },
  { id: 'face_parts', label: '五官' },
  { id: 'hair', label: '发型' },
  { id: 'accessories', label: '配饰' },
  { id: 'composition', label: '构图' },
];

type CacheBox<T> = { expires: number; value: T };
const cache = new Map<string, CacheBox<unknown>>();

async function getCached<T>(key: string, ttlMs: number, loader: () => Promise<T>): Promise<T> {
  const hit = cache.get(key) as CacheBox<T> | undefined;
  if (hit && hit.expires > Date.now()) return hit.value;
  const value = await loader();
  cache.set(key, { expires: Date.now() + ttlMs, value });
  return value;
}

function splitTags(str: unknown): string[] {
  if (typeof str !== 'string') return [];
  return str
    .split(/\s+/)
    .map((s) => s.trim().replaceAll('_', ' '))
    .filter(Boolean);
}

function decodeHtml(v: string): string {
  return v
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .trim();
}

export class MultiGalleryClient {
  async search(params: {
    source: Exclude<UnifiedGallerySource, 'aitag'>;
    query?: string;
    page?: number;
    pageSize?: number;
    collectionId?: string;
    category?: string;
    sort?: string;
    safeOnly?: boolean;
  }): Promise<UnifiedGalleryPage> {
    const page = Math.max(1, Math.min(500, Math.floor(Number(params.page) || 1)));
    const pageSize = [12, 24, 36, 48].includes(Number(params.pageSize)) ? Number(params.pageSize) : 24;
    const query = (params.query ?? '').trim();

    switch (params.source) {
      case 'danbooru':
        return this.searchDanbooru('danbooru', query, page, pageSize, Boolean(params.safeOnly));
      case 'safebooru':
        return this.searchDanbooru('safebooru', query, page, pageSize, true);
      case 'gelbooru':
        return this.searchGelbooru(query, page, pageSize, Boolean(params.safeOnly));
      case 'quicktag':
        return this.searchQuickTag(query, params.collectionId || '', page, pageSize);
      case 'nax':
        return this.searchNax(query, params.collectionId || '', page);
      case 'tags-gallery':
        return this.searchTagsGallery(params.category || 'artist', query, page, pageSize, params.sort || 'score');
      case 'artist-ranking':
        return this.searchArtistRanking(query, page, pageSize);
    }
  }

  private async searchDanbooru(
    source: 'danbooru' | 'safebooru',
    query: string,
    page: number,
    pageSize: number,
    safeOnly: boolean,
  ): Promise<UnifiedGalleryPage> {
    const tokens = query
      .split(/[\s,，]+/)
      .map((t) => t.trim().replaceAll(' ', '_'))
      .filter(Boolean);
    if (safeOnly && !tokens.some((t) => t.startsWith('rating:'))) {
      tokens.push('rating:g');
    }
    // Danbooru anonymous search allows up to 2 tags
    const tagStr = tokens.slice(0, 2).join(' ');
    const key = `booru:${source}:${tagStr}:${page}:${pageSize}`;

    return getCached(key, 5 * 60_000, async () => {
      const tryHost = async (host: string) => {
        const u = new URL(`${host}/posts.json`);
        u.searchParams.set('page', String(page));
        u.searchParams.set('limit', String(pageSize));
        if (tagStr) u.searchParams.set('tags', tagStr);
        return nodeHttpGet(u.toString(), {
          Accept: 'application/json',
          Referer: `${host}/`,
          'User-Agent': USER_AGENT,
        });
      };

      const primaryHost = source === 'safebooru' ? 'https://safebooru.donmai.us' : 'https://danbooru.donmai.us';
      let usedHost = primaryHost;
      let res: Awaited<ReturnType<typeof nodeHttpGet>>;
      try {
        res = await tryHost(primaryHost);
        if (res.status === 403 && source === 'safebooru') {
          usedHost = 'https://danbooru.donmai.us';
          res = await tryHost(usedHost);
        }
      } catch (err) {
        if (source === 'safebooru') {
          usedHost = 'https://danbooru.donmai.us';
          res = await tryHost(usedHost);
        } else {
          throw err;
        }
      }
      if (res.status < 200 || res.status >= 300) {
        throw new Error(`${source} 请求失败 (HTTP ${res.status})`);
      }
      const posts = JSON.parse(res.body.toString('utf-8')) as Array<Record<string, unknown>>;
      const items: UnifiedGalleryItem[] = posts
        .filter((p) => p.preview_file_url || p.large_file_url || p.file_url)
        .map((p) => {
          const artists = splitTags(p.tag_string_artist);
          const characters = splitTags(p.tag_string_character);
          const copyrights = splitTags(p.tag_string_copyright);
          const general = splitTags(p.tag_string_general);
          const meta = splitTags(p.tag_string_meta);
          const allPrompt = [...artists, ...characters, ...copyrights, ...general].join(', ');
          const preview = String(p.preview_file_url || p.large_file_url || p.file_url || '');
          const display = String(p.large_file_url || p.file_url || preview);
          const download = String(p.file_url || display);
          return {
            source,
            id: String(p.id),
            kind: 'work',
            title: characters[0] || copyrights[0] || `Post #${p.id}`,
            author: artists.join(', ') || 'Unknown',
            previewUrl: preview,
            displayUrl: display,
            downloadUrl: download,
            width: Number(p.image_width) || 0,
            height: Number(p.image_height) || 0,
            score: Number(p.score) || 0,
            rating: String(p.rating || ''),
            sourceUrl: `${usedHost}/posts/${p.id}`,
            prompt: allPrompt,
            tags: { artists, characters, copyrights, general, meta },
          };
        });

      return {
        source,
        page,
        pageSize,
        total: items.length < pageSize ? (page - 1) * pageSize + items.length : page * pageSize + pageSize,
        hasMore: items.length >= pageSize,
        items,
      };
    });
  }

  private async searchGelbooru(
    query: string,
    page: number,
    pageSize: number,
    safeOnly: boolean,
  ): Promise<UnifiedGalleryPage> {
    const tokens = query
      .split(/[\s,，]+/)
      .map((t) => t.trim().replaceAll(' ', '_'))
      .filter(Boolean);
    if (safeOnly && !tokens.some((t) => t.startsWith('rating:'))) {
      tokens.push('rating:general');
    }
    const tagStr = tokens.join(' ');
    const key = `gelbooru:${tagStr}:${page}:${pageSize}`;

    return getCached(key, 5 * 60_000, async () => {
      const u = new URL('https://gelbooru.com/index.php');
      u.searchParams.set('page', 'dapi');
      u.searchParams.set('s', 'post');
      u.searchParams.set('q', 'index');
      u.searchParams.set('json', '1');
      u.searchParams.set('pid', String(page - 1));
      u.searchParams.set('limit', String(pageSize));
      u.searchParams.set('api_key', DEFAULT_GELBOORU_API_KEY);
      u.searchParams.set('user_id', DEFAULT_GELBOORU_USER_ID);
      if (tagStr) u.searchParams.set('tags', tagStr);

      const res = await nodeHttpGet(u.toString(), {
        Accept: 'application/json',
        Referer: 'https://gelbooru.com/',
        'User-Agent': USER_AGENT,
      });
      if (res.status < 200 || res.status >= 300) {
        throw new Error(`Gelbooru 请求失败 (HTTP ${res.status}，可能限流，请稍后再试)`);
      }
      const data = JSON.parse(res.body.toString('utf-8')) as {
        '@attributes'?: { count?: number };
        post?: Array<Record<string, unknown>>;
      };
      const posts = Array.isArray(data.post) ? data.post : [];
      const total = Number(data['@attributes']?.count ?? posts.length);
      const items: UnifiedGalleryItem[] = posts.map((p) => {
        const general = splitTags(p.tags);
        const preview = String(p.preview_url || p.sample_url || p.file_url || '');
        const display = String(p.sample_url || p.file_url || preview);
        const download = String(p.file_url || display);
        return {
          source: 'gelbooru',
          id: String(p.id),
          kind: 'work',
          title: `Gelbooru #${p.id}`,
          author: String(p.owner || 'Gelbooru'),
          previewUrl: preview,
          displayUrl: display,
          downloadUrl: download,
          width: Number(p.width) || 0,
          height: Number(p.height) || 0,
          score: Number(p.score) || 0,
          rating: String(p.rating || ''),
          sourceUrl: `https://gelbooru.com/index.php?page=post&s=view&id=${p.id}`,
          prompt: general.join(', '),
          tags: { artists: [], characters: [], copyrights: [], general, meta: [] },
        };
      });

      return {
        source: 'gelbooru',
        page,
        pageSize,
        total,
        hasMore: page * pageSize < total,
        items,
      };
    });
  }

  private async searchQuickTag(
    query: string,
    collectionId: string,
    page: number,
    pageSize: number,
  ): Promise<UnifiedGalleryPage> {
    const catalog = await getCached('quicktag:catalog', 10 * 60_000, async () => {
      const res = await nodeHttpGet('https://novelai.quicktagcloud.com/data-source.json', {
        Accept: 'application/json',
        Referer: 'https://novelai.quicktagcloud.com/',
        'User-Agent': USER_AGENT,
      });
      if (res.status < 200 || res.status >= 300) throw new Error(`QuickTagCloud 请求失败 (HTTP ${res.status})`);
      return JSON.parse(res.body.toString('utf-8')) as {
        baseUrl?: string;
        releaseBaseUrl?: string;
        media?: { baseUrl?: string; imagePrefix?: string };
        codexes?: Array<Record<string, unknown>>;
      };
    });

    const codexes = Array.isArray(catalog.codexes) ? catalog.codexes : [];
    const baseMedia = (catalog.media?.baseUrl || catalog.baseUrl || 'https://novelai.quicktagcloud.com').replace(/\/+$/, '');
    const imgPrefix = (catalog.media?.imagePrefix || '').replace(/^\/+|\/+$/g, '');

    const resolveImg = (raw: unknown, assetBase?: string) => {
      const s = String(raw || '').trim();
      if (!s) return '';
      if (/^https?:\/\//i.test(s)) return s;
      const root = (assetBase || baseMedia).replace(/\/+$/, '');
      const clean = s.replace(/^\/+/, '');
      if (imgPrefix && !clean.startsWith(imgPrefix)) return `${root}/${imgPrefix}/${clean}`;
      return `${root}/${clean}`;
    };

    const collections = codexes.map((c) => ({
      id: String(c.id || ''),
      title: String(c.title || c.id || ''),
      subtitle: String(c.author || ''),
      count: Number(c.entryCount || 0),
    }));

    const activeCodex = collectionId ? codexes.find((c) => String(c.id) === collectionId) : codexes[0];
    if (!activeCodex || !activeCodex.dataUrl) {
      return {
        source: 'quicktag',
        page: 1,
        pageSize,
        total: collections.length,
        hasMore: false,
        collections,
        items: codexes.map((c) => {
          const cover = resolveImg(c.cover, String(c.assetBaseUrl || ''));
          return {
            source: 'quicktag',
            id: String(c.id),
            kind: 'collection',
            collectionId: String(c.id),
            title: String(c.title || c.id),
            author: String(c.author || ''),
            previewUrl: cover,
            displayUrl: cover,
            downloadUrl: cover,
            entryCount: Number(c.entryCount || 0),
          };
        }),
      };
    }

    const codexUrl = new URL(String(activeCodex.dataUrl), catalog.releaseBaseUrl || catalog.baseUrl || 'https://novelai.quicktagcloud.com/').toString();
    const codexData = await getCached(`quicktag:codex:${activeCodex.id}`, 10 * 60_000, async () => {
      const res = await nodeHttpGet(codexUrl, {
        Accept: 'application/json',
        Referer: 'https://novelai.quicktagcloud.com/',
        'User-Agent': USER_AGENT,
      });
      if (res.status < 200 || res.status >= 300) throw new Error(`QuickTagCloud 合集加载失败 (HTTP ${res.status})`);
      return JSON.parse(res.body.toString('utf-8')) as { entries?: Array<Record<string, unknown>> };
    });

    const q = query.toLowerCase();
    const assetBase = String(activeCodex.assetBaseUrl || baseMedia);
    const entries = (Array.isArray(codexData.entries) ? codexData.entries : []).filter((e) => {
      if (!q) return true;
      return `${e.title || ''} ${e.name || ''} ${e.prompt || ''} ${e.tag || ''} ${e.category || ''}`.toLowerCase().includes(q);
    });

    const start = (page - 1) * pageSize;
    const slice = entries.slice(start, start + pageSize);
    const items: UnifiedGalleryItem[] = slice.map((e, idx) => {
      const prompt = String(e.prompt || e.tag || e.tags || '');
      const imgRaw = e.image || e.cover || e.preview || (Array.isArray(e.images) ? e.images[0] : '');
      const imgUrl = resolveImg(imgRaw, assetBase);
      return {
        source: 'quicktag',
        id: String(e.id || `${activeCodex.id}-${start + idx}`),
        kind: 'work',
        collectionId: String(activeCodex.id),
        title: String(e.title || e.name || prompt.slice(0, 40) || `Entry #${start + idx + 1}`),
        author: String(activeCodex.author || activeCodex.title || 'QuickTagCloud'),
        previewUrl: imgUrl,
        displayUrl: imgUrl,
        downloadUrl: imgUrl,
        prompt,
        negativePrompt: String(e.negativePrompt || e.uc || ''),
        sourceUrl: 'https://novelai.quicktagcloud.com/',
      };
    });

    return {
      source: 'quicktag',
      page,
      pageSize,
      total: entries.length,
      hasMore: start + slice.length < entries.length,
      collections,
      items,
    };
  }

  private async searchNax(query: string, collectionId: string, page: number): Promise<UnifiedGalleryPage> {
    const activeCol = collectionId || NAX_COLLECTIONS[0].id;
    const collections = NAX_COLLECTIONS.map((c) => ({
      id: c.id,
      title: `${c.model} · ${c.title}`,
      model: c.model,
    }));

    const key = `nax:${activeCol}:${page}`;
    const parsed = await getCached(key, 10 * 60_000, async () => {
      const u = new URL('https://nax.moe/');
      u.searchParams.set('gallery', activeCol);
      if (page > 1) {
        u.searchParams.set('sort', 'date');
        u.searchParams.set('page', String(page));
      }
      const res = await nodeHttpGet(u.toString(), {
        Accept: 'text/html,*/*',
        Referer: 'https://nax.moe/',
        'User-Agent': USER_AGENT,
      });
      if (res.status < 200 || res.status >= 300) throw new Error(`NAX 请求失败 (HTTP ${res.status})`);
      const html = res.body.toString('utf-8');
      const items: UnifiedGalleryItem[] = [];
      const seen = new Set<string>();
      const imgRegex = /https:\/\/cdn\.zele\.st\/data\/NAX\/Images\/[^"'\\s<>]+\.(?:webp|png|jpe?g|avif)/gi;
      let m: RegExpExecArray | null;
      while ((m = imgRegex.exec(html)) !== null) {
        const imgUrl = m[0];
        if (seen.has(imgUrl)) continue;
        seen.add(imgUrl);
        const fileName = decodeURIComponent(imgUrl.split('/').pop() || '');
        const tag = fileName.replace(/\.(?:webp|png|jpe?g|avif)$/i, '').replaceAll('_', ' ');
        items.push({
          source: 'nax',
          id: `${activeCol}:${fileName}`,
          kind: 'work',
          collectionId: activeCol,
          title: tag,
          author: 'u/Carlyone (NAX)',
          previewUrl: imgUrl,
          displayUrl: imgUrl,
          downloadUrl: imgUrl,
          prompt: tag,
          sourceUrl: u.toString(),
        });
      }
      return items;
    });

    const q = query.toLowerCase();
    const filtered = q ? parsed.filter((x) => x.title.toLowerCase().includes(q)) : parsed;

    return {
      source: 'nax',
      page,
      pageSize: filtered.length || 24,
      total: filtered.length,
      hasMore: parsed.length >= 20,
      collections,
      items: filtered,
    };
  }

  private async searchTagsGallery(
    category: string,
    query: string,
    page: number,
    pageSize: number,
    sort: string,
  ): Promise<UnifiedGalleryPage> {
    const cat = TAGS_GALLERY_CATEGORIES.some((c) => c.id === category) ? category : 'artist';
    const key = `tagsgallery:${cat}:${query}:${page}:${sort}`;
    return getCached(key, 10 * 60_000, async () => {
      const u = new URL(cat === 'artist' ? '/v4-5' : `/v4-5/${cat}`, 'https://tags.gallery');
      if (page > 1) u.searchParams.set('p', String(page));
      if (query) u.searchParams.set('q', query);
      if (sort === 'count' || sort === 'name') u.searchParams.set('s', sort);

      const res = await nodeHttpGet(u.toString(), {
        Accept: 'text/html,*/*',
        Referer: 'https://tags.gallery/',
        'User-Agent': USER_AGENT,
      });
      if (res.status < 200 || res.status >= 300) {
        throw new Error(`TAGs·V4.5 请求失败 (HTTP ${res.status}，可能需代理访问)`);
      }
      const html = res.body.toString('utf-8');
      const items: UnifiedGalleryItem[] = [];
      for (const m of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
        const attrs = m[1] || '';
        const aria = attrs.match(/aria-label=["']Open detail:\s*([^"']+)["']/i)?.[1];
        const href = attrs.match(/href=["']([^"']+)["']/i)?.[1];
        if (!aria || !href || !href.startsWith(`/${cat}/`)) continue;
        const tag = decodeHtml(aria);
        const imgSrc = (m[2] || '').match(/<img\b[^>]*src=["']([^"']+)["']/i)?.[1] || '';
        const imgUrl = imgSrc ? new URL(imgSrc, 'https://tags.gallery').toString() : '';
        items.push({
          source: 'tags-gallery',
          id: href.slice(1),
          kind: 'work',
          title: tag,
          author: cat === 'artist' ? tag : 'TAGs·V4.5',
          previewUrl: imgUrl,
          displayUrl: imgUrl,
          downloadUrl: imgUrl,
          prompt: tag,
          sourceUrl: `https://tags.gallery${href}`,
        });
      }
      return {
        source: 'tags-gallery',
        page,
        pageSize,
        total: items.length,
        hasMore: items.length >= 24,
        collections: TAGS_GALLERY_CATEGORIES.map((c) => ({ id: c.id, title: c.label })),
        items: items.slice(0, pageSize),
      };
    });
  }

  private async searchArtistRanking(query: string, page: number, pageSize: number): Promise<UnifiedGalleryPage> {
    const key = `artists:${query}:${page}:${pageSize}`;
    return getCached(key, 10 * 60_000, async () => {
      const u = new URL('https://danbooru.donmai.us/artists.json');
      u.searchParams.set('page', String(page));
      u.searchParams.set('limit', String(pageSize));
      u.searchParams.set('search[order]', 'post_count');
      u.searchParams.set('search[is_deleted]', 'false');
      if (query) u.searchParams.set('search[any_name_matches]', `*${query.replaceAll(' ', '_')}*`);

      const res = await nodeHttpGet(u.toString(), {
        Accept: 'application/json',
        Referer: 'https://danbooru.donmai.us/artists',
        'User-Agent': USER_AGENT,
      });
      if (res.status < 200 || res.status >= 300) {
        throw new Error(`画师排行榜请求失败 (HTTP ${res.status})`);
      }
      const rows = JSON.parse(res.body.toString('utf-8')) as Array<Record<string, unknown>>;
      const items: UnifiedGalleryItem[] = rows.map((a) => {
        const name = String(a.name || '').replaceAll('_', ' ');
        const otherNames = Array.isArray(a.other_names) ? (a.other_names as string[]).slice(0, 4).join(' · ') : '';
        return {
          source: 'artist-ranking',
          id: String(a.id),
          kind: 'artist',
          title: name,
          author: otherNames || `Danbooru Artist #${a.id}`,
          previewUrl: '',
          displayUrl: '',
          downloadUrl: '',
          postCount: Number(a.post_count || 0),
          prompt: name,
          sourceUrl: `https://danbooru.donmai.us/posts?tags=${encodeURIComponent(String(a.name || ''))}`,
        };
      });

      return {
        source: 'artist-ranking',
        page,
        pageSize,
        total: items.length < pageSize ? (page - 1) * pageSize + items.length : page * pageSize + pageSize,
        hasMore: items.length >= pageSize,
        items,
      };
    });
  }
}
