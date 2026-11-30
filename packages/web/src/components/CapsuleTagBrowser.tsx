import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Search, ChevronDown, ChevronRight, Sparkles, Database, Plus, ArrowUpDown } from 'lucide-react';
import { api } from '../lib/api';

interface CuratedSubgroup {
  name: string;
  tags: Array<{ tag: string; zh: string }>;
}

interface CuratedGroup {
  id: string;
  label: string;
  subgroups: CuratedSubgroup[];
}

const CURATED_GROUPS: CuratedGroup[] = [
  {
    id: 'quality',
    label: '画质与风格',
    subgroups: [
      {
        name: '通用画质',
        tags: [
          { tag: 'masterpiece', zh: '杰作' },
          { tag: 'best quality', zh: '最高画质' },
          { tag: 'ultra-detailed', zh: '极致细节' },
          { tag: 'finely detailed eyes', zh: '精致眼部细节' },
          { tag: 'clean lineart', zh: '干净线稿' },
          { tag: 'sharp focus', zh: '清晰对焦' },
        ],
      },
      {
        name: '媒介与画风',
        tags: [
          { tag: 'anime style', zh: '日系动画风' },
          { tag: 'cel shading', zh: '赛璐璐上色' },
          { tag: 'impasto', zh: '厚涂质感' },
          { tag: 'watercolor (medium)', zh: '水彩媒介' },
          { tag: 'oil painting (medium)', zh: '油画质感' },
          { tag: 'flat color', zh: '平涂色块' },
          { tag: 'retro artstyle', zh: '复古赛璐璐' },
        ],
      },
    ],
  },
  {
    id: 'lighting',
    label: '光影与氛围',
    subgroups: [
      {
        name: '自然光影',
        tags: [
          { tag: 'golden hour', zh: '黄金时刻' },
          { tag: 'backlighting', zh: '逆光' },
          { tag: 'rim light', zh: '轮廓光' },
          { tag: 'volumetric lighting', zh: '体积光/丁达尔' },
          { tag: 'dappled sunlight', zh: '斑驳树影光' },
          { tag: 'lens flare', zh: '镜头光晕' },
        ],
      },
      {
        name: '夜景与特效',
        tags: [
          { tag: 'neon lights', zh: '霓虹灯光' },
          { tag: 'chiaroscuro', zh: '明暗对比' },
          { tag: 'bioluminescence', zh: '生物荧光' },
          { tag: 'floating particles', zh: '漂浮光粒' },
          { tag: 'rain', zh: '雨景' },
          { tag: 'snowing', zh: '落雪' },
        ],
      },
    ],
  },
  {
    id: 'camera',
    label: '镜头与构图',
    subgroups: [
      {
        name: '景别与视角',
        tags: [
          { tag: 'close-up', zh: '特写' },
          { tag: 'upper body', zh: '半身' },
          { tag: 'cowboy shot', zh: '七分身' },
          { tag: 'full body', zh: '全身' },
          { tag: 'wide shot', zh: '大远景' },
          { tag: 'from above', zh: '俯视' },
          { tag: 'from below', zh: '仰视' },
          { tag: 'dutch angle', zh: '倾斜镜头' },
        ],
      },
      {
        name: '焦段与景深',
        tags: [
          { tag: 'depth of field', zh: '景深' },
          { tag: 'bokeh', zh: '背景光斑虚化' },
          { tag: 'fisheye', zh: '鱼眼镜头' },
          { tag: 'dynamic angle', zh: '动态透视' },
          { tag: 'foreshortening', zh: '近大远小透视' },
        ],
      },
    ],
  },
  {
    id: 'character',
    label: '角色与服饰',
    subgroups: [
      {
        name: '表情与动作',
        tags: [
          { tag: 'looking at viewer', zh: '看向镜头' },
          { tag: 'gentle smile', zh: '温柔微笑' },
          { tag: 'windblown hair', zh: '风吹长发' },
          { tag: 'sitting', zh: '坐姿' },
          { tag: 'reaching towards viewer', zh: '伸手向镜头' },
          { tag: 'turning around', zh: '回眸' },
        ],
      },
      {
        name: '常见服饰',
        tags: [
          { tag: 'school uniform', zh: '校服' },
          { tag: 'white dress', zh: '白色连衣裙' },
          { tag: 'gothic lolita', zh: '哥特洛丽塔' },
          { tag: 'hanfu', zh: '汉服' },
          { tag: 'kimono', zh: '和服' },
          { tag: 'cyberpunk fashion', zh: '赛博机能风' },
        ],
      },
    ],
  },
];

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
  const [activeGroupId, setActiveGroupId] = useState<string>(CURATED_GROUPS[0].id);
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
    if (mode !== 'full' && !search.trim()) return;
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

  const activeGroup = CURATED_GROUPS.find((g) => g.id === activeGroupId) ?? CURATED_GROUPS[0];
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
            className="w-full max-w-4xl h-[80vh] rounded-2xl bg-panel border border-border-subtle shadow-2xl flex flex-col overflow-hidden"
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
                精选分类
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

        {/* Search bar (searches full dictionary when typing; clearing returns to previous subgroup) */}
        <div className="px-5 py-2.5 border-b border-border-subtle bg-surface-subtle/50 flex items-center gap-2.5">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => { setSearch(e.target.value); setFullPage(1); }}
              placeholder="输入中文或英文搜索全库词典（清空自动回到刚才的分类）..."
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
          {(mode === 'full' || isSearching) && (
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
        {mode === 'curated' && !isSearching ? (
          <div className="flex-1 flex min-h-0">
            {/* Level-1 Categories */}
            <div className="w-40 border-r border-border-subtle p-2.5 space-y-1 overflow-y-auto bg-surface-subtle/30">
              {CURATED_GROUPS.map((grp) => (
                <button
                  key={grp.id}
                  type="button"
                  onClick={() => setActiveGroupId(grp.id)}
                  className={`w-full text-left px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                    activeGroupId === grp.id
                      ? 'bg-accent/15 text-accent'
                      : 'text-ink-secondary hover:bg-surface-hover hover:text-ink-primary'
                  }`}
                >
                  {grp.label}
                </button>
              ))}
            </div>

            {/* Level-2 Subgroups (collapsible) */}
            <div className="flex-1 p-4 overflow-y-auto space-y-4">
              {activeGroup.subgroups.map((sub) => {
                const key = `${activeGroup.id}:${sub.name}`;
                const collapsed = Boolean(collapsedSubs[key]);
                return (
                  <div key={key} className="rounded-xl border border-border-subtle bg-surface-subtle/40 overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setCollapsedSubs((prev) => ({ ...prev, [key]: !prev[key] }))}
                      className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-semibold text-ink-primary hover:bg-surface-hover"
                    >
                      <span>{sub.name} ({sub.tags.length})</span>
                      {collapsed ? <ChevronRight className="w-3.5 h-3.5 text-ink-muted" /> : <ChevronDown className="w-3.5 h-3.5 text-ink-muted" />}
                    </button>
                    {!collapsed && (
                      <div className="p-3 pt-1 flex flex-wrap gap-2">
                        {sub.tags.map((item) => (
                          <button
                            key={item.tag}
                            type="button"
                            onClick={() => onInsertTag(item.tag)}
                            className="group inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-panel border border-border-subtle hover:border-accent text-xs transition-colors"
                          >
                            <span className="font-medium text-ink-primary">{item.zh}</span>
                            <span className="font-mono text-[11px] text-ink-muted group-hover:text-accent">{item.tag}</span>
                            <Plus className="w-3 h-3 text-ink-muted group-hover:text-accent" />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="flex-1 flex flex-col min-h-0">
            {/* Full-dict Category Bar */}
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
                    前往「设置 → 离线多语 Danbooru 大词库」一键下载（约 44MB，支持断点续传），即可在此按分类与使用量浏览全部 510,583 条标签。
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
                  <span className="font-mono">
                    {fullPage} / {totalPages}
                  </span>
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
