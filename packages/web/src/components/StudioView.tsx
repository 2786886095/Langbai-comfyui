import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Play,
  Square,
  Upload,
  Search,
  ChevronDown,
  Image as ImageIcon,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Loader2,
  ArrowLeftRight,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Download,
  PanelLeft,
  PanelRight,
  ChevronLeft,
  Clock,
  Star,
  RotateCcw,
  Trash2,
  Grid2x2,
  ExternalLink,
  SlidersHorizontal,
  Columns2,
  Undo2,
  Redo2,
  Copy,
  List,
  LayoutGrid,
  Plus,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import {
  extractComfyMetadataFromPng,
  type CompiledWorkflowSchema,
  type ExecutionJob,
  type LoraStackItem,
  type MissingNodeReport,
  type SeedPolicy,
  type SemanticGroupId,
  type WorkflowRecord,
} from '@langbai/core';
import { ParamControl } from './ParamControl';
import { SweepModal } from './SweepModal';
import { CompareSlider } from './CompareSlider';
import { SearchableSelect } from './SearchableSelect';
import { LightboxModal } from './LightboxModal';

interface StudioViewProps {
  workflows: WorkflowRecord[];
  activeWorkflow: WorkflowRecord;
  compiledSchema: CompiledWorkflowSchema;
  missingNodes: MissingNodeReport[];
  jobs: ExecutionJob[];
  isRunning: boolean;
  livePreviewUrl?: string | null;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onChangeSeedPolicy: (policy: SeedPolicy) => Promise<void>;
  onSelectWorkflow: (id: string) => void;
  onImportWorkflow: (name: string, json: unknown) => Promise<void>;
  onUpdateParam: (paramId: string, value: unknown) => void;
  onBatchUpdateParams: (overrides: Record<string, unknown>) => void;
  onTogglePin: (paramId: string, pinned: boolean) => void;
  onRun: (batchCount?: number) => void;
  onRunSweep: (paramId: string, values: unknown[]) => Promise<void>;
  onInterrupt: () => void;
  onFavoriteJob: (id: string, fav: boolean) => Promise<void>;
  onDeleteJob: (id: string) => Promise<void>;
  onReuseJob: (id: string) => Promise<void>;
  onToast: (msg: string) => void;
}

type StudioMode = 'focus' | 'studio' | 'nodes';

const GROUP_LABELS: Record<SemanticGroupId, string> = {
  prompt: '提示词与语义引导',
  models: '模型、LoRA 与约束',
  canvas: '画布尺寸与参考媒体',
  sampling: '采样器与随机种子',
  plugins: '第三方插件节点',
};

const DEFAULT_ASPECT_PRESETS: Array<{ id: string; label: string; w: number; h: number; builtin?: boolean }> = [
  { id: 'res-1-1', label: '1:1 正方形', w: 1024, h: 1024, builtin: true },
  { id: 'res-2-3', label: '2:3 竖版插画', w: 832, h: 1216, builtin: true },
  { id: 'res-3-2', label: '3:2 横版插画', w: 1216, h: 832, builtin: true },
  { id: 'res-3-4', label: '3:4 竖版人像', w: 896, h: 1152, builtin: true },
  { id: 'res-4-3', label: '4:3 横版构图', w: 1152, h: 896, builtin: true },
  { id: 'res-16-9', label: '16:9 宽屏壁纸', w: 1344, h: 768, builtin: true },
  { id: 'res-9-16', label: '9:16 手机竖屏', w: 768, h: 1344, builtin: true },
  { id: 'res-21-9', label: '21:9 电影宽银幕', w: 1536, h: 640, builtin: true },
];

