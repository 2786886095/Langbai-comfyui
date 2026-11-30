import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Copy,
  Download,
  Heart,
  Palette,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Check,
  ExternalLink,
} from 'lucide-react';
import { api } from '../lib/api';

interface Props {
  onApplyPositive: (prompt: string, mode: 'append' | 'replace') => void;
  onApplyNegative: (prompt: string, mode: 'append' | 'replace') => void;
  onApplyStyle: (positive: string, negative: string) => void;
  onNotify: (msg: string) => void;
}

const CODEX_CATEGORIES: Record<string, string> = {
  all: '全部分类',
  style: '画风与质感',
  lighting: '光影与氛围',
  composition: '镜头与构图',
  clothing: '服饰与细节',
  scene: '场景与背景',
  character: '角色与表情',
  artist: '画师参考',
  other: '其他',
};

export const PromptLibraryView: React.FC<Props> = ({
  onApplyPositive,
  onApplyNegative,
  onApplyStyle,
  onNotify,
}) => {
  const [tab, setTab] = useState<'styles' | 'positive' | 'negative' | 'codex'>('styles');
  const [library, setLibrary] = useState<Awaited<ReturnType<typeof api.getLibrary>> | null>(null);
  const [codex, setCodex] = useState<Awaited<ReturnType<typeof api.getCodex>> | null>(null);
  const [updatingCodex, setUpdatingCodex] = useState(false);

  // Search & filters
  const [search, setSearch] = useState('');
  const [codexBook, setCodexBook] = useState('all');
  const [codexCat, setCodexCat] = useState('all');
  const [showAdult, setShowAdult] = useState(false);

  // New item forms
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState('通用');
  const [newPositive, setNewPositive] = useState('');
  const [newNegative, setNewNegative] = useState('');
  const [newCoverUrl, setNewCoverUrl] = useState('');
  const [showForm, setShowForm] = useState(false);

  const loadAll = async () => {
    try {
      const [lib, cdx] = await Promise.all([api.getLibrary(), api.getCodex()]);
      setLibrary(lib);
      setCodex(cdx);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const handleSaveItem = async () => {
    if (!newName.trim() || !newPositive.trim()) {
      onNotify('请填写名称和提示词内容');
      return;
    }
    try {
      if (tab === 'positive') {
        await api.savePositivePreset({ name: newName, category: newCategory, prompt: newPositive });
      } else if (tab === 'negative') {
        await api.saveNegativePreset({ name: newName, category: newCategory, prompt: newPositive });
      } else if (tab === 'styles') {
        await api.saveStylePreset({
          name: newName,
          modelFamily: newCategory,
          positive: newPositive,
          negative: newNegative,
          coverUrl: newCoverUrl.trim() || undefined,
        });
      }
      setNewName('');
      setNewPositive('');
      setNewNegative('');
      setNewCoverUrl('');
      setShowForm(false);
      await loadAll();
      onNotify('已保存到本地预设库');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '保存失败');
    }
  };

  const handleExportJson = () => {
    if (!library) return;
    const blob = new Blob([JSON.stringify(library, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `langbai-prompt-library-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify('已导出全部预设与画风库 JSON');
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as Partial<NonNullable<typeof library>>;
      let count = 0;
      for (const p of parsed.positivePresets ?? []) {
        if (p.name && p.prompt) { await api.savePositivePreset(p); count++; }
      }
      for (const n of parsed.negativePresets ?? []) {
        if (n.name && n.prompt) { await api.saveNegativePreset(n); count++; }
      }
      for (const s of parsed.stylePresets ?? []) {
        if (s.name && s.positive) { await api.saveStylePreset(s); count++; }
      }
      await loadAll();
      onNotify(`已导入 ${count} 条预设/画风`);
    } catch {
      onNotify('JSON 文件格式无效');
    } finally {
      e.target.value = '';
    }
  };

  const handleUpdateCodex = async () => {
    setUpdatingCodex(true);
    try {
      const next = (await api.updateCodex()) as Awaited<ReturnType<typeof api.getCodex>>;
      setCodex(next);
      onNotify(`个人法典已从 nai4.top 更新，共收录 ${next.entries.length} 条`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '更新法典失败');
    } finally {
      setUpdatingCodex(false);
    }
  };

  const filteredCodex = useMemo(() => {
    if (!codex) return [];
    const q = search.trim().toLowerCase();
    return codex.entries.filter((item) => {
      if (!showAdult && item.adult) return false;
      if (codexBook !== 'all' && item.bookId !== codexBook) return false;
      if (codexCat !== 'all' && item.category !== codexCat) return false;
      if (q && !`${item.title} ${item.section} ${item.prompt}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [codex, search, codexBook, codexCat, showAdult]);

  const qLower = search.trim().toLowerCase();

  return (
    <div className="h-full flex flex-col bg-canvas overflow-hidden">
      {/* Top Bar */}
      <div className="px-6 py-4 border-b border-border-subtle bg-panel flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-base font-bold text-ink-primary">提示词预设、画风库与个人法典</h1>
          <p className="text-xs text-ink-muted mt-0.5">
            统一管理正面/负面预设、按模型分类的画风卡片，以及离线可检索的所长个人法典
          </p>
        </div>
        <div className="flex items-center gap-2">
          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-subtle hover:bg-surface-hover border border-border-subtle text-xs text-ink-secondary cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            导入 JSON
            <input type="file" accept=".json" className="hidden" onChange={handleImportJson} />
          </label>
          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-subtle hover:bg-surface-hover border border-border-subtle text-xs text-ink-secondary"
          >
            <Download className="w-3.5 h-3.5" />
            导出库
          </button>
          {tab !== 'codex' ? (
            <button
              type="button"
              onClick={() => setShowForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-medium"
            >
              <Plus className="w-3.5 h-3.5" />
              新建{tab === 'styles' ? '画风' : tab === 'positive' ? '正面预设' : '负面词'}
            </button>
          ) : (
            <button
              type="button"
              disabled={updatingCodex}
              onClick={handleUpdateCodex}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-50 text-white text-xs font-medium"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${updatingCodex ? 'animate-spin' : ''}`} />
              {updatingCodex ? '拉取中...' : '手动更新法典'}
            </button>
          )}
        </div>
      </div>

      {/* Sub-tabs + Search */}
      <div className="px-6 py-2.5 border-b border-border-subtle bg-panel/60 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5">
          {[
            { id: 'styles', label: `画风预设 (${library?.stylePresets.length ?? 0})`, icon: Palette },
            { id: 'positive', label: `正面预设 (${library?.positivePresets.length ?? 0})`, icon: Sparkles },
            { id: 'negative', label: `负面词库 (${library?.negativePresets.length ?? 0})`, icon: Check },
            { id: 'codex', label: `所长个人法典 (${codex?.entries.length ?? 0})`, icon: BookOpen },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => { setTab(item.id as typeof tab); setShowForm(false); }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  tab === item.id
                    ? 'bg-accent/15 text-accent'
                    : 'text-ink-secondary hover:bg-surface-hover hover:text-ink-primary'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="relative w-64">
          <Search className="w-3.5 h-3.5 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜索名称、分类或 Tag..."
            className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-surface-subtle border border-border-subtle text-xs text-ink-primary focus:outline-none focus:border-accent"
          />
        </div>
      </div>

      {/* Create form */}
      {showForm && tab !== 'codex' && (
        <div className="mx-6 mt-4 p-4 rounded-xl bg-panel border border-accent/40 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="预设名称（如：通透水彩插画）"
              className="px-3 py-1.5 rounded-lg bg-surface-subtle border border-border-subtle text-xs text-ink-primary"
            />
            <input
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
              placeholder={tab === 'styles' ? '适用模型系列（如 Flux / SDXL）' : '分类（如 画质 / 光影）'}
              className="px-3 py-1.5 rounded-lg bg-surface-subtle border border-border-subtle text-xs text-ink-primary"
            />
            {tab === 'styles' && (
              <input
                value={newCoverUrl}
                onChange={(e) => setNewCoverUrl(e.target.value)}
                placeholder="封面图 URL（可选）"
                className="px-3 py-1.5 rounded-lg bg-surface-subtle border border-border-subtle text-xs text-ink-primary font-mono"
              />
            )}
          </div>
          <textarea
            rows={2}
            value={newPositive}
            onChange={(e) => setNewPositive(e.target.value)}
            placeholder={tab === 'negative' ? '输入负面提示词...' : '输入正面提示词...'}
            className="w-full px-3 py-2 rounded-lg bg-surface-subtle border border-border-subtle text-xs font-mono text-ink-primary"
          />
          {tab === 'styles' && (
            <textarea
              rows={2}
              value={newNegative}
              onChange={(e) => setNewNegative(e.target.value)}
              placeholder="配套负面提示词（可选）..."
              className="w-full px-3 py-2 rounded-lg bg-surface-subtle border border-border-subtle text-xs font-mono text-ink-primary"
            />
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-3 py-1.5 rounded-lg bg-surface-subtle text-xs text-ink-secondary"
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleSaveItem}
              className="px-4 py-1.5 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-medium"
            >
              保存
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto p-6">
        {tab === 'styles' && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {(library?.stylePresets ?? [])
              .filter((s) => !qLower || `${s.name} ${s.modelFamily} ${s.positive}`.toLowerCase().includes(qLower))
              .map((style) => (
                <div key={style.id} className="rounded-xl bg-panel border border-border-subtle p-4 flex flex-col gap-3">
                  {style.coverUrl && (
                    <img
                      src={style.coverUrl}
                      alt={style.name}
                      className="w-full h-36 object-cover rounded-lg bg-surface-subtle"
                    />
                  )}
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-ink-primary">{style.name}</div>
                      <span className="inline-block mt-0.5 text-[11px] px-2 py-0.5 rounded bg-surface-subtle text-ink-muted">
                        {style.modelFamily}
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={async () => {
                          await api.saveStylePreset({ ...style, favorite: !style.favorite });
                          await loadAll();
                        }}
                        className={`p-1.5 rounded-lg hover:bg-surface-hover ${style.favorite ? 'text-rose-500' : 'text-ink-muted'}`}
                        title="收藏画风"
                      >
                        <Heart className={`w-3.5 h-3.5 ${style.favorite ? 'fill-current' : ''}`} />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await api.deleteStylePreset(style.id);
                          await loadAll();
                          onNotify('已删除画风预设');
                        }}
                        className="p-1.5 rounded-lg hover:bg-rose-500/15 text-ink-muted hover:text-rose-500"
                        title="删除"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="text-xs font-mono text-ink-secondary bg-surface-subtle rounded-lg p-2.5 line-clamp-3">
                    {style.positive}
                  </div>
                  <div className="mt-auto flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => onApplyStyle(style.positive, style.negative)}
                      className="flex-1 px-3 py-1.5 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-medium"
                    >
                      应用到当前工作流
                    </button>
                    <button
                      type="button"
                      onClick={() => { navigator.clipboard.writeText(style.positive); onNotify('已复制画风正面词'); }}
                      className="p-1.5 rounded-lg bg-surface-subtle hover:bg-surface-hover border border-border-subtle text-ink-secondary"
                      title="复制"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
          </div>
        )}

        {(tab === 'positive' || tab === 'negative') && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {((tab === 'positive' ? library?.positivePresets : library?.negativePresets) ?? [])
              .filter((p) => !qLower || `${p.name} ${p.category} ${p.prompt}`.toLowerCase().includes(qLower))
              .map((item) => (
                <div key={item.id} className="rounded-xl bg-panel border border-border-subtle p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-ink-primary">{item.name}</span>
                      <span className="text-[11px] px-2 py-0.5 rounded bg-surface-subtle text-ink-muted">{item.category}</span>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        if (tab === 'positive') await api.deletePositivePreset(item.id);
                        else await api.deleteNegativePreset(item.id);
                        await loadAll();
                        onNotify('已删除预设');
                      }}
                      className="p-1.5 rounded hover:bg-rose-500/15 text-ink-muted hover:text-rose-500"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="text-xs font-mono text-ink-secondary bg-surface-subtle rounded-lg p-2.5 break-all">
                    {item.prompt}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => (tab === 'positive' ? onApplyPositive(item.prompt, 'append') : onApplyNegative(item.prompt, 'append'))}
                      className="px-3 py-1.5 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-medium"
                    >
                      追加到提示词
                    </button>
                    <button
                      type="button"
                      onClick={() => (tab === 'positive' ? onApplyPositive(item.prompt, 'replace') : onApplyNegative(item.prompt, 'replace'))}
                      className="px-3 py-1.5 rounded-lg bg-surface-subtle hover:bg-surface-hover border border-border-subtle text-xs text-ink-primary"
                    >
                      替换覆盖
                    </button>
                    <button
                      type="button"
                      onClick={() => { navigator.clipboard.writeText(item.prompt); onNotify('已复制到剪贴板'); }}
                      className="ml-auto p-1.5 rounded-lg bg-surface-subtle hover:bg-surface-hover text-ink-secondary"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
          </div>
        )}

        {tab === 'codex' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                value={codexBook}
                onChange={(e) => setCodexBook(e.target.value)}
                className="px-3 py-1.5 rounded-lg bg-panel border border-border-subtle text-ink-primary"
              >
                <option value="all">全部法典</option>
                {(codex?.books ?? []).map((b) => (
                  <option key={b.id} value={b.id}>{b.title}</option>
                ))}
              </select>
              <select
                value={codexCat}
                onChange={(e) => setCodexCat(e.target.value)}
                className="px-3 py-1.5 rounded-lg bg-panel border border-border-subtle text-ink-primary"
              >
                {Object.entries(CODEX_CATEGORIES).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
              <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-panel border border-border-subtle text-ink-secondary cursor-pointer">
                <input type="checkbox" checked={showAdult} onChange={(e) => setShowAdult(e.target.checked)} />
                显示进阶/成人分册
              </label>
              <a
                href="https://nai4.top/"
                target="_blank"
                rel="noreferrer"
                className="ml-auto inline-flex items-center gap-1 text-accent hover:underline"
              >
                访问 nai4.top 原站
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {filteredCodex.slice(0, 120).map((entry) => (
                <div key={entry.id} className="rounded-xl bg-panel border border-border-subtle p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-ink-primary truncate">{entry.title}</div>
                      <div className="text-[11px] text-ink-muted truncate">
                        {(() => {
                          const catLabel = CODEX_CATEGORIES[entry.category] ?? entry.category;
                          return entry.section === catLabel ? entry.section : `${entry.section} · ${catLabel}`;
                        })()}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onApplyPositive(entry.prompt, 'append')}
                        className="px-2.5 py-1 rounded-md bg-accent/15 hover:bg-accent/25 text-accent text-[11px] font-medium"
                      >
                        插入
                      </button>
                      <button
                        type="button"
                        onClick={() => { navigator.clipboard.writeText(entry.prompt); onNotify(`已复制：${entry.title}`); }}
                        className="p-1.5 rounded-md bg-surface-subtle hover:bg-surface-hover text-ink-secondary"
                        title="复制提示词"
                      >
                        <Copy className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                  <div className="text-xs font-mono text-ink-secondary bg-surface-subtle rounded-lg p-2 break-words whitespace-pre-wrap">
                    {entry.prompt}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
