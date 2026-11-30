import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import https from 'node:https';
import http from 'node:http';
import tls from 'node:tls';
import net from 'node:net';
import zlib from 'node:zlib';
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';

let cachedFallbackProxy: { checkedAt: number; url: string } | null = null;

async function probeTcpPort(host: string, port: number, timeoutMs = 500): Promise<boolean> {
  return new Promise((resolve) => {
    const sock = net.connect({ host, port });
    const done = (ok: boolean) => {
      sock.removeAllListeners();
      sock.destroy();
      resolve(ok);
    };
    sock.setTimeout(timeoutMs, () => done(false));
    sock.once('connect', () => done(true));
    sock.once('error', () => done(false));
  });
}

async function detectReachableLocalProxy(): Promise<string> {
  if (cachedFallbackProxy && Date.now() - cachedFallbackProxy.checkedAt < 60_000) {
    return cachedFallbackProxy.url;
  }
  const candidates: string[] = [];
  if (process.env.LANGBAI_AUTO_PROXY) candidates.push(process.env.LANGBAI_AUTO_PROXY.trim());
  if (process.platform === 'win32') {
    try {
      const out = execSync(
        'reg query "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings" /v ProxyServer',
        { encoding: 'utf-8', timeout: 1500, stdio: ['ignore', 'pipe', 'ignore'] },
      );
      const m = out.match(/ProxyServer\s+REG_SZ\s+(.+)/i);
      const raw = m?.[1]?.trim() || '';
      if (raw) {
        const entry = raw.includes('=')
          ? (raw.split(';').find((s) => /^https?=/i.test(s))?.split('=')[1] ?? '')
          : raw;
        if (entry) candidates.push(entry.startsWith('http') ? entry : `http://${entry}`);
      }
    } catch {
      // ignore
    }
  }
  for (const cand of [...new Set(candidates)]) {
    try {
      const u = new URL(cand.startsWith('http') ? cand : `http://${cand}`);
      const port = Number(u.port) || 80;
      const isLoopback = u.hostname === '127.0.0.1' || u.hostname === 'localhost';
      if (!isLoopback || (await probeTcpPort(u.hostname, port))) {
        cachedFallbackProxy = { checkedAt: Date.now(), url: u.toString().replace(/\/$/, '') };
        return cachedFallbackProxy.url;
      }
    } catch {
      // skip invalid
    }
  }
  cachedFallbackProxy = { checkedAt: Date.now(), url: '' };
  return '';
}

function decompressBody(raw: Buffer, encoding?: string | string[]): Buffer {
  const enc = (Array.isArray(encoding) ? encoding[0] : encoding || '').toLowerCase().trim();
  try {
    if (enc === 'gzip') return zlib.gunzipSync(raw);
    if (enc === 'deflate') return zlib.inflateSync(raw);
    if (enc === 'br') return zlib.brotliDecompressSync(raw);
  } catch {
    // return raw if decompression fails
  }
  return raw;
}

