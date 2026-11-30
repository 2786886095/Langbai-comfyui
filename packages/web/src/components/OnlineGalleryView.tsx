import React, { useEffect, useState } from 'react';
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
} from 'lucide-react';
import { api } from '../lib/api';

interface ExtractedParams {
  positive?: string;
  negative?: string;
  steps?: number;
  cfg?: number;
  seed?: number;
  width?: number;
  height?: number;
  model?: string;
}

function extractParamsFromImage(img: { promptText: string; model: string; aiJson: unknown }): ExtractedParams {
  const out: ExtractedParams = {};
  if (img.promptText) out.positive = img.promptText;
  if (img.model) out.model = img.model;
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

function buildThumbUrl(assetBase: string, workId: number, userId: string): string {
  const base = assetBase.endsWith('/') ? assetBase : `${assetBase}/`;
  const raw = `${base}${userId}/${workId}_p0.jpg`;
  return `/api/gallery/image?url=${encodeURIComponent(raw)}`;
}

function buildImageUrl(assetBase: string, authorId: string, fileName: string): string {
  const base = assetBase.endsWith('/') ? assetBase : `${assetBase}/`;
  const raw = `${base}${authorId}/${fileName}`;
  return `/api/gallery/image?url=${encodeURIComponent(raw)}`;
}

interface Props {
  onApplyParams: (overrides: Record<string, unknown>) => Promise<void>;
  onNotify: (msg: string) => void;
}

export const OnlineGalleryView: React.FC<Props> = ({ onApplyParams, onNotify }) => {
  const [assetBase, setAssetBase] = useState('https://ai-img.10118899.xyz/');
  const [availableMonths, setAvailableMonths] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [promptQuery, setPromptQuery] = useState('');
  const [sort, setSort] = useState<'new' | 'monthly'>('new');
  const [timeRange, setTimeRange] = useState('all');
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [total, setTotal] = useState(0);
  const [items, setItems] = useState<Awaited<ReturnType<typeof api.searchGallery>>['items']>([]);

  // Detail modal
  const [activeWork, setActiveWork] = useState<Awaited<ReturnType<typeof api.getGalleryWork>> | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const [selectedFields, setSelectedFields] = useState<Record<string, boolean>>({
    positive: true,
    negative: true,
    steps: true,
    cfg: true,
    seed: false,
    width: true,
    height: true,
  });

  useEffect(() => {
    void api.getGalleryConfig().then((cfg) => {
      setAssetBase(cfg.assetBaseUrl);
      setAvailableMonths(cfg.availableMonths.slice(0, 12));
    }).catch(() => {});
  }, []);

  const fetchList = async (targetPage = page) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.searchGallery({
        page: targetPage,
        pageSize: 12,
        q: query.trim(),
        prompt: promptQuery.trim(),
        sort,
        timeRange: sort === 'monthly' && timeRange === 'all' ? 'current' : timeRange,
      });
      setItems(res.items);
      setTotal(res.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : '在线画廊加载失败');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchList(page);
  }, [page, sort, timeRange]);

  const openDetail = async (id: number) => {
    setLoadingDetail(true);
    setActiveImageIdx(0);
    try {
      const detail = await api.getGalleryWork(id);
      setActiveWork(detail);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '获取作品详情失败');
    } finally {
      setLoadingDetail(false);
    }
  };

  const activeImage = activeWork?.images[activeImageIdx];
  const extracted = activeImage ? extractParamsFromImage(activeImage) : {};

  const handleApplySelected = async () => {
    const overrides: Record<string, unknown> = {};
    if (selectedFields.positive && extracted.positive) overrides.prompt = extracted.positive;
    if (selectedFields.negative && extracted.negative) overrides.negative_prompt = extracted.negative;
    if (selectedFields.steps && extracted.steps) overrides.steps = extracted.steps;
    if (selectedFields.cfg && extracted.cfg) overrides.cfg = extracted.cfg;
    if (selectedFields.seed && extracted.seed) overrides.seed = extracted.seed;
    if (selectedFields.width && extracted.width) overrides.width = extracted.width;
    if (selectedFields.height && extracted.height) overrides.height = extracted.height;

    if (Object.keys(overrides).length === 0) {
      onNotify('请至少勾选一项有效参数');
      return;
    }
    await onApplyParams(overrides);
    onNotify(`已将选中的 ${Object.keys(overrides).length} 项参数应用到当前工作流`);
    setActiveWork(null);
  };

  const totalPages = Math.max(1, Math.ceil(total / 12));

  return (
    <div className="h-full flex flex-col bg-canvas overflow-hidden">
      {/* Header & Search Bar */}
      <div className="px-6 py-4 border-b border-border-subtle bg-panel space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-base font-bold text-ink-primary">在线画廊 (AITag)</h1>
            <p className="text-xs text-ink-muted mt-0.5">
              搜索作品、作者、标签、模型与提示词；支持原比例多图预览、本地缓存与逐项勾选参数复用
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-lg bg-surface-subtle border border-border-subtle p-0.5 text-xs">
              <button
                type="button"
                onClick={() => { setSort('new'); setTimeRange('all'); setPage(1); }}
                className={`px-3 py-1 rounded-md font-medium ${sort === 'new' ? 'bg-panel text-accent shadow-xs' : 'text-ink-secondary'}`}
              >
                最新作品
              </button>
              <button
                type="button"
                onClick={() => { setSort('monthly'); setTimeRange('current'); setPage(1); }}
                className={`px-3 py-1 rounded-md font-medium ${sort === 'monthly' ? 'bg-panel text-accent shadow-xs' : 'text-ink-secondary'}`}
              >
                月榜排行
              </button>
            </div>
            <button
              type="button"
              onClick={() => void fetchList(page)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-surface-subtle hover:bg-surface-hover border border-border-subtle text-xs text-ink-secondary"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              刷新
            </button>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            void fetchList(1);
          }}
          className="flex flex-wrap items-center gap-2"
        >
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索作品标题、标签、作者 ID 或作品 ID..."
              className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-surface-subtle border border-border-subtle text-xs text-ink-primary focus:outline-none focus:border-accent"
            />
          </div>
          <input
            value={promptQuery}
            onChange={(e) => setPromptQuery(e.target.value)}
            placeholder="按提示词内容搜索..."
            className="w-56 px-3 py-1.5 rounded-lg bg-surface-subtle border border-border-subtle text-xs text-ink-primary focus:outline-none focus:border-accent"
          />
          {sort === 'monthly' && (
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
          <button
            type="submit"
            className="px-4 py-1.5 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-medium"
          >
            搜索
          </button>
        </form>
      </div>

      {/* Results Grid */}
      <div className="flex-1 overflow-y-auto p-6">
        {error ? (
          <div className="max-w-lg mx-auto mt-12 p-5 rounded-xl bg-panel border border-rose-500/30 text-center space-y-2">
            <AlertCircle className="w-8 h-8 text-rose-500 mx-auto" />
            <div className="text-sm font-semibold text-ink-primary">无法连接在线画廊</div>
            <div className="text-xs text-ink-muted">{error}</div>
            <button
              type="button"
              onClick={() => void fetchList(page)}
              className="mt-2 px-4 py-1.5 rounded-lg bg-accent text-white text-xs font-medium"
            >
              重新加载
            </button>
          </div>
        ) : loading && items.length === 0 ? (
          <div className="h-full flex items-center justify-center gap-2 text-xs text-ink-muted">
            <Loader2 className="w-4 h-4 animate-spin text-accent" />
            正在拉取在线画廊作品...
          </div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
            {items.map((work) => (
              <button
                key={work.id}
                type="button"
                onClick={() => void openDetail(work.id)}
                className="group text-left rounded-xl bg-panel border border-border-subtle hover:border-accent overflow-hidden flex flex-col transition-all"
              >
                <div className="relative aspect-[4/5] bg-surface-subtle overflow-hidden">
                  <img
                    src={buildThumbUrl(assetBase, work.id, work.userId)}
                    alt={work.title}
                    loading="lazy"
                    className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                  />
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
        )}
      </div>

      {/* Pagination */}
      {total > 12 && (
        <div className="px-6 py-2.5 border-t border-border-subtle bg-panel flex items-center justify-between text-xs text-ink-secondary">
          <span>共 {total.toLocaleString()} 件作品</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1 rounded-lg bg-surface-subtle border border-border-subtle disabled:opacity-40"
            >
              上一页
            </button>
            <span className="font-mono">{page} / {totalPages}</span>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-3 py-1 rounded-lg bg-surface-subtle border border-border-subtle disabled:opacity-40"
            >
              下一页
            </button>
          </div>
        </div>
      )}

      {/* Detail & Selective Parameter Apply Modal */}
      {(activeWork || loadingDetail) && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setActiveWork(null)}
        >
          <div
            className="w-full max-w-5xl h-[86vh] rounded-2xl bg-panel border border-border-subtle shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {loadingDetail || !activeWork ? (
              <div className="flex-1 flex items-center justify-center gap-2 text-xs text-ink-muted">
                <Loader2 className="w-4 h-4 animate-spin text-accent" />
                正在加载作品详情与提示词参数...
              </div>
            ) : (
              <>
                <div className="px-5 py-3 border-b border-border-subtle flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-ink-primary truncate">{activeWork.work.title || `作品 #${activeWork.work.id}`}</div>
                    <div className="text-[11px] text-ink-muted">
                      ID: {activeWork.work.id} · 作者: {activeWork.work.userId} · {activeWork.images.length} 张图
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {activeImage && (
                      <a
                        href={buildImageUrl(assetBase, activeImage.authorId, activeImage.fileName)}
                        download={activeImage.fileName}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-surface-subtle hover:bg-surface-hover border border-border-subtle text-xs text-ink-primary"
                      >
                        <Download className="w-3.5 h-3.5" /> 下载当前图
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => setActiveWork(null)}
                      className="p-1.5 rounded-lg hover:bg-surface-hover text-ink-muted"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="flex-1 flex min-h-0 flex-col md:flex-row">
                  {/* Native-aspect Image Preview */}
                  <div className="flex-1 bg-canvas p-4 flex flex-col items-center justify-center overflow-hidden gap-3">
                    {activeImage && (
                      <img
                        src={buildImageUrl(assetBase, activeImage.authorId, activeImage.fileName)}
                        alt={activeImage.fileName}
                        className="max-h-full max-w-full object-contain rounded-lg shadow-lg"
                      />
                    )}
                    {activeWork.images.length > 1 && (
                      <div className="flex items-center gap-1.5 overflow-x-auto max-w-full py-1">
                        {activeWork.images.map((im, idx) => (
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

                  {/* Selective Parameter Apply Panel */}
                  <div className="w-full md:w-88 border-t md:border-t-0 md:border-l border-border-subtle p-4 flex flex-col gap-3 overflow-y-auto bg-panel">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-ink-primary flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-accent" />
                        逐项勾选复用参数
                      </span>
                      <div className="flex gap-2 text-[11px]">
                        <button
                          type="button"
                          onClick={() => setSelectedFields({ positive: true, negative: true, steps: true, cfg: true, seed: true, width: true, height: true })}
                          className="text-accent hover:underline"
                        >
                          全选
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedFields({ positive: false, negative: false, steps: false, cfg: false, seed: false, width: false, height: false })}
                          className="text-ink-muted hover:underline"
                        >
                          清空
                        </button>
                      </div>
                    </div>

                    <div className="space-y-2 text-xs flex-1 overflow-y-auto">
                      {[
                        { key: 'positive', label: '正向提示词', val: extracted.positive },
                        { key: 'negative', label: '负向提示词', val: extracted.negative },
                        { key: 'steps', label: '采样步数 (Steps)', val: extracted.steps },
                        { key: 'cfg', label: 'CFG Scale', val: extracted.cfg },
                        { key: 'seed', label: '随机种子 (Seed)', val: extracted.seed },
                        { key: 'width', label: '宽度 (Width)', val: extracted.width },
                        { key: 'height', label: '高度 (Height)', val: extracted.height },
                      ]
                        .filter((row) => row.val !== undefined && row.val !== '')
                        .map((row) => (
                          <label
                            key={row.key}
                            className="flex items-start gap-2 p-2.5 rounded-lg bg-surface-subtle border border-border-subtle cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              checked={Boolean(selectedFields[row.key])}
                              onChange={(e) => setSelectedFields((prev) => ({ ...prev, [row.key]: e.target.checked }))}
                              className="mt-0.5"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="font-medium text-ink-primary">{row.label}</div>
                              <div className="font-mono text-[11px] text-ink-secondary break-all line-clamp-3 mt-0.5">
                                {String(row.val)}
                              </div>
                            </div>
                          </label>
                        ))}

                      {Object.keys(extracted).length === 0 && (
                        <div className="text-xs text-ink-muted py-4 text-center">该图片未附带可解析的生成参数</div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleApplySelected()}
                      className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-accent hover:bg-accent-hover text-white text-xs font-semibold"
                    >
                      <Check className="w-4 h-4" />
                      将勾选参数应用到创作台
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
