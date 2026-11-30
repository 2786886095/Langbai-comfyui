import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Search,
  RefreshCw,
  Eye,
  Bookmark,
  Images,
  Download,
  X,
  Check,
  Sparkles,
  Loader2,
  AlertCircle,
  Copy,
  ExternalLink,
  Trophy,
  Shield,
} from 'lucide-react';
import { api } from '../lib/api';

type GallerySourceId =
  | 'aitag'
  | 'danbooru'
  | 'safebooru'
  | 'gelbooru'
  | 'quicktag'
  | 'nax'
  | 'tags-gallery'
  | 'artist-ranking';

const GALLERY_SOURCES: Array<{ id: GallerySourceId; label: string; desc: string }> = [
  { id: 'aitag', label: 'AI TAG', desc: 'AI 作品与月榜 · 支持完整提示词参数复用' },
  { id: 'danbooru', label: 'Danbooru', desc: '全球最大二次元标签图库 · 完整分类 Tag' },
  { id: 'safebooru', label: 'Safebooru', desc: '全年龄安全图库 · 精选高清插画与 Tag' },
  { id: 'gelbooru', label: 'Gelbooru', desc: '海量标签图库 · 已内置公共访问凭据' },
  { id: 'quicktag', label: 'QuickTagCloud', desc: '多套提示词法典合集与实拍样例图' },
  { id: 'nax', label: 'NAX 标签实验', desc: 'V5 / V4.5 / V4 画师、角色、发型对照实验' },
  { id: 'tags-gallery', label: 'TAGs · V5 / V4.5', desc: 'NovelAI V5 (4,100+ 画师) 与 V4.5 9 大维度标签样例对照库' },
  { id: 'artist-ranking', label: '画师排行榜', desc: 'Danbooru 画师热度榜 · 一键查作品/复制 Tag' },
];

