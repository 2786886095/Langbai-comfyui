import React, { useEffect, useState } from 'react';
import { Search, RefreshCw, HardDrive, Cloud, FolderOpen, Box } from 'lucide-react';
import { api } from '../lib/api';

interface ModelsViewProps {
  onToast: (msg: string) => void;
}

export const ModelsView: React.FC<ModelsViewProps> = ({ onToast }) => {
  const [loading, setLoading] = useState(false);
  const [category, setCategory] = useState('all');
  const [search, setSearch] = useState('');
  const [data, setData] = useState<{
    modelsRoot: string;
    total: number;
    categories: Array<{ id: string; label: string }>;
    models: Array<{
      name: string;
      category: string;
      categoryLabel: string;
      source: 'local-disk' | 'comfy-api';
      sizeMb?: number;
      path?: string;
    }>;
  } | null>(null);

  const loadModels = async () => {
    setLoading(true);
    try {
      const res = await api.getModels();
      setData(res);
    } catch (err) {
      onToast(`扫描模型失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadModels();
  }, []);

  const filtered = (data?.models ?? []).filter((m) => {
    if (category !== 'all' && m.category !== category) return false;
    if (search.trim() && !m.name.toLowerCase().includes(search.trim().toLowerCase())) return false;
    return true;
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-zinc-900 dark:text-[#F3F4F6]">模型库管理</h2>
          <p className="text-xs text-zinc-600 dark:text-[#B4B8C4] font-mono">
            自动汇总本机托管目录与当前在线 ComfyUI 的全部模型 ({data?.total ?? 0} 个)
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-zinc-500 dark:text-[#9AA1B2] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索模型文件名..."
              className="w-60 rounded-md border border-zinc-300 dark:border-obsidian-700 bg-white dark:bg-obsidian-850 pl-9 pr-3 py-1.5 text-xs text-zinc-900 dark:text-[#F3F4F6] focus:border-blue-500 focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => void loadModels()}
            className="btn-secondary rounded-md px-3 py-1.5 text-xs font-medium inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            重新扫描
          </button>
        </div>
      </div>

      {/* Category Filter Tabs */}
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => setCategory('all')}
          className={`rounded-md px-3 py-1.5 text-xs font-medium border transition-colors ${
            category === 'all'
              ? 'border-blue-500 bg-blue-500/15 text-blue-600 dark:text-blue-300'
              : 'btn-secondary'
          }`}
        >
          全部 ({data?.total ?? 0})
        </button>
        {(data?.categories ?? []).map((c) => {
          const count = (data?.models ?? []).filter((m) => m.category === c.id).length;
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => setCategory(c.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium border transition-colors ${
                category === c.id
                  ? 'border-blue-500 bg-blue-500/15 text-blue-600 dark:text-blue-300'
                  : 'btn-secondary'
              }`}
            >
              {c.label} ({count})
            </button>
          );
        })}
      </div>

      {/* Models Table */}
      <div className="studio-card overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <FolderOpen className="w-7 h-7 text-zinc-400 mx-auto" />
            <div className="text-sm font-medium text-zinc-800 dark:text-[#E5E8F0]">
              当前分类下未扫描到模型文件
            </div>
            <p className="text-xs text-zinc-500 dark:text-[#9AA1B2] max-w-md mx-auto">
              连接运行中的本机 / 远程 / Colab ComfyUI 后会自动列出远端全部模型；或在「实例与 Colab」中下载安装托管内核并放入模型文件。
            </p>
          </div>
        ) : (
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b bg-zinc-50 dark:bg-obsidian-850 text-zinc-600 dark:text-[#B4B8C4]">
                <th className="py-2.5 px-4 font-medium">模型文件名</th>
                <th className="py-2.5 px-4 font-medium">分类</th>
                <th className="py-2.5 px-4 font-medium">来源</th>
                <th className="py-2.5 px-4 font-medium text-right">体积</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-obsidian-700/70">
              {filtered.map((m) => (
                <tr
                  key={`${m.category}-${m.name}`}
                  className="hover:bg-zinc-50 dark:hover:bg-obsidian-850/70"
                >
                  <td className="py-2.5 px-4 font-mono text-zinc-900 dark:text-[#F3F4F6] flex items-center gap-2">
                    <Box className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                    {m.name}
                  </td>
                  <td className="py-2.5 px-4 text-zinc-600 dark:text-[#C2C7D4]">
                    {m.categoryLabel}
                  </td>
                  <td className="py-2.5 px-4">
                    <span className="inline-flex items-center gap-1 rounded bg-zinc-200/80 dark:bg-obsidian-800 px-2 py-0.5 text-[11px] font-mono text-zinc-700 dark:text-[#C2C7D4]">
                      {m.source === 'local-disk' ? (
                        <>
                          <HardDrive className="w-3 h-3" /> 本地磁盘
                        </>
                      ) : (
                        <>
                          <Cloud className="w-3 h-3" /> ComfyUI 实例
                        </>
                      )}
                    </span>
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono text-zinc-600 dark:text-[#C2C7D4]">
                    {m.sizeMb ? `${(m.sizeMb / 1024).toFixed(2)} GB` : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};
