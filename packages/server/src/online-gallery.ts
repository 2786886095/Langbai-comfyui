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
  sampleUrls?: string[];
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
    modelVersion?: 'v5' | 'v4-5';
    safeOnly?: boolean;
    gelbooruUserId?: string;
    gelbooruApiKey?: string;
  }): Promise<UnifiedGalleryPage> {
    const page = Math.max(1, Math.min(500, Math.floor(Number(params.page) || 1)));
    const pageSize = [12, 24, 36, 48, 60].includes(Number(params.pageSize)) ? Number(params.pageSize) : 24;
    const query = (params.query ?? '').trim();

    switch (params.source) {
      case 'danbooru':
        return this.searchDanbooru('danbooru', query, page, pageSize, Boolean(params.safeOnly), params.sort || 'popular');
      case 'safebooru':
        return this.searchDanbooru('safebooru', query, page, pageSize, true, params.sort || 'popular');
      case 'gelbooru':
        return this.searchGelbooru(
          query,
          page,
          pageSize,
          Boolean(params.safeOnly),
          params.gelbooruUserId,
          params.gelbooruApiKey,
          params.sort || 'popular',
        );
      case 'quicktag':
        return this.searchQuickTag(query, params.collectionId || '', page, pageSize, Boolean(params.safeOnly));
      case 'nax':
        return this.searchNax(query, params.collectionId || '', page, pageSize);
      case 'tags-gallery':
        return this.searchTagsGallery(
          params.category || 'artist',
          query,
          page,
          pageSize,
          params.sort || 'score',
          params.modelVersion === 'v4-5' ? 'v4-5' : 'v5',
        );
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
    sort = 'popular',
  ): Promise<UnifiedGalleryPage> {
    const rawTokens = query
      .split(/[\s,，]+/)
      .map((t) => t.trim().replaceAll(' ', '_'))
      .filter(Boolean);
    const tokens: string[] = [];
    // Safe mode MUST take priority over user tags so Danbooru's 2-tag anonymous limit never slices off rating:g
    if (safeOnly) {
      const nonRating = rawTokens.filter((t) => !t.toLowerCase().startsWith('rating:'));
      tokens.push('rating:g');
      if (nonRating.length > 0) {
        tokens.push(nonRating[0]);
      } else if (sort === 'popular' && !nonRating.some((t) => t.startsWith('order:'))) {
        tokens.push('order:rank');
      }
    } else {
      tokens.push(...rawTokens);
      if (sort === 'popular' && tokens.length < 2 && !tokens.some((t) => t.startsWith('order:'))) {
        tokens.push('order:rank');
      }
    }
    // Danbooru anonymous search allows up to 2 tags
    const tagStr = tokens.slice(0, 2).join(' ');
    const key = `booru:${source}:${safeOnly ? 'safe' : 'all'}:${tagStr}:${page}:${pageSize}`;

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
      const countPromise = getCached(`booru:count:${source}:${tagStr}`, 10 * 60_000, async () => {
        const countHost = source === 'safebooru' ? 'https://danbooru.donmai.us' : primaryHost;
        try {
          const cu = new URL(`${countHost}/counts/posts.json`);
          if (tagStr) cu.searchParams.set('tags', tagStr);
          const cr = await nodeHttpGet(
            cu.toString(),
            { Accept: 'application/json', Referer: `${countHost}/`, 'User-Agent': USER_AGENT },
            3_000,
          );
          if (cr.status >= 200 && cr.status < 300) {
            const cj = JSON.parse(cr.body.toString('utf-8')) as { counts?: { posts?: number } };
            const n = Number(cj.counts?.posts);
            if (Number.isFinite(n) && n >= 0) return n;
          }
        } catch {
          // optional
        }
        return undefined;
      });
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
      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(res.body.toString('utf-8'));
      } catch {
        throw new Error(`${source} 返回了非 JSON 响应（可能触发了上游风控页）`);
      }
      if (!Array.isArray(parsedJson)) {
        throw new Error(`${source} 返回格式异常`);
      }
      const posts = parsedJson as Array<Record<string, unknown>>;
      const items: UnifiedGalleryItem[] = posts
        .filter((p) => {
          if (!(p.preview_file_url || p.large_file_url || p.file_url)) return false;
          if (safeOnly && String(p.rating || '').toLowerCase() !== 'g') return false;
          return true;
        })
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

      const realTotal = await Promise.race([
        countPromise,
        new Promise<undefined>((r) => setTimeout(() => r(undefined), 500)),
      ]);
      const fallbackTotal = items.length < pageSize ? (page - 1) * pageSize + items.length : page * pageSize + pageSize;
      const total = realTotal !== undefined ? realTotal : fallbackTotal;

      return {
        source,
        page,
        pageSize,
        total,
        hasMore: realTotal !== undefined ? page * pageSize < realTotal : items.length >= pageSize,
        items,
      };
    });
  }

  private async searchGelbooru(
    query: string,
    page: number,
    pageSize: number,
    safeOnly: boolean,
    customUserId?: string,
    customApiKey?: string,
    sort = 'popular',
  ): Promise<UnifiedGalleryPage> {
    const tokens = query
      .split(/[\s,，]+/)
      .map((t) => t.trim().replaceAll(' ', '_'))
      .filter(Boolean);
    if (safeOnly && !tokens.some((t) => t.startsWith('rating:'))) {
      tokens.push('rating:general');
    }
    if (sort === 'popular' && !tokens.some((t) => t.startsWith('sort:'))) {
      tokens.push('sort:score:desc');
    }
    const tagStr = tokens.join(' ');
    const userId = (customUserId || '').trim() || DEFAULT_GELBOORU_USER_ID;
    const apiKey = (customApiKey || '').trim() || DEFAULT_GELBOORU_API_KEY;
    const key = `gelbooru:${tagStr}:${page}:${pageSize}:${userId}`;

    return getCached(key, 5 * 60_000, async () => {
      const u = new URL('https://gelbooru.com/index.php');
      u.searchParams.set('page', 'dapi');
      u.searchParams.set('s', 'post');
      u.searchParams.set('q', 'index');
      u.searchParams.set('json', '1');
      u.searchParams.set('pid', String(page - 1));
      u.searchParams.set('limit', String(pageSize));
      u.searchParams.set('api_key', apiKey);
      u.searchParams.set('user_id', userId);
      if (tagStr) u.searchParams.set('tags', tagStr);

      const res = await nodeHttpGet(u.toString(), {
        Accept: 'application/json',
        Referer: 'https://gelbooru.com/',
        'User-Agent': USER_AGENT,
      });
      if (res.status === 429) {
        throw new Error(
          'Gelbooru 公共凭证当前触发限流 (HTTP 429)。可在「设置 → 网络与内核」填写免费个人 Gelbooru User ID 与 API Key，或先使用 Danbooru / Safebooru。',
        );
      }
      if (res.status < 200 || res.status >= 300) {
        throw new Error(`Gelbooru 请求失败 (HTTP ${res.status})`);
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
    safeOnly: boolean,
  ): Promise<UnifiedGalleryPage> {
    const fetchQuickJson = async (url: string) => {
      const res = await nodeHttpGet(url, {
        Accept: 'application/json',
        Referer: 'https://novelai.quicktagcloud.com/',
        'User-Agent': USER_AGENT,
      });
      if (res.status < 200 || res.status >= 300) {
        throw new Error(`QuickTagCloud 请求失败 (HTTP ${res.status})`);
      }
      return JSON.parse(res.body.toString('utf-8')) as Record<string, unknown>;
    };

    const catalog = await getCached('quicktag:catalog:v2', 30 * 60_000, async () => {
      const source = await fetchQuickJson('https://novelai.quicktagcloud.com/data-source.json');
      const baseUrl = String(source.baseUrl || '').trim().replace(/\/+$/, '');
      const pointerName = String(source.pointer || '').trim();
      if (!baseUrl || !pointerName) {
        throw new Error('QuickTagCloud 数据源格式异常');
      }
      const pointer = await fetchQuickJson(new URL(pointerName, `${baseUrl}/`).toString());
      const release = String(pointer.release || '').trim();
      if (!release) throw new Error('QuickTagCloud release 指针无效');
      const releaseBaseUrl = `${baseUrl}/releases/${encodeURIComponent(release)}/`;
      const [codexesRaw, mediaRaw] = await Promise.all([
        fetchQuickJson(`${releaseBaseUrl}codexes.json`),
        fetchQuickJson(`${releaseBaseUrl}media.json`),
      ]);
      const media = (mediaRaw && typeof mediaRaw === 'object' ? mediaRaw : {}) as Record<string, unknown>;
      const codexes = Array.isArray(codexesRaw) ? (codexesRaw as Array<Record<string, unknown>>) : [];
      return {
        baseUrl,
        release,
        releaseBaseUrl,
        media: {
          baseUrl: String(media.baseUrl || 'https://assets.quicktagcloud.com').replace(/\/+$/, ''),
          imagePrefix: String(media.imagePrefix || 'images').replace(/^\/+|\/+$/g, ''),
          originalPrefix: String(media.originalPrefix || 'originals').replace(/^\/+|\/+$/g, ''),
        },
        codexes,
      };
    });

    const encodePath = (p: string) =>
      p
        .split('/')
        .map((seg) => {
          try {
            return encodeURIComponent(decodeURIComponent(seg));
          } catch {
            return encodeURIComponent(seg);
          }
        })
        .join('/');

    const quickAssetUrl = (
      codex: Record<string, unknown>,
      file: string,
      kind: 'image' | 'original' = 'image',
      assetCodexId = '',
    ) => {
      const clean = String(file || '').trim();
      if (!clean) return '';
      if (/^https?:\/\//i.test(clean)) return clean;
      const assetPathMode = String(codex.assetPathMode || '');
      const assetBaseUrl = String(codex.assetBaseUrl || '');
      if (assetPathMode === 'relative' && assetBaseUrl) {
        return new URL(encodePath(clean), `${assetBaseUrl.replace(/\/+$/, '')}/`).toString();
      }
      const prefix = kind === 'original' ? catalog.media.originalPrefix : catalog.media.imagePrefix;
      const col = assetCodexId || String(codex.coverCodexId || '') || String(codex.id || '');
      return `${catalog.media.baseUrl}/${encodePath(prefix)}/${encodePath(col)}/${encodePath(clean)}`;
    };

    const availableCodexes = catalog.codexes.filter((c) => !safeOnly || !c.nsfw);
    const collections = availableCodexes.map((c) => ({
      id: String(c.id || ''),
      title: String(c.title || c.id || ''),
      subtitle: String(c.author || ''),
      count: Number(c.entryCount || 0),
    }));

    const activeCodex =
      (collectionId ? availableCodexes.find((c) => String(c.id) === collectionId) : availableCodexes[0]) ??
      availableCodexes[0];

    if (!activeCodex) {
      return { source: 'quicktag', page: 1, pageSize, total: 0, hasMore: false, collections, items: [] };
    }

    const activeId = String(activeCodex.id);
    const codexUrl =
      String(activeCodex.dataUrl || '').trim() ||
      `${catalog.releaseBaseUrl}${encodePath(`${activeId}.json`)}`;

    const codexData = await getCached(`quicktag:codex:${catalog.release}:${activeId}`, 30 * 60_000, async () => {
      const parsed = await fetchQuickJson(codexUrl);
      const entries = Array.isArray(parsed.entries) ? (parsed.entries as Array<Record<string, unknown>>) : [];
      return { entries };
    });

    const q = query.toLowerCase();
    const entries = codexData.entries.filter((e) => {
      if (safeOnly && (e.nsfw === true || e.r18 === true)) return false;
      if (!q) return true;
      const hay = `${e.title || ''} ${e.name || ''} ${e.tags || ''} ${e.prompt || ''} ${e.note || ''} ${Array.isArray(e.path) ? e.path.join(' ') : ''}`.toLowerCase();
      return hay.includes(q);
    });

    const start = (page - 1) * pageSize;
    const slice = entries.slice(start, start + pageSize);
    const items: UnifiedGalleryItem[] = slice.map((e, idx) => {
      const prompt = String(e.tags ?? e.prompt ?? e.tag ?? '');
      const assetCodexId = String(e.assetCodexId || activeId);
      let previewPath = '';
      let originalPath = '';
      if (Array.isArray(e.images) && e.images.length > 0) {
        const first = e.images[0];
        if (typeof first === 'string') {
          previewPath = first;
          originalPath = first;
        } else if (first && typeof first === 'object') {
          const obj = first as Record<string, unknown>;
          previewPath = String(obj.path ?? obj.image ?? '');
          originalPath = String(obj.original ?? previewPath);
        }
      } else {
        previewPath = String(e.image ?? e.cover ?? e.preview ?? '');
        originalPath = String(e.original ?? previewPath);
      }
      const previewUrl = quickAssetUrl(activeCodex, previewPath, 'image', assetCodexId);
      const downloadUrl = quickAssetUrl(activeCodex, originalPath, 'original', assetCodexId) || previewUrl;
      const entryId = String(e.id || `${activeId}_${start + idx + 1}`);
      return {
        source: 'quicktag',
        id: entryId,
        kind: 'work',
        collectionId: activeId,
        title: String(e.title || e.name || prompt.slice(0, 40) || `Entry #${start + idx + 1}`),
        author: String(e.credit || e.author || activeCodex.author || activeCodex.title || 'QuickTagCloud'),
        previewUrl,
        displayUrl: previewUrl,
        downloadUrl,
        prompt,
        negativePrompt: String(e.negative ?? e.negativePrompt ?? e.uc ?? ''),
        sourceUrl: `https://novelai.quicktagcloud.com/?codex=${encodeURIComponent(activeId)}`,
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

  private async searchNax(query: string, collectionId: string, page: number, pageSize: number): Promise<UnifiedGalleryPage> {
    const activeCol = collectionId || NAX_COLLECTIONS[0].id;
    const collections = NAX_COLLECTIONS.map((c) => ({
      id: c.id,
      title: `${c.model} · ${c.title}`,
      model: c.model,
    }));

    // Fetch NAX chapter 1 (contains ~300-400 items) and slice cleanly into pageSize=24 chunks
    // so the browser never floods 400 concurrent image proxy requests at once.
    const key = `nax:v3:${activeCol}:1`;
    const parsed = await getCached(key, 10 * 60_000, async () => {
      const u = new URL('https://nax.moe/');
      u.searchParams.set('gallery', activeCol);
      const res = await nodeHttpGet(u.toString(), {
        Accept: 'text/html',
        'User-Agent': USER_AGENT,
      });
      if (res.status < 200 || res.status >= 300) throw new Error(`NAX 请求失败 (HTTP ${res.status})`);
      const html = res.body.toString('utf-8');
      const items: UnifiedGalleryItem[] = [];
      const seen = new Set<string>();

      const getAttr = (tag: string, attr: string) => {
        const m = new RegExp(`(?:^|\\s)${attr}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag);
        return decodeHtml(m?.[1] ?? m?.[2] ?? '');
      };

      for (const m of html.matchAll(/<img\b[^>]{0,3072}>/gi)) {
        const src = getAttr(m[0], 'src');
        if (!src) continue;
        let parsedImg: URL;
        try {
          parsedImg = new URL(src);
        } catch {
          continue;
        }
        if (parsedImg.origin !== 'https://cdn.zele.st') continue;
        const pathMatch = /^\/data\/NAX\/Images\/([^/]+)\/([^/]+\.(?:webp|png|jpe?g|avif))$/i.exec(parsedImg.pathname);
        if (!pathMatch || pathMatch[1] !== activeCol) continue;
        if (seen.has(parsedImg.href)) continue;
        seen.add(parsedImg.href);

        const rawAlt = getAttr(m[0], 'alt').replace(/^An image depicting\s+/i, '').trim();
        const fileName = decodeURIComponent(pathMatch[2]);
        const tag = rawAlt || fileName.replace(/\.(?:webp|png|jpe?g|avif)$/i, '').replaceAll('_', ' ');
        items.push({
          source: 'nax',
          id: `${activeCol}:${fileName}`,
          kind: 'work',
          collectionId: activeCol,
          title: tag,
          author: 'u/Carlyone (NAX)',
          previewUrl: parsedImg.href,
          displayUrl: parsedImg.href,
          downloadUrl: parsedImg.href,
          prompt: tag,
          sourceUrl: u.toString(),
        });
      }

      return { items };
    });

    const q = query.toLowerCase();
    const filtered = q ? parsed.items.filter((x) => x.title.toLowerCase().includes(q)) : parsed.items;
    const start = (page - 1) * pageSize;
    const slice = filtered.slice(start, start + pageSize);

    return {
      source: 'nax',
      page,
      pageSize,
      total: filtered.length,
      hasMore: start + slice.length < filtered.length,
      collections,
      items: slice,
    };
  }

  private async searchTagsGallery(
    category: string,
    query: string,
    page: number,
    pageSize: number,
    sort: string,
    modelVersion: 'v5' | 'v4-5' = 'v5',
  ): Promise<UnifiedGalleryPage> {
    const cat = TAGS_GALLERY_CATEGORIES.some((c) => c.id === category) ? category : 'artist';
    const ver = modelVersion === 'v4-5' ? 'v4-5' : 'v5';
    const offset = (page - 1) * pageSize;
    const startUpstreamPage = Math.floor(offset / 100) + 1;
    const endUpstreamPage = Math.floor((offset + pageSize - 1) / 100) + 1;

    const fetchUpstreamPage = async (upstreamPage: number) => {
      const key = `tagsgallery:v3:${ver}:${cat}:${query}:${upstreamPage}:${sort}`;
      return getCached(key, 10 * 60_000, async () => {
        const basePath = cat === 'artist' ? `/${ver}` : `/${ver}/${cat}`;
        const u = new URL(basePath, 'https://tags.gallery');
        if (upstreamPage > 1) u.searchParams.set('p', String(upstreamPage));
        if (query) u.searchParams.set('q', query);
        if (sort === 'count' || sort === 'name') u.searchParams.set('s', sort);

        const res = await nodeHttpGet(u.toString(), {
          Accept: 'text/html',
          Referer: 'https://tags.gallery/',
          'User-Agent': USER_AGENT,
        });
        if (res.status === 403) {
          throw new Error(`TAGs·${ver.toUpperCase()} 当前出口 IP 触发了 Cloudflare 盾/人机验证 (HTTP 403)，请切换代理节点或在浏览器中打开原站。`);
        }
        if (res.status < 200 || res.status >= 300) {
          throw new Error(`TAGs·${ver.toUpperCase()} 请求失败 (HTTP ${res.status}，请检查网络代理)`);
        }
        const html = res.body
          .toString('utf-8')
          .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
          .replace(/<!--[\s\S]*?-->/g, '');
        const plain = decodeHtml(html.replace(/<[^>]*>/g, ' '));
        const countMatch = plain.match(/hits=\s*([\d,]+)/);
        const total = countMatch ? Number(countMatch[1].replaceAll(',', '')) : 0;

        const parseAttrs = (raw: string) =>
          Object.fromEntries(
            [...raw.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map((m) => [
              m[1].toLowerCase(),
              decodeHtml(m[2] ?? m[3] ?? ''),
            ]),
          );

        const safeAbsUrl = (raw?: string): string => {
          if (!raw) return '';
          try {
            return new URL(raw, 'https://tags.gallery').toString();
          } catch {
            return '';
          }
        };

        const items: UnifiedGalleryItem[] = [];
        const seenIds = new Set<string>();
        const validPrefixes = [`/${cat}/`, `/${ver}/${cat}/`];
        for (const m of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
          const attrs = parseAttrs(m[1] || '');
          const href = attrs.href || '';
          const matchedPrefix = validPrefixes.find((p) => href.startsWith(p));
          if (!matchedPrefix || href.includes('?') || href.includes('#')) continue;
          const inner = m[2] || '';
          if (!/<img\b/i.test(inner) && !attrs['aria-label']) continue;
          const itemId = `${ver}:${href.slice(1)}`;
          if (seenIds.has(itemId)) continue;
          seenIds.add(itemId);

          const imgAttrs = parseAttrs(inner.match(/<img\b([^>]*)>/i)?.[1] ?? '');
          const srcAttrs = parseAttrs(inner.match(/<source\b([^>]*)>/i)?.[1] ?? '');
          const aria = (attrs['aria-label'] || attrs.title || '').replace(/^(?:Open detail|詳細を開く|打开详情|打開詳情|상세 열기)[:：]\s*/i, '').trim();
          let fallbackTag = href.slice(matchedPrefix.length).replaceAll('_', ' ');
          try {
            fallbackTag = decodeURIComponent(href.slice(matchedPrefix.length)).replaceAll('_', ' ');
          } catch {
            // keep raw fallback
          }
          const tag = imgAttrs.alt?.trim() || aria || fallbackTag;
          const rawImg = safeAbsUrl(imgAttrs.src);
          const rawSrcset = safeAbsUrl(srcAttrs.srcset?.split(/\s|,/)[0]);
          const previewUrl = rawSrcset || rawImg;
          const displayUrl = rawImg || rawSrcset;
          items.push({
            source: 'tags-gallery',
            id: itemId,
            kind: 'work',
            title: tag,
            author: cat === 'artist' ? tag : `TAGs·${ver.toUpperCase()}`,
            previewUrl,
            displayUrl,
            downloadUrl: displayUrl,
            width: Number(imgAttrs.width) || 0,
            height: Number(imgAttrs.height) || 0,
            prompt: tag,
            sourceUrl: `https://tags.gallery${href}`,
          });
        }
        return { total: total || items.length, items };
      });
    };

    const firstPage = await fetchUpstreamPage(startUpstreamPage);
    let combined = [...firstPage.items];
    let total = firstPage.total;
    if (endUpstreamPage > startUpstreamPage && firstPage.items.length >= 100) {
      const nextPage = await fetchUpstreamPage(endUpstreamPage).catch(() => ({ total, items: [] as UnifiedGalleryItem[] }));
      combined = [...combined, ...nextPage.items];
      if (nextPage.total > total) total = nextPage.total;
    }

    const sliceStart = offset - (startUpstreamPage - 1) * 100;
    const pageItems = combined.slice(sliceStart, sliceStart + pageSize);
    return {
      source: 'tags-gallery',
      page,
      pageSize,
      total,
      hasMore: offset + pageItems.length < total,
      collections: TAGS_GALLERY_CATEGORIES.map((c) => ({ id: c.id, title: c.label })),
      items: pageItems,
    };
  }

  private async fetchArtistSamples(rawArtistTag: string): Promise<string[]> {
    return getCached(`artist-samples:${rawArtistTag}`, 30 * 60_000, async () => {
      const fetchForTags = async (tags: string) => {
        const u = new URL('https://danbooru.donmai.us/posts.json');
        u.searchParams.set('tags', tags);
        u.searchParams.set('limit', '3');
        const res = await nodeHttpGet(
          u.toString(),
          {
            Accept: 'application/json',
            Referer: 'https://danbooru.donmai.us/',
            'User-Agent': USER_AGENT,
          },
          8_000,
        );
        if (res.status < 200 || res.status >= 300) return [];
        const posts = JSON.parse(res.body.toString('utf-8')) as Array<Record<string, unknown>>;
        return posts
          .map((p) => String(p.preview_file_url || p.large_file_url || p.file_url || ''))
          .filter(Boolean)
          .slice(0, 3);
      };
      try {
        const safe = await fetchForTags(`${rawArtistTag} rating:g`);
        if (safe.length > 0) return safe;
        return await fetchForTags(rawArtistTag);
      } catch {
        return [];
      }
    });
  }

  private async searchArtistRanking(query: string, page: number, pageSize: number): Promise<UnifiedGalleryPage> {
    const effSize = Math.min(pageSize, 12);
    const key = `artists:v3:${query}:${page}:${effSize}`;
    return getCached(key, 10 * 60_000, async () => {
      // Danbooru tags.json with category=1 (Artist) returns real post_count sorted descending!
      const u = new URL('https://danbooru.donmai.us/tags.json');
      u.searchParams.set('page', String(page));
      u.searchParams.set('limit', String(effSize));
      u.searchParams.set('search[category]', '1');
      u.searchParams.set('search[order]', 'count');
      u.searchParams.set('search[hide_empty]', 'yes');
      if (query) u.searchParams.set('search[name_matches]', `*${query.replaceAll(' ', '_')}*`);

      const res = await nodeHttpGet(u.toString(), {
        Accept: 'application/json',
        Referer: 'https://danbooru.donmai.us/artists',
        'User-Agent': USER_AGENT,
      });
      if (res.status < 200 || res.status >= 300) {
        throw new Error(`画师排行榜请求失败 (HTTP ${res.status})`);
      }
      const rows = JSON.parse(res.body.toString('utf-8')) as Array<Record<string, unknown>>;

      // Enrich each artist card with 3 representative sample thumbnails (4-way bounded concurrency)
      const items: UnifiedGalleryItem[] = new Array(rows.length);
      let cursor = 0;
      await Promise.all(
        Array.from({ length: Math.min(4, rows.length) }, async () => {
          while (cursor < rows.length) {
            const idx = cursor++;
            const a = rows[idx];
            const rawName = String(a.name || '');
            const name = rawName.replaceAll('_', ' ');
            const sampleUrls = rawName ? await this.fetchArtistSamples(rawName) : [];
            items[idx] = {
              source: 'artist-ranking',
              id: String(a.id),
              kind: 'artist',
              title: name,
              author: `Danbooru 画师 · ${rawName}`,
              previewUrl: sampleUrls[0] || '',
              displayUrl: sampleUrls[0] || '',
              downloadUrl: sampleUrls[0] || '',
              sampleUrls,
              postCount: Number(a.post_count || 0),
              prompt: name,
              sourceUrl: `https://danbooru.donmai.us/posts?tags=${encodeURIComponent(rawName)}`,
            };
          }
        }),
      );

      return {
        source: 'artist-ranking',
        page,
        pageSize: effSize,
        total: items.length < effSize ? (page - 1) * effSize + items.length : page * effSize + effSize,
        hasMore: items.length >= effSize,
        items,
      };
    });
  }
}
