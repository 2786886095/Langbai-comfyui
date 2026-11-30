import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Cloud,
  Server,
  Monitor,
  Plus,
  RefreshCw,
  Download,
  Power,
  Play,
  Square,
  Wrench,
  Clock,
  Flame,
  Cpu,
  HardDrive,
  CheckCircle2,
  AlertTriangle,
  Trash2,
} from 'lucide-react';
import type { ColabTelemetry, ComfyInstance, KernelSettings, KernelTaskProgress } from '@langbai/core';
import { api } from '../lib/api';
import { SearchableSelect } from './SearchableSelect';

interface InstancesViewProps {
  instances: ComfyInstance[];
  activeInstanceId: string;
  colabTelemetry: ColabTelemetry | null;
  kernelTask: KernelTaskProgress | null;
  kernelSettings: KernelSettings;
  managedRunning: boolean;
  onRefreshState: () => Promise<void>;
  onToast: (msg: string) => void;
}

let cachedKernelInfo: {
  installed: boolean;
  hasVenv: boolean;
  hasManager: boolean;
  customNodesCount: number;
  path: string;
} | null = null;
let cachedColabStats: ColabTelemetry | null = null;

function formatDuration(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const InstancesView: React.FC<InstancesViewProps> = ({
  instances,
  activeInstanceId,
  colabTelemetry,
  kernelTask,
  kernelSettings,
  managedRunning,
  onRefreshState,
  onToast,
}) => {
  const [extraName, setExtraName] = useState('');
  const [extraPath, setExtraPath] = useState('');
  const [kernelInfo, setKernelInfo] = useState<{
    installed: boolean;
    hasVenv: boolean;
    hasManager: boolean;
    customNodesCount: number;
    path: string;
  } | null>(cachedKernelInfo);

  const [showAddModal, setShowAddModal] = useState(false);
  const [newName, setNewName] = useState('');
  const [newUrl, setNewUrl] = useState('http://127.0.0.1:8188');
  const [newType, setNewType] = useState<ComfyInstance['type']>('remote');
  const [newBridgeUrl, setNewBridgeUrl] = useState('');
  const [newColabCredits, setNewColabCredits] = useState(100);
  const [newColabRate, setNewColabRate] = useState(13.08);
  const [newColabGpu, setNewColabGpu] = useState<'T4' | 'L4' | 'A100-40GB' | 'A100-80GB'>('A100-40GB');

  const [dlUrl, setDlUrl] = useState('');
  const [dlDir, setDlDir] = useState('checkpoints');
  const [confirmShutdown, setConfirmShutdown] = useState(false);

  const activeInstance =
    instances.find((i) => i.id === activeInstanceId) ?? instances[0];
  const colabInstance = activeInstance?.type === 'colab' ? activeInstance : undefined;

  const [colabEditUrl, setColabEditUrl] = useState(colabInstance?.url || '');
  const [colabEditBridge, setColabEditBridge] = useState(colabInstance?.colab?.bridgeUrl || '');
  const [remoteEditUrl, setRemoteEditUrl] = useState(
    activeInstance?.type === 'remote' || activeInstance?.type === 'local-external'
      ? activeInstance.url
      : ''
  );
  const [remoteEditAuth, setRemoteEditAuth] = useState(activeInstance?.authHeader || '');

  useEffect(() => {
    setColabEditUrl(colabInstance?.url || '');
    setColabEditBridge(colabInstance?.colab?.bridgeUrl || '');
    setRemoteEditUrl(activeInstance?.url || '');
    setRemoteEditAuth(activeInstance?.authHeader || '');
  }, [activeInstance?.id, activeInstance?.url, activeInstance?.authHeader, colabInstance?.colab?.bridgeUrl]);

  const [localColabStats, setLocalColabStats] = useState<ColabTelemetry | null>(
    colabTelemetry ?? cachedColabStats
  );

  useEffect(() => {
    if (colabTelemetry) {
      cachedColabStats = colabTelemetry;
      setLocalColabStats(colabTelemetry);
    }
  }, [colabTelemetry]);

  useEffect(() => {
    void api
      .getKernelStatus()
      .then((r) => {
        cachedKernelInfo = r.installation;
        setKernelInfo(r.installation);
      })
      .catch(() => {});
  }, [kernelTask?.status]);

  useEffect(() => {
    if (!colabInstance) return;
    const poll = () => {
      void api
        .getColabTelemetry(colabInstance.id)
        .then((s) => {
          cachedColabStats = s;
          setLocalColabStats(s);
        })
        .catch(() => {});
    };
    poll();
    const timer = setInterval(poll, 3000);
    return () => clearInterval(timer);
  }, [colabInstance?.id]);

  const handleCreateInstance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !newUrl.trim()) return;
    await api.createInstance({
      name: newName.trim(),
      url: newUrl.trim(),
      type: newType,
      colab:
        newType === 'colab'
          ? {
              bridgeUrl: newBridgeUrl.trim() || undefined,
              totalCredits: Number(newColabCredits),
              initialUsedCredits: 0,
              hourlyCreditRate: Number(newColabRate),
              gpuTier: newColabGpu,
              simulateIfDisconnected: true,
            }
          : undefined,
    });
    setShowAddModal(false);
    setNewName('');
    onToast('已添加新的 ComfyUI 实例');
    await onRefreshState();
  };

  const handleColabDownload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!colabInstance || !dlUrl.trim()) return;
    await api.colabDownload(colabInstance.id, dlUrl.trim(), dlDir);
    setDlUrl('');
    onToast('已下发模型下载任务到 Colab 机器');
    const updated = await api.getColabTelemetry(colabInstance.id);
    setLocalColabStats(updated);
  };

  const handleColabShutdown = async () => {
    if (!colabInstance) return;
    const res = await api.colabShutdown(colabInstance.id);
    setConfirmShutdown(false);
    onToast(res.message);
    const updated = await api.getColabTelemetry(colabInstance.id);
    setLocalColabStats(updated);
  };

  return (
    <div className="space-y-5">
      {/* SECTION 1: Connected Instances */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold tracking-tight">计算实例管理</h2>
            <p className="text-xs text-zinc-500">
              切换本机 ComfyUI、托管内核、远程服务器与 Google Colab 算力节点
            </p>
          </div>
          <motion.button
            whileTap={{ scale: 0.97 }}
            onClick={() => setShowAddModal(true)}
            className="btn-primary inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium"
          >
            <Plus className="w-3.5 h-3.5" />
            添加远程 / Colab 实例
          </motion.button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5">
          {instances.map((inst) => {
            const active = inst.id === activeInstanceId;
            return (
              <motion.div
                key={inst.id}
                layout
                className={`studio-card p-4 flex flex-col justify-between gap-4 transition-all ${
                  active ? 'border-zinc-900 dark:border-zinc-200' : ''
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="h-8 w-8 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-obsidian-950 flex items-center justify-center shrink-0">
                      {inst.type === 'colab' ? (
                        <Cloud className="w-4 h-4 text-zinc-600 dark:text-zinc-300" />
                      ) : inst.type === 'remote' ? (
                        <Server className="w-4 h-4 text-zinc-600 dark:text-zinc-300" />
                      ) : (
                        <Monitor className="w-4 h-4 text-zinc-600 dark:text-zinc-300" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold truncate" title={inst.name}>{inst.name}</div>
                      <div className="text-[11px] font-mono text-zinc-400 truncate">
                        {inst.url || (inst.type === 'colab' ? '云端 Colab（待绑定地址）' : '未配置地址')}
                      </div>
                    </div>
                  </div>

                  <span
                    className={`shrink-0 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-mono ${
                      inst.status === 'online'
                        ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                        : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-500'
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        inst.status === 'online' ? 'bg-emerald-500' : 'bg-zinc-400'
                      }`}
                    />
                    {inst.status === 'online' ? `${inst.latencyMs ?? 0}ms` : '离线'}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2.5 border-t">
                  <button
                    type="button"
                    onClick={async () => {
                      await api.activateInstance(inst.id);
                      onToast(`已切换至 ${inst.name}`);
                      await onRefreshState();
                    }}
                    className={`flex-1 rounded-md py-1.5 text-xs font-medium transition-colors ${
                      active ? 'btn-primary' : 'btn-secondary'
                    }`}
                  >
                    {active ? '当前使用中' : '切换使用'}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await api.probeInstance(inst.id);
                      await onRefreshState();
                      onToast('已重新探测实例连通性');
                    }}
                    className="btn-secondary rounded-md p-1.5"
                    title="探测连接"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                  {(inst.status === 'online' || inst.type === 'colab' || inst.type === 'local-managed') && (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const r = await api.stopInstance(inst.id);
                          onToast(r.message);
                          await onRefreshState();
                        } catch (err) {
                          onToast(err instanceof Error ? err.message : '关闭实例失败');
                        }
                      }}
                      className="btn-secondary rounded-md p-1.5 text-rose-500 hover:bg-rose-500/15 hover:border-rose-500/40"
                      title={inst.type === 'colab' ? '释放 Colab 算力停止计费' : '关闭此本机 ComfyUI 实例并释放显存'}
                    >
                      <Power className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {instances.length > 1 && inst.type !== 'local-managed' && (
                    <button
                      type="button"
                      onClick={async () => {
                        await api.deleteInstance(inst.id);
                        await onRefreshState();
                      }}
                      className="btn-secondary rounded-md p-1.5 hover:text-rose-500"
                      title="移除实例"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </motion.div>
            );
          })}
        </div>
      </div>

      {/* SECTION 2A: Dedicated Remote / Local-External ComfyUI Configuration (Shown when Remote or Local-External is active) */}
      {(activeInstance?.type === 'remote' || activeInstance?.type === 'local-external') && (
        <div className="studio-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="h-9 w-9 rounded-lg border bg-zinc-50 dark:bg-obsidian-950 flex items-center justify-center shrink-0">
                {activeInstance.type === 'remote' ? (
                  <Server className="w-4 h-4 text-blue-500" />
                ) : (
                  <Monitor className="w-4 h-4 text-blue-500" />
                )}
              </div>
              <div>
                <h3 className="text-sm font-semibold">
                  {activeInstance.type === 'remote'
                    ? '远程 ComfyUI 服务器连接配置'
                    : '本机外部 ComfyUI 连接配置'}
                </h3>
                <p className="text-xs text-zinc-500 dark:text-[#9AA1B2]">
                  {activeInstance.type === 'remote'
                    ? '支持连接局域网主机、RunPod / AutoDL 云算力、Cloudflare Tunnel 或带鉴权的反代地址'
                    : '连接你电脑上已自行启动的 ComfyUI（默认端口 8188）'}
                </p>
              </div>
            </div>

            {activeInstance.url && (
              <a
                href={activeInstance.url}
                target="_blank"
                rel="noreferrer"
                className="btn-secondary rounded-md px-3 py-1.5 text-xs font-medium"
              >
                在浏览器打开原生 ComfyUI
              </a>
            )}
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await api.createInstance({
                ...activeInstance,
                url: remoteEditUrl.trim(),
                authHeader: remoteEditAuth.trim() || undefined,
              });
              const probe = await api.probeInstance(activeInstance.id);
              await onRefreshState();
              onToast(
                probe.instance.status === 'online'
                  ? `连接成功！延迟 ${probe.instance.latencyMs ?? 0}ms`
                  : '地址已保存，但尚未探测到在线 ComfyUI'
              );
            }}
            className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
          >
            <label className="md:col-span-5 space-y-1 text-xs">
              <span className="font-semibold">ComfyUI 服务地址</span>
              <input
                required
                value={remoteEditUrl}
                onChange={(e) => setRemoteEditUrl(e.target.value)}
                placeholder="http://192.168.1.100:8188 或 https://xxx.trycloudflare.com"
                className="w-full rounded-md border bg-zinc-50 dark:bg-obsidian-850 px-3 py-1.5 text-xs font-mono"
              />
            </label>
            <label className="md:col-span-5 space-y-1 text-xs">
              <span className="font-semibold">鉴权请求头 Authorization（可选）</span>
              <input
                value={remoteEditAuth}
                onChange={(e) => setRemoteEditAuth(e.target.value)}
                placeholder="Bearer your-token 或 Basic ..."
                className="w-full rounded-md border bg-zinc-50 dark:bg-obsidian-850 px-3 py-1.5 text-xs font-mono"
              />
            </label>
            <motion.button
              whileTap={{ scale: 0.97 }}
              type="submit"
              className="md:col-span-2 btn-primary rounded-md py-1.5 px-3 text-xs font-semibold h-[34px]"
            >
              保存并测试连接
            </motion.button>
          </form>
        </div>
      )}

      {/* SECTION 2B: Dedicated Google Colab Command Center (ONLY shown when a Colab instance is selected!) */}
      {colabInstance && localColabStats && (
        <div className="studio-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="h-9 w-9 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-obsidian-950 flex items-center justify-center shrink-0">
                <Cloud className="w-4 h-4 text-amber-500" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold">Google Colab 算力监控与计费护卫</h3>
                  <span
                    className={`rounded px-2 py-0.5 text-[11px] font-mono ${
                      localColabStats.connected
                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                        : 'bg-zinc-200/80 dark:bg-obsidian-800 text-zinc-600 dark:text-[#B4B8C4]'
                    }`}
                  >
                    {localColabStats.connected ? 'Bridge 已连接' : '未连接 Bridge'}
                  </span>
                </div>
                <p className="text-xs text-zinc-500 dark:text-[#9AA1B2]">
                  接入 colab/Langbai_ComfyUI_Colab.ipynb 输出的双隧道地址即可实时监控时长、额度、下载并一键停机
                </p>
              </div>
            </div>

            <motion.button
              whileHover={{ y: -1 }}
              whileTap={{ scale: 0.96 }}
              disabled={!localColabStats.connected || !localColabStats.runtimeActive}
              onClick={() => setConfirmShutdown(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/35 bg-rose-500/10 px-3.5 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-600 hover:text-white disabled:opacity-40 transition-colors shrink-0"
            >
              <Power className="w-3.5 h-3.5" />
              手动关闭机子 (停计费)
            </motion.button>
          </div>

          {/* Inline Real Colab Connection Config Bar when disconnected */}
          {!localColabStats.connected && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await api.createInstance({
                  ...colabInstance,
                  url: colabEditUrl.trim(),
                  colab: {
                    ...(colabInstance.colab ?? {
                      totalCredits: 100,
                      initialUsedCredits: 0,
                      hourlyCreditRate: 13.08,
                      gpuTier: 'A100-40GB',
                    }),
                    bridgeUrl: colabEditBridge.trim(),
                  },
                });
                await onRefreshState();
                const s = await api.getColabTelemetry(colabInstance.id);
                setLocalColabStats(s);
                onToast(s.connected ? '已成功连接到真实 Colab Bridge' : '配置已保存，尚未探测到在线 Bridge');
              }}
              className="rounded-lg border border-dashed border-zinc-300 dark:border-obsidian-700 bg-zinc-50 dark:bg-obsidian-850/60 p-3.5 grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end"
            >
              <label className="md:col-span-5 space-y-1 text-xs">
                <span className="text-zinc-600 dark:text-[#C2C7D4]">ComfyUI 隧道地址</span>
                <input
                  value={colabEditUrl}
                  onChange={(e) => setColabEditUrl(e.target.value)}
                  placeholder="https://xxxx.trycloudflare.com"
                  className="w-full rounded-md border bg-white dark:bg-obsidian-900 px-3 py-1.5 text-xs font-mono"
                />
              </label>
              <label className="md:col-span-5 space-y-1 text-xs">
                <span className="text-zinc-600 dark:text-[#C2C7D4]">Colab Bridge 地址</span>
                <input
                  value={colabEditBridge}
                  onChange={(e) => setColabEditBridge(e.target.value)}
                  placeholder="https://yyyy.trycloudflare.com"
                  className="w-full rounded-md border bg-white dark:bg-obsidian-900 px-3 py-1.5 text-xs font-mono"
                />
              </label>
              <motion.button
                whileTap={{ scale: 0.97 }}
                type="submit"
                className="md:col-span-2 btn-primary rounded-md py-1.5 px-3 text-xs font-semibold h-[32px]"
              >
                保存并连接
              </motion.button>
            </form>
          )}

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-lg border bg-zinc-50/70 dark:bg-obsidian-950/60 p-3.5">
              <div className="flex items-center gap-1.5 text-[11px] text-zinc-500 mb-1">
                <Clock className="w-3.5 h-3.5" /> 本次使用时间
              </div>
              <div className="text-lg font-mono font-semibold">
                {localColabStats.connected ? formatDuration(localColabStats.uptimeSeconds) : '--:--:--'}
              </div>
              <div className="text-[11px] text-zinc-500 dark:text-[#9AA1B2] mt-1">
                {localColabStats.connected
                  ? localColabStats.runtimeActive
                    ? '运行计费中'
                    : '已安全释放'
                  : '等待连接 Colab Bridge'}
              </div>
            </div>

            <div className="rounded-lg border bg-zinc-50/70 dark:bg-obsidian-950/60 p-3.5">
              <div className="flex items-center gap-1.5 text-[11px] text-zinc-500 mb-1">
                <Flame className="w-3.5 h-3.5 text-amber-500" /> 剩余 / 已消耗额度
              </div>
              <div className="text-lg font-mono font-semibold">
                {localColabStats.remainingCredits.toFixed(1)}{' '}
                <span className="text-xs font-normal text-zinc-400">CU</span>
              </div>
              <div className="text-[10px] font-mono text-zinc-400 mt-1">
                已耗 {localColabStats.consumedCredits.toFixed(2)} / {localColabStats.totalCredits} ·{' '}
                {localColabStats.hourlyCreditRate} CU/h
              </div>
            </div>

            <div className="rounded-lg border bg-zinc-50/70 dark:bg-obsidian-950/60 p-3.5">
              <div className="flex items-center gap-1.5 text-[11px] text-zinc-500 mb-1">
                <Cpu className="w-3.5 h-3.5" /> 选用机子参数
              </div>
              <div className="text-sm font-semibold truncate">{localColabStats.gpuName}</div>
              <div className="text-[11px] font-mono text-zinc-400 mt-1">
                VRAM {localColabStats.gpuVramUsedGb}/{localColabStats.gpuVramTotalGb}G ·{' '}
                {localColabStats.gpuUtilPercent}%
              </div>
            </div>

            <div className="rounded-lg border bg-zinc-50/70 dark:bg-obsidian-950/60 p-3.5">
              <div className="flex items-center gap-1.5 text-[11px] text-zinc-500 mb-1">
                <HardDrive className="w-3.5 h-3.5" /> 预计续航与资源
              </div>
              <div className="text-sm font-mono font-semibold">
                剩余约 {localColabStats.estimatedRemainingHours} 小时
              </div>
              <div className="text-[11px] font-mono text-zinc-400 mt-1">
                RAM {localColabStats.systemRamUsedGb}/{localColabStats.systemRamTotalGb}G · Disk{' '}
                {localColabStats.diskUsedGb}/{localColabStats.diskTotalGb}G
              </div>
            </div>
          </div>

          {/* Credit Progress Bar */}
          <div className="space-y-1.5">
            <div className="flex justify-between text-[11px] text-zinc-500">
              <span>Compute Units 额度余额</span>
              <span className="font-mono">
                {Math.round(
                  (localColabStats.remainingCredits / Math.max(1, localColabStats.totalCredits)) * 100
                )}
                % 剩余
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
              <motion.div
                animate={{
                  width: `${Math.min(
                    100,
                    (localColabStats.remainingCredits / Math.max(1, localColabStats.totalCredits)) *
                      100
                  )}%`,
                }}
                className="h-full rounded-full bg-zinc-900 dark:bg-zinc-200"
              />
            </div>
          </div>

          {/* Model Download Queue */}
          <div className="space-y-2.5 pt-3 border-t">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium flex items-center gap-1.5">
                <Download className="w-3.5 h-3.5 text-zinc-400" />
                Colab 远程模型下载队列
              </span>
              <form onSubmit={handleColabDownload} className="flex flex-wrap items-center gap-2">
                <SearchableSelect
                  value={dlDir}
                  options={['checkpoints', 'diffusion_models', 'loras', 'vae', 'controlnet']}
                  onChange={setDlDir}
                  allowCustom={false}
                  searchable={false}
                  className="w-40"
                />
                <input
                  type="url"
                  value={dlUrl}
                  onChange={(e) => setDlUrl(e.target.value)}
                  placeholder="粘贴 HuggingFace / Civitai 模型直链..."
                  className="w-64 rounded-md border bg-zinc-50 dark:bg-obsidian-950 px-2.5 py-1 text-xs focus:border-zinc-500 focus:outline-none"
                />
                <button type="submit" className="btn-primary rounded-md px-3 py-1 text-xs font-medium">
                  下发下载
                </button>
              </form>
            </div>

            <div className="space-y-2">
              {localColabStats.downloads.length === 0 ? (
                <div className="rounded-lg border border-dashed bg-zinc-50/50 dark:bg-obsidian-850/40 px-4 py-3 text-xs text-zinc-500 dark:text-[#9AA1B2]">
                  {localColabStats.connected
                    ? '当前 Colab 无正在下载的模型任务。'
                    : '连接真实 Colab Bridge 后，可在此下发模型并实时查看下载速度与进度。'}
                </div>
              ) : (
                localColabStats.downloads.map((dl) => (
                <div
                  key={dl.id}
                  className="rounded-lg border bg-zinc-50/70 dark:bg-obsidian-950/60 p-3 space-y-1.5"
                >
                  <div className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      {dl.status === 'completed' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                      ) : (
                        <Download className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                      )}
                      <span className="font-mono font-medium truncate">{dl.filename}</span>
                      <span className="rounded bg-zinc-200/70 dark:bg-zinc-800 px-1.5 py-0.5 text-[10px] font-mono text-zinc-500">
                        models/{dl.targetDir}
                      </span>
                    </div>
                    <div className="font-mono text-[11px] text-zinc-400 shrink-0">
                      {dl.status === 'completed'
                        ? '已完成'
                        : `${dl.progress}% · ${dl.speedMbps} MB/s · 剩 ${dl.etaSeconds}s`}
                    </div>
                  </div>
                  <div className="h-1 rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
                    <motion.div
                      animate={{ width: `${dl.progress}%` }}
                      className={`h-full rounded-full ${
                        dl.status === 'completed'
                          ? 'bg-emerald-500'
                          : 'bg-zinc-900 dark:bg-zinc-200'
                      }`}
                    />
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* SECTION 3: Local ComfyUI Kernel Installer & Maintenance (Shown when local-managed or local-external is active) */}
      {(activeInstance?.type === 'local-managed' || activeInstance?.type === 'local-external') && (
      <div className="studio-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-obsidian-950 flex items-center justify-center">
              <Wrench className="w-4 h-4 text-zinc-700 dark:text-zinc-200" />
            </div>
            <div>
              <h3 className="text-sm font-semibold">本机 ComfyUI 内核下载、更新与维护</h3>
              <p className="text-xs text-zinc-500 font-mono">
                {kernelInfo?.path || 'data/comfyui-local'} ·{' '}
                {kernelInfo?.installed
                  ? `已安装 (${kernelInfo.customNodesCount} 个插件)`
                  : '尚未安装托管内核'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!kernelInfo?.installed ? (
              <motion.button
                whileTap={{ scale: 0.97 }}
                onClick={async () => {
                  await api.runKernelTask('install');
                  onToast('已开始下载安装 ComfyUI 官方内核与虚拟环境...');
                }}
                className="btn-primary inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium"
              >
                <Download className="w-3.5 h-3.5" />
                一键下载安装 ComfyUI
              </motion.button>
            ) : managedRunning ? (
              <button
                onClick={async () => {
                  const r = await api.stopLocalKernel();
                  onToast(r.message);
                  await onRefreshState();
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-500 px-3 py-1.5 text-xs font-medium"
              >
                <Square className="w-3 h-3 fill-current" /> 停止内核
              </button>
            ) : (
              <button
                onClick={async () => {
                  const r = await api.startLocalKernel();
                  onToast(r.message);
                  await onRefreshState();
                }}
                className="btn-primary inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium"
              >
                <Play className="w-3 h-3 fill-current" /> 启动托管 ComfyUI
              </button>
            )}

            <button
              onClick={async () => {
                await api.runKernelTask('update-core');
                onToast('已触发 ComfyUI 核心更新');
              }}
              className="btn-secondary rounded-lg px-3 py-1.5 text-xs font-medium"
            >
              更新内核
            </button>
            <button
              onClick={async () => {
                await api.runKernelTask('update-nodes');
                onToast('已触发全部自定义插件批量更新');
              }}
              className="btn-secondary rounded-lg px-3 py-1.5 text-xs font-medium"
            >
              批量更新插件
            </button>
            <button
              onClick={async () => {
                await api.runKernelTask('repair-deps');
                onToast('正在修复 Python 依赖...');
              }}
              className="btn-secondary rounded-lg px-3 py-1.5 text-xs font-medium"
            >
              修复依赖
            </button>
          </div>
        </div>

        {kernelTask && (
          <div className="rounded-lg border bg-obsidian-950 text-zinc-200 p-3.5 font-mono text-[11px] space-y-2">
            <div className="flex items-center justify-between text-zinc-400">
              <span>
                任务: {kernelTask.action} · 状态: {kernelTask.status}
              </span>
              <span>{kernelTask.progress}%</span>
            </div>
            <div className="h-1 rounded-full bg-zinc-800 overflow-hidden">
              <motion.div
                animate={{ width: `${kernelTask.progress}%` }}
                className={`h-full ${
                  kernelTask.status === 'failed'
                    ? 'bg-rose-500'
                    : kernelTask.status === 'completed'
                    ? 'bg-emerald-500'
                    : 'bg-blue-500'
                }`}
              />
            </div>
            <div className="max-h-36 overflow-y-auto space-y-0.5 text-zinc-300">
              {kernelTask.logs.slice(-18).map((line, i) => (
                <div key={i} className="truncate">
                  {line}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* VRAM Optimization, CN Mirror & Shared Model Paths (extra_model_paths.yaml) */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-3 border-t">
          <div className="space-y-3 text-xs">
            <div className="font-semibold text-zinc-900 dark:text-[#F3F4F6]">
              启动显存优化与国内镜像加速
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <span className="text-zinc-600 dark:text-[#B4B8C4]">显存策略</span>
                <SearchableSelect
                  value={kernelSettings.vramMode}
                  options={[
                    { value: 'auto', label: '自动 (Default)' },
                    { value: 'highvram', label: '--highvram (24G+)' },
                    { value: 'normalvram', label: '--normalvram (12-16G)' },
                    { value: 'medvram', label: '--medvram (8-12G)' },
                    { value: 'lowvram', label: '--lowvram (6-8G 省显存)' },
                  ]}
                  onChange={async (val) => {
                    await api.updateKernelSettings({
                      vramMode: val as KernelSettings['vramMode'],
                    });
                    await onRefreshState();
                    onToast('已更新显存启动策略');
                  }}
                  allowCustom={false}
                  searchable={false}
                />
              </div>

              <div className="space-y-1">
                <span className="text-zinc-600 dark:text-[#B4B8C4]">实时预览方式</span>
                <SearchableSelect
                  value={kernelSettings.previewMethod}
                  options={[
                    { value: 'auto', label: 'auto (推荐)' },
                    { value: 'latent2rgb', label: 'latent2rgb (极速)' },
                    { value: 'taesd', label: 'taesd (高清)' },
                    { value: 'none', label: '关闭预览' },
                  ]}
                  onChange={async (val) => {
                    await api.updateKernelSettings({
                      previewMethod: val as KernelSettings['previewMethod'],
                    });
                    await onRefreshState();
                  }}
                  allowCustom={false}
                  searchable={false}
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-4 pt-1">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={kernelSettings.useCnMirror}
                  onChange={async (e) => {
                    await api.updateKernelSettings({ useCnMirror: e.target.checked });
                    await onRefreshState();
                    onToast(e.target.checked ? '已开启国内 HF 镜像加速' : '已关闭镜像加速');
                  }}
                  className="rounded accent-blue-600"
                />
                <span>国内镜像加速 (hf-mirror.com)</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={kernelSettings.fp16Vae}
                  onChange={async (e) => {
                    await api.updateKernelSettings({ fp16Vae: e.target.checked });
                    await onRefreshState();
                  }}
                  className="rounded accent-blue-600"
                />
                <span className="font-mono">--fp16-vae</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={kernelSettings.cpuVae}
                  onChange={async (e) => {
                    await api.updateKernelSettings({ cpuVae: e.target.checked });
                    await onRefreshState();
                  }}
                  className="rounded accent-blue-600"
                />
                <span className="font-mono">--cpu-vae (防爆显存)</span>
              </label>
            </div>
          </div>

          <div className="space-y-2.5 text-xs">
            <div className="font-semibold text-zinc-900 dark:text-[#F3F4F6]">
              共享外部模型目录 (自动生成 extra_model_paths.yaml)
            </div>
            <div className="flex gap-2">
              <input
                value={extraName}
                onChange={(e) => setExtraName(e.target.value)}
                placeholder="名称 (如 Forge)"
                className="w-28 rounded-md border bg-zinc-50 dark:bg-obsidian-850 px-2.5 py-1.5 text-xs"
              />
              <input
                value={extraPath}
                onChange={(e) => setExtraPath(e.target.value)}
                placeholder="目录路径 (如 D:/SD-WebUI)"
                className="flex-1 rounded-md border bg-zinc-50 dark:bg-obsidian-850 px-2.5 py-1.5 text-xs font-mono"
              />
              <button
                type="button"
                onClick={async () => {
                  if (!extraPath.trim()) return;
                  const next = [
                    ...(kernelSettings.extraModelPaths ?? []),
                    {
                      id: `ep-${Date.now()}`,
                      name: extraName.trim() || '共享模型库',
                      basePath: extraPath.trim(),
                      enabled: true,
                    },
                  ];
                  await api.updateKernelSettings({ extraModelPaths: next });
                  setExtraName('');
                  setExtraPath('');
                  await onRefreshState();
                  onToast('已添加外部共享模型目录');
                }}
                className="btn-primary rounded-md px-3 py-1.5 text-xs font-medium shrink-0"
              >
                添加
              </button>
            </div>

            {(kernelSettings.extraModelPaths ?? []).length === 0 ? (
              <div className="text-[11px] text-zinc-500 dark:text-[#9AA1B2]">
                暂未配置共享目录。可免复制直接复用本机已有 A1111 / Forge / 其他 ComfyUI 的模型库。
              </div>
            ) : (
              <div className="space-y-1.5">
                {kernelSettings.extraModelPaths.map((ep) => (
                  <div
                    key={ep.id}
                    className="flex items-center justify-between gap-2 rounded-md border bg-zinc-50 dark:bg-obsidian-850 px-2.5 py-1.5"
                  >
                    <div className="min-w-0">
                      <span className="font-medium mr-2">{ep.name}</span>
                      <span className="font-mono text-[11px] text-zinc-500 dark:text-[#9AA1B2]">
                        {ep.basePath}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        const next = kernelSettings.extraModelPaths.filter((x) => x.id !== ep.id);
                        await api.updateKernelSettings({ extraModelPaths: next });
                        await onRefreshState();
                      }}
                      className="text-zinc-400 hover:text-rose-500"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
      )}

      {/* Confirm Colab Shutdown Modal */}
      <AnimatePresence>
        {confirmShutdown && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              className="studio-card max-w-md w-full p-5 space-y-4"
            >
              <div className="flex items-center gap-2.5 text-rose-500">
                <AlertTriangle className="w-5 h-5" />
                <h4 className="text-sm font-semibold">确认立即关闭 Colab 机器？</h4>
              </div>
              <p className="text-xs text-zinc-500 leading-relaxed">
                将调用 <code className="font-mono">google.colab.runtime.unassign()</code> 终止 ComfyUI 并释放算力，立刻停止消耗 Compute Units。
              </p>
              <div className="flex justify-end gap-2">
                <button
                  onClick={() => setConfirmShutdown(false)}
                  className="btn-secondary rounded-lg px-3.5 py-1.5 text-xs font-medium"
                >
                  取消
                </button>
                <button
                  onClick={handleColabShutdown}
                  className="rounded-lg bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
                >
                  确认关闭并停计费
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Add Remote / Colab Instance Modal */}
      <AnimatePresence>
        {showAddModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          >
            <motion.form
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              onSubmit={handleCreateInstance}
              className="studio-card max-w-lg w-full p-5 space-y-4"
            >
              <h4 className="text-sm font-semibold">添加远程 / Colab ComfyUI 实例</h4>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <label className="col-span-2 space-y-1">
                  <span className="text-zinc-500">实例名称</span>
                  <input
                    required
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="例如：工作室 4090 / Colab A100"
                    className="w-full rounded-lg border bg-zinc-50 dark:bg-obsidian-950 px-3 py-1.5"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-zinc-500">实例类型</span>
                  <select
                    value={newType}
                    onChange={(e) => setNewType(e.target.value as ComfyInstance['type'])}
                    className="w-full rounded-lg border bg-zinc-50 dark:bg-obsidian-950 px-3 py-1.5"
                  >
                    <option value="remote">远程 ComfyUI 服务器</option>
                    <option value="colab">Google Colab 专属优化</option>
                    <option value="local-external">本机外部 ComfyUI</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-zinc-500">ComfyUI 地址</span>
                  <input
                    required
                    value={newUrl}
                    onChange={(e) => setNewUrl(e.target.value)}
                    placeholder="https://xxx.trycloudflare.com"
                    className="w-full rounded-lg border bg-zinc-50 dark:bg-obsidian-950 px-3 py-1.5 font-mono"
                  />
                </label>

                {newType === 'colab' && (
                  <>
                    <label className="col-span-2 space-y-1">
                      <span className="text-zinc-500">Colab Bridge URL</span>
                      <input
                        value={newBridgeUrl}
                        onChange={(e) => setNewBridgeUrl(e.target.value)}
                        placeholder="https://xxx-bridge.trycloudflare.com（留空可预览演示模式）"
                        className="w-full rounded-lg border bg-zinc-50 dark:bg-obsidian-950 px-3 py-1.5 font-mono"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-zinc-500">GPU 规格</span>
                      <select
                        value={newColabGpu}
                        onChange={(e) => {
                          const g = e.target.value as 'T4' | 'L4' | 'A100-40GB' | 'A100-80GB';
                          setNewColabGpu(g);
                          setNewColabRate(
                            g === 'T4' ? 1.96 : g === 'L4' ? 4.82 : g === 'A100-80GB' ? 18.5 : 13.08
                          );
                        }}
                        className="w-full rounded-lg border bg-zinc-50 dark:bg-obsidian-950 px-3 py-1.5"
                      >
                        <option value="T4">NVIDIA T4 (16GB)</option>
                        <option value="L4">NVIDIA L4 (24GB)</option>
                        <option value="A100-40GB">NVIDIA A100 (40GB)</option>
                        <option value="A100-80GB">NVIDIA A100 (80GB)</option>
                      </select>
                    </label>
                    <label className="space-y-1">
                      <span className="text-zinc-500">总额度 (CU) / 小时速率</span>
                      <div className="flex gap-2">
                        <input
                          type="number"
                          value={newColabCredits}
                          onChange={(e) => setNewColabCredits(Number(e.target.value))}
                          className="w-1/2 rounded-lg border bg-zinc-50 dark:bg-obsidian-950 px-2.5 py-1.5 font-mono"
                        />
                        <input
                          type="number"
                          step="0.01"
                          value={newColabRate}
                          onChange={(e) => setNewColabRate(Number(e.target.value))}
                          className="w-1/2 rounded-lg border bg-zinc-50 dark:bg-obsidian-950 px-2.5 py-1.5 font-mono"
                        />
                      </div>
                    </label>
                  </>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="btn-secondary rounded-lg px-3.5 py-1.5 text-xs font-medium"
                >
                  取消
                </button>
                <button type="submit" className="btn-primary rounded-lg px-3.5 py-1.5 text-xs font-semibold">
                  保存实例
                </button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