const TAGS_GALLERY_CATS = [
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

interface ExtractedParams {
  positive?: string;
  negative?: string;
  steps?: number;
  cfg?: number;
  seed?: number;
  width?: number;
  height?: number;
}

function extractParamsFromAitagImage(img: { promptText: string; aiJson: unknown }): ExtractedParams {
  const out: ExtractedParams = {};
  if (img.promptText) out.positive = img.promptText;
  const json = img.aiJson && typeof img.aiJson === 'object' ? (img.aiJson as Record<string, unknown>) : null;
  if (json) {
    const pos = json.prompt ?? json.Prompt ?? json.positive;
    const neg = json.uc ?? json.negative_prompt ?? json.negative ?? json.Negative;
    if (typeof pos === 'string' && pos.trim()) out.positive = pos.trim();
    if (typeof neg === 'string' && neg.trim()) out.negative = neg.trim();
    if (Number.isFinite(Number(json.steps))) out.steps = Number(json.steps);
    if (Number.isFinite(Number(json.scale ?? json.cfg))) out.cfg = Number(json.scale ?? json.cfg);
    if (Number.isFinite(Number(json.seed))) out.seed = Number(json.seed);
    if (Number.isFinite(Number(json.width))) out.width = Number(json.width);
    if (Number.isFinite(Number(json.height))) out.height = Number(json.height);
  }
  return out;
}

function proxyImg(rawUrl: string): string {
  if (!rawUrl) return '';
  return `/api/gallery/image?url=${encodeURIComponent(rawUrl)}`;
}

function buildAitagImg(assetBase: string, imageType: string, authorId: string, fileName: string): string {
  if (!authorId || !imageType || !fileName) return '';
  const base = assetBase.replace(/\/+$/, '');
  const segs = [imageType, authorId, `${fileName}.webp`].map((p) => encodeURIComponent(p)).join('/');
  return proxyImg(`${base}/${segs}`);
}

function sanitizeGalleryPrompt(raw: string): string {
  const DROP_EXACT = new Set([
    'highres',
    'absurdres',
    'incredibly absurdres',
    'commentary',
    'commentary request',
    'translated',
    'partially translated',
    'translation request',
    'check translation',
    'tagme',
    'bad id',
    'bad pixiv id',
  ]);
  const seen = new Set<string>();
  return raw
    .split(/[,，\n]+/)
    .map((t) => t.trim().replaceAll('_', ' ').replace(/\s+/g, ' '))
    .filter((t) => {
      if (!t) return false;
      const lower = t.toLowerCase();
      if (DROP_EXACT.has(lower) || lower.startsWith('rating:')) return false;
      if (seen.has(lower)) return false;
      seen.add(lower);
      return true;
    })
    .join(', ');
}

interface Props {
  onApplyParams: (overrides: Record<string, unknown>, mode?: 'replace' | 'append') => Promise<void>;
  onNotify: (msg: string) => void;
}

type UnifiedItem = Awaited<ReturnType<typeof api.searchUnifiedGallery>>['items'][number];

export const OnlineGalleryView: React.FC<Props> = ({ onApplyParams, onNotify }) => {
  const [source, setSource] = useState<GallerySourceId>('aitag');
  const [assetBase, setAssetBase] = useState('https://ai-img.10118899.xyz/');
  const [availableMonths, setAvailableMonths] = useState<string[]>([]);

  const [query, setQuery] = useState('');
  const [promptQuery, setPromptQuery] = useState('');
  const [aitagSort, setAitagSort] = useState<'new' | 'monthly'>('new');
  const [booruSort, setBooruSort] = useState<'popular' | 'latest'>('popular');
  const [timeRange, setTimeRange] = useState('all');
  const [safeOnly, setSafeOnly] = useState(true);
  const [collectionId, setCollectionId] = useState('');
  const [tagsCategory, setTagsCategory] = useState('artist');
  const [tagsVersion, setTagsVersion] = useState<'v5' | 'v4-5'>('v5');
  const [page, setPage] = useState(1);
  const [pageInput, setPageInput] = useState('1');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const fetchSeqRef = useRef(0);

  // AITag data
  const [aitagItems, setAitagItems] = useState<Awaited<ReturnType<typeof api.searchGallery>>['items']>([]);
  const [activeAitagWork, setActiveAitagWork] = useState<Awaited<ReturnType<typeof api.getGalleryWork>> | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [activeImageIdx, setActiveImageIdx] = useState(0);

  // Unified data (other 7 sources)
  const [unifiedItems, setUnifiedItems] = useState<UnifiedItem[]>([]);
  const [collections, setCollections] = useState<Array<{ id: string; title: string; subtitle?: string; count?: number; model?: string }>>([]);
  const [activeUnifiedItem, setActiveUnifiedItem] = useState<UnifiedItem | null>(null);

  const [selectedFields, setSelectedFields] = useState<Record<string, boolean>>({
    positive: true,
    negative: true,
    steps: true,
    cfg: true,
    seed: false,
    width: true,
    height: true,
  });
  const [cleanTags, setCleanTags] = useState(true);
  const [applyMode, setApplyMode] = useState<'replace' | 'append'>('replace');

  useEffect(() => {
    void api.getGalleryConfig().then((cfg) => {
      setAssetBase(cfg.assetBaseUrl);
      setAvailableMonths(cfg.availableMonths.slice(0, 12));
    }).catch(() => {});
  }, []);

  const fetchCurrent = async (
    targetSource = source,
    targetPage = page,
    overrideQuery = query,
    overrideCollection = collectionId,
  ) => {
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    setError(null);
    setUnifiedItems([]);
    setAitagItems([]);
    try {
      if (targetSource === 'aitag') {
        const res = await api.searchGallery({
          page: targetPage,
          pageSize: 12,
          q: overrideQuery.trim(),
          prompt: promptQuery.trim(),
          sort: aitagSort,
          timeRange: aitagSort === 'monthly' && timeRange === 'all' ? 'current' : timeRange,
        });
        if (seq !== fetchSeqRef.current) return;
        setAitagItems(res.items);
        setTotal(res.total);
        setHasMore(targetPage * 12 < res.total);
      } else {
        const res = await api.searchUnifiedGallery({
          source: targetSource,
          q: overrideQuery.trim(),
          page: targetPage,
          pageSize: targetSource === 'artist-ranking' ? 12 : 24,
          collectionId: overrideCollection,
          category: targetSource === 'tags-gallery' ? tagsCategory : undefined,
          modelVersion: targetSource === 'tags-gallery' ? tagsVersion : undefined,
          sort: targetSource === 'danbooru' || targetSource === 'safebooru' || targetSource === 'gelbooru' ? booruSort : undefined,
          safeOnly: targetSource === 'safebooru' ? true : safeOnly,
        });
        if (seq !== fetchSeqRef.current) return;
        setUnifiedItems(res.items);
        setTotal(res.total);
        setHasMore(res.hasMore);
        if (res.collections) {
          setCollections(res.collections);
          if (!overrideCollection && res.collections.length > 0 && (targetSource === 'quicktag' || targetSource === 'nax')) {
            setCollectionId(res.collections[0].id);
          }
        }
      }
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;
      setError(err instanceof Error ? err.message : '在线画廊加载失败');
    } finally {
      if (seq === fetchSeqRef.current) setLoading(false);
    }
  };

  useEffect(() => {
    setPageInput(String(page));
    void fetchCurrent(source, page, query, collectionId);
  }, [source, page, aitagSort, booruSort, timeRange, safeOnly, collectionId, tagsCategory, tagsVersion]);

  const perPage = source === 'aitag' || source === 'artist-ranking' ? 12 : 24;
  const totalPages = total > 0 ? Math.max(1, Math.ceil(total / perPage)) : 0;

  const jumpToPage = () => {
    const parsed = Math.floor(Number(pageInput));
    if (!Number.isFinite(parsed) || parsed < 1) {
      setPageInput(String(page));
      return;
    }
    const maxAllowed = totalPages > 0 ? Math.min(500, totalPages) : 500;
    const capped = Math.min(Math.max(1, parsed), maxAllowed);
    setPageInput(String(capped));
    if (capped !== page) setPage(capped);
  };

  const switchSource = (next: GallerySourceId) => {
    if (next === source) return;
    fetchSeqRef.current += 1;
    setSource(next);
    setPage(1);
    setPageInput('1');
    setTotal(0);
    setHasMore(false);
    setUnifiedItems([]);
    setAitagItems([]);
    setCollectionId('');
    setCollections([]);
    setError(null);
    setLoading(true);
  };

  const openAitagDetail = async (id: number) => {
    setLoadingDetail(true);
    setActiveImageIdx(0);
    try {
      const detail = await api.getGalleryWork(id);
      setActiveAitagWork(detail);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '获取作品详情失败');
    } finally {
      setLoadingDetail(false);
    }
  };

  const activeAitagImg = activeAitagWork?.images[activeImageIdx];
  const aitagExtracted = activeAitagImg ? extractParamsFromAitagImage(activeAitagImg) : {};

  const handleApplyAitagSelected = async () => {
    const overrides: Record<string, unknown> = {};
    if (selectedFields.positive && aitagExtracted.positive) {
      overrides.prompt = cleanTags ? sanitizeGalleryPrompt(aitagExtracted.positive) : aitagExtracted.positive;
    }
    if (selectedFields.negative && aitagExtracted.negative) {
      overrides.negative_prompt = cleanTags ? sanitizeGalleryPrompt(aitagExtracted.negative) : aitagExtracted.negative;
    }
    if (selectedFields.steps && aitagExtracted.steps) overrides.steps = aitagExtracted.steps;
    if (selectedFields.cfg && aitagExtracted.cfg) overrides.cfg = aitagExtracted.cfg;
    if (selectedFields.seed && aitagExtracted.seed) overrides.seed = aitagExtracted.seed;
    if (selectedFields.width && aitagExtracted.width) overrides.width = aitagExtracted.width;
    if (selectedFields.height && aitagExtracted.height) overrides.height = aitagExtracted.height;
    if (Object.keys(overrides).length === 0) {
      onNotify('请至少勾选一项有效参数');
      return;
    }
    await onApplyParams(overrides, applyMode);
    onNotify(`已${applyMode === 'append' ? '追加' : '应用'}选中的 ${Object.keys(overrides).length} 项参数到创作台`);
    setActiveAitagWork(null);
  };

  const activeSourceMeta = GALLERY_SOURCES.find((s) => s.id === source)!;

  return (
    <div className="h-full flex flex-col bg-canvas overflow-hidden">
      {/* Top Header & 8-Source Switcher */}
      <div className="px-6 py-3.5 border-b border-border-subtle bg-panel space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-base font-bold text-ink-primary">
              在线画廊 · {activeSourceMeta.label}
            </h1>
            <p className="text-xs text-ink-muted mt-0.5">{activeSourceMeta.desc}</p>
          </div>
          <div className="flex items-center gap-2">
            {source === 'tags-gallery' && (
              <div className="inline-flex rounded-lg bg-surface-subtle border border-border-subtle p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => { setTagsVersion('v5'); setTagsCategory('artist'); setPage(1); }}
                  className={`px-2.5 py-1 rounded-md font-medium transition-colors ${tagsVersion === 'v5' ? 'bg-panel text-accent shadow-xs' : 'text-ink-secondary'}`}
                >
                  V5 (最新)
                </button>
                <button
                  type="button"
                  onClick={() => { setTagsVersion('v4-5'); setPage(1); }}
                  className={`px-2.5 py-1 rounded-md font-medium transition-colors ${tagsVersion === 'v4-5' ? 'bg-panel text-accent shadow-xs' : 'text-ink-secondary'}`}
                >
                  V4.5
                </button>
              </div>
            )}
            {(source === 'danbooru' || source === 'safebooru' || source === 'gelbooru') && (
              <div className="inline-flex rounded-lg bg-surface-subtle border border-border-subtle p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => { setBooruSort('popular'); setPage(1); }}
                  className={`px-2.5 py-1 rounded-md font-medium transition-colors ${booruSort === 'popular' ? 'bg-panel text-accent shadow-xs' : 'text-ink-secondary'}`}
                >
                  热门高分
                </button>
                <button
                  type="button"
                  onClick={() => { setBooruSort('latest'); setPage(1); }}
                  className={`px-2.5 py-1 rounded-md font-medium transition-colors ${booruSort === 'latest' ? 'bg-panel text-accent shadow-xs' : 'text-ink-secondary'}`}
                >
                  最新上传
                </button>
              </div>
            )}
            {(source === 'danbooru' || source === 'gelbooru') && (
              <button
                type="button"
                onClick={() => { setSafeOnly((v) => !v); setPage(1); }}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-medium ${
                  safeOnly ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-500' : 'bg-surface-subtle border-border-subtle text-ink-secondary'
                }`}
              >
                <Shield className="w-3.5 h-3.5" />
                {safeOnly ? '安全模式' : '全部评级'}
              </button>
            )}
            {source === 'aitag' && (
              <div className="inline-flex rounded-lg bg-surface-subtle border border-border-subtle p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => { setAitagSort('new'); setTimeRange('all'); setPage(1); }}
                  className={`px-3 py-1 rounded-md font-medium ${aitagSort === 'new' ? 'bg-panel text-accent shadow-xs' : 'text-ink-secondary'}`}
                >
                  最新作品
                </button>
                <button
                  type="button"
                  onClick={() => { setAitagSort('monthly'); setTimeRange('current'); setPage(1); }}
                  className={`px-3 py-1 rounded-md font-medium ${aitagSort === 'monthly' ? 'bg-panel text-accent shadow-xs' : 'text-ink-secondary'}`}
                >
                  月榜排行
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={() => void fetchCurrent()}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-surface-subtle hover:bg-surface-hover border border-border-subtle text-xs text-ink-secondary"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              刷新
            </button>
          </div>
        </div>

        {/* All 8 Online Gallery Source Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {GALLERY_SOURCES.map((s) => (
            <motion.button
              key={s.id}
              whileTap={{ scale: 0.96 }}
              type="button"
              onClick={() => switchSource(s.id)}
              className={`relative px-3 py-1.5 rounded-lg text-xs font-medium shrink-0 border transition-colors ${
                source === s.id
                  ? 'bg-accent/15 border-accent text-accent'
                  : 'bg-surface-subtle border-border-subtle text-ink-secondary hover:text-ink-primary hover:bg-surface-hover'
              }`}
            >
              {s.label}
            </motion.button>
          ))}
        </div>

        {/* Search & Source-specific Sub-filters */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            void fetchCurrent(source, 1, query, collectionId);
          }}
          className="flex flex-wrap items-center gap-2"
        >
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                source === 'artist-ranking'
                  ? '搜索画师名（支持英文/模糊匹配）...'
                  : source === 'aitag'
                    ? '搜索作品标题、标签、作者 ID 或作品 ID...'
                    : '输入英文标签（如 1girl, solo, blue_hair）...'
              }
              className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-surface-subtle border border-border-subtle text-xs text-ink-primary focus:outline-none focus:border-accent"
            />
          </div>

          {source === 'aitag' && (
            <>
              <input
                value={promptQuery}
                onChange={(e) => setPromptQuery(e.target.value)}
                placeholder="按提示词内容搜索..."
                className="w-52 px-3 py-1.5 rounded-lg bg-surface-subtle border border-border-subtle text-xs text-ink-primary focus:outline-none focus:border-accent"
              />
              {aitagSort === 'monthly' && (
                <select
                  value={timeRange}
                  onChange={(e) => { setTimeRange(e.target.value); setPage(1); }}
                  className="px-3 py-1.5 rounded-lg bg-surface-subtle border border-border-subtle text-xs text-ink-primary"
                >
                  <option value="current">本月实时榜</option>
                  {availableMonths.map((m) => (
                    <option key={m} value={`m${m}`}>{m} 榜单</option>
                  ))}
                </select>
              )}
            </>
          )}

          {(source === 'quicktag' || source === 'nax') && collections.length > 0 && (
            <select
              value={collectionId}
              onChange={(e) => { setCollectionId(e.target.value); setPage(1); }}
              className="max-w-xs px-3 py-1.5 rounded-lg bg-surface-subtle border border-border-subtle text-xs text-ink-primary"
            >
              {collections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}{c.count ? ` (${c.count})` : ''}
                </option>
              ))}
            </select>
          )}

          {source === 'tags-gallery' && (
            <select
              value={tagsCategory}
              onChange={(e) => { setTagsCategory(e.target.value); setPage(1); }}
              className="px-3 py-1.5 rounded-lg bg-surface-subtle border border-border-subtle text-xs text-ink-primary"
            >
              {TAGS_GALLERY_CATS.map((c) => (
                <option key={c.id} value={c.id}>{c.label}</option>
              ))}
            </select>
          )}

          <button
            type="submit"
            className="px-4 py-1.5 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-medium"
          >
            搜索
          </button>
        </form>
      </div>

      {/* Content Area */}
      <div className="flex-1 overflow-y-auto p-6">
        {error ? (
          <div className="max-w-lg mx-auto mt-12 p-5 rounded-xl bg-panel border border-rose-500/30 text-center space-y-2">
            <AlertCircle className="w-8 h-8 text-rose-500 mx-auto" />
            <div className="text-sm font-semibold text-ink-primary">无法连接 {activeSourceMeta.label}</div>
            <div className="text-xs text-ink-muted">{error}</div>
            <div className="flex items-center justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => void fetchCurrent()}
                className="px-4 py-1.5 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-medium"
              >
                重新加载
              </button>
              <a
                href={
                  source === 'gelbooru'
                    ? 'https://gelbooru.com/'
                    : source === 'tags-gallery'
                      ? `https://tags.gallery/${tagsVersion}`
                      : source === 'nax'
                        ? 'https://nax.moe/'
                        : source === 'quicktag'
                          ? 'https://novelai.quicktagcloud.com/'
                          : source === 'safebooru'
                            ? 'https://safebooru.donmai.us/'
                            : source === 'danbooru' || source === 'artist-ranking'
                              ? 'https://danbooru.donmai.us/'
                              : 'https://aitag.win/'
                }
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-surface-subtle hover:bg-surface-hover border border-border-subtle text-xs text-ink-secondary"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                浏览器打开原站
              </a>
            </div>
          </div>
        ) : loading && (source === 'aitag' ? aitagItems.length === 0 : unifiedItems.length === 0) ? (
          <div className="h-full flex items-center justify-center gap-2 text-xs text-ink-muted">
            <Loader2 className="w-4 h-4 animate-spin text-accent" />
            正在从 {activeSourceMeta.label} 拉取数据...
          </div>
        ) : source === 'aitag' ? (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
            {aitagItems.map((work) => (
              <button
                key={work.id}
                type="button"
                onClick={() => void openAitagDetail(work.id)}
                className="group text-left rounded-xl bg-panel border border-border-subtle hover:border-accent overflow-hidden flex flex-col transition-all"
              >
                <div className="relative aspect-[4/5] bg-surface-subtle overflow-hidden flex items-center justify-center">
                  {work.thumbUrl ? (
                    <img
                      src={proxyImg(work.thumbUrl)}
                      alt={work.title}
                      loading="lazy"
                      className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                    />
                  ) : (
                    <span className="text-xs text-ink-muted px-3 text-center">无缩略图</span>
                  )}
                  {work.imageCount > 1 && (
                    <span className="absolute top-2 right-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/65 text-white text-[10px] font-mono">
                      <Images className="w-3 h-3" /> {work.imageCount}
                    </span>
                  )}
                  {work.aiType && (
                    <span className="absolute bottom-2 left-2 px-2 py-0.5 rounded bg-black/65 text-white text-[10px]">
                      {work.aiType}
                    </span>
                  )}
                </div>
                <div className="p-3 space-y-1.5">
                  <div className="text-xs font-semibold text-ink-primary truncate">{work.title || `作品 #${work.id}`}</div>
                  <div className="flex items-center justify-between text-[11px] text-ink-muted">
                    <span className="inline-flex items-center gap-1"><Eye className="w-3 h-3" />{work.totalView}</span>
                    <span className="inline-flex items-center gap-1"><Bookmark className="w-3 h-3" />{work.totalBookmarks}</span>
                  </div>
                </div>
              </button>
            ))}
          </div>
        ) : source === 'artist-ranking' ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {unifiedItems.map((artist, idx) => {
              const samples = artist.sampleUrls?.length
                ? artist.sampleUrls
                : artist.previewUrl
                  ? [artist.previewUrl]
                  : [];
              return (
                <div
                  key={artist.id}
                  className="rounded-xl bg-panel border border-border-subtle p-3.5 flex flex-col gap-3 hover:border-accent/50 transition-colors"
                >
                  <div className="flex items-center justify-between gap-2.5">
                    <div className="min-w-0 flex items-center gap-2.5">
                      <div className="w-7 h-7 rounded-lg bg-accent/15 text-accent font-mono text-xs font-bold flex items-center justify-center shrink-0">
                        {(page - 1) * 12 + idx + 1}
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-ink-primary font-mono truncate" title={artist.title}>
                          {artist.title}
                        </div>
                        <div className="text-[11px] text-amber-500 inline-flex items-center gap-1 font-mono">
                          <Trophy className="w-3 h-3" /> {(artist.postCount ?? 0).toLocaleString()} 作品
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(artist.title);
                          onNotify(`已复制画师标签：${artist.title}`);
                        }}
                        className="inline-flex items-center justify-center gap-1 px-2 py-1 rounded-md bg-surface-subtle hover:bg-surface-hover border border-border-subtle text-[11px] text-ink-primary transition-colors"
                        title="复制画师 Tag"
                      >
                        <Copy className="w-3 h-3" /> 复制
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setQuery(artist.title.replaceAll(' ', '_'));
                          setSource('danbooru');
                          setPage(1);
                        }}
                        className="px-2 py-1 rounded-md bg-accent/15 hover:bg-accent/25 text-[11px] text-accent font-medium transition-colors"
                      >
                        看全部
                      </button>
                    </div>
                  </div>

                  {/* 3 Representative Sample Thumbnails */}
                  <div className="grid grid-cols-3 gap-1.5">
                    {[0, 1, 2].map((slot) => {
                      const imgUrl = samples[slot];
                      return imgUrl ? (
                        <button
                          key={slot}
                          type="button"
                          onClick={() => {
                            setQuery(artist.title.replaceAll(' ', '_'));
                            setSource('danbooru');
                            setPage(1);
                          }}
                          className="group relative aspect-square rounded-lg overflow-hidden bg-surface-subtle border border-border-subtle/70"
                          title={`查看 ${artist.title} 代表作`}
                        >
                          <img
                            src={proxyImg(imgUrl)}
                            alt={`${artist.title} sample ${slot + 1}`}
                            loading="lazy"
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                          />
                        </button>
                      ) : (
                        <div
                          key={slot}
                          className="aspect-square rounded-lg bg-surface-subtle/60 border border-border-subtle/40 flex items-center justify-center text-[10px] text-ink-muted"
                        >
                          {slot === 0 ? '暂无样例' : ''}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
            {unifiedItems.map((item) => (
              <button
                key={`${item.source}-${item.id}`}
                type="button"
                onClick={() => setActiveUnifiedItem(item)}
                className="group text-left rounded-xl bg-panel border border-border-subtle hover:border-accent overflow-hidden flex flex-col transition-all"
              >
                <div className="relative aspect-[4/5] bg-surface-subtle overflow-hidden flex items-center justify-center">
                  {item.previewUrl ? (
                    <img
                      src={proxyImg(item.previewUrl)}
                      alt={item.title}
                      loading="lazy"
                      className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                    />
                  ) : (
                    <span className="text-xs text-ink-muted px-3 text-center">无预览图</span>
                  )}
                  {item.score !== undefined && item.score > 0 && (
                    <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/65 text-white text-[10px] font-mono">
                      ★ {item.score}
                    </span>
                  )}
                </div>
                <div className="p-2.5 space-y-1">
                  <div className="text-xs font-semibold text-ink-primary truncate">{item.title}</div>
                  <div className="text-[11px] text-ink-muted truncate">{item.author}</div>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Pagination */}
      <div className="px-6 py-2.5 border-t border-border-subtle bg-panel flex items-center justify-between text-xs text-ink-secondary">
        <span>{total > 0 ? `约 ${total.toLocaleString()} 条结果` : activeSourceMeta.label}</span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={page <= 1 || loading}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="px-3 py-1 rounded-lg bg-surface-subtle hover:bg-surface-hover border border-border-subtle disabled:opacity-40 transition-colors"
          >
            上一页
          </button>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              jumpToPage();
            }}
            className="inline-flex items-center gap-1.5"
          >
            <span>第</span>
            <input
              type="number"
              min={1}
              max={totalPages > 0 ? Math.min(500, totalPages) : 500}
              value={pageInput}
              onChange={(e) => setPageInput(e.target.value)}
              onBlur={jumpToPage}
              aria-label="输入页码"
              className="w-16 px-2 py-1 rounded-lg bg-surface-subtle border border-border-subtle text-center font-mono text-xs text-ink-primary focus:outline-none focus:border-accent"
            />
            <span className="font-mono text-ink-muted">
              {totalPages > 0 ? `/ ${totalPages.toLocaleString()} 页` : '页'}
            </span>
            <button
              type="submit"
              disabled={loading}
              className="px-2.5 py-1 rounded-lg bg-accent/15 hover:bg-accent/25 text-accent font-medium disabled:opacity-40 transition-colors"
            >
              跳转
            </button>
          </form>
          <button
            type="button"
            disabled={!hasMore || loading}
            onClick={() => setPage((p) => p + 1)}
            className="px-3 py-1 rounded-lg bg-surface-subtle hover:bg-surface-hover border border-border-subtle disabled:opacity-40 transition-colors"
          >
            下一页
          </button>
        </div>
      </div>

      {/* AITag Detail Modal */}
      <AnimatePresence>
      {(activeAitagWork || loadingDetail) && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setActiveAitagWork(null)}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ type: 'spring', stiffness: 380, damping: 30 }}
            className="w-full max-w-5xl h-[86vh] rounded-2xl bg-panel border border-border-subtle shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {loadingDetail || !activeAitagWork ? (
              <div className="flex-1 flex items-center justify-center gap-2 text-xs text-ink-muted">
                <Loader2 className="w-4 h-4 animate-spin text-accent" />
                正在加载作品详情...
              </div>
            ) : (
              <>
                <div className="px-5 py-3 border-b border-border-subtle flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-ink-primary truncate">{activeAitagWork.work.title || `作品 #${activeAitagWork.work.id}`}</div>
                    <div className="text-[11px] text-ink-muted">ID: {activeAitagWork.work.id} · {activeAitagWork.images.length} 张图</div>
                  </div>
                  <div className="flex items-center gap-2">
                    {activeAitagImg && (
                      <a
                        href={buildAitagImg(assetBase, activeAitagImg.imageType, activeAitagImg.authorId, activeAitagImg.fileName)}
                        download={`${activeAitagImg.fileName}.webp`}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-surface-subtle border border-border-subtle text-xs text-ink-primary"
                      >
                        <Download className="w-3.5 h-3.5" /> 下载
                      </a>
                    )}
                    <button type="button" onClick={() => setActiveAitagWork(null)} className="p-1.5 rounded-lg hover:bg-surface-hover text-ink-muted">
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                <div className="flex-1 flex min-h-0 flex-col md:flex-row">
                  <div className="flex-1 bg-canvas p-4 flex flex-col items-center justify-center overflow-hidden gap-3">
                    {activeAitagImg && (
                      <img
                        src={buildAitagImg(assetBase, activeAitagImg.imageType, activeAitagImg.authorId, activeAitagImg.fileName)}
                        alt={activeAitagImg.fileName}
                        className="max-h-full max-w-full object-contain rounded-lg shadow-lg"
                      />
                    )}
                    {activeAitagWork.images.length > 1 && (
                      <div className="flex items-center gap-1.5 overflow-x-auto max-w-full py-1">
                        {activeAitagWork.images.map((im, idx) => (
                          <button
                            key={im.id}
                            type="button"
                            onClick={() => setActiveImageIdx(idx)}
                            className={`px-2.5 py-1 rounded-md text-xs font-mono border ${
                              idx === activeImageIdx ? 'bg-accent text-white border-accent' : 'bg-panel border-border-subtle text-ink-secondary'
                            }`}
                          >
                            P{idx + 1}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="w-full md:w-88 border-t md:border-t-0 md:border-l border-border-subtle p-4 flex flex-col gap-3 overflow-y-auto bg-panel">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-ink-primary flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-accent" /> 逐项勾选复用参数
                      </span>
                    </div>
                    <div className="space-y-2 text-xs flex-1 overflow-y-auto">
                      {[
                        { key: 'positive', label: '正向提示词', val: aitagExtracted.positive },
                        { key: 'negative', label: '负向提示词', val: aitagExtracted.negative },
                        { key: 'steps', label: 'Steps', val: aitagExtracted.steps },
                        { key: 'cfg', label: 'CFG', val: aitagExtracted.cfg },
                        { key: 'seed', label: 'Seed', val: aitagExtracted.seed },
                        { key: 'width', label: 'Width', val: aitagExtracted.width },
                        { key: 'height', label: 'Height', val: aitagExtracted.height },
                      ]
                        .filter((r) => r.val !== undefined && r.val !== '')
                        .map((row) => (
                          <label key={row.key} className="flex items-start gap-2 p-2.5 rounded-lg bg-surface-subtle border border-border-subtle cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(selectedFields[row.key])}
                              onChange={(e) => setSelectedFields((p) => ({ ...p, [row.key]: e.target.checked }))}
                              className="mt-0.5"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="font-medium text-ink-primary">{row.label}</div>
                              <div className="font-mono text-[11px] text-ink-secondary break-all line-clamp-3 mt-0.5">{String(row.val)}</div>
                            </div>
                          </label>
                        ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleApplyAitagSelected()}
                      className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-accent hover:bg-accent-hover text-white text-xs font-semibold"
                    >
                      <Check className="w-4 h-4" /> 应用勾选参数到创作台
                    </button>
                  </div>
                </div>
              </>
            )}
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>

      {/* Unified Item Detail Modal (Danbooru / Safebooru / Gelbooru / QuickTag / NAX / TAGs·V4.5) */}
      <AnimatePresence>
      {activeUnifiedItem && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setActiveUnifiedItem(null)}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ type: 'spring', stiffness: 380, damping: 30 }}
            className="w-full max-w-5xl h-[86vh] rounded-2xl bg-panel border border-border-subtle shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3 border-b border-border-subtle flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-bold text-ink-primary truncate">{activeUnifiedItem.title}</div>
                <div className="text-[11px] text-ink-muted">
                  来源: {activeSourceMeta.label} · {activeUnifiedItem.author}
                  {activeUnifiedItem.width ? ` · ${activeUnifiedItem.width}×${activeUnifiedItem.height}` : ''}
                </div>
              </div>
              <div className="flex items-center gap-2">
                {activeUnifiedItem.sourceUrl && (
                  <a
                    href={activeUnifiedItem.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-surface-subtle border border-border-subtle text-xs text-ink-secondary hover:text-ink-primary"
                  >
                    <ExternalLink className="w-3.5 h-3.5" /> 原站
                  </a>
                )}
                {activeUnifiedItem.downloadUrl && (
                  <a
                    href={proxyImg(activeUnifiedItem.downloadUrl)}
                    download={`${activeUnifiedItem.source}_${activeUnifiedItem.id}.jpg`}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-surface-subtle border border-border-subtle text-xs text-ink-primary"
                  >
                    <Download className="w-3.5 h-3.5" /> 下载原图
                  </a>
                )}
                <button type="button" onClick={() => setActiveUnifiedItem(null)} className="p-1.5 rounded-lg hover:bg-surface-hover text-ink-muted">
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 flex min-h-0 flex-col md:flex-row">
              <div className="flex-1 bg-canvas p-4 flex items-center justify-center overflow-hidden">
                {activeUnifiedItem.displayUrl ? (
                  <img
                    src={proxyImg(activeUnifiedItem.displayUrl)}
                    alt={activeUnifiedItem.title}
                    className="max-h-full max-w-full object-contain rounded-lg shadow-lg"
                  />
                ) : (
                  <div className="text-xs text-ink-muted">暂无原图预览</div>
                )}
              </div>

              <div className="w-full md:w-96 border-t md:border-t-0 md:border-l border-border-subtle p-4 flex flex-col gap-3 overflow-y-auto bg-panel">
                <div className="text-xs font-bold text-ink-primary">标签与提示词</div>
                {activeUnifiedItem.tags && (
                  <div className="space-y-2 text-xs">
                    {[
                      { label: '画师', list: activeUnifiedItem.tags.artists, cls: 'bg-rose-500/15 text-rose-500' },
                      { label: '角色', list: activeUnifiedItem.tags.characters, cls: 'bg-emerald-500/15 text-emerald-500' },
                      { label: '作品', list: activeUnifiedItem.tags.copyrights, cls: 'bg-purple-500/15 text-purple-500' },
                    ]
                      .filter((g) => g.list.length > 0)
                      .map((g) => (
                        <div key={g.label} className="space-y-1">
                          <div className="text-[11px] text-ink-muted">{g.label}</div>
                          <div className="flex flex-wrap gap-1">
                            {g.list.map((t) => (
                              <button
                                key={t}
                                type="button"
                                onClick={() => { navigator.clipboard.writeText(t); onNotify(`已复制标签：${t}`); }}
                                className={`px-2 py-0.5 rounded font-mono text-[11px] ${g.cls}`}
                              >
                                {t}
                              </button>
                            ))}
                          </div>
                        </div>
                      ))}
                  </div>
                )}

                {activeUnifiedItem.prompt && (
                  <div className="space-y-1 flex-1">
                    <div className="text-[11px] text-ink-muted">完整提示词</div>
                    <div className="p-2.5 rounded-lg bg-surface-subtle border border-border-subtle font-mono text-[11px] text-ink-secondary break-all max-h-56 overflow-y-auto">
                      {activeUnifiedItem.prompt}
                    </div>
                  </div>
                )}

                <div className="flex flex-col gap-2 mt-auto pt-2">
                  <div className="flex items-center justify-between gap-2 text-[11px] text-ink-secondary">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input type="checkbox" checked={cleanTags} onChange={(e) => setCleanTags(e.target.checked)} />
                      智能清洗元标签/下划线
                    </label>
                    <div className="inline-flex rounded bg-surface-subtle border border-border-subtle p-0.5">
                      <button
                        type="button"
                        onClick={() => setApplyMode('replace')}
                        className={`px-2 py-0.5 rounded ${applyMode === 'replace' ? 'bg-panel text-accent font-medium' : ''}`}
                      >
                        覆盖
                      </button>
                      <button
                        type="button"
                        onClick={() => setApplyMode('append')}
                        className={`px-2 py-0.5 rounded ${applyMode === 'append' ? 'bg-panel text-accent font-medium' : ''}`}
                      >
                        追加
                      </button>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    {activeUnifiedItem.prompt && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            const txt = cleanTags ? sanitizeGalleryPrompt(activeUnifiedItem.prompt!) : activeUnifiedItem.prompt!;
                            navigator.clipboard.writeText(txt);
                            onNotify('已复制清洗后的提示词');
                          }}
                          className="px-3 py-2 rounded-xl bg-surface-subtle hover:bg-surface-hover border border-border-subtle text-xs text-ink-primary inline-flex items-center gap-1"
                        >
                          <Copy className="w-3.5 h-3.5" /> 复制
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const prompt = cleanTags ? sanitizeGalleryPrompt(activeUnifiedItem.prompt!) : activeUnifiedItem.prompt!;
                            const overrides: Record<string, unknown> = { prompt };
                            if (activeUnifiedItem.negativePrompt) overrides.negative_prompt = activeUnifiedItem.negativePrompt;
                            await onApplyParams(overrides, applyMode);
                            onNotify(`已${applyMode === 'append' ? '追加' : '应用'}标签到创作台`);
                            setActiveUnifiedItem(null);
                          }}
                          className="flex-1 py-2 rounded-xl bg-accent hover:bg-accent-hover text-white text-xs font-semibold inline-flex items-center justify-center gap-1"
                        >
                          <Check className="w-4 h-4" /> {applyMode === 'append' ? '追加到创作台' : '应用到创作台'}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>
    </div>
  );
};
