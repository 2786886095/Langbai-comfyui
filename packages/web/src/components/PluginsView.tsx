import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Puzzle, Search, RefreshCw, Download, CheckCircle2, Layers } from 'lucide-react';
import { api } from '../lib/api';

interface PluginsViewProps {
  objectInfoCount: number;
  onToast: (msg: string) => void;
}

export const PluginsView: React.FC<PluginsViewProps> = ({ objectInfoCount, onToast }) => {
  const [search, setSearch] = useState('');
  const [nodes, setNodes] = useState<
    Array<{
      name: string;
      display_name?: string;
      category?: string;
      python_module?: string;
      description?: string;
    }>
  >([]);
  const [loading, setLoading] = useState(false);
  const [repoUrl, setRepoUrl] = useState('');

  const loadNodes = async (q = search, refresh = false) => {
    setLoading(true);
    try {
      const res = await api.searchNodes(q, refresh);
      setNodes(res.nodes);
    } catch {
      setNodes([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadNodes('');
  }, [objectInfoCount]);

  const handleInstallNode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!repoUrl.trim()) return;
    try {
      await api.runKernelTask('install-node', repoUrl.trim());
      setRepoUrl('');
      onToast('已启动自定义插件安装任务，可在「实例与 Colab」查看日志');
    } catch (err) {
      onToast(`安装失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  return (
    <div className="space-y-4">
      <div className="studio-card p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-mono text-zinc-500">
            <Layers className="w-3.5 h-3.5" />
            UNIVERSAL WORKFLOW-TO-UI COMPILER
          </div>
          <h2 className="text-sm font-semibold">自动发现并适配所有第三方作者插件节点</h2>
          <p className="text-xs text-zinc-500 leading-relaxed">
            工作台动态拉取 ComfyUI 的 <code className="font-mono">/object_info</code> 节点协议，自动推断任意插件的控件类型，默认折叠收纳不干扰主界面，并支持任意参数一键置顶到极简模式。
          </p>
        </div>

        <form onSubmit={handleInstallNode} className="flex flex-col sm:flex-row gap-2 shrink-0">
          <input
            type="url"
            value={repoUrl}
            onChange={(e) => setRepoUrl(e.target.value)}
            placeholder="输入插件 GitHub URL 安装..."
            className="w-80 rounded-lg border bg-zinc-50 dark:bg-obsidian-850 px-3 py-1.5 text-xs font-mono focus:border-blue-500 focus:outline-none"
          />
          <motion.button
            whileTap={{ scale: 0.97 }}
            type="submit"
            className="btn-primary inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium"
          >
            <Download className="w-3.5 h-3.5" />
            安装插件
          </motion.button>
        </form>
      </div>

      <div className="flex items-center gap-2.5">
        <div className="relative flex-1">
          <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              void loadNodes(e.target.value);
            }}
            placeholder="搜索已加载节点名、插件包、分类..."
            className="w-full rounded-lg border bg-white dark:bg-obsidian-900 pl-9 pr-3 py-2 text-xs focus:border-zinc-500 focus:outline-none"
          />
        </div>
        <button
          onClick={() => void loadNodes(search, true)}
          className="btn-secondary inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          同步 /object_info ({objectInfoCount})
        </button>
      </div>

      {nodes.length === 0 ? (
        <div className="studio-card p-10 text-center space-y-2">
          <Puzzle className="w-7 h-7 text-zinc-400 mx-auto" />
          <div className="text-sm font-medium">尚未同步到在线 /object_info</div>
          <p className="text-xs text-zinc-500 max-w-md mx-auto">
            启动本机 ComfyUI 或接入远程 / Colab 实例后点击「同步 /object_info」即可浏览全部核心与第三方节点。离线时工作台依然会自动从工作流 JSON 推断控件。
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {nodes.map((n) => (
            <div
              key={n.name}
              className="studio-card p-3.5 space-y-1.5 hover:border-zinc-400 dark:hover:border-zinc-600 transition-colors"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold truncate">{n.display_name || n.name}</span>
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              </div>
              <div className="text-[11px] font-mono text-zinc-400 truncate">{n.name}</div>
              <div className="flex items-center justify-between text-[10px] pt-1">
                <span className="rounded bg-zinc-100 dark:bg-zinc-800 px-1.5 py-0.5 text-zinc-500 truncate max-w-[140px]">
                  {n.category || 'General'}
                </span>
                <span className="font-mono text-zinc-500 truncate max-w-[120px]">
                  {n.python_module || 'core'}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
