import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  Calendar,
  FolderPlus,
  Heart,
  Image as ImageIcon,
  Pencil,
  RotateCcw,
  Search,
  Trash2,
  CheckSquare,
  Square,
  Maximize2,
} from 'lucide-react';
import type { ExecutionJob } from '@langbai/core';
import { api } from '../lib/api';

interface Props {
  jobs: ExecutionJob[];
  onReuseJob: (jobId: string) => Promise<void>;
  onDeleteJob: (jobId: string) => Promise<void>;
  onOpenLightbox: (jobId: string) => void;
  onNotify: (msg: string) => void;
}

export const WorksView: React.FC<Props> = ({
  jobs,
  onReuseJob,
  onDeleteJob,
  onOpenLightbox,
  onNotify,
}) => {
  const [groups, setGroups] = useState<Array<{ id: string; name: string; createdAt: string }>>([]);
  const [workMeta, setWorkMeta] = useState<Record<string, { favorite?: boolean; groupId?: string; customName?: string }>>({});
  const [filterMode, setFilterMode] = useState<'all' | 'favorites' | string>('all');
  const [dateFilter, setDateFilter] = useState<'all' | 'today' | '7d'>('all');
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [exportingZip, setExportingZip] = useState(false);

  const [newGroupName, setNewGroupName] = useState('');
  const [renamingGroupId, setRenamingGroupId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');

  const loadLibrary = async () => {
    try {
      const lib = await api.getLibrary();
      setGroups(lib.workGroups);
      setWorkMeta(lib.workMeta);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void loadLibrary();
  }, []);

  const worksWithImages = useMemo(() => jobs.filter((j) => j.outputs.length > 0), [jobs]);

  const filteredWorks = useMemo(() => {
    const now = Date.now();
    const q = search.trim().toLowerCase();
    return worksWithImages.filter((job) => {
      const meta = workMeta[job.id] ?? {};
      const isFav = Boolean(meta.favorite ?? job.favorite);
      if (filterMode === 'favorites' && !isFav) return false;
      if (filterMode !== 'all' && filterMode !== 'favorites' && meta.groupId !== filterMode) return false;
      if (dateFilter === 'today' && now - job.startedAt > 24 * 3600 * 1000) return false;
      if (dateFilter === '7d' && now - job.startedAt > 7 * 24 * 3600 * 1000) return false;
      if (q) {
        const hay = `${job.workflowName} ${meta.customName ?? ''} ${job.outputs[0]?.filename ?? ''} ${(job.paramsSummary ?? []).map((p) => p.value).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [worksWithImages, workMeta, filterMode, dateFilter, search]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleToggleFavorite = async (job: ExecutionJob) => {
    const cur = Boolean(workMeta[job.id]?.favorite ?? job.favorite);
    await api.updateWorkMeta(job.id, { favorite: !cur });
    await loadLibrary();
  };

  const handleAssignGroup = async (jobId: string, groupId: string) => {
    await api.updateWorkMeta(jobId, { groupId });
    await loadLibrary();
    onNotify(groupId ? '已移入分组' : '已移出分组');
  };

  const handleCreateGroup = async () => {
    if (!newGroupName.trim()) return;
    await api.createWorkGroup(newGroupName.trim());
    setNewGroupName('');
    await loadLibrary();
    onNotify('已新建作品分组');
  };

  const handleExportZip = async () => {
    const targetIds = selectedIds.size > 0 ? Array.from(selectedIds) : filteredWorks.map((j) => j.id);
    if (targetIds.length === 0) {
      onNotify('当前没有可导出的作品');
      return;
    }
    setExportingZip(true);
    try {
      const res = await fetch('/api/works/export-zip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jobIds: targetIds }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'ZIP 导出失败');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `langbai-works-${Date.now()}.zip`;
      a.click();
      URL.revokeObjectURL(url);
      onNotify(`已打包导出 ${targetIds.length} 条作品 ZIP`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'ZIP 导出失败');
    } finally {
      setExportingZip(false);
    }
  };

  return (
    <div className="h-full flex bg-canvas overflow-hidden">
      {/* Left Group Sidebar */}
      <aside className="w-56 border-r border-border-subtle bg-panel flex flex-col p-3 gap-3 shrink-0">
        <div className="text-xs font-bold text-ink-primary px-1">作品与收藏管理</div>

        <div className="space-y-1">
          <button
            type="button"
            onClick={() => setFilterMode('all')}
            className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-medium ${
              filterMode === 'all' ? 'bg-accent/15 text-accent' : 'text-ink-secondary hover:bg-surface-hover'
            }`}
          >
            <span className="inline-flex items-center gap-2"><ImageIcon className="w-3.5 h-3.5" />全部作品</span>
            <span className="font-mono text-[11px]">{worksWithImages.length}</span>
          </button>
          <button
            type="button"
            onClick={() => setFilterMode('favorites')}
            className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-medium ${
              filterMode === 'favorites' ? 'bg-rose-500/15 text-rose-500' : 'text-ink-secondary hover:bg-surface-hover'
            }`}
          >
            <span className="inline-flex items-center gap-2"><Heart className="w-3.5 h-3.5" />我的收藏</span>
            <span className="font-mono text-[11px]">
              {worksWithImages.filter((j) => Boolean(workMeta[j.id]?.favorite ?? j.favorite)).length}
            </span>
          </button>
        </div>

        <div className="border-t border-border-subtle pt-2.5 flex-1 overflow-y-auto space-y-1">
          <div className="text-[11px] font-semibold text-ink-muted px-1 mb-1">自定义分组</div>
          {groups.map((grp) => (
            <div
              key={grp.id}
              className={`group flex items-center justify-between gap-1 px-2.5 py-1.5 rounded-lg text-xs ${
                filterMode === grp.id ? 'bg-accent/15 text-accent font-medium' : 'text-ink-secondary hover:bg-surface-hover'
              }`}
            >
              {renamingGroupId === grp.id ? (
                <input
                  autoFocus
                  value={renameText}
                  onChange={(e) => setRenameText(e.target.value)}
                  onBlur={async () => {
                    if (renameText.trim()) await api.renameWorkGroup(grp.id, renameText.trim());
                    setRenamingGroupId(null);
                    await loadLibrary();
                  }}
                  onKeyDown={async (e) => {
                    if (e.key === 'Enter') {
                      if (renameText.trim()) await api.renameWorkGroup(grp.id, renameText.trim());
                      setRenamingGroupId(null);
                      await loadLibrary();
                    }
                  }}
                  className="flex-1 bg-panel border border-accent rounded px-1.5 py-0.5 text-xs text-ink-primary"
                />
              ) : (
                <button
                  type="button"
                  onClick={() => setFilterMode(grp.id)}
                  className="flex-1 text-left truncate"
                >
                  {grp.name}
                </button>
              )}
              <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => { setRenamingGroupId(grp.id); setRenameText(grp.name); }}
                  className="p-1 hover:text-ink-primary"
                  title="重命名"
                >
                  <Pencil className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await api.deleteWorkGroup(grp.id);
                    if (filterMode === grp.id) setFilterMode('all');
                    await loadLibrary();
                    onNotify('已删除分组');
                  }}
                  className="p-1 hover:text-rose-500"
                  title="删除分组"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            </div>
          ))}
        </div>

        {/* Create new group */}
        <div className="pt-2 border-t border-border-subtle flex gap-1.5">
          <input
            value={newGroupName}
            onChange={(e) => setNewGroupName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') void handleCreateGroup(); }}
            placeholder="新建分组名..."
            className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-surface-subtle border border-border-subtle text-xs text-ink-primary"
          />
          <button
            type="button"
            onClick={handleCreateGroup}
            className="p-1.5 rounded-lg bg-accent hover:bg-accent-hover text-white shrink-0"
            title="新建分组"
          >
            <FolderPlus className="w-3.5 h-3.5" />
          </button>
        </div>
      </aside>

      {/* Main Gallery Area */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Toolbar */}
        <div className="px-5 py-3 border-b border-border-subtle bg-panel flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 flex-1 min-w-[220px]">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-3.5 h-3.5 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="搜索工作流名、提示词或文件名..."
                className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-surface-subtle border border-border-subtle text-xs text-ink-primary focus:outline-none focus:border-accent"
              />
            </div>

            <div className="inline-flex items-center gap-1 rounded-lg bg-surface-subtle border border-border-subtle p-0.5 text-xs">
              <Calendar className="w-3.5 h-3.5 text-ink-muted ml-1.5" />
              {[
                { id: 'all', label: '全部' },
                { id: 'today', label: '今天' },
                { id: '7d', label: '近7天' },
              ].map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => setDateFilter(d.id as typeof dateFilter)}
                  className={`px-2 py-1 rounded-md text-[11px] font-medium ${
                    dateFilter === d.id ? 'bg-panel text-accent shadow-xs' : 'text-ink-secondary'
                  }`}
                >
                  {d.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {selectedIds.size > 0 && (
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                className="px-2.5 py-1.5 rounded-lg bg-surface-subtle text-xs text-ink-secondary"
              >
                取消选中 ({selectedIds.size})
              </button>
            )}
            <button
              type="button"
              disabled={exportingZip || filteredWorks.length === 0}
              onClick={handleExportZip}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-45 text-white text-xs font-medium"
            >
              <Archive className="w-3.5 h-3.5" />
              {exportingZip ? '打包中...' : selectedIds.size > 0 ? `导出选中 (${selectedIds.size}) ZIP` : '整组导出 ZIP'}
            </button>
          </div>
        </div>

        {/* Grid */}
        <div className="flex-1 overflow-y-auto p-5">
          {filteredWorks.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-ink-muted gap-2">
              <ImageIcon className="w-10 h-10 opacity-40" />
              <div className="text-sm font-medium text-ink-secondary">当前筛选下暂无已生成作品</div>
              <div className="text-xs">在创作台生成图片后，将自动收录至此并支持分组、收藏与 ZIP 导出</div>
            </div>
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
              {filteredWorks.map((job) => {
                const img = job.outputs[0];
                const meta = workMeta[job.id] ?? {};
                const isFav = Boolean(meta.favorite ?? job.favorite);
                const selected = selectedIds.has(job.id);
                return (
                  <div
                    key={job.id}
                    className={`group rounded-xl bg-panel border overflow-hidden flex flex-col transition-all ${
                      selected ? 'border-accent ring-2 ring-accent/25' : 'border-border-subtle hover:border-accent/50'
                    }`}
                  >
                    <div className="relative aspect-square bg-surface-subtle overflow-hidden">
                      <img
                        src={img.url}
                        alt={img.filename}
                        onClick={() => onOpenLightbox(job.id)}
                        className="w-full h-full object-cover cursor-pointer group-hover:scale-[1.02] transition-transform duration-200"
                      />
                      <button
                        type="button"
                        onClick={() => toggleSelect(job.id)}
                        className="absolute top-2 left-2 p-1 rounded-md bg-black/55 text-white hover:bg-black/80"
                        title="勾选批量导出"
                      >
                        {selected ? <CheckSquare className="w-3.5 h-3.5 text-accent" /> : <Square className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleToggleFavorite(job)}
                        className={`absolute top-2 right-2 p-1.5 rounded-full bg-black/55 hover:bg-black/80 ${
                          isFav ? 'text-rose-400' : 'text-white/80'
                        }`}
                        title="收藏"
                      >
                        <Heart className={`w-3.5 h-3.5 ${isFav ? 'fill-current' : ''}`} />
                      </button>
                    </div>

                    <div className="p-2.5 space-y-2 text-xs">
                      <div className="font-medium text-ink-primary truncate">{meta.customName || job.workflowName}</div>
                      <div className="flex items-center justify-between gap-1 text-[11px] text-ink-muted">
                        <span className="truncate">{new Date(job.startedAt).toLocaleDateString()}</span>
                        <select
                          value={meta.groupId || ''}
                          onChange={(e) => void handleAssignGroup(job.id, e.target.value)}
                          className="max-w-[100px] bg-surface-subtle border border-border-subtle rounded px-1 py-0.5 text-[10px] text-ink-secondary"
                        >
                          <option value="">未分组</option>
                          {groups.map((g) => (
                            <option key={g.id} value={g.id}>{g.name}</option>
                          ))}
                        </select>
                      </div>
                      <div className="flex items-center gap-1 pt-1 border-t border-border-subtle/70">
                        <button
                          type="button"
                          onClick={() => onOpenLightbox(job.id)}
                          className="flex-1 inline-flex items-center justify-center gap-1 py-1 rounded bg-surface-subtle hover:bg-surface-hover text-[11px] text-ink-primary"
                        >
                          <Maximize2 className="w-3 h-3" /> 大图
                        </button>
                        <button
                          type="button"
                          onClick={() => void onReuseJob(job.id)}
                          className="flex-1 inline-flex items-center justify-center gap-1 py-1 rounded bg-accent/15 hover:bg-accent/25 text-[11px] text-accent font-medium"
                        >
                          <RotateCcw className="w-3 h-3" /> 复用
                        </button>
                        <button
                          type="button"
                          onClick={() => void onDeleteJob(job.id)}
                          className="p-1 rounded hover:bg-rose-500/15 text-ink-muted hover:text-rose-500"
                          title="删除记录"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
