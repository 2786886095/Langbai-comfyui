import React, { useRef, useState } from 'react';
import {
  Search,
  Upload,
  Play,
  Copy,
  Download,
  Trash2,
  CheckCircle2,
  FileJson,
  Pencil,
  Check,
} from 'lucide-react';
import { extractComfyMetadataFromPng, type WorkflowRecord } from '@langbai/core';
import { api } from '../lib/api';

interface WorkflowsViewProps {
  workflows: WorkflowRecord[];
  activeWorkflowId: string;
  onActivateAndOpen: (id: string) => Promise<void>;
  onImportWorkflow: (name: string, json: unknown) => Promise<void>;
  onRefreshState: () => Promise<void>;
  onToast: (msg: string) => void;
}

export const WorkflowsView: React.FC<WorkflowsViewProps> = ({
  workflows,
  activeWorkflowId,
  onActivateAndOpen,
  onImportWorkflow,
  onRefreshState,
  onToast,
}) => {
  const [search, setSearch] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const filtered = workflows.filter((w) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      w.name.toLowerCase().includes(q) ||
      w.description.toLowerCase().includes(q) ||
      w.tags.some((t) => t.toLowerCase().includes(q))
    );
  });

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      if (file.name.toLowerCase().endsWith('.png')) {
        const meta = extractComfyMetadataFromPng(new Uint8Array(await file.arrayBuffer()));
        const raw = meta.prompt || meta.workflow;
        if (!raw) throw new Error('PNG 中未发现 ComfyUI 工作流元数据');
        await onImportWorkflow(file.name.replace(/\.png$/i, ''), raw);
      } else {
        const parsed = JSON.parse(await file.text());
        await onImportWorkflow(file.name.replace(/\.json$/i, ''), parsed);
      }
    } catch (err) {
      onToast(`导入失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      e.target.value = '';
    }
  };

  const commitRename = async (id: string) => {
    if (editingName.trim()) {
      await api.updateWorkflowMeta(id, { name: editingName.trim() });
      await onRefreshState();
      onToast('已重命名工作流');
    }
    setEditingId(null);
  };

  const handleExport = (wf: WorkflowRecord) => {
    const blob = new Blob([JSON.stringify(wf.prompt, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${wf.name}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-zinc-900 dark:text-[#F3F4F6]">工作流库</h2>
          <p className="text-xs text-zinc-600 dark:text-[#B4B8C4]">
            管理所有 ComfyUI 工作流（支持 API 格式与原生连线图 JSON 自动编译）
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-zinc-500 dark:text-[#9AA1B2] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索工作流名称或标签..."
              className="w-60 rounded-md border border-zinc-300 dark:border-obsidian-700 bg-white dark:bg-obsidian-850 pl-9 pr-3 py-1.5 text-xs text-zinc-900 dark:text-[#F3F4F6] focus:border-blue-500 focus:outline-none"
            />
          </div>

          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json,.png,image/png"
            onChange={handleImport}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="btn-primary rounded-md px-3.5 py-1.5 text-xs font-medium inline-flex items-center gap-1.5"
          >
            <Upload className="w-3.5 h-3.5" />
            导入工作流 JSON
          </button>
        </div>
      </div>

      {/* Proper Table List View */}
      <div className="studio-card overflow-hidden">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b bg-zinc-50 dark:bg-obsidian-850 text-zinc-600 dark:text-[#B4B8C4]">
              <th className="py-2.5 px-4 font-medium whitespace-nowrap">工作流名称</th>
              <th className="py-2.5 px-4 font-medium whitespace-nowrap">标签</th>
              <th className="py-2.5 px-4 font-medium whitespace-nowrap">节点数</th>
              <th className="py-2.5 px-4 font-medium whitespace-nowrap">更新时间</th>
              <th className="py-2.5 px-4 font-medium text-right whitespace-nowrap">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-200 dark:divide-obsidian-700/70">
            {filtered.map((wf) => {
              const isActive = wf.id === activeWorkflowId;
              const nodeCount = Object.keys(wf.prompt).length;
              return (
                <tr
                  key={wf.id}
                  className={`transition-colors ${
                    isActive
                      ? 'bg-blue-500/8'
                      : 'hover:bg-zinc-50 dark:hover:bg-obsidian-850/70'
                  }`}
                >
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-2.5">
                      <FileJson className="w-4 h-4 text-blue-500 shrink-0" />
                      <div className="min-w-0">
                        <div className="font-semibold text-zinc-900 dark:text-[#F3F4F6] flex items-center gap-2">
                          {editingId === wf.id ? (
                            <div className="flex items-center gap-1.5">
                              <input
                                autoFocus
                                value={editingName}
                                onChange={(e) => setEditingName(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') void commitRename(wf.id);
                                  if (e.key === 'Escape') setEditingId(null);
                                }}
                                className="rounded border border-blue-500 bg-white dark:bg-obsidian-950 px-2 py-0.5 text-xs font-medium"
                              />
                              <button
                                type="button"
                                onClick={() => void commitRename(wf.id)}
                                className="btn-primary rounded p-1"
                                title="保存名称"
                              >
                                <Check className="w-3 h-3" />
                              </button>
                            </div>
                          ) : (
                            <>
                              <span>{wf.name}</span>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingId(wf.id);
                                  setEditingName(wf.name);
                                }}
                                className="text-zinc-400 hover:text-blue-500 p-0.5"
                                title="重命名工作流"
                              >
                                <Pencil className="w-3 h-3" />
                              </button>
                            </>
                          )}
                          {isActive && (
                            <span className="inline-flex items-center gap-1 rounded bg-blue-500/15 text-blue-600 dark:text-blue-400 px-1.5 py-0.5 text-[10px]">
                              <CheckCircle2 className="w-3 h-3" /> 当前使用
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-zinc-500 dark:text-[#9AA1B2] truncate max-w-xl mt-0.5">
                          {wf.description}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="py-3 px-4">
                    <div className="flex flex-wrap gap-1">
                      {wf.tags.map((t) => (
                        <span
                          key={t}
                          className="rounded bg-zinc-200/80 dark:bg-obsidian-800 px-2 py-0.5 text-[11px] font-mono text-zinc-700 dark:text-[#C2C7D4]"
                        >
                          {t}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="py-3 px-4 font-mono text-zinc-700 dark:text-[#D5D9E4]">
                    {nodeCount}
                  </td>
                  <td className="py-3 px-4 font-mono text-zinc-500 dark:text-[#9AA1B2]">
                    {new Date(wf.updatedAt).toLocaleString()}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void onActivateAndOpen(wf.id)}
                        className="btn-primary rounded px-2.5 py-1 text-xs inline-flex items-center gap-1"
                      >
                        <Play className="w-3 h-3 fill-current" />
                        打开
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await api.duplicateWorkflow(wf.id);
                          await onRefreshState();
                          onToast(`已复制工作流：${wf.name}`);
                        }}
                        className="btn-secondary rounded p-1.5"
                        title="复制副本"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleExport(wf)}
                        className="btn-secondary rounded p-1.5"
                        title="导出 JSON"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                      {workflows.length > 1 && (
                        <button
                          type="button"
                          onClick={async () => {
                            await api.deleteWorkflow(wf.id);
                            await onRefreshState();
                            onToast('已删除工作流');
                          }}
                          className="btn-secondary rounded p-1.5 hover:text-rose-500"
                          title="删除"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
