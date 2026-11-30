import React, { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Search, ChevronDown, ChevronRight, Sparkles, Database, Plus, ArrowUpDown } from 'lucide-react';
import { api } from '../lib/api';
import { CAPSULE_EXTRA } from '../lib/capsule-data';

const DANBOORU_CATEGORIES: Array<{ id: number | 'all'; label: string }> = [
  { id: 'all', label: '全部分类' },
  { id: 0, label: '通用标签' },
  { id: 1, label: '画师' },
  { id: 3, label: '作品版权' },
  { id: 4, label: '角色' },
  { id: 5, label: '画质/元数据' },
];

interface Props {
  open: boolean;
  onClose: () => void;
  onInsertTag: (tag: string) => void;
  onGoSettings?: () => void;
}

export const CapsuleTagBrowser: React.FC<Props> = ({ open, onClose, onInsertTag, onGoSettings }) => {
  const [mode, setMode] = useState<'curated' | 'full'>('curated');
  const [activeCatName, setActiveCatName] = useState<string>(CAPSULE_EXTRA[0]?.name ?? '人物');
  const [collapsedSubs, setCollapsedSubs] = useState<Record<string, boolean>>({});
  const [search, setSearch] = useState('');

  // Full 510k dict state
  const [fullCategory, setFullCategory] = useState<number | 'all'>('all');
  const [fullSort, setFullSort] = useState<'popular' | 'alphabetical'>('popular');
  const [fullPage, setFullPage] = useState(1);
  const [fullRows, setFullRows] = useState<Array<{ tag: string; translated: string; category: number; count: number }>>([]);
  const [fullTotal, setFullTotal] = useState(0);
  const [packActive, setPackActive] = useState<string | null>(null);
  const [loadingFull, setLoadingFull] = useState(false);

  useEffect(() => {
    if (!open) return;
    void api.getTagPackStatus().then((st) => setPackActive(st.active)).catch(() => {});
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    if (mode !== 'full') return;
    let alive = true;
    setLoadingFull(true);
    void api
      .browseTagPack({
        category: search.trim() ? 'all' : fullCategory,
        q: search.trim(),
        page: fullPage,
        pageSize: 30,
        sort: fullSort,
      })
      .then((res) => {
        if (!alive) return;
        setFullRows(res.rows);
        setFullTotal(res.total);
      })
      .catch(() => {
        if (!alive) return;
        setFullRows([]);
        setFullTotal(0);
      })
      .finally(() => {
        if (alive) setLoadingFull(false);
      });
    return () => {
      alive = false;
    };
  }, [open, mode, fullCategory, fullSort, fullPage, search]);

  const curatedSearchResults = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q || mode !== 'curated') return [];
    const hits: Array<{ en: string; zh: string; path: string }> = [];
    for (const cat of CAPSULE_EXTRA) {
      for (const sub of cat.subgroups) {
        for (const t of sub.tags) {
          if (t.en.toLowerCase().includes(q) || t.zh.toLowerCase().includes(q)) {
            hits.push({ en: t.en, zh: t.zh, path: `${cat.name} / ${sub.name}` });
            if (hits.length >= 120) return hits;
          }
        }
      }
    }
    return hits;
  }, [search, mode]);

  const activeCategory = CAPSULE_EXTRA.find((c) => c.name === activeCatName) ?? CAPSULE_EXTRA[0];
  const isSearching = search.trim().length > 0;
  const totalPages = Math.max(1, Math.ceil(fullTotal / 30));

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ type: 'spring', stiffness: 380, damping: 30 }}
            className="w-full max-w-5xl h-[82vh] rounded-2xl bg-panel border border-border-subtle shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-5 py-3.5 border-b border-border-subtle flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-accent" />
                <h2 className="text-sm font-bold text-ink-primary">灵感胶囊浏览器</h2>
                <div className="ml-3 flex items-center rounded-lg bg-surface-subtle p-0.5 border border-border-subtle">
                  <button
                    type="button"
                    onClick={() => setMode('curated')}
                    className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                      mode === 'curated' ? 'bg-panel text-accent shadow-xs' : 'text-ink-secondary hover:text-ink-primary'
                    }`}
                  >
                    精选分类 ({CAPSULE_EXTRA.length} 大类)
                  </button>
                  <button
                    type="button"
                    onClick={() => { setMode('full'); setFullPage(1); }}
                    className={`inline-flex items-center gap-1 px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                      mode === 'full' ? 'bg-panel text-accent shadow-xs' : 'text-ink-secondary hover:text-ink-primary'
                    }`}
                  >
                    <Database className="w-3 h-3" />
                    全库词典 {packActive ? '(51万条)' : ''}
                  </button>
                </div>
              </div>
              <button
                type="button"
                aria-label="关闭灵感胶囊"
                onClick={onClose}
                className="p-1.5 rounded-lg hover:bg-surface-hover text-ink-muted hover:text-ink-primary"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Search bar */}
            <div className="px-5 py-2.5 border-b border-border-subtle bg-surface-subtle/50 flex items-center gap-2.5">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={search}
                  onChange={(e) => { setSearch(e.target.value); setFullPage(1); }}
                  placeholder={
                    mode === 'curated'
                      ? '搜索中文概念或英文标签（覆盖全部精选大类，清空回到刚才的小类）...'
                      : '输入中文或英文搜索 51 万条全库词典...'
                  }
                  className="w-full pl-9 pr-8 py-1.5 rounded-lg bg-panel border border-border-subtle text-xs text-ink-primary focus:outline-none focus:border-accent"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-muted hover:text-ink-primary"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              {mode === 'full' && (
                <button
                  type="button"
                  onClick={() => setFullSort((s) => (s === 'popular' ? 'alphabetical' : 'popular'))}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-panel border border-border-subtle text-xs text-ink-secondary hover:text-ink-primary"
                >
                  <ArrowUpDown className="w-3 h-3" />
                  {fullSort === 'popular' ? '按热度' : '按字母'}
                </button>
              )}
            </div>

            {/* Body */}
            {mode === 'curated' ? (
              isSearching ? (
                <div className="flex-1 p-4 overflow-y-auto">
                  {curatedSearchResults.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center gap-2 text-xs text-ink-muted">
                      <span>精选分类中未找到「{search}」</span>
                      <button
                        type="button"
                        onClick={() => setMode('full')}
                        className="px-3 py-1.5 rounded-lg bg-accent text-white text-xs font-medium"
                      >
                        切换到 51 万条全库词典搜索
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {curatedSearchResults.map((item) => (
                        <button
                          key={`${item.path}-${item.en}`}
                          type="button"
                          onClick={() => onInsertTag(item.en.replaceAll('_', ' '))}
                          className="group inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-surface-subtle hover:bg-surface-hover border border-border-subtle hover:border-accent text-xs transition-colors"
                        >
                          <span className="font-medium text-ink-primary">{item.zh}</span>
                          <span className="font-mono text-[11px] text-ink-muted group-hover:text-accent">
                            {item.en.replaceAll('_', ' ')}
                          </span>
                          <span className="text-[10px] text-ink-muted/80">({item.path})</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex-1 flex min-h-0">
                  {/* Level-1 Categories */}
                  <div className="w-40 border-r border-border-subtle p-2.5 space-y-1 overflow-y-auto bg-surface-subtle/30 shrink-0">
                    {CAPSULE_EXTRA.map((cat) => (
                      <button
                        key={cat.name}
                        type="button"
                        onClick={() => setActiveCatName(cat.name)}
                        className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                          activeCatName === cat.name
                            ? 'bg-accent/15 text-accent'
                            : 'text-ink-secondary hover:bg-surface-hover hover:text-ink-primary'
                        }`}
                      >
                        <span className="truncate">{cat.name}</span>
                        <span className="text-[10px] font-mono opacity-65">{cat.subgroups.length}</span>
                      </button>
                    ))}
                  </div>

                  {/* Level-2 Subgroups (collapsible) */}
                  <div className="flex-1 p-4 overflow-y-auto space-y-3">
                    {activeCategory?.subgroups.map((sub) => {
                      const key = `${activeCategory.name}:${sub.name}`;
                      const collapsed = Boolean(collapsedSubs[key]);
                      return (
                        <div key={key} className="rounded-xl border border-border-subtle bg-surface-subtle/40 overflow-hidden">
                          <button
                            type="button"
                            onClick={() => setCollapsedSubs((prev) => ({ ...prev, [key]: !prev[key] }))}
                            className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-semibold text-ink-primary hover:bg-surface-hover"
                          >
                            <span>
                              {sub.name} <span className="text-ink-muted font-normal">({sub.tags.length})</span>
                            </span>
                            {collapsed ? <ChevronRight className="w-3.5 h-3.5 text-ink-muted" /> : <ChevronDown className="w-3.5 h-3.5 text-ink-muted" />}
                          </button>
                          {!collapsed && (
                            <div className="p-3 pt-1 flex flex-wrap gap-1.5">
                              {sub.tags.map((item) => {
                                const cleanTag = item.en.replaceAll('_', ' ');
                                return (
                                  <button
                                    key={item.en}
                                    type="button"
                                    onClick={() => onInsertTag(cleanTag)}
                                    className="group inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-panel border border-border-subtle hover:border-accent text-xs transition-colors"
                                  >
                                    <span className="font-medium text-ink-primary">{item.zh}</span>
                                    <span className="font-mono text-[11px] text-ink-muted group-hover:text-accent">{cleanTag}</span>
                                    <Plus className="w-3 h-3 text-ink-muted group-hover:text-accent" />
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )
            ) : (
              <div className="flex-1 flex flex-col min-h-0">
                {!isSearching && (
                  <div className="px-5 py-2 border-b border-border-subtle flex items-center gap-1.5 overflow-x-auto">
                    {DANBOORU_CATEGORIES.map((cat) => (
                      <button
                        key={String(cat.id)}
                        type="button"
                        onClick={() => { setFullCategory(cat.id); setFullPage(1); }}
                        className={`px-2.5 py-1 rounded-md text-xs font-medium shrink-0 transition-colors ${
                          fullCategory === cat.id
                            ? 'bg-accent/15 text-accent'
                            : 'text-ink-secondary hover:bg-surface-hover'
                        }`}
                      >
                        {cat.label}
                      </button>
                    ))}
                  </div>
                )}

                <div className="flex-1 p-4 overflow-y-auto">
                  {!packActive ? (
                    <div className="h-full flex flex-col items-center justify-center text-center gap-3">
                      <Database className="w-8 h-8 text-ink-muted" />
                      <div className="text-sm font-medium text-ink-primary">尚未安装 51 万条离线 Danbooru 全库词典</div>
                      <p className="text-xs text-ink-muted max-w-md">
                        前往「设置 → 词库与翻译」一键下载（约 44MB，支持断点续传），即可在此按分类与使用量浏览全部 510,583 条标签。
                      </p>
                      {onGoSettings && (
                        <button
                          type="button"
                          onClick={() => { onClose(); onGoSettings(); }}
                          className="px-4 py-2 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-medium"
                        >
                          前往设置下载词库
                        </button>
                      )}
                    </div>
                  ) : loadingFull ? (
                    <div className="h-full flex items-center justify-center text-xs text-ink-muted">正在检索词库...</div>
                  ) : fullRows.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-xs text-ink-muted">未找到匹配的标签</div>
                  ) : (
                    <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
                      {fullRows.map((row) => (
                        <button
                          key={row.tag}
                          type="button"
                          onClick={() => onInsertTag(row.tag)}
                          className="text-left p-2.5 rounded-xl bg-surface-subtle/60 hover:bg-surface-hover border border-border-subtle hover:border-accent transition-colors flex flex-col gap-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-xs font-medium text-ink-primary truncate">{row.tag}</span>
                            <span className="text-[10px] font-mono text-ink-muted shrink-0">
                              {row.count >= 10000 ? `${(row.count / 10000).toFixed(1)}w` : row.count.toLocaleString()}
                            </span>
                          </div>
                          <span className="text-[11px] text-ink-secondary truncate">{row.translated || '—'}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {packActive && fullTotal > 30 && (
                  <div className="px-5 py-2.5 border-t border-border-subtle flex items-center justify-between text-xs text-ink-secondary">
                    <span>共 {fullTotal.toLocaleString()} 条</span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={fullPage <= 1}
                        onClick={() => setFullPage((p) => Math.max(1, p - 1))}
                        className="px-2.5 py-1 rounded bg-surface-subtle border border-border-subtle disabled:opacity-40"
                      >
                        上一页
                      </button>
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const form = e.currentTarget;
                          const inp = form.elements.namedItem('jumpPage') as HTMLInputElement | null;
                          const n = Math.floor(Number(inp?.value));
                          if (Number.isFinite(n) && n >= 1) {
                            setFullPage(Math.min(totalPages, Math.max(1, n)));
                          }
                        }}
                        className="inline-flex items-center gap-1.5 font-mono"
                      >
                        <input
                          name="jumpPage"
                          key={fullPage}
                          type="number"
                          min={1}
                          max={totalPages}
                          defaultValue={fullPage}
                          aria-label="输入页码"
                          className="w-16 px-2 py-1 rounded bg-surface-subtle border border-border-subtle text-center text-xs text-ink-primary focus:outline-none focus:border-accent"
                        />
                        <span>/ {totalPages}</span>
                        <button
                          type="submit"
                          className="px-2 py-1 rounded bg-accent/15 hover:bg-accent/25 text-accent text-xs font-medium"
                        >
                          跳转
                        </button>
                      </form>
                      <button
                        type="button"
                        disabled={fullPage >= totalPages}
                        onClick={() => setFullPage((p) => Math.min(totalPages, p + 1))}
                        className="px-2.5 py-1 rounded bg-surface-subtle border border-border-subtle disabled:opacity-40"
                      >
                        下一页
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
