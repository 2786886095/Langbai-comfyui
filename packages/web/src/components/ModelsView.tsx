import React, { useEffect, useState } from 'react';
import {
  Search,
  RefreshCw,
  HardDrive,
  Cloud,
  FolderOpen,
  Box,
  Download,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { api } from '../lib/api';

interface ModelsViewProps {
  onToast: (msg: string) => void;
}

const POPULAR_MODELS = [
  {
    name: 'Flux.1 Dev (FP8)',
    filename: 'flux1-dev-fp8.safetensors',
    targetDir: 'diffusion_models',
    url: 'https://huggingface.co/Comfy-Org/flux1-dev/resolve/main/flux1-dev-fp8.safetensors',
  },
  {
    name: 'Flux.1 Schnell (FP8)',
    filename: 'flux1-schnell-fp8.safetensors',
    targetDir: 'diffusion_models',
    url: 'https://huggingface.co/Comfy-Org/flux1-schnell/resolve/main/flux1-schnell-fp8.safetensors',
  },
  {
    name: 'T5-XXL Text Encoder (FP8)',
    filename: 't5xxl_fp8_e4m3fn.safetensors',
    targetDir: 'text_encoders',
    url: 'https://huggingface.co/comfyanonymous/flux_text_encoders/resolve/main/t5xxl_fp8_e4m3fn.safetensors',
  },
  {
    name: 'Flux VAE (ae.safetensors)',
    filename: 'ae.safetensors',
    targetDir: 'vae',
    url: 'https://huggingface.co/black-forest-labs/FLUX.1-schnell/resolve/main/ae.safetensors',
  },
];

export const ModelsView: React.FC<ModelsViewProps> = ({ onToast }) => {
  const [loading, setLoading] = useState(false);
  const [category, setCategory] = useState('all');
  const [search, setSearch] = useState('');
  const [dlUrl, setDlUrl] = useState('');
  const [dlDir, setDlDir] = useState('checkpoints');
  const [data, setData] = useState<Awaited<ReturnType<typeof api.getModels>> | null>(null);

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
    const timer = setInterval(() => {
      void api.getModels().then(setData).catch(() => {});
    }, 3000);
    return () => clearInterval(timer);
  }, []);

  const triggerDownload = async (url: string, targetDir: string, filename?: string) => {
    try {
      await api.downloadLocalModel(url, targetDir, filename);
      onToast(`已开始下载模型到本机 models/${targetDir}（自动遵循镜像加速设置）`);
      await loadModels();
    } catch (err) {
      onToast(`下载失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const filtered = (data?.models ?? []).filter((m) => {
    if (category !== 'all' && m.category !== category) return false;
    if (search.trim() && !m.name.toLowerCase().includes(search.trim().toLowerCase())) return false;
    return true;
  });

  const downloads = data?.downloads ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-zinc-900 dark:text-[#F3F4F6]">模型库管理</h2>
          <p className="text-xs text-zinc-600 dark:text-[#B4B8C4] font-mono">
            自动汇总本机托管目录与在线 ComfyUI 模型 ({data?.total ?? 0} 个) · 支持直链一键下载到本地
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

      {/* Local Model Downloader Bar + Quick Popular Models */}
      <div className="studio-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold flex items-center gap-1.5">
            <Download className="w-3.5 h-3.5 text-blue-500" />
            下载模型到本机目录（支持 HuggingFace 国内镜像自动改写）
          </span>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!dlUrl.trim()) return;
              await triggerDownload(dlUrl.trim(), dlDir);
              setDlUrl('');
            }}
            className="flex flex-wrap items-center gap-2"
          >
            <select
              value={dlDir}
              onChange={(e) => setDlDir(e.target.value)}
              className="rounded-md border border-zinc-300 dark:border-obsidian-700 bg-zinc-50 dark:bg-obsidian-850 px-2.5 py-1.5 text-xs font-mono"
            >
              <option value="checkpoints">checkpoints</option>
              <option value="diffusion_models">diffusion_models</option>
              <option value="loras">loras</option>
              <option value="vae">vae</option>
              <option value="text_encoders">text_encoders</option>
              <option value="controlnet">controlnet</option>
              <option value="upscale_models">upscale_models</option>
            </select>
            <input
              type="url"
              value={dlUrl}
              onChange={(e) => setDlUrl(e.target.value)}
              placeholder="粘贴 HuggingFace / Civitai 模型直链..."
              className="w-72 rounded-md border border-zinc-300 dark:border-obsidian-700 bg-zinc-50 dark:bg-obsidian-850 px-3 py-1.5 text-xs focus:border-blue-500 focus:outline-none"
            />
            <button type="submit" className="btn-primary rounded-md px-3.5 py-1.5 text-xs font-medium">
              开始下载
            </button>
          </form>
        </div>

        {/* Curated Quick-Download Presets */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-zinc-500 dark:text-[#9AA1B2]">常用推荐：</span>
          {POPULAR_MODELS.map((pm) => (
            <button
              key={pm.filename}
              type="button"
              onClick={() => void triggerDownload(pm.url, pm.targetDir, pm.filename)}
              className="btn-secondary rounded px-2.5 py-1 text-[11px] inline-flex items-center gap-1"
            >
              <Download className="w-3 h-3 text-blue-500" />
              {pm.name}
            </button>
          ))}
        </div>

        {/* Active Local Downloads Queue */}
        {downloads.length > 0 && (
          <div className="space-y-2 pt-2 border-t">
            {downloads.map((dl) => (
              <div
                key={dl.id}
                className="rounded-md border bg-zinc-50 dark:bg-obsidian-850 p-2.5 space-y-1.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    {dl.status === 'completed' ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                    ) : dl.status === 'failed' ? (
                      <AlertCircle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                    ) : (
                      <Download className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                    )}
                    <span className="font-mono font-medium truncate">{dl.filename}</span>
                    <span className="rounded bg-zinc-200 dark:bg-obsidian-800 px-1.5 py-0.5 text-[10px] font-mono">
                      models/{dl.targetDir}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-zinc-500 dark:text-[#9AA1B2] shrink-0">
                    {dl.status === 'completed'
                      ? '已完成'
                      : dl.status === 'failed'
                      ? `失败: ${dl.error}`
                      : `${dl.progress}% · ${dl.speedMbps} MB/s`}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-zinc-200 dark:bg-obsidian-700 overflow-hidden">
                  <div
                    style={{ width: `${dl.progress}%` }}
                    className={`h-full transition-all ${
                      dl.status === 'completed'
                        ? 'bg-emerald-500'
                        : dl.status === 'failed'
                        ? 'bg-rose-500'
                        : 'bg-blue-500'
                    }`}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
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
              可直接在上方点击常用模型一键下载，或连接在线 ComfyUI / 配置外部共享模型目录。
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
