import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  LayoutGrid,
  FolderKanban,
  Box,
  Server,
  Puzzle,
  Bot,
  Search,
  Play,
  Sun,
  Moon,
} from 'lucide-react';
import type {
  ColabTelemetry,
  ExecutionJob,
  KernelTaskProgress,
  McpActivityEvent,
  SystemTelemetry,
} from '@langbai/core';
import { api, WorkbenchSnapshot } from './lib/api';
import { playCompletionChime } from './lib/completion-sound';
import { TelemetryBar } from './components/TelemetryBar';
import { StudioView } from './components/StudioView';
import { WorkflowsView } from './components/WorkflowsView';
import { ModelsView } from './components/ModelsView';
import { InstancesView } from './components/InstancesView';
import { PluginsView } from './components/PluginsView';
import { McpHubView } from './components/McpHubView';
import { ErrorBoundary } from './components/ErrorBoundary';

type NavTab = 'studio' | 'workflows' | 'models' | 'instances' | 'plugins' | 'mcp';

export default function App() {
  const [snapshot, setSnapshot] = useState<WorkbenchSnapshot | null>(null);
  const [nav, setNav] = useState<NavTab>('studio');
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    const saved = localStorage.getItem('langbai-theme');
    return saved ? saved === 'dark' : true;
  });
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    const saved = localStorage.getItem('langbai-sound');
    return saved ? saved === 'on' : true;
  });
  const soundEnabledRef = useRef(soundEnabled);
  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
    localStorage.setItem('langbai-sound', soundEnabled ? 'on' : 'off');
  }, [soundEnabled]);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState('');
  const [toast, setToast] = useState<string | null>(null);
  const [livePreviewUrl, setLivePreviewUrl] = useState<string | null>(null);
  const [undoStack, setUndoStack] = useState<Array<Record<string, unknown>>>([]);
  const [redoStack, setRedoStack] = useState<Array<Record<string, unknown>>>([]);
  const debounceTimer = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 3200);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    localStorage.setItem('langbai-theme', darkMode ? 'dark' : 'light');
  }, [darkMode]);

  const loadState = useCallback(async () => {
    try {
      const data = await api.getState();
      setSnapshot(data);
    } catch (err) {
      console.error('Failed to load workbench state:', err);
    }
  }, []);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if (e.key === 'Escape') {
        setPaletteOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Exponential-backoff auto-reconnecting WebSocket for live telemetry, MCP sync, jobs & denoising preview
  useEffect(() => {
    let ws: WebSocket | null = null;
    let closedByCleanup = false;
    let retryMs = 1000;
    let retryTimer: number | null = null;

    const connect = () => {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${proto}//${window.location.host}/ws`);

      ws.onopen = () => {
        if (retryMs > 1000) {
          void loadState();
        }
        retryMs = 1000;
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data) as { type: string; payload: unknown };
          if (msg.type === 'job:preview') {
            const p = msg.payload as { dataUrl?: string };
            if (p.dataUrl) setLivePreviewUrl(p.dataUrl);
            return;
          }
          setSnapshot((prev) => {
            if (!prev) return prev;
            switch (msg.type) {
              case 'telemetry:system':
                return { ...prev, telemetry: msg.payload as SystemTelemetry };
              case 'telemetry:colab':
                return { ...prev, colabTelemetry: msg.payload as ColabTelemetry };
              case 'workflow:updated':
              case 'workflow:activated': {
                const p = msg.payload as {
                  workflow: WorkbenchSnapshot['activeWorkflow'];
                  compiled: WorkbenchSnapshot['compiledSchema'];
                };
                return {
                  ...prev,
                  activeWorkflow: p.workflow,
                  activeWorkflowId: p.workflow.id,
                  compiledSchema: p.compiled,
                };
              }
              case 'job:updated': {
                const job = msg.payload as ExecutionJob;
                const prevJob = prev.jobs.find((j) => j.id === job.id);
                if (job.status === 'completed' && prevJob?.status !== 'completed' && soundEnabledRef.current) {
                  playCompletionChime();
                }
                if (job.status === 'completed' || job.status === 'failed' || job.status === 'interrupted') {
                  setLivePreviewUrl(null);
                }
                const exists = prev.jobs.some((j) => j.id === job.id);
                const jobs = exists
                  ? prev.jobs.map((j) => (j.id === job.id ? job : j))
                  : [job, ...prev.jobs];
                return { ...prev, jobs };
              }
              case 'mcp:event': {
                const ev = msg.payload as McpActivityEvent;
                const exists = prev.mcpEvents.some((e) => e.id === ev.id);
                const mcpEvents = exists
                  ? prev.mcpEvents.map((e) => (e.id === ev.id ? ev : e))
                  : [ev, ...prev.mcpEvents];
                return { ...prev, mcpEvents };
              }
              case 'kernel:progress':
                return { ...prev, kernelTask: msg.payload as KernelTaskProgress };
              default:
                return prev;
            }
          });
        } catch {
          // ignore
        }
      };

      ws.onclose = () => {
        if (closedByCleanup) return;
        retryTimer = window.setTimeout(() => {
          retryMs = Math.min(8000, retryMs * 2);
          connect();
        }, retryMs);
      };
    };

    connect();
    return () => {
      closedByCleanup = true;
      if (retryTimer) window.clearTimeout(retryTimer);
      ws?.close();
    };
  }, [loadState]);

  const applyLocalOverrides = (overrides: Record<string, unknown>, recordHistory = true) => {
    setSnapshot((prev) => {
      if (!prev) return prev;
      if (recordHistory) {
        const prevValues: Record<string, unknown> = {};
        const allPrev = Object.values(prev.compiledSchema.groups).flat();
        for (const key of Object.keys(overrides)) {
          const found = allPrev.find((p) => p.id === key);
          if (found) prevValues[key] = found.value;
        }
        if (Object.keys(prevValues).length > 0) {
          setUndoStack((s) => [...s.slice(-29), prevValues]);
          setRedoStack([]);
        }
      }
      const updateList = (list: typeof prev.compiledSchema.pinnedParams) =>
        list.map((p) => (Object.prototype.hasOwnProperty.call(overrides, p.id) ? { ...p, value: overrides[p.id] } : p));
      const newGroups = { ...prev.compiledSchema.groups };
      (Object.keys(newGroups) as Array<keyof typeof newGroups>).forEach((k) => {
        newGroups[k] = updateList(newGroups[k]);
      });
      return {
        ...prev,
        compiledSchema: {
          ...prev.compiledSchema,
          pinnedParams: updateList(prev.compiledSchema.pinnedParams),
          groups: newGroups,
          nodes: prev.compiledSchema.nodes.map((n) => ({
            ...n,
            params: updateList(n.params),
          })),
        },
      };
    });

    if (debounceTimer.current) window.clearTimeout(debounceTimer.current);
    debounceTimer.current = window.setTimeout(() => {
      void api.updateParams(overrides);
    }, 150);
  };

  const handleUndo = () => {
    if (undoStack.length === 0 || !snapshot) return;
    const last = undoStack[undoStack.length - 1];
    const currentForRedo: Record<string, unknown> = {};
    const allCur = Object.values(snapshot.compiledSchema.groups).flat();
    for (const k of Object.keys(last)) {
      const found = allCur.find((p) => p.id === k);
      if (found) currentForRedo[k] = found.value;
    }
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((s) => [...s.slice(-29), currentForRedo]);
    applyLocalOverrides(last, false);
    showToast('已撤销上一次参数修改');
  };

  const handleRedo = () => {
    if (redoStack.length === 0 || !snapshot) return;
    const next = redoStack[redoStack.length - 1];
    const currentForUndo: Record<string, unknown> = {};
    const allCur = Object.values(snapshot.compiledSchema.groups).flat();
    for (const k of Object.keys(next)) {
      const found = allCur.find((p) => p.id === k);
      if (found) currentForUndo[k] = found.value;
    }
    setRedoStack((s) => s.slice(0, -1));
    setUndoStack((s) => [...s.slice(-29), currentForUndo]);
    applyLocalOverrides(next, false);
    showToast('已重做参数修改');
  };

  const handleTogglePin = async (paramId: string, pinned: boolean) => {
    const res = await api.togglePin(paramId, pinned);
    setSnapshot((prev) =>
      prev ? { ...prev, activeWorkflow: res.workflow, compiledSchema: res.compiled } : prev
    );
    showToast(pinned ? '已置顶到常用参数面板' : '已取消置顶');
  };

  const handleRun = async (batchCount = 1) => {
    try {
      await api.executeWorkflow({ batchCount });
      showToast(batchCount > 1 ? `已提交连续 ${batchCount} 张渲染任务` : '已提交渲染任务');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '提交任务失败');
    }
  };

  const handleRunSweep = async (paramId: string, values: unknown[]) => {
    try {
      await api.executeWorkflow({ sweep: { paramId, values } });
      showToast(`已提交 ${values.length} 组参数对比批跑任务`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '批跑提交失败');
    }
  };

  if (!snapshot) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm font-mono text-zinc-400">
        正在加载 Langbai ComfyUI 工作台...
      </div>
    );
  }

  const isRunning = snapshot.jobs.some((j) => j.status === 'running' || j.status === 'queued');

  const navItems: Array<{
    id: NavTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'studio', label: '创作台', icon: LayoutGrid },
    { id: 'workflows', label: '工作流库', icon: FolderKanban },
    { id: 'models', label: '模型库', icon: Box },
    { id: 'instances', label: '实例与 Colab', icon: Server },
    { id: 'plugins', label: '插件节点', icon: Puzzle },
    { id: 'mcp', label: 'MCP 服务', icon: Bot },
  ];

  return (
    <div className="min-h-screen flex flex-col">
      <TelemetryBar
        activeInstance={snapshot.activeInstance}
        telemetry={snapshot.telemetry}
        colabTelemetry={snapshot.colabTelemetry}
        darkMode={darkMode}
        soundEnabled={soundEnabled}
        onToggleTheme={() => setDarkMode((d) => !d)}
        onToggleSound={() => setSoundEnabled((s) => !s)}
        onOpenPalette={() => setPaletteOpen(true)}
        onGoInstances={() => setNav('instances')}
      />

      <div className="flex-1 flex min-h-0">
        {/* High-Contrast Left Navigation Rail */}
        <aside className="w-16 sm:w-[96px] border-r studio-glass flex flex-col items-center py-3 gap-1 shrink-0">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = nav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                title={item.label}
                aria-label={item.label}
                onClick={() => setNav(item.id)}
                className={`w-12 sm:w-[82px] py-2.5 px-1.5 rounded-lg flex flex-col items-center gap-1 text-[11px] font-medium border transition-colors duration-100 ${
                  active
                    ? 'bg-blue-500/12 border-blue-500/35 text-blue-600 dark:text-blue-400'
                    : 'border-transparent text-zinc-700 dark:text-[#C2C7D4] hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-obsidian-850'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span className="hidden sm:block whitespace-nowrap">{item.label}</span>
              </button>
            );
          })}
        </aside>

        {/* Main Workspace Canvas */}
        <main className="flex-1 p-4 sm:p-6 overflow-y-auto">
          <motion.div
            key={nav}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.14, ease: 'easeOut' }}
            className="max-w-[1680px] mx-auto h-full"
          >
            {nav === 'studio' && (
              <ErrorBoundary scopeName="创作台">
                <StudioView
                  workflows={snapshot.workflows}
                  activeWorkflow={snapshot.activeWorkflow}
                  compiledSchema={snapshot.compiledSchema}
                  missingNodes={snapshot.missingNodes ?? []}
                  jobs={snapshot.jobs}
                  isRunning={isRunning}
                  livePreviewUrl={livePreviewUrl}
                  canUndo={undoStack.length > 0}
                  canRedo={redoStack.length > 0}
                  onUndo={handleUndo}
                  onRedo={handleRedo}
                  onChangeSeedPolicy={async (policy) => {
                    await api.updateWorkflowMeta(snapshot.activeWorkflow.id, { seedPolicy: policy });
                    await loadState();
                    showToast(
                      policy === 'fixed'
                        ? '种子策略：固定不变'
                        : policy === 'increment'
                        ? '种子策略：每次递增 +1'
                        : '种子策略：每次自动随机'
                    );
                  }}
                  onSelectWorkflow={async (id) => {
                    setUndoStack([]);
                    setRedoStack([]);
                    const res = await api.activateWorkflow(id);
                    setSnapshot((prev) =>
                      prev
                        ? {
                            ...prev,
                            activeWorkflowId: id,
                            activeWorkflow: res.workflow,
                            compiledSchema: res.compiled,
                          }
                        : prev
                    );
                    showToast(`已切换工作流：${res.workflow.name}`);
                  }}
                  onImportWorkflow={async (name, json) => {
                    const res = await api.importWorkflow({ name, json });
                    await loadState();
                    showToast(`已编译导入工作流：${res.workflow.name}`);
                  }}
                  onUpdateParam={(id, val) => applyLocalOverrides({ [id]: val })}
                  onBatchUpdateParams={applyLocalOverrides}
                  onTogglePin={handleTogglePin}
                  onRun={handleRun}
                  onRunSweep={handleRunSweep}
                  onInterrupt={async () => {
                    await api.interruptExecution();
                    showToast('已发送中断信号');
                  }}
                  onFavoriteJob={async (id, fav) => {
                    await api.favoriteJob(id, fav);
                    await loadState();
                  }}
                  onDeleteJob={async (id) => {
                    await api.deleteJob(id);
                    await loadState();
                    showToast('已删除历史记录');
                  }}
                  onReuseJob={async (id) => {
                    await api.reuseJob(id);
                    await loadState();
                    showToast('已恢复该次生成的全部参数');
                  }}
                  onToast={showToast}
                />
              </ErrorBoundary>
            )}

            {nav === 'workflows' && (
              <ErrorBoundary scopeName="工作流库">
                <WorkflowsView
                  workflows={snapshot.workflows}
                  activeWorkflowId={snapshot.activeWorkflowId}
                  onActivateAndOpen={async (id) => {
                    await api.activateWorkflow(id);
                    await loadState();
                    setNav('studio');
                  }}
                  onImportWorkflow={async (name, json) => {
                    const res = await api.importWorkflow({ name, json });
                    await loadState();
                    setNav('studio');
                    showToast(`已编译导入工作流：${res.workflow.name}`);
                  }}
                  onRefreshState={loadState}
                  onToast={showToast}
                />
              </ErrorBoundary>
            )}

            {nav === 'models' && (
              <ErrorBoundary scopeName="模型库">
                <ModelsView onToast={showToast} />
              </ErrorBoundary>
            )}

            {nav === 'instances' && (
              <ErrorBoundary scopeName="实例与 Colab">
                <InstancesView
                  instances={snapshot.instances}
                  activeInstanceId={snapshot.activeInstanceId}
                  colabTelemetry={snapshot.colabTelemetry}
                  kernelTask={snapshot.kernelTask}
                  kernelSettings={snapshot.kernelSettings}
                  managedRunning={snapshot.managedRunning}
                  onRefreshState={loadState}
                  onToast={showToast}
                />
              </ErrorBoundary>
            )}

            {nav === 'plugins' && (
              <ErrorBoundary scopeName="插件节点">
                <PluginsView objectInfoCount={snapshot.objectInfoCount} onToast={showToast} />
              </ErrorBoundary>
            )}

            {nav === 'mcp' && (
              <ErrorBoundary scopeName="MCP 服务">
                <McpHubView events={snapshot.mcpEvents} onToast={showToast} />
              </ErrorBoundary>
            )}
          </motion.div>
        </main>
      </div>

      {/* Command Palette (Ctrl+K) */}
      <AnimatePresence>
        {paletteOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setPaletteOpen(false)}
            className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-start justify-center pt-24 p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.97 }}
              onClick={(e) => e.stopPropagation()}
              className="studio-card max-w-lg w-full overflow-hidden shadow-2xl"
            >
              <div className="flex items-center gap-2.5 px-4 py-3 border-b">
                <Search className="w-4 h-4 text-zinc-500 dark:text-[#9AA1B2]" />
                <input
                  autoFocus
                  value={paletteQuery}
                  onChange={(e) => setPaletteQuery(e.target.value)}
                  placeholder="搜索工作流、切换主题或运行任务..."
                  className="flex-1 bg-transparent text-sm focus:outline-none"
                />
              </div>
              <div className="p-2 max-h-72 overflow-y-auto space-y-1 text-xs">
                <button
                  onClick={() => {
                    setPaletteOpen(false);
                    void handleRun();
                  }}
                  className="w-full flex items-center gap-2.5 rounded-md px-3 py-2 hover:bg-zinc-100 dark:hover:bg-obsidian-800 text-left"
                >
                  <Play className="w-3.5 h-3.5 text-blue-500" />
                  立即运行当前工作流
                </button>
                <button
                  onClick={() => {
                    setDarkMode((d) => !d);
                    setPaletteOpen(false);
                  }}
                  className="w-full flex items-center gap-2.5 rounded-md px-3 py-2 hover:bg-zinc-100 dark:hover:bg-obsidian-800 text-left"
                >
                  {darkMode ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-blue-500" />}
                  切换深色 / 浅色主题
                </button>
                {snapshot.workflows
                  .filter((w) => w.name.toLowerCase().includes(paletteQuery.toLowerCase()))
                  .map((w) => (
                    <button
                      key={w.id}
                      onClick={async () => {
                        await api.activateWorkflow(w.id);
                        await loadState();
                        setNav('studio');
                        setPaletteOpen(false);
                      }}
                      className="w-full flex items-center justify-between rounded-md px-3 py-2 hover:bg-zinc-100 dark:hover:bg-obsidian-800 text-left"
                    >
                      <span>切换工作流：{w.name}</span>
                      <span className="text-[11px] text-zinc-500 dark:text-[#9AA1B2] font-mono">
                        Workflow
                      </span>
                    </button>
                  ))}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Floating Toast */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            className="fixed bottom-5 right-5 z-50 rounded-lg border border-blue-500/40 bg-obsidian-900 text-white px-4 py-2.5 text-xs shadow-2xl"
          >
            {toast}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