export const StudioView: React.FC<StudioViewProps> = ({
  workflows,
  activeWorkflow,
  compiledSchema,
  missingNodes,
  jobs,
  isRunning,
  livePreviewUrl,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onChangeSeedPolicy,
  onSelectWorkflow,
  onImportWorkflow,
  onUpdateParam,
  onBatchUpdateParams,
  onTogglePin,
  onRun,
  onRunSweep,
  onInterrupt,
  onFavoriteJob,
  onDeleteJob,
  onReuseJob,
  onToast,
}) => {
  const [mode, setMode] = useState<StudioMode>('focus');
  const [search, setSearch] = useState('');
  const [zoom, setZoom] = useState(100);
  const [batchCount, setBatchCount] = useState(1);
  const [sweepOpen, setSweepOpen] = useState(false);
  const [showLeftPanel, setShowLeftPanel] = useState(true);
  const [showGallery, setShowGallery] = useState(false);
  const [galleryFilter, setGalleryFilter] = useState<'all' | 'fav'>('all');
  const [galleryLayout, setGalleryLayout] = useState<'list' | 'grid'>('list');
  const [showMetadata, setShowMetadata] = useState(false);
  const [compareMode, setCompareMode] = useState(false);
  const [autoCompare, setAutoCompare] = useState<boolean>(() => localStorage.getItem('langbai.autoCompare') === '1');
  const [compareBId, setCompareBId] = useState<string | null>(null);
  const [lightboxJobId, setLightboxJobId] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const lastCompletedIdRef = useRef<string | null>(null);
  const paramScrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    paramScrollRef.current?.scrollTo({ top: 0 });
  }, [mode]);

  // Resolution preset list (synced with backend /api/config & MCP)
  const [resPresets, setResPresets] = useState(DEFAULT_ASPECT_PRESETS);
  const [addingRes, setAddingRes] = useState(false);
  const [newResLabel, setNewResLabel] = useState('');
  const [newResW, setNewResW] = useState(1024);
  const [newResH, setNewResH] = useState(1024);

  // Zero-spaghetti dynamic LoRA Stack state
  const [availableLoras, setAvailableLoras] = useState<string[]>([]);
  const [loraStack, setLoraStack] = useState<LoraStackItem[]>(() => activeWorkflow.loraStack ?? []);
  const [probingLocal, setProbingLocal] = useState(false);

  useEffect(() => {
    setLoraStack(activeWorkflow.loraStack ?? []);
  }, [activeWorkflow.id, activeWorkflow.loraStack]);

  useEffect(() => {
    void api.getModels().then((m) => {
      const loras = m.models.filter((x) => x.category === 'loras').map((x) => x.name);
      setAvailableLoras(loras);
    }).catch(() => {});
  }, []);

  const persistLoraStack = async (next: LoraStackItem[]) => {
    setLoraStack(next);
    try {
      await api.updateWorkflowMeta(activeWorkflow.id, { loraStack: next });
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    const loadRes = () => {
      void api.getAppConfig().then((r) => {
        if (r.appConfig?.resolutionPresets?.length) setResPresets(r.appConfig.resolutionPresets);
      }).catch(() => {});
    };
    loadRes();
    const onUpdated = (e: Event) => {
      const cfg = (e as CustomEvent<{ resolutionPresets?: typeof DEFAULT_ASPECT_PRESETS }>).detail;
      if (cfg?.resolutionPresets?.length) setResPresets(cfg.resolutionPresets);
    };
    window.addEventListener('langbai:config-updated', onUpdated);
    return () => window.removeEventListener('langbai:config-updated', onUpdated);
  }, []);

  // B4: Automatic comparison when a genuinely new image completes (ignore deletions)
  const prevCompletedCountRef = useRef<number>(0);
  useEffect(() => {
    const withOutputs = jobs.filter((j) => j.status === 'completed' && j.outputs.length > 0);
    const newest = withOutputs[0]?.id ?? null;
    if (newest && newest !== lastCompletedIdRef.current) {
      if (
        lastCompletedIdRef.current &&
        autoCompare &&
        withOutputs.length >= 2 &&
        withOutputs.length >= prevCompletedCountRef.current
      ) {
        setSelectedJobId(newest);
        setCompareBId(withOutputs[1].id);
        setCompareMode(true);
      }
      lastCompletedIdRef.current = newest;
    }
    prevCompletedCountRef.current = withOutputs.length;
  }, [jobs, autoCompare]);

  // Resizable right gallery width (persisted!)
  const [galleryWidth, setGalleryWidth] = useState<number>(() => {
    const saved = Number(localStorage.getItem('langbai-gallery-w'));
    return Number.isFinite(saved) && saved >= 240 && saved <= 420 ? saved : 288;
  });

  const startGalleryResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = galleryWidth;
    const onMove = (ev: MouseEvent) => {
      const next = Math.max(240, Math.min(420, startW - (ev.clientX - startX)));
      setGalleryWidth(next);
      localStorage.setItem('langbai-gallery-w', String(next));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const copyActiveImage = async () => {
    const url = activeJob?.outputs?.[0]?.url;
    if (!url) return;
    try {
      const resp = await fetch(url);
      const blob = await resp.blob();
      await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })]);
      onToast('已复制成品图像到剪贴板');
    } catch {
      onToast('当前浏览器环境不支持直接复制图片，请点击「保存」下载');
    }
  };

  // Global Ctrl+Enter shortcut to run the active workflow immediately (blocked while any modal/overlay is open)
  const submittingRunRef = useRef(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !isRunning && !submittingRunRef.current) {
        if (sweepOpen || document.querySelector('[role="dialog"]')) return;
        e.preventDefault();
        submittingRunRef.current = true;
        Promise.resolve(onRun(batchCount)).finally(() => {
          window.setTimeout(() => {
            submittingRunRef.current = false;
          }, 400);
        });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isRunning, batchCount, onRun, sweepOpen]);

  // Resizable left inspector width (persisted!)
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    const saved = Number(localStorage.getItem('langbai-sidebar-w'));
    return Number.isFinite(saved) && saved >= 320 && saved <= 560 ? saved : 390;
  });

  const [openGroups, setOpenGroups] = useState<Record<SemanticGroupId, boolean>>({
    prompt: true,
    models: true,
    canvas: true,
    sampling: true,
    plugins: false,
  });
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const toggleGroup = (g: SemanticGroupId) => {
    setOpenGroups((prev) => ({ ...prev, [g]: !prev[g] }));
  };

  const handleImportFile = async (file: File) => {
    try {
      if (file.name.toLowerCase().endsWith('.png')) {
        const buf = new Uint8Array(await file.arrayBuffer());
        const meta = extractComfyMetadataFromPng(buf);
        const raw = meta.prompt || meta.workflow;
        if (!raw) {
          onToast('该 PNG 图像中未包含 ComfyUI 工作流元数据');
          return;
        }
        await onImportWorkflow(file.name.replace(/\.png$/i, ''), raw);
        return;
      }
      const text = await file.text();
      const parsed = JSON.parse(text);
      await onImportWorkflow(file.name.replace(/\.json$/i, ''), parsed);
    } catch (err) {
      onToast(`解析工作流失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleFileInput = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) await handleImportFile(file);
    e.target.value = '';
  };

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = sidebarWidth;
    const onMove = (ev: MouseEvent) => {
      const next = Math.max(320, Math.min(560, startW + (ev.clientX - startX)));
      setSidebarWidth(next);
      localStorage.setItem('langbai-sidebar-w', String(next));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const widthParam = compiledSchema.groups.canvas.find((p) => p.inputKey.toLowerCase() === 'width');
  const heightParam = compiledSchema.groups.canvas.find((p) => p.inputKey.toLowerCase() === 'height');
  const allParams = useMemo(() => Object.values(compiledSchema.groups).flat(), [compiledSchema]);

  const filteredJobs = useMemo(
    () => (galleryFilter === 'fav' ? jobs.filter((j) => j.favorite) : jobs),
    [jobs, galleryFilter]
  );

  const activeJob = useMemo(() => {
    if (selectedJobId) {
      const found = jobs.find((j) => j.id === selectedJobId);
      if (found) return found;
    }
    return jobs[0] ?? null;
  }, [jobs, selectedJobId]);

  const filterText = search.trim().toLowerCase();

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        const file = e.dataTransfer.files?.[0];
        if (file) void handleImportFile(file);
      }}
      className="relative flex flex-col lg:flex-row h-[calc(100vh-48px)] -m-4 sm:-m-6 overflow-hidden min-w-0"
    >
      {/* Drag-and-Drop Overlay for .json and ComfyUI .png */}
      {dragOver && (
        <div className="pointer-events-none absolute inset-0 z-50 bg-blue-600/15 border-2 border-dashed border-blue-500 flex items-center justify-center backdrop-blur-[2px]">
          <div className="studio-card px-6 py-4 text-sm font-semibold shadow-2xl">
            松开鼠标即可导入 ComfyUI 工作流（支持 .json 或带工作流的 .png 原图）
          </div>
        </div>
      )}

      {/* LEFT PARAMETER INSPECTOR (Resizable + Smooth Collapsible Spring Animation) */}
      <AnimatePresence initial={false}>
        {showLeftPanel && (
          <motion.aside
            key="left-inspector"
            initial={{ width: 0, opacity: 0, x: -16 }}
            animate={{ width: sidebarWidth, opacity: 1, x: 0 }}
            exit={{ width: 0, opacity: 0, x: -16 }}
            transition={{ type: 'spring', stiffness: 340, damping: 32 }}
            className="border-r bg-white dark:bg-obsidian-900 flex flex-col shrink-0 min-h-0 overflow-hidden"
          >
        {/* Workflow Selector + Import + Undo/Redo */}
        <div className="p-3 border-b space-y-2.5">
          <div className="flex items-center gap-1.5">
            <SearchableSelect
              value={activeWorkflow.id}
              options={workflows.map((wf) => ({ value: wf.id, label: wf.name }))}
              onChange={onSelectWorkflow}
              mono={false}
              allowCustom={false}
              className="flex-1 min-w-0"
            />

            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.png,application/json,image/png"
              onChange={handleFileInput}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="btn-secondary rounded-md px-2.5 py-1.5 text-xs font-medium inline-flex items-center gap-1 shrink-0"
              title="导入 ComfyUI 工作流 (.json 或带元数据的 .png)"
            >
              <Upload className="w-3.5 h-3.5" />
              导入
            </button>
          </div>

          <div className="flex items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={!canUndo}
                onClick={onUndo}
                className="btn-secondary rounded px-2 py-0.5 inline-flex items-center gap-1 disabled:opacity-40"
                title="撤销上一次参数修改"
              >
                <Undo2 className="w-3 h-3" /> 撤销
              </button>
              <button
                type="button"
                disabled={!canRedo}
                onClick={onRedo}
                className="btn-secondary rounded px-2 py-0.5 inline-flex items-center gap-1 disabled:opacity-40"
                title="重做参数修改"
              >
                <Redo2 className="w-3 h-3" /> 重做
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await api.resetWorkflow(activeWorkflow.id);
                    onToast('已恢复工作流初始默认参数');
                  } catch (err) {
                    onToast(err instanceof Error ? err.message : '当前自定义工作流无内置默认值');
                  }
                }}
                className="btn-secondary rounded px-2 py-0.5 inline-flex items-center gap-1"
                title="恢复内置工作流默认参数"
              >
                <RotateCcw className="w-3 h-3" /> 重置
              </button>
            </div>

            <div className="flex items-center gap-1">
              <span className="text-zinc-500 dark:text-[#9AA1B2]">种子:</span>
              {(['randomize', 'fixed', 'increment'] as SeedPolicy[]).map((pol) => {
                const cur = activeWorkflow.seedPolicy || 'randomize';
                const labels: Record<SeedPolicy, string> = {
                  randomize: '随机',
                  fixed: '固定',
                  increment: '递增',
                };
                return (
                  <button
                    key={pol}
                    type="button"
                    onClick={() => void onChangeSeedPolicy(pol)}
                    className={`rounded px-1.5 py-0.5 border transition-colors ${
                      cur === pol
                        ? 'border-blue-500 bg-blue-500/15 text-blue-600 dark:text-blue-300 font-medium'
                        : 'border-zinc-300 dark:border-obsidian-700 text-zinc-600 dark:text-[#B4B8C4]'
                    }`}
                  >
                    {labels[pol]}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Missing Custom Nodes Pre-flight Banner (with One-Click Plugin Install) */}
          {missingNodes.length > 0 && (
            <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-semibold text-amber-600 dark:text-amber-300">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  检测到 {missingNodes.length} 个缺失插件节点
                </div>
                {missingNodes.some((m) => m.repoUrl) && (
                  <button
                    type="button"
                    onClick={async () => {
                      const repos = [...new Set(missingNodes.map((m) => m.repoUrl).filter(Boolean) as string[])];
                      onToast(`开始一键安装 ${repos.length} 个缺失插件包...`);
                      for (const repoUrl of repos) {
                        try {
                          const r = await api.installMissingNodePack(repoUrl);
                          onToast(r.message);
                        } catch (err) {
                          onToast(err instanceof Error ? err.message : '安装插件失败');
                        }
                      }
                    }}
                    className="px-2 py-0.5 rounded bg-amber-500 hover:bg-amber-600 text-white text-[11px] font-medium shrink-0 transition-colors"
                  >
                    一键安装缺失插件
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {missingNodes.map((m) => (
                  <a
                    key={m.classType}
                    href={m.repoUrl || m.githubSearchUrl}
                    target="_blank"
                    rel="noreferrer"
                    title={m.packTitle ? `所属插件：${m.packTitle}` : '在 GitHub 搜索此节点'}
                    className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-mono text-amber-700 dark:text-amber-200 hover:underline"
                  >
                    <span>{m.classType}</span>
                    {m.packTitle && <span className="opacity-75">({m.packTitle})</span>}
                    <ExternalLink className="w-2.5 h-2.5" />
                  </a>
                ))}
              </div>
            </div>
          )}

          {/* Segmented Mode Control */}
          <div className="grid grid-cols-3 rounded-md bg-zinc-100 dark:bg-obsidian-950 p-1 border border-zinc-200 dark:border-obsidian-700">
            {(
              [
                { id: 'focus', label: `常用 (${compiledSchema.pinnedParams.length})` },
                { id: 'studio', label: '全部分组' },
                { id: 'nodes', label: `节点 (${compiledSchema.totalNodes})` },
              ] as const
            ).map((tab) => {
              const active = mode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setMode(tab.id)}
                  className={`relative rounded py-1 text-xs font-medium transition-colors ${
                    active
                      ? 'text-zinc-950 dark:text-white'
                      : 'text-zinc-600 dark:text-[#B4B8C4] hover:text-zinc-900 dark:hover:text-white'
                  }`}
                >
                  {active && (
                    <motion.div
                      layoutId="inspector-mode-pill"
                      transition={{ type: 'spring', stiffness: 480, damping: 36 }}
                      className="absolute inset-0 rounded bg-white dark:bg-obsidian-800 shadow-sm border border-zinc-300/80 dark:border-obsidian-700"
                    />
                  )}
                  <span className="relative z-10">{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable Parameter List */}
        <div ref={paramScrollRef} className="flex-1 overflow-y-auto px-4 py-2">
          {mode === 'focus' && widthParam && heightParam && (
            <div className="py-2.5 border-b border-zinc-200 dark:border-obsidian-700/70 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-zinc-900 dark:text-[#ECEFF5]">快捷分辨率比例</span>
                <button
                  type="button"
                  onClick={() =>
                    onBatchUpdateParams({
                      [widthParam.id]: heightParam.value,
                      [heightParam.id]: widthParam.value,
                    })
                  }
                  className="inline-flex items-center gap-1 text-[11px] text-blue-600 dark:text-blue-400 hover:underline"
                >
                  <ArrowLeftRight className="w-3 h-3" />
                  互换宽高 ({String(widthParam.value)}×{String(heightParam.value)})
                </button>
              </div>
              <div className="flex items-center gap-1.5">
                <select
                  aria-label="快捷分辨率比例"
                  value={
                    resPresets.find((p) => p.w === Number(widthParam.value) && p.h === Number(heightParam.value))?.id || ''
                  }
                  onChange={(e) => {
                    const chosen = resPresets.find((p) => p.id === e.target.value);
                    if (chosen) {
                      onBatchUpdateParams({ [widthParam.id]: chosen.w, [heightParam.id]: chosen.h });
                    }
                  }}
                  className="flex-1 min-w-0 rounded-md border border-border-subtle bg-surface-subtle px-2.5 py-1.5 text-xs text-ink-primary focus:border-accent focus:outline-none"
                >
                  <option value="">
                    自定义当前 ({String(widthParam.value)}×{String(heightParam.value)})
                  </option>
                  {resPresets.map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.label} ({preset.w}×{preset.h})
                    </option>
                  ))}
                </select>
                <motion.button
                  whileTap={{ scale: 0.94 }}
                  type="button"
                  onClick={() => {
                    setNewResW(Number(widthParam.value) || 1024);
                    setNewResH(Number(heightParam.value) || 1024);
                    setNewResLabel('');
                    setAddingRes((v) => !v);
                  }}
                  title="添加自定义常用分辨率比例"
                  className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md border border-border-subtle bg-surface-subtle hover:bg-surface-hover text-xs text-ink-secondary hover:text-ink-primary shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>常用</span>
                </motion.button>
              </div>

              <AnimatePresence>
                {addingRes && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    className="overflow-hidden"
                  >
                    <div className="mt-2 p-2.5 rounded-lg bg-surface-subtle border border-border-subtle space-y-2 text-xs">
                      <div className="flex items-center justify-between text-[11px] font-medium text-ink-secondary">
                        <span>加入自定义常用比例</span>
                        <button type="button" onClick={() => setAddingRes(false)} className="text-ink-muted hover:text-ink-primary">
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="grid grid-cols-12 gap-1.5">
                        <input
                          value={newResLabel}
                          onChange={(e) => setNewResLabel(e.target.value)}
                          placeholder="名称 (如 4:5 竖图)"
                          className="col-span-6 px-2 py-1 rounded bg-panel border border-border-subtle text-xs text-ink-primary"
                        />
                        <input
                          type="number"
                          step={64}
                          value={newResW}
                          onChange={(e) => setNewResW(Number(e.target.value))}
                          className="col-span-3 px-2 py-1 rounded bg-panel border border-border-subtle text-xs font-mono text-ink-primary"
                        />
                        <input
                          type="number"
                          step={64}
                          value={newResH}
                          onChange={(e) => setNewResH(Number(e.target.value))}
                          className="col-span-3 px-2 py-1 rounded bg-panel border border-border-subtle text-xs font-mono text-ink-primary"
                        />
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await api.addResolutionPreset({
                              label: newResLabel.trim() || `${newResW}×${newResH}`,
                              w: newResW,
                              h: newResH,
                            });
                            setResPresets(res.resolutionPresets);
                            onBatchUpdateParams({ [widthParam.id]: newResW, [heightParam.id]: newResH });
                            setAddingRes(false);
                            onToast(`已添加常用比例：${newResLabel.trim() || `${newResW}×${newResH}`}`);
                          }}
                          className="px-3 py-1 rounded bg-accent hover:bg-accent-hover text-white text-[11px] font-medium"
                        >
                          保存并应用
                        </button>
                        {resPresets.some((p) => !p.builtin) && (
                          <div className="flex flex-wrap gap-1 justify-end">
                            {resPresets.filter((p) => !p.builtin).map((custom) => (
                              <span
                                key={custom.id}
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-panel border border-border-subtle text-[10px] text-ink-secondary"
                              >
                                {custom.label}
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const res = await api.deleteResolutionPreset(custom.id);
                                    setResPresets(res.resolutionPresets);
                                    onToast(`已删除比例：${custom.label}`);
                                  }}
                                  className="hover:text-rose-500"
                                >
                                  <X className="w-2.5 h-2.5" />
                                </button>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}

          {mode !== 'focus' && (
            <div className="relative my-2.5">
              <Search className="w-3.5 h-3.5 text-zinc-500 dark:text-[#9AA1B2] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="搜索任意核心参数或第三方插件节点..."
                className="w-full rounded-md border border-zinc-300 dark:border-obsidian-700 bg-zinc-50 dark:bg-obsidian-850 pl-9 pr-3 py-1.5 text-xs text-zinc-900 dark:text-[#F3F4F6] placeholder:text-zinc-400 dark:placeholder:text-[#808799] focus:border-blue-500 focus:outline-none"
              />
            </div>
          )}

          {mode === 'focus' && (
            <div>
              {compiledSchema.pinnedParams.map((param) => (
                <ParamControl
                  key={param.id}
                  param={param}
                  onChange={onUpdateParam}
                  onTogglePin={onTogglePin}
                />
              ))}

              {/* Zero-Spaghetti Dynamic LoRA Stack */}
              <div className="mt-3 pt-3 border-t border-border-subtle space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-ink-secondary">
                    快捷 LoRA 挂载 ({loraStack.filter((l) => l.enabled).length}/{loraStack.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const next: LoraStackItem[] = [
                        ...loraStack,
                        {
                          id: `lora-${Date.now()}`,
                          name: availableLoras[0] || '',
                          strengthModel: 0.8,
                          strengthClip: 0.8,
                          enabled: true,
                        },
                      ];
                      void persistLoraStack(next);
                    }}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-accent/15 hover:bg-accent/25 text-accent text-[11px] font-medium"
                  >
                    <Plus className="w-3 h-3" /> 添加 LoRA
                  </button>
                </div>
                {loraStack.length > 0 && (
                  <div className="space-y-1.5">
                    {loraStack.map((lora) => (
                      <div key={lora.id} className="p-2 rounded-lg bg-surface-subtle border border-border-subtle space-y-1.5 text-xs">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="checkbox"
                            checked={lora.enabled}
                            onChange={(e) => {
                              void persistLoraStack(loraStack.map((x) => (x.id === lora.id ? { ...x, enabled: e.target.checked } : x)));
                            }}
                          />
                          {availableLoras.length > 0 ? (
                            <select
                              value={lora.name}
                              onChange={(e) => {
                                void persistLoraStack(loraStack.map((x) => (x.id === lora.id ? { ...x, name: e.target.value } : x)));
                              }}
                              className="flex-1 min-w-0 rounded bg-panel border border-border-subtle px-2 py-1 text-[11px] text-ink-primary"
                            >
                              <option value="">选择 LoRA 模型...</option>
                              {availableLoras.map((n) => (
                                <option key={n} value={n}>{n}</option>
                              ))}
                            </select>
                          ) : (
                            <input
                              value={lora.name}
                              onChange={(e) => {
                                void persistLoraStack(loraStack.map((x) => (x.id === lora.id ? { ...x, name: e.target.value } : x)));
                              }}
                              placeholder="输入 LoRA 文件名（或去模型库选目录扫描）"
                              className="flex-1 min-w-0 rounded bg-panel border border-border-subtle px-2 py-1 text-[11px] font-mono text-ink-primary"
                            />
                          )}
                          <button
                            type="button"
                            onClick={() => void persistLoraStack(loraStack.filter((x) => x.id !== lora.id))}
                            className="p-1 text-ink-muted hover:text-rose-500"
                            title="移除 LoRA"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <div className="flex items-center gap-2 text-[11px] text-ink-muted">
                          <span className="shrink-0">权重 {lora.strengthModel.toFixed(2)}</span>
                          <input
                            type="range"
                            min={-1}
                            max={1.5}
                            step={0.05}
                            value={lora.strengthModel}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              void persistLoraStack(
                                loraStack.map((x) => (x.id === lora.id ? { ...x, strengthModel: val, strengthClip: val } : x)),
                              );
                            }}
                            className="flex-1 accent-accent"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {mode === 'studio' && (
            <div className="divide-y divide-zinc-200 dark:divide-obsidian-700/70">
              {(Object.keys(GROUP_LABELS) as SemanticGroupId[]).map((groupId) => {
                const rawParams = compiledSchema.groups[groupId] ?? [];
                const params = filterText
                  ? rawParams.filter(
                      (p) =>
                        p.label.toLowerCase().includes(filterText) ||
                        p.nodeTitle.toLowerCase().includes(filterText) ||
                        p.pluginPack.toLowerCase().includes(filterText)
                    )
                  : rawParams;
                if (params.length === 0) return null;
                const isOpen = filterText ? true : openGroups[groupId];

                return (
                  <div key={groupId} className="py-1">
                    <button
                      type="button"
                      onClick={() => toggleGroup(groupId)}
                      className="w-full flex items-center justify-between py-2.5 text-xs font-semibold text-zinc-900 dark:text-[#F3F4F6]"
                    >
                      <span>{GROUP_LABELS[groupId]}</span>
                      <span className="flex items-center gap-1.5 text-xs font-mono text-zinc-500 dark:text-[#B4B8C4]">
                        {params.length}
                        <ChevronDown
                          className={`w-4 h-4 transition-transform ${isOpen ? 'rotate-180' : ''}`}
                        />
                      </span>
                    </button>

                    <AnimatePresence initial={false}>
                      {isOpen && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.14 }}
                          className="overflow-hidden pl-1"
                        >
                          {params.map((p) => (
                            <ParamControl
                              key={p.id}
                              param={p}
                              onChange={onUpdateParam}
                              onTogglePin={onTogglePin}
                              showNodeBadge
                            />
                          ))}
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}
            </div>
          )}

          {mode === 'nodes' && (
            <div className="space-y-3 py-2">
              {compiledSchema.nodes
                .filter((n) => {
                  if (!filterText) return true;
                  return (
                    n.title.toLowerCase().includes(filterText) ||
                    n.classType.toLowerCase().includes(filterText) ||
                    n.pluginPack.toLowerCase().includes(filterText)
                  );
                })
                .map((node) => (
                  <div
                    key={node.nodeId}
                    className="rounded-lg border border-zinc-300 dark:border-obsidian-700 bg-zinc-50 dark:bg-obsidian-850/60 p-3"
                  >
                    <div className="flex items-center justify-between gap-2 pb-2 border-b border-zinc-200 dark:border-obsidian-700">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-mono text-[11px] text-blue-600 dark:text-blue-400 font-semibold">
                          #{node.nodeId}
                        </span>
                        <span className="text-xs font-semibold truncate">{node.title}</span>
                      </div>
                      <span className="rounded bg-zinc-200 dark:bg-obsidian-800 px-1.5 py-0.5 text-[11px] font-mono text-zinc-700 dark:text-[#C2C7D4] shrink-0">
                        {node.pluginPack}
                      </span>
                    </div>
                    {node.params.map((p) => (
                      <ParamControl
                        key={p.id}
                        param={p}
                        onChange={onUpdateParam}
                        onTogglePin={onTogglePin}
                        hideLabelWhenMatchesNode
                      />
                    ))}
                  </div>
                ))}
            </div>
          )}
        </div>

        {/* Docked Run Footer with Batch Count + Sweep Trigger */}
        <div className="p-3 border-t bg-zinc-50 dark:bg-obsidian-950 space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-1">
              <span className="text-zinc-500 dark:text-[#9AA1B2] mr-1">批次</span>
              {[1, 2, 4, 8].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setBatchCount(n)}
                  className={`rounded px-2 py-0.5 font-mono text-xs border transition-colors ${
                    batchCount === n
                      ? 'border-blue-500 bg-blue-500/15 text-blue-600 dark:text-blue-300 font-semibold'
                      : 'border-zinc-300 dark:border-obsidian-700 text-zinc-600 dark:text-[#B4B8C4]'
                  }`}
                >
                  ×{n}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setSweepOpen(true)}
              className="btn-secondary rounded px-2 py-0.5 text-xs inline-flex items-center gap-1"
              title="对单个参数多组数值批量对比出图"
            >
              <Grid2x2 className="w-3 h-3" />
              参数对比
            </button>
          </div>

          <div className="flex items-center gap-2">
            {isRunning && (
              <button
                onClick={onInterrupt}
                className="rounded-md border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs font-semibold text-rose-500 hover:bg-rose-500 hover:text-white transition-colors"
                title="中断当前渲染"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
              </button>
            )}
            <motion.button
              whileTap={{ scale: 0.98 }}
              onClick={() => onRun(batchCount)}
              disabled={isRunning}
              className="btn-primary flex-1 rounded-md py-2.5 text-xs font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50 shadow-sm"
            >
              {isRunning ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  {activeJob?.currentNodeTitle
                    ? `${activeJob.currentNodeTitle}${activeJob.maxSteps ? ` · ${activeJob.currentStep}/${activeJob.maxSteps}` : ''}`
                    : '正在渲染...'}
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5 fill-current" />
                  运行工作流 {batchCount > 1 ? `(连续 ${batchCount} 张)` : ''}
                  <span className="text-[10px] font-mono opacity-75 ml-1">Ctrl+↵</span>
                </>
              )}
            </motion.button>
          </div>
        </div>
      </motion.aside>
        )}
      </AnimatePresence>

      {/* Draggable Split Resize Handle */}
      {showLeftPanel && (
        <div
          onMouseDown={startResize}
          title="左右拖拽调整侧栏宽度"
          className="hidden lg:block w-1 cursor-col-resize bg-transparent hover:bg-blue-500/60 transition-colors shrink-0"
        />
      )}

      {/* CENTER CANVAS VIEWPORT */}
      <section className="flex-1 flex flex-col min-w-0 overflow-hidden bg-[#ECEEF2] dark:bg-obsidian-950">
        {/* Canvas Toolbar */}
        <div className="h-11 border-b bg-white dark:bg-obsidian-900 px-4 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 text-xs text-zinc-700 dark:text-[#D5D9E4] min-w-0">
            <button
              type="button"
              onClick={() => setShowLeftPanel((v) => !v)}
              className={`rounded border p-1.5 transition-colors shrink-0 ${
                showLeftPanel
                  ? 'border-blue-500/40 bg-blue-500/10 text-blue-600 dark:text-blue-400'
                  : 'btn-secondary'
              }`}
              title={showLeftPanel ? '收起左侧参数栏' : '展开左侧参数栏'}
            >
              <PanelLeft className="w-3.5 h-3.5" />
            </button>
            <span className="font-medium truncate">{activeWorkflow.name}</span>
            <span className="text-zinc-400 dark:text-obsidian-700">|</span>
            <span className="font-mono text-[11px] text-zinc-500 dark:text-[#9AA1B2] shrink-0">
              {compiledSchema.totalNodes} 节点 · {compiledSchema.totalExposedParams} 参数
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button type="button" onClick={() => setZoom((z) => Math.max(25, z - 25))} className="btn-secondary rounded p-1.5" title="缩小">
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="w-11 text-center font-mono text-xs text-zinc-700 dark:text-[#D5D9E4]">
              {zoom}%
            </span>
            <button type="button" onClick={() => setZoom((z) => Math.min(200, z + 25))} className="btn-secondary rounded p-1.5" title="放大">
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button type="button" onClick={() => setZoom(100)} className="btn-secondary rounded p-1.5" title="适应窗口">
              <Maximize2 className="w-3.5 h-3.5" />
            </button>

            {activeJob && (
              <button
                type="button"
                onClick={() => setShowMetadata((v) => !v)}
                className={`rounded border px-2 py-1 text-xs inline-flex items-center gap-1 ml-1 ${
                  showMetadata
                    ? 'border-blue-500 bg-blue-500/15 text-blue-600 dark:text-blue-300'
                    : 'btn-secondary'
                }`}
              >
                <SlidersHorizontal className="w-3 h-3" />
                参数详情
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                const next = !autoCompare;
                setAutoCompare(next);
                localStorage.setItem('langbai.autoCompare', next ? '1' : '0');
                onToast(next ? '已开启自动对比：出新图时自动与上一张对比' : '已关闭自动对比');
              }}
              title="生成新图后自动与上一张进入左右滑块对比"
              className={`rounded border px-2 py-1 text-xs inline-flex items-center gap-1 ${
                autoCompare
                  ? 'border-blue-500 bg-blue-500/15 text-blue-600 dark:text-blue-300'
                  : 'btn-secondary'
              }`}
            >
              <Columns2 className="w-3 h-3" />
              自动对比
            </button>

            {jobs.filter((j) => j.outputs.length > 0).length >= 2 && (
              <button
                type="button"
                onClick={() => setCompareMode((v) => !v)}
                className={`rounded border px-2 py-1 text-xs inline-flex items-center gap-1 ${
                  compareMode
                    ? 'border-blue-500 bg-blue-500/15 text-blue-600 dark:text-blue-300'
                    : 'btn-secondary'
                }`}
                title="拖动滑块左右对比两张生成结果"
              >
                <Columns2 className="w-3 h-3" />
                A/B 对比
              </button>
            )}

            {activeJob?.outputs?.[0] && (
              <>
                <button
                  type="button"
                  onClick={() => void copyActiveImage()}
                  className="btn-secondary rounded px-2 py-1 text-xs inline-flex items-center gap-1"
                  title="复制成品图像到剪贴板"
                >
                  <Copy className="w-3.5 h-3.5" />
                  复制
                </button>
                <a
                  href={activeJob.outputs[0].url}
                  download={activeJob.outputs[0].filename}
                  className="btn-secondary rounded px-2.5 py-1 text-xs inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  保存
                </a>
              </>
            )}

            <button
              type="button"
              onClick={() => setShowGallery((v) => !v)}
              className={`rounded border p-1.5 ml-1 transition-colors ${
                showGallery
                  ? 'border-blue-500 bg-blue-500/15 text-blue-600 dark:text-blue-400'
                  : 'btn-secondary'
              }`}
              title="切换右侧历史与队列"
            >
              <PanelRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Viewport Body (Center canvas stays 100% static; right gallery floats leftward as an overlay) */}
        <div className="flex-1 flex min-h-0 relative overflow-hidden">
          <div
            onWheel={(e) => {
              if (e.ctrlKey) {
                e.preventDefault();
                setZoom((z) => Math.max(25, Math.min(200, z + (e.deltaY < 0 ? 15 : -15))));
              }
            }}
            onDoubleClick={() => setZoom((z) => (z === 100 ? 150 : 100))}
            className="flex-1 flex flex-col items-center justify-center p-6 overflow-auto relative"
          >
            {isRunning && livePreviewUrl ? (
              <div className="flex flex-col items-center gap-2">
                <img
                  src={livePreviewUrl}
                  alt="实时去噪预览"
                  className="max-h-[calc(100vh-200px)] rounded border border-blue-500/40 shadow-2xl object-contain"
                />
                <div className="text-xs font-mono text-blue-500">
                  实时采样预览 {activeJob?.maxSteps ? `· Step ${activeJob.currentStep}/${activeJob.maxSteps}` : ''}
                </div>
              </div>
            ) : compareMode && activeJob?.outputs?.[0] ? (
              (() => {
                const withImgs = jobs.filter((j) => j.outputs.length > 0);
                const jobB =
                  withImgs.find((j) => j.id === compareBId) ||
                  withImgs.find((j) => j.id !== activeJob.id) ||
                  activeJob;
                return (
                  <CompareSlider
                    imageAUrl={activeJob.outputs[0].url}
                    labelA={activeJob.sweepLabel || activeJob.outputs[0].filename}
                    imageBUrl={jobB.outputs[0].url}
                    labelB={jobB.sweepLabel || jobB.outputs[0].filename}
                  />
                );
              })()
            ) : activeJob && activeJob.outputs.length > 0 ? (
              <div className="flex flex-col items-center gap-3">
                <motion.img
                  key={activeJob.outputs[0].url}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  style={{ transform: `scale(${zoom / 100})` }}
                  src={activeJob.outputs[0].url}
                  alt={activeJob.outputs[0].filename}
                  className="max-h-[calc(100vh-200px)] rounded border border-zinc-300 dark:border-obsidian-700 shadow-xl object-contain transition-transform"
                />
                <div className="flex items-center gap-3 text-xs font-mono text-zinc-600 dark:text-[#B4B8C4]">
                  <span>{activeJob.outputs[0].filename}</span>
                  {activeJob.durationMs && <span>耗时 {(activeJob.durationMs / 1000).toFixed(1)}s</span>}
                  {activeJob.sweepLabel && (
                    <span className="rounded bg-blue-500/15 text-blue-500 px-1.5 py-0.5">
                      {activeJob.sweepLabel}
                    </span>
                  )}
                </div>
              </div>
            ) : activeJob && activeJob.status === 'failed' ? (
              <div className="max-w-md w-full studio-card p-6 text-center space-y-2.5 overflow-hidden">
                <AlertCircle className="w-6 h-6 text-rose-500 mx-auto" />
                <div className="text-sm font-semibold">渲染未完成</div>
                <p className="text-xs text-zinc-600 dark:text-[#C2C7D4] leading-relaxed break-words">
                  {activeJob.error}
                </p>
                <div className="flex items-center justify-center gap-2 pt-2">
                  <button
                    type="button"
                    disabled={probingLocal}
                    onClick={async () => {
                      setProbingLocal(true);
                      try {
                        const r = await api.autoDetectInstance();
                        onToast(r.found ? `已自动连接 ${r.instance?.name} (${r.latencyMs}ms)` : r.message || '未检测到运行中的 ComfyUI');
                      } finally {
                        setProbingLocal(false);
                      }
                    }}
                    className="btn-primary rounded-lg px-3 py-1.5 text-xs font-medium"
                  >
                    {probingLocal ? '探测中...' : '自动探测本机 8188/8189'}
                  </button>
                  <button
                    type="button"
                    onClick={() => window.dispatchEvent(new CustomEvent('langbai:navigate', { detail: 'instances' }))}
                    className="btn-secondary rounded-lg px-3 py-1.5 text-xs font-medium"
                  >
                    前往实例与 Colab 页
                  </button>
                </div>
              </div>
            ) : (
              <div className="text-center space-y-2 select-none">
                <div className="mx-auto h-12 w-12 rounded-xl border border-zinc-300 dark:border-obsidian-700 bg-white dark:bg-obsidian-900 flex items-center justify-center">
                  <ImageIcon className="w-6 h-6 text-zinc-500 dark:text-[#9AA1B2]" />
                </div>
                <div className="text-sm font-medium text-zinc-700 dark:text-[#D5D9E4]">画布已就绪</div>
                <div className="text-xs text-zinc-500 dark:text-[#9AA1B2]">
                  调整参数点击「运行工作流」，或直接将 ComfyUI 的 .json / .png 原图拖入窗口
                </div>
              </div>
            )}

            {/* Generation Metadata Floating Drawer */}
            <AnimatePresence>
              {showMetadata && activeJob && activeJob.paramsSummary && (
                <motion.div
                  initial={{ opacity: 0, y: 14, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 12, scale: 0.98 }}
                  transition={{ type: 'spring', stiffness: 360, damping: 30 }}
                  className="absolute bottom-4 left-4 right-4 max-w-2xl mx-auto studio-card p-4 shadow-2xl space-y-2.5 text-xs z-10"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">生成参数快照 ({activeJob.workflowName})</span>
                    <button
                      type="button"
                      onClick={() => void onReuseJob(activeJob.id)}
                      className="btn-primary rounded px-2.5 py-1 text-xs inline-flex items-center gap-1"
                    >
                      <RotateCcw className="w-3 h-3" />
                      一键复用全部参数
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2 max-h-36 overflow-y-auto">
                    {activeJob.paramsSummary.map((p) => (
                      <div key={p.id} className="rounded bg-zinc-100 dark:bg-obsidian-850 px-2.5 py-1.5">
                        <div className="text-[10px] text-zinc-500 dark:text-[#9AA1B2]">{p.label}</div>
                        <div className="font-mono text-xs truncate">{p.value}</div>
                      </div>
                    ))}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {activeJob && (activeJob.status === 'running' || activeJob.status === 'queued') && (
              <div className="absolute bottom-0 inset-x-0 h-1 bg-zinc-300 dark:bg-obsidian-700">
                <motion.div
                  animate={{ width: `${activeJob.progress}%` }}
                  className="h-full bg-[#3B82F6]"
                />
              </div>
            )}
          </div>

          {/* Floating Right-Edge Handle Pill when Gallery is Closed */}
          <AnimatePresence>
            {!showGallery && (
              <motion.button
                key="gallery-open-pill"
                type="button"
                initial={{ x: 24, opacity: 0 }}
                animate={{ x: 0, opacity: 1 }}
                exit={{ x: 24, opacity: 0 }}
                transition={{ type: 'spring', stiffness: 360, damping: 30 }}
                onClick={() => setShowGallery(true)}
                title="向左悬浮展开历史图库与队列"
                className="absolute right-0 top-1/2 -translate-y-1/2 z-10 flex items-center gap-1 pl-2 pr-1.5 py-2.5 rounded-l-xl border border-r-0 border-border-subtle bg-panel/95 backdrop-blur-md shadow-lg text-xs font-medium text-ink-secondary hover:text-accent hover:bg-panel transition-colors"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span className="flex flex-col items-center leading-tight gap-0.5">
                  <span>图</span>
                  <span>库</span>
                  {filteredJobs.length > 0 && (
                    <span className="mt-0.5 min-w-[18px] text-center rounded-full bg-accent/15 text-accent font-mono text-[10px] px-1 py-0.5 leading-none">
                      {filteredJobs.length}
                    </span>
                  )}
                </span>
              </motion.button>
            )}
          </AnimatePresence>

          {/* RIGHT FLOATING GALLERY & QUEUE DRAWER (Expands leftward over canvas without shifting preview image) */}
          <AnimatePresence>
            {showGallery && (
              <motion.div
                key="right-gallery-drawer"
                initial={{ x: '100%', opacity: 0.2 }}
                animate={{ x: 0, opacity: 1 }}
                exit={{ x: '100%', opacity: 0 }}
                transition={{ type: 'spring', stiffness: 340, damping: 32 }}
                className="absolute top-0 right-0 bottom-0 z-20 flex shadow-2xl"
              >
                <div
                  onMouseDown={startGalleryResize}
                  title="左右拖拽调整图库面板宽度"
                  className="hidden lg:block w-1.5 cursor-col-resize bg-transparent hover:bg-blue-500/60 transition-colors shrink-0"
                />
                <aside
                  style={{ width: galleryLayout === 'grid' ? Math.max(galleryWidth, 340) : galleryWidth }}
                  className="border-l border-border-subtle bg-panel/95 backdrop-blur-md flex flex-col shrink-0 h-full transition-[width] duration-200 ease-out"
                >
                <div className="px-3.5 py-2.5 border-b flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-zinc-900 dark:text-[#F3F4F6] truncate">
                    图库与队列 ({filteredJobs.length})
                  </span>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => setGalleryFilter('all')}
                      className={`rounded px-1.5 py-0.5 text-[11px] transition-colors ${
                        galleryFilter === 'all'
                          ? 'bg-blue-500/15 text-blue-600 dark:text-blue-300 font-medium'
                          : 'text-zinc-500 dark:text-[#9AA1B2]'
                      }`}
                    >
                      全部
                    </button>
                    <button
                      type="button"
                      onClick={() => setGalleryFilter('fav')}
                      className={`rounded px-1.5 py-0.5 text-[11px] transition-colors ${
                        galleryFilter === 'fav'
                          ? 'bg-blue-500/15 text-blue-600 dark:text-blue-300 font-medium'
                          : 'text-zinc-500 dark:text-[#9AA1B2]'
                      }`}
                    >
                      收藏
                    </button>
                    <button
                      type="button"
                      onClick={() => setGalleryLayout((l) => (l === 'list' ? 'grid' : 'list'))}
                      className="p-1 rounded text-zinc-500 dark:text-[#9AA1B2] hover:bg-zinc-100 dark:hover:bg-obsidian-800 transition-colors"
                      title={galleryLayout === 'list' ? '切换双列网格视图' : '切换详情列表视图'}
                    >
                      {galleryLayout === 'list' ? (
                        <LayoutGrid className="w-3.5 h-3.5" />
                      ) : (
                        <List className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowGallery(false)}
                      className="p-1 rounded text-zinc-500 dark:text-[#9AA1B2] hover:bg-zinc-100 dark:hover:bg-obsidian-800 transition-colors"
                      title="收起图库抽屉"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div
                  className={
                    galleryLayout === 'grid' && filteredJobs.length > 0
                      ? 'flex-1 overflow-y-auto p-2.5 grid grid-cols-2 gap-2.5 content-start'
                      : 'flex-1 overflow-y-auto divide-y divide-zinc-200 dark:divide-obsidian-700/70'
                  }
                >
                {filteredJobs.length === 0 ? (
                  <div className="p-6 text-center text-xs text-zinc-500 dark:text-[#9AA1B2] space-y-1.5">
                    <Clock className="w-5 h-5 mx-auto opacity-60" />
                    <div>{galleryFilter === 'fav' ? '暂无收藏项' : '暂无生成记录'}</div>
                  </div>
                ) : galleryLayout === 'grid' ? (
                  filteredJobs.map((job) => (
                    <div
                      key={job.id}
                      onClick={() => setSelectedJobId(job.id)}
                      className={`rounded-xl border p-2 cursor-pointer flex flex-col gap-1.5 overflow-hidden transition-all ${
                        activeJob?.id === job.id
                          ? 'bg-blue-500/10 border-blue-500/60 ring-1 ring-blue-500/30'
                          : 'bg-surface-subtle/60 border-border-subtle hover:border-accent/50'
                      }`}
                    >
                      {job.outputs[0] ? (
                        <img
                          src={job.outputs[0].url}
                          alt=""
                          onClick={(e) => {
                            e.stopPropagation();
                            setLightboxJobId(job.id);
                          }}
                          title="点击独立大图预览（不打断后台生成）"
                          className="w-full aspect-square rounded-lg object-cover border border-border-subtle hover:opacity-95 transition-opacity"
                        />
                      ) : (
                        <div className="w-full aspect-[4/3] rounded-lg border border-border-subtle bg-panel flex flex-col items-center justify-center gap-1">
                          {job.status === 'completed' ? (
                            <CheckCircle2 className="w-5 h-5 text-emerald-500" />
                          ) : job.status === 'failed' ? (
                            <AlertCircle className="w-5 h-5 text-rose-500" />
                          ) : (
                            <Loader2 className="w-5 h-5 text-blue-500 animate-spin" />
                          )}
                          <span className="text-[10px] text-ink-muted">
                            {job.status === 'failed' ? '未完成' : job.status === 'completed' ? '已完成' : '生成中'}
                          </span>
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="text-[11px] font-medium text-ink-primary truncate" title={job.workflowName}>
                          {job.workflowName}
                        </div>
                        <div className="text-[10px] font-mono text-ink-muted truncate">
                          {new Date(job.startedAt).toLocaleTimeString()}
                        </div>
                      </div>
                      <div className="flex items-center justify-between pt-0.5 border-t border-border-subtle/60">
                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void onFavoriteJob(job.id, !job.favorite);
                            }}
                            className={`p-1 rounded hover:bg-surface-hover ${job.favorite ? 'text-amber-400' : 'text-ink-muted'}`}
                            title="收藏"
                          >
                            <Star className={`w-3 h-3 ${job.favorite ? 'fill-current' : ''}`} />
                          </button>
                          {job.promptSnapshot && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void onReuseJob(job.id);
                              }}
                              className="p-1 rounded text-ink-muted hover:text-accent hover:bg-surface-hover"
                              title="复用此图参数"
                            >
                              <RotateCcw className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void onDeleteJob(job.id);
                          }}
                          className="p-1 rounded text-ink-muted hover:text-rose-500 hover:bg-surface-hover"
                          title="删除记录"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  ))
                ) : (
                  filteredJobs.map((job) => (
                    <div
                      key={job.id}
                      onClick={() => setSelectedJobId(job.id)}
                      className={`p-3 cursor-pointer flex items-start gap-2.5 transition-colors ${
                        activeJob?.id === job.id
                          ? 'bg-blue-500/10 border-l-2 border-l-blue-500'
                          : 'hover:bg-zinc-50 dark:hover:bg-obsidian-850'
                      }`}
                    >
                      {job.outputs[0] ? (
                        <img
                          src={job.outputs[0].url}
                          alt=""
                          onClick={(e) => {
                            e.stopPropagation();
                            setLightboxJobId(job.id);
                          }}
                          title="点击独立大图预览（不打断后台生成）"
                          className="w-11 h-11 rounded object-cover border shrink-0 hover:ring-2 hover:ring-blue-500 transition-all"
                        />
                      ) : (
                        <div className="w-11 h-11 rounded border bg-zinc-100 dark:bg-obsidian-850 flex items-center justify-center shrink-0">
                          {job.status === 'completed' ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                          ) : job.status === 'failed' ? (
                            <AlertCircle className="w-4 h-4 text-rose-500" />
                          ) : (
                            <Loader2 className="w-4 h-4 text-blue-500 animate-spin" />
                          )}
                        </div>
                      )}
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="text-xs font-medium text-zinc-900 dark:text-[#F3F4F6] truncate">
                          {job.workflowName}
                        </div>
                        <div className="text-[11px] font-mono text-zinc-500 dark:text-[#9AA1B2] flex items-center gap-1.5">
                          <span>{new Date(job.startedAt).toLocaleTimeString()}</span>
                          {job.sweepLabel && (
                            <span className="truncate text-blue-500">{job.sweepLabel}</span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 pt-0.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void onFavoriteJob(job.id, !job.favorite);
                            }}
                            className={`p-1 rounded hover:bg-zinc-200 dark:hover:bg-obsidian-800 ${
                              job.favorite ? 'text-amber-400' : 'text-zinc-400'
                            }`}
                            title="收藏"
                          >
                            <Star className={`w-3 h-3 ${job.favorite ? 'fill-current' : ''}`} />
                          </button>
                          {job.promptSnapshot && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void onReuseJob(job.id);
                              }}
                              className="p-1 rounded text-zinc-400 hover:text-blue-500 hover:bg-zinc-200 dark:hover:bg-obsidian-800"
                              title="复用此图参数"
                            >
                              <RotateCcw className="w-3 h-3" />
                            </button>
                          )}
                          {job.outputs.length > 0 && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setCompareBId(job.id);
                                setCompareMode(true);
                              }}
                              className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
                                compareBId === job.id && compareMode
                                  ? 'bg-blue-500/20 text-blue-500'
                                  : 'text-zinc-400 hover:text-blue-500 hover:bg-zinc-200 dark:hover:bg-obsidian-800'
                              }`}
                              title="设为 A/B 对比图 B"
                            >
                              对比B
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void onDeleteJob(job.id);
                            }}
                            className="p-1 rounded text-zinc-400 hover:text-rose-500 hover:bg-zinc-200 dark:hover:bg-obsidian-800"
                            title="删除记录"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))
                )}
                </div>
              </aside>
            </motion.div>
          )}
          </AnimatePresence>
        </div>
      </section>

      <SweepModal
        open={sweepOpen}
        params={allParams}
        onClose={() => setSweepOpen(false)}
        onRunSweep={onRunSweep}
      />

      <LightboxModal
        jobs={jobs}
        activeJobId={lightboxJobId}
        onSelectJobId={setLightboxJobId}
        onClose={() => setLightboxJobId(null)}
        onReuseJob={onReuseJob}
      />
    </div>
  );
};