function singleHttpGet(
  urlStr: string,
  headers: Record<string, string>,
  proxyEnv: string,
  timeoutMs: number,
  redirects: number,
): Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(urlStr);

    const handleResponse = (res: http.IncomingMessage) => {
      const status = res.statusCode ?? 0;
      const loc = res.headers.location;
      if ([301, 302, 303, 307, 308].includes(status) && loc && redirects > 0) {
        res.resume();
        const nextUrl = new URL(loc, parsed).toString();
        singleHttpGet(nextUrl, headers, proxyEnv, timeoutMs, redirects - 1).then(resolve, reject);
        return;
      }
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => {
        const body = decompressBody(Buffer.concat(chunks), res.headers['content-encoding']);
        resolve({ status, headers: res.headers, body });
      });
      res.on('error', reject);
    };

    if (proxyEnv && parsed.protocol === 'https:') {
      try {
        const proxyUrl = new URL(proxyEnv.startsWith('http') ? proxyEnv : `http://${proxyEnv}`);
        const targetPort = Number(parsed.port) || 443;
        const connectReq = http.request({
          host: proxyUrl.hostname,
          port: Number(proxyUrl.port) || 80,
          method: 'CONNECT',
          path: `${parsed.hostname}:${targetPort}`,
          timeout: timeoutMs,
        });
        connectReq.on('connect', (proxyRes, socket) => {
          if (proxyRes.statusCode !== 200) {
            socket.destroy();
            reject(new Error(`代理连接失败 HTTP ${proxyRes.statusCode}`));
            return;
          }
          const req = https.get(
            {
              host: parsed.hostname,
              port: targetPort,
              path: `${parsed.pathname}${parsed.search}`,
              headers,
              agent: false,
              createConnection: () => tls.connect({ socket, servername: parsed.hostname }),
              timeout: timeoutMs,
            },
            handleResponse,
          );
          req.on('timeout', () => req.destroy(new Error('请求超时')));
          req.on('error', reject);
        });
        connectReq.on('timeout', () => connectReq.destroy(new Error('代理连接超时')));
        connectReq.on('error', reject);
        connectReq.end();
        return;
      } catch {
        // fall through to direct request
      }
    }

    const mod = parsed.protocol === 'http:' ? http : https;
    const req = mod.get(parsed, { headers, timeout: timeoutMs }, handleResponse);
    req.on('timeout', () => {
      req.destroy(new Error('请求超时'));
    });
    req.on('error', reject);
  });
}

export async function nodeHttpGet(
  urlStr: string,
  headers: Record<string, string>,
  timeoutMs = 25_000,
  redirects = 4,
): Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: Buffer }> {
  const explicitProxy =
    process.env.HTTPS_PROXY ||
    process.env.https_proxy ||
    process.env.HTTP_PROXY ||
    process.env.http_proxy ||
    '';

  const autoProxy = explicitProxy || (await detectReachableLocalProxy());
  const reqHeaders = { Connection: 'close', ...headers };
  try {
    return await singleHttpGet(urlStr, reqHeaders, autoProxy, timeoutMs, redirects);
  } catch (err) {
    // If proxy failed (e.g. stale port), retry direct (allows TUN/VPN to route)
    if (autoProxy) {
      return singleHttpGet(urlStr, reqHeaders, '', timeoutMs, redirects);
    }
    // Retry once on transient TLS / socket reset
    await new Promise((r) => setTimeout(r, 250));
    return singleHttpGet(urlStr, reqHeaders, '', timeoutMs, redirects);
  }
}

const API_BASE = 'https://aitag.win';
const AITAG_API_PAGE_SIZE = 60;
const DATA_CACHE_TTL_MS = 10 * 60_000;

export interface AitagSearchRequest {
  page?: number;
  pageSize?: number;
  query?: string;
  prompt?: string;
  sort?: 'new' | 'monthly';
  timeRange?: string;
}

export interface AitagConfig {
  assetBaseUrl: string;
  availableYears: number[];
  availableMonths: string[];
}

export interface AitagWorkSummary {
  id: number;
  userId: string;
  title: string;
  caption: string;
  tags: string[];
  createDate: string;
  aiType: string;
  totalView: number;
  totalBookmarks: number;
  imageCount: number;
  thumbUrl?: string;
}

export function buildAitagImageUrl(assetBaseUrl: string, image: { authorId: string; imageType: string; fileName: string }): string {
  if (!image.authorId || !image.imageType || !image.fileName) return '';
  const base = assetBaseUrl.replace(/\/+$/, '');
  const segs = [image.imageType, image.authorId, `${image.fileName}.webp`].map((p) => encodeURIComponent(p)).join('/');
  return `${base}/${segs}`;
}

export interface AitagImage {
  id: number;
  workId: number;
  authorId: string;
  imageType: string;
  model: string;
  fileName: string;
  aiJson: unknown;
  promptText: string;
}

export interface AitagWorkDetail {
  work: AitagWorkSummary;
  images: AitagImage[];
}

type CacheEntry<T> = { expires: number; value: T };

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

function asString(v: unknown): string {
  return typeof v === 'string' ? v : v == null ? '' : String(v);
}

function asNum(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function parseJsonSafe(v: unknown): unknown {
  if (typeof v !== 'string') return v;
  const t = v.trim();
  if (!t) return '';
  try {
    return JSON.parse(t);
  } catch {
    return v;
  }
}

function normalizeWork(raw: unknown): AitagWorkSummary {
  const s = asRecord(raw);
  const parsedTags = parseJsonSafe(s.tags);
  const tags = Array.isArray(parsedTags)
    ? parsedTags.map(asString).filter(Boolean)
    : typeof parsedTags === 'string'
      ? parsedTags.split(',').map((x) => x.trim()).filter(Boolean)
      : [];
  return {
    id: asNum(s.id),
    userId: asString(s.userId ?? s.userid),
    title: asString(s.title),
    caption: asString(s.caption),
    tags,
    createDate: asString(s.create_date ?? s.createDate),
    aiType: asString(s.AI_type ?? s.ai_type ?? s.aiType),
    totalView: asNum(s.total_view ?? s.totalView),
    totalBookmarks: asNum(s.total_bookmarks ?? s.totalBookmarks),
    imageCount: asNum(s.image_count ?? s.imageCount),
  };
}

export class AitagClient {
  private readonly cacheDir: string;
  private configCache: CacheEntry<AitagConfig> | null = null;
  private searchCache = new Map<string, CacheEntry<{ page: number; pageSize: number; total: number; items: AitagWorkSummary[] }>>();
  private workCache = new Map<number, CacheEntry<AitagWorkDetail>>();

  constructor(dataDir: string) {
    this.cacheDir = path.join(dataDir, 'aitag-cache');
    fs.mkdirSync(this.cacheDir, { recursive: true });
  }

  private async fetchJson(endpoint: string, params?: Record<string, string | number>): Promise<unknown> {
    const url = new URL(`${API_BASE}${endpoint}`);
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        url.searchParams.set(k, String(v));
      }
    }
    const res = await nodeHttpGet(url.toString(), {
      Accept: 'application/json',
      Referer: `${API_BASE}/`,
      'User-Agent': 'Langbai-NovelAI-Studio/AITag-Data-Client',
    });
    const text = res.body.toString('utf-8');
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`AITag 请求失败 (HTTP ${res.status})`);
    }
    try {
      return JSON.parse(text);
    } catch {
      throw new Error('AITag 返回了非 JSON 响应（可能受网络或 Cloudflare 拦截）');
    }
  }

  async getConfig(): Promise<AitagConfig> {
    if (this.configCache && this.configCache.expires > Date.now()) {
      return this.configCache.value;
    }
    const raw = asRecord(await this.fetchJson('/api/config'));
    const years = Array.isArray(raw.available_years ?? raw.availableYears) ? (raw.available_years ?? raw.availableYears) as unknown[] : [];
    const months = Array.isArray(raw.available_months ?? raw.availableMonths) ? (raw.available_months ?? raw.availableMonths) as unknown[] : [];
    const cfg: AitagConfig = {
      assetBaseUrl: asString(raw.asset_base_url ?? raw.assetBaseUrl).trim() || 'https://ai-img.10118899.xyz/',
      availableYears: years.map(asNum).filter((y) => y >= 2000 && y <= 2200),
      availableMonths: months.map(asString).filter((m) => /^\d{4}-\d{2}$/.test(m)),
    };
    this.configCache = { expires: Date.now() + DATA_CACHE_TTL_MS, value: cfg };
    return cfg;
  }

  async search(req: AitagSearchRequest): Promise<{ page: number; pageSize: number; total: number; items: AitagWorkSummary[] }> {
    const page = Math.max(1, Math.min(1000, Math.floor(Number(req.page) || 1)));
    const pageSize = [12, 24, 48, 60].includes(Number(req.pageSize)) ? Number(req.pageSize) : 12;
    const query = (req.query ?? '').trim().slice(0, 500);
    const prompt = (req.prompt ?? '').trim().slice(0, 500);
    const sort = req.sort === 'monthly' ? 'monthly' : 'new';
    const timeRange = req.timeRange || (sort === 'monthly' ? 'current' : 'all');

    const key = JSON.stringify({ page, pageSize, query, prompt, sort, timeRange });
    const cached = this.searchCache.get(key);
    if (cached && cached.expires > Date.now()) return cached.value;

    const historicalRank = sort === 'monthly' && timeRange !== 'current';
    const endpoint = sort === 'monthly'
      ? historicalRank ? '/api/rank/monthly/fixed' : '/api/rank/monthly/real'
      : '/api/ai_works_search';

    const clientOffset = (page - 1) * pageSize;
    const apiPage = Math.floor(clientOffset / AITAG_API_PAGE_SIZE) + 1;
    const params: Record<string, string | number> = {
      page: apiPage,
      page_size: AITAG_API_PAGE_SIZE,
    };
    if (query) params.q = query;
    if (prompt) params.prompt = prompt;
    if (sort === 'new') {
      params.sort = 'new';
      params.time_range = timeRange;
    } else if (historicalRank) {
      params.month = timeRange === 'older' ? 'older' : timeRange.replace(/^m/, '');
    }

    const raw = asRecord(await this.fetchJson(endpoint, params));
    const rawItems = Array.isArray(raw.items) ? raw.items : [];
    const normalized = rawItems.map(normalizeWork).filter((w) => w.id > 0);
    const sliceStart = clientOffset - (apiPage - 1) * AITAG_API_PAGE_SIZE;
    const pageItems = normalized.slice(sliceStart, sliceStart + pageSize);

    // Enrich thumbnails using exact AITag CDN path: <assetBase>/<imageType>/<authorId>/<fileName>.webp
    const cfg = await this.getConfig().catch(() => ({ assetBaseUrl: 'https://ai-img.10118899.xyz/', availableYears: [], availableMonths: [] }));
    await Promise.all(
      pageItems.map(async (item) => {
        try {
          const detail = await this.getWork(item.id);
          const first = detail.images[0];
          if (first) {
            item.thumbUrl = buildAitagImageUrl(cfg.assetBaseUrl, first);
          }
        } catch {
          // ignore individual thumbnail fetch failure
        }
      }),
    );

    const result = {
      page,
      pageSize,
      total: Math.max(0, asNum(raw.total)),
      items: pageItems,
    };
    this.searchCache.set(key, { expires: Date.now() + DATA_CACHE_TTL_MS, value: result });
    return result;
  }

  async getWork(id: number): Promise<AitagWorkDetail> {
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error('无效的作品 ID');
    const cached = this.workCache.get(id);
    if (cached && cached.expires > Date.now()) return cached.value;

    const raw = asRecord(await this.fetchJson(`/api/work/${id}`));
    const rawImages = Array.isArray(raw.images) ? raw.images : [];
    const detail: AitagWorkDetail = {
      work: normalizeWork(raw.work),
      images: rawImages.map((img) => {
        const r = asRecord(img);
        return {
          id: asNum(r.id),
          workId: asNum(r.work_id ?? r.workId),
          authorId: asString(r.author_id ?? r.authorId),
          imageType: asString(r.image_type ?? r.imageType),
          model: asString(r.model),
          fileName: asString(r.file_name ?? r.fileName),
          aiJson: parseJsonSafe(r.ai_json ?? r.aiJson),
          promptText: asString(r.prompt_text ?? r.promptText),
        };
      }),
    };
    this.workCache.set(id, { expires: Date.now() + DATA_CACHE_TTL_MS, value: detail });
    return detail;
  }

  async fetchCachedImage(imageUrl: string): Promise<{ buffer: Buffer; contentType: string }> {
    const parsed = new URL(imageUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error('无效图片 URL');
    }
    const host = parsed.hostname.toLowerCase();
    // Reject loopback / private network hosts (SSRF guard)
    if (
      host === 'localhost' ||
      host === '::1' ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host.startsWith('169.254.')
    ) {
      throw new Error('禁止代理内网或回环地址');
    }
    const hash = createHash('sha1').update(imageUrl).digest('hex');
    const rawExt = path.extname(parsed.pathname).toLowerCase();
    const ext = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif'].includes(rawExt) ? rawExt : '.jpg';
    const filePath = path.join(this.cacheDir, `${hash}${ext}`);
    const contentType =
      ext === '.png'
        ? 'image/png'
        : ext === '.webp'
          ? 'image/webp'
          : ext === '.gif'
            ? 'image/gif'
            : ext === '.avif'
              ? 'image/avif'
              : 'image/jpeg';

    if (fs.existsSync(filePath)) {
      return { buffer: await fsp.readFile(filePath), contentType };
    }

    const referer =
      host.includes('donmai.us')
        ? 'https://danbooru.donmai.us/'
        : host.includes('gelbooru.com')
          ? 'https://gelbooru.com/'
          : host.includes('zele.st')
            ? 'https://nax.moe/'
            : host.includes('tags.gallery')
              ? 'https://tags.gallery/'
              : host.includes('quicktagcloud.com')
                ? 'https://novelai.quicktagcloud.com/'
                : `${API_BASE}/`;
    const res = await nodeHttpGet(imageUrl, {
      Referer: referer,
      'User-Agent': 'Langbai-NovelAI-Studio/Online-Gallery-Client',
    });
    if (res.status < 200 || res.status >= 300) throw new Error(`图片加载失败 HTTP ${res.status}`);
    const buf = res.body;
    if (buf.length > 25 * 1024 * 1024) {
      throw new Error('图片体积超过 25MB 上限');
    }
    const headerCt = typeof res.headers['content-type'] === 'string' ? res.headers['content-type'].split(';')[0].trim().toLowerCase() : '';
    if (headerCt && !headerCt.startsWith('image/') && headerCt !== 'application/octet-stream') {
      throw new Error(`上游返回非图片响应 (${headerCt})`);
    }
    const safeCt = headerCt.startsWith('image/') ? headerCt : contentType;
    const tmpPath = `${filePath}.${process.pid}.${Math.random().toString(36).slice(2, 7)}.tmp`;
    await fsp.writeFile(tmpPath, buf).then(() => fsp.rename(tmpPath, filePath)).catch(() => {
      void fsp.unlink(tmpPath).catch(() => {});
    });
    return { buffer: buf, contentType: safeCt };
  }

  getCacheStats(): { fileCount: number; totalBytes: number } {
    try {
      const files = fs.readdirSync(this.cacheDir);
      let totalBytes = 0;
      for (const f of files) {
        try {
          totalBytes += fs.statSync(path.join(this.cacheDir, f)).size;
        } catch {
          // ignore
        }
      }
      return { fileCount: files.length, totalBytes };
    } catch {
      return { fileCount: 0, totalBytes: 0 };
    }
  }

  clearCache(): { removedFiles: number } {
    this.configCache = null;
    this.searchCache.clear();
    this.workCache.clear();
    let removedFiles = 0;
    try {
      const files = fs.readdirSync(this.cacheDir);
      for (const f of files) {
        try {
          fs.unlinkSync(path.join(this.cacheDir, f));
          removedFiles += 1;
        } catch {
          // ignore
        }
      }
    } catch {
      // ignore
    }
    return { removedFiles };
  }
}
