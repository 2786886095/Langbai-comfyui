import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence, MotionConfig } from 'framer-motion';
import {
  LayoutGrid,
  FolderKanban,
  Box,
  Server,
  Puzzle,
  Bot,
  Settings,
  Search,
  Play,
  Sun,
  Moon,
  Images,
  Globe,
  BookOpen,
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
import {
  SettingsView,
  type UiDensity,
  type UiFontFamily,
  type UiFontScale,
  type UiFontWeight,
} from './components/SettingsView';
import { WorksView } from './components/WorksView';
import { OnlineGalleryView } from './components/OnlineGalleryView';
import { PromptLibraryView } from './components/PromptLibraryView';
import { TaskTracker, type TrackedTask } from './components/TaskTracker';
import { LightboxModal } from './components/LightboxModal';
import { ErrorBoundary } from './components/ErrorBoundary';

type NavTab = 'studio' | 'works' | 'gallery' | 'library' | 'workflows' | 'models' | 'instances' | 'plugins' | 'mcp' | 'settings';

const SCALE_TO_PX: Record<UiFontScale, number> = {
  sm: 15.2,
  md: 16.8,
  lg: 18.4,
  xl: 20,
};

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
  const [fontScale, setFontScale] = useState<UiFontScale>(
    () => (localStorage.getItem('langbai-font-scale') as UiFontScale) || 'md',
  );
  const [fontWeight, setFontWeight] = useState<UiFontWeight>(
    () => (localStorage.getItem('langbai-font-weight') as UiFontWeight) || '500',
  );
  const [fontFamily, setFontFamily] = useState<UiFontFamily>(
    () => (localStorage.getItem('langbai-font-family') as UiFontFamily) || 'noto',
  );
  const [customFontUrl, setCustomFontUrl] = useState<string>(
    () => localStorage.getItem('langbai-custom-font-url') || '',
  );
  const [density, setDensity] = useState<UiDensity>(
    () => (localStorage.getItem('langbai-density') as UiDensity) || 'comfortable',
  );
  const [animationsEnabled, setAnimationsEnabled] = useState<boolean>(
    () => localStorage.getItem('langbai-animations') !== '0',
  );
  const [worksLightboxJobId, setWorksLightboxJobId] = useState<string | null>(null);
  const [tagPackDownloadTask, setTagPackDownloadTask] = useState<TrackedTask | null>(null);
  const [closeModalOpen, setCloseModalOpen] = useState(false);
  const [rememberCloseChoice, setRememberCloseChoice] = useState(false);
  const [splashMinElapsed, setSplashMinElapsed] = useState(false);

  useEffect(() => {
    const t = window.setTimeout(() => setSplashMinElapsed(true), 1600);
    return () => window.clearTimeout(t);
  }, []);

  // Sync saved closeAction to Electron main process & subscribe to unified in-app close dialog
  useEffect(() => {
    type DesktopBridge = {
      setCloseAction?: (a: string) => void;
      confirmTray?: () => void;
      confirmQuit?: () => void;
      onCloseRequested?: (cb: () => void) => () => void;
    };
    const desktop = (window as unknown as { langbaiDesktop?: DesktopBridge }).langbaiDesktop;
    void api.getAppConfig().then((r) => {
      const action = r.appConfig?.network?.closeAction;
      if (action) desktop?.setCloseAction?.(action);
    }).catch(() => {});
    const off = desktop?.onCloseRequested?.(() => {
      setRememberCloseChoice(false);
      setCloseModalOpen(true);
    });
    return () => { off?.(); };
  }, []);

  useEffect(() => {
    const rootPx = SCALE_TO_PX[fontScale] ?? 16.8;
    document.documentElement.style.setProperty('--ui-root-size', `${rootPx}px`);
    document.documentElement.style.setProperty('--ui-font-weight', fontWeight);
    document.documentElement.setAttribute('data-font-weight', fontWeight);
    document.documentElement.setAttribute('data-font-family', fontFamily);
    document.documentElement.setAttribute('data-density', density);
    localStorage.setItem('langbai-font-scale', fontScale);
    localStorage.setItem('langbai-font-weight', fontWeight);
    localStorage.setItem('langbai-font-family', fontFamily);
    localStorage.setItem('langbai-custom-font-url', customFontUrl);
    localStorage.setItem('langbai-density', density);
    localStorage.setItem('langbai-animations', animationsEnabled ? '1' : '0');

    // Dynamically inject @font-face when a custom user font is active
    let styleEl = document.getElementById('langbai-custom-font-style') as HTMLStyleElement | null;
    if (customFontUrl) {
      if (!styleEl) {
        styleEl = document.createElement('style');
        styleEl.id = 'langbai-custom-font-style';
        document.head.appendChild(styleEl);
      }
      styleEl.textContent = `@font-face { font-family: 'LangbaiCustomFont'; src: url('${customFontUrl}'); font-display: swap; }`;
    } else if (styleEl) {
      styleEl.textContent = '';
    }
  }, [fontScale, fontWeight, fontFamily, customFontUrl, density, animationsEnabled]);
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

  const [loadError, setLoadError] = useState<string | null>(null);
  const pendingOverridesRef = useRef<{ workflowId: string; overrides: Record<string, unknown> } | null>(null);

  const loadState = useCallback(async () => {
    try {
      const data = await api.getState();
      setSnapshot(data);
      setLoadError(null);
    } catch (err) {
      console.error('Failed to load workbench state:', err);
      setLoadError(err instanceof Error ? err.message : '无法连接到本地工作台服务');
    }
  }, []);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  // Silent startup check for new GitHub Release (once, 4s after launch)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void api.checkAppUpdate().then((info) => {
        if (info.hasUpdate) {
          showToast(`发现新版本 v${info.latestVersion}，可在「设置 → 软件更新」一键下载更新`);
        }
      }).catch(() => {
        // silent on offline
      });
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [showToast]);

  // Auto-retry initial state load if backend is still booting
  useEffect(() => {
    if (snapshot) return;
    const timer = window.setInterval(() => {
      void loadState();
    }, 2000);
    return () => window.clearInterval(timer);
  }, [snapshot, loadState]);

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
    const onNavEvent = (e: Event) => {
      const target = (e as CustomEvent<NavTab>).detail;
      if (target) setNav(target);
    };
    const onToastEvent = (e: Event) => {
      const msg = (e as CustomEvent<string>).detail;
      if (msg) showToast(msg);
    };
    window.addEventListener('langbai:navigate', onNavEvent);
    window.addEventListener('langbai:toast', onToastEvent);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('langbai:navigate', onNavEvent);
      window.removeEventListener('langbai:toast', onToastEvent);
    };
  }, [showToast]);

  // Poll tag-pack download status for global TaskTracker (G5)
  useEffect(() => {
    const check = () => {
      void api.getTagPackStatus().then((st) => {
        if (st.download.active) {
          setTagPackDownloadTask({
            id: `tagpack-${st.download.language}`,
            kind: 'tagpack',
            title: `离线词库下载 (${st.download.language})`,
            detail: `${(st.download.receivedBytes / 1024 / 1024).toFixed(1)} / ${(st.download.totalBytes / 1024 / 1024).toFixed(1)} MB`,
            progress: st.download.progress,
            status: 'running',
          });
        } else {
          setTagPackDownloadTask(null);
        }
      }).catch(() => {});
    };
    check();
    const timer = window.setInterval(check, 2500);
    return () => window.clearInterval(timer);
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
          if (msg.type === 'app:update-progress') {
            window.dispatchEvent(new CustomEvent('langbai:update-progress', { detail: msg.payload }));
            return;
          }
          if (msg.type === 'config:updated') {
            const p = msg.payload as {
              appConfig?: {
                ui?: {
                  theme?: 'dark' | 'light';
                  fontScale?: UiFontScale;
                  fontWeight?: UiFontWeight;
                  fontFamily?: UiFontFamily;
                  density?: UiDensity;
                  animationsEnabled?: boolean;
                };
                sound?: { enabled?: boolean };
                translateApi?: { provider?: string; baseUrl?: string; apiKey?: string; model?: string };
              };
            };
            // Only sync non-empty backend translateApi keys so saving network/resolution presets never wipes local API keys
            if (p.appConfig?.translateApi) {
              const t = p.appConfig.translateApi;
              if (t.provider) localStorage.setItem('langbai.translate.provider', t.provider);
              if (t.baseUrl) localStorage.setItem('langbai.translate.baseUrl', t.baseUrl);
              if (t.apiKey) localStorage.setItem('langbai.translate.apiKey', t.apiKey);
              if (t.model) localStorage.setItem('langbai.translate.model', t.model);
            }
            window.dispatchEvent(new CustomEvent('langbai:config-updated', { detail: p.appConfig }));
            return;
          }
          setSnapshot((prev) => {
            if (!prev) return prev;
            switch (msg.type) {
              case 'telemetry:system':
                return { ...prev, telemetry: msg.payload as SystemTelemetry };
              case 'telemetry:colab':
                return { ...prev, colabTelemetry: msg.payload as ColabTelemetry };
              case 'instances:updated': {
                const instances = msg.payload as WorkbenchSnapshot['instances'];
                const activeInstance =
                  instances.find((i) => i.id === prev.activeInstanceId) ?? instances[0] ?? prev.activeInstance;
                return { ...prev, instances, activeInstance };
              }
              case 'nodes:updated': {
                const p = msg.payload as { instanceId?: string; count?: number };
                if (typeof p.count === 'number') {
                  return { ...prev, objectInfoCount: p.count };
                }
                return prev;
              }
              case 'state:changed': {
                const p = msg.payload as Partial<WorkbenchSnapshot>;
                return {
                  ...prev,
                  ...(p.workflows ? { workflows: p.workflows } : {}),
                  ...(p.jobs ? { jobs: p.jobs } : {}),
                  ...(p.kernelSettings ? { kernelSettings: p.kernelSettings } : {}),
                  ...(p.activeInstanceId ? { activeInstanceId: p.activeInstanceId } : {}),
                };
              }
              case 'workflow:updated':
              case 'workflow:activated': {
                const p = msg.payload as {
                  workflow: WorkbenchSnapshot['activeWorkflow'];
                  compiled: WorkbenchSnapshot['compiledSchema'];
                  missingNodes?: WorkbenchSnapshot['missingNodes'];
                };
                // Preserve any uncommitted local keystrokes/slider drags for the same workflow
                let compiled = p.compiled;
                const pending = pendingOverridesRef.current;
                if (msg.type === 'workflow:updated' && pending && pending.workflowId === p.workflow.id) {
                  const ov = pending.overrides;
                  const patchList = (list: typeof compiled.pinnedParams) =>
                    list.map((item) =>
                      Object.prototype.hasOwnProperty.call(ov, item.id) ? { ...item, value: ov[item.id] } : item,
                    );
                  const patchedGroups = { ...compiled.groups };
                  (Object.keys(patchedGroups) as Array<keyof typeof patchedGroups>).forEach((k) => {
                    patchedGroups[k] = patchList(patchedGroups[k]);
                  });
                  compiled = {
                    ...compiled,
                    pinnedParams: patchList(compiled.pinnedParams),
                    groups: patchedGroups,
                    nodes: compiled.nodes.map((n) => ({ ...n, params: patchList(n.params) })),
                  };
                }
                return {
                  ...prev,
                  activeWorkflow: p.workflow,
                  activeWorkflowId: p.workflow.id,
                  compiledSchema: compiled,
                  ...(p.missingNodes !== undefined ? { missingNodes: p.missingNodes } : {}),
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

  const flushPendingOverrides = useCallback(async () => {
    if (debounceTimer.current) {
      window.clearTimeout(debounceTimer.current);
      debounceTimer.current = null;
    }
    const pending = pendingOverridesRef.current;
    if (!pending || Object.keys(pending.overrides).length === 0) return;
    pendingOverridesRef.current = null;
    try {
      await api.updateParams(pending.overrides, pending.workflowId);
    } catch {
      // ignore
    }
  }, []);

  const applyLocalOverrides = (overrides: Record<string, unknown>, recordHistory = true) => {
    const wfId = snapshot?.activeWorkflowId;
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

    if (wfId) {
      if (pendingOverridesRef.current && pendingOverridesRef.current.workflowId === wfId) {
        pendingOverridesRef.current.overrides = {
          ...pendingOverridesRef.current.overrides,
          ...overrides,
        };
      } else {
        pendingOverridesRef.current = { workflowId: wfId, overrides: { ...overrides } };
      }
    }

    if (debounceTimer.current) window.clearTimeout(debounceTimer.current);
    debounceTimer.current = window.setTimeout(() => {
      void flushPendingOverrides();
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
      await flushPendingOverrides();
      await api.executeWorkflow({ batchCount });
      showToast(batchCount > 1 ? `已提交连续 ${batchCount} 张渲染任务` : '已提交渲染任务');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '提交任务失败');
    }
  };

  const handleRunSweep = async (paramId: string, values: unknown[]) => {
    try {
      await flushPendingOverrides();
      await api.executeWorkflow({ sweep: { paramId, values } });
      showToast(`已提交 ${values.length} 组参数对比批跑任务`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '批跑提交失败');
    }
  };

  if (!snapshot || !splashMinElapsed) {
    return (
      <div className="h-screen w-screen overflow-hidden bg-panel select-none grid grid-cols-12">
        <motion.div
          initial={{ opacity: 0, x: -12 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.45, ease: 'easeOut' }}
          className="col-span-5 lg:col-span-5 px-12 sm:px-16 py-14 flex flex-col justify-between relative z-10"
        >
          <div className="space-y-6 my-auto">
            <div className="flex items-center gap-4">
              <img
                src="/icon.png"
                alt="Langbai ComfyUI"
                className="w-16 h-16 rounded-2xl object-cover shadow-lg ring-1 ring-accent/30 shrink-0"
              />
              <div>
                <div className="text-3xl font-bold text-ink-primary tracking-tight">Langbai ComfyUI</div>
                <div className="text-sm text-accent font-medium mt-1">Workbench · Desktop</div>
              </div>
            </div>
            <p className="text-sm text-ink-muted leading-relaxed max-w-md">
              零连线 ComfyUI 创作工作台 · 支持 Anima / Moss / Krea 2、51 万多语言词库、8 大在线画廊与 22 项全权限 MCP 协同
            </p>
          </div>

          <div className="space-y-3 max-w-md">
            <div className="h-2 w-full rounded-full bg-surface-subtle overflow-hidden">
              <motion.div
                initial={{ x: '-100%' }}
                animate={{ x: '100%' }}
                transition={{ repeat: Infinity, duration: 1.35, ease: 'easeInOut' }}
                className="h-full w-1/2 rounded-full bg-gradient-to-r from-sky-400 via-blue-500 to-indigo-500"
              />
            </div>
            <div className="text-xs font-mono text-ink-muted flex items-center justify-between gap-2">
              <span className="truncate">
                {snapshot
                  ? '工作台已就绪，正在进入...'
                  : loadError
                  ? `连接后端中（${loadError}）...`
                  : '正在唤醒工作台与本地算力引擎...'}
              </span>
              {loadError && !snapshot ? (
                <button
                  type="button"
                  onClick={() => void loadState()}
                  className="btn-secondary rounded px-2 py-0.5 text-[11px] shrink-0"
                >
                  重试
                </button>
              ) : (
                <span className="text-accent font-semibold">v1.0</span>
              )}
            </div>
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0.85, scale: 1.03 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.8, ease: 'easeOut' }}
          className="col-span-7 lg:col-span-7 relative overflow-hidden bg-gradient-to-br from-blue-500/10 to-indigo-500/10"
        >
          <img
            src="/splash-furina.webp"
            alt="Furina Splash"
            className="w-full h-full object-cover object-top"
          />
          <div className="pointer-events-none absolute inset-y-0 left-0 w-36 bg-gradient-to-r from-[rgb(var(--c-panel))] via-[rgb(var(--c-panel))/60] to-transparent" />
        </motion.div>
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
    { id: 'works', label: '作品收藏', icon: Images },
    { id: 'gallery', label: '在线画廊', icon: Globe },
    { id: 'library', label: '提示词库', icon: BookOpen },
    { id: 'workflows', label: '工作流库', icon: FolderKanban },
    { id: 'models', label: '模型库', icon: Box },
    { id: 'instances', label: '实例与 Colab', icon: Server },
    { id: 'plugins', label: '插件节点', icon: Puzzle },
    { id: 'mcp', label: 'MCP 服务', icon: Bot },
  ];

  // Aggregate live background tasks for G5 TaskTracker
  const trackedTasks: TrackedTask[] = [];
  for (const job of snapshot.jobs) {
    if (job.status === 'running' || job.status === 'queued') {
      trackedTasks.push({
        id: job.id,
        kind: 'generation',
        title: job.workflowName,
        detail: job.currentNodeTitle ? `节点：${job.currentNodeTitle}` : job.sweepLabel || '正在执行工作流',
        progress: job.progress,
        status: job.status,
      });
    }
  }
  if (tagPackDownloadTask) trackedTasks.push(tagPackDownloadTask);
  if (snapshot.kernelTask && snapshot.kernelTask.status === 'running') {
    trackedTasks.push({
      id: 'kernel-task',
      kind: 'other',
      title: '本机 ComfyUI 内核维护',
      detail: snapshot.kernelTask.logs[snapshot.kernelTask.logs.length - 1] || snapshot.kernelTask.action,
      progress: snapshot.kernelTask.progress,
      status: 'running',
    });
  }

  return (
    <MotionConfig reducedMotion={animationsEnabled ? 'never' : 'always'}>
      <div className="h-screen overflow-hidden flex flex-col">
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
          onGoSettings={() => setNav('settings')}
        />

        <div className="flex-1 flex min-h-0 overflow-hidden">
          {/* High-Contrast Left Navigation Rail with Pinned Bottom Settings & Tactile Spring Motion */}
          <aside className="w-16 sm:w-[96px] border-r studio-glass flex flex-col items-center justify-between py-3 shrink-0 h-full overflow-y-auto">
            <div className="flex flex-col items-center gap-1 w-full px-1.5">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = nav === item.id;
                return (
                  <motion.button
                    key={item.id}
                    whileHover={{ x: 1 }}
                    whileTap={{ scale: 0.96 }}
                    type="button"
                    title={item.label}
                    aria-label={item.label}
                    onClick={() => setNav(item.id)}
                    className={`relative w-full py-2.5 px-1.5 rounded-lg flex flex-col items-center gap-1 text-xs font-medium border transition-all duration-150 ${
                      active
                        ? 'bg-blue-500/12 border-blue-500/35 text-blue-600 dark:text-blue-400 shadow-sm'
                        : 'border-transparent text-zinc-700 dark:text-[#C4CAD6] hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-obsidian-850'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="nav-active-bar"
                        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                        className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-blue-500"
                      />
                    )}
                    <Icon className="w-4 h-4" />
                    <span className="hidden sm:block whitespace-nowrap text-[11px]">{item.label}</span>
                  </motion.button>
                );
              })}
            </div>

            <div className="w-full px-1.5 pt-2 border-t">
              <motion.button
                whileHover={{ x: 1 }}
                whileTap={{ scale: 0.96 }}
                type="button"
                title="设置"
                aria-label="设置"
                onClick={() => setNav('settings')}
                className={`relative w-full py-2.5 px-1.5 rounded-lg flex flex-col items-center gap-1 text-xs font-medium border transition-all duration-150 ${
                  nav === 'settings'
                    ? 'bg-blue-500/12 border-blue-500/35 text-blue-600 dark:text-blue-400 shadow-sm'
                    : 'border-transparent text-zinc-700 dark:text-[#C4CAD6] hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-obsidian-850'
                }`}
              >
                {nav === 'settings' && (
                  <motion.span
                    layoutId="nav-active-bar"
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-blue-500"
                  />
                )}
                <Settings className="w-4 h-4" />
                <span className="hidden sm:block whitespace-nowrap text-[11px]">设置</span>
              </motion.button>
            </div>
          </aside>

        {/* Main Workspace Canvas */}
        <main className="flex-1 p-4 sm:p-6 overflow-y-auto overflow-x-hidden min-w-0">
          <motion.div
            key={nav}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.14, ease: 'easeOut' }}
            className="w-full max-w-[1680px] mx-auto h-full min-w-0"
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
                    await flushPendingOverrides();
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
                            ...(res.missingNodes !== undefined ? { missingNodes: res.missingNodes } : {}),
                          }
                        : prev
                    );
                    showToast(`已切换工作流：${res.workflow.name}`);
                  }}
                  onImportWorkflow={async (name, json) => {
                    await flushPendingOverrides();
                    setUndoStack([]);
                    setRedoStack([]);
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
                    const res = await api.interruptExecution();
                    showToast(res.ok ? '已发送中断信号' : '中断失败：ComfyUI 未响应或无运行中任务');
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
                    await flushPendingOverrides();
                    setUndoStack([]);
                    setRedoStack([]);
                    await api.reuseJob(id);
                    await loadState();
                    showToast('已恢复该次生成的全部参数');
                  }}
                  onToast={showToast}
                />
              </ErrorBoundary>
            )}

            {nav === 'works' && (
              <ErrorBoundary scopeName="作品收藏">
                <WorksView
                  jobs={snapshot.jobs}
                  onReuseJob={async (id) => {
                    await flushPendingOverrides();
                    setUndoStack([]);
                    setRedoStack([]);
                    await api.reuseJob(id);
                    await loadState();
                    setNav('studio');
                    showToast('已恢复该次生成的全部参数');
                  }}
                  onDeleteJob={async (id) => {
                    await api.deleteJob(id);
                    await loadState();
                    showToast('已删除作品记录');
                  }}
                  onOpenLightbox={(id) => setWorksLightboxJobId(id)}
                  onNotify={showToast}
                />
              </ErrorBoundary>
            )}

            {nav === 'gallery' && (
              <ErrorBoundary scopeName="在线画廊">
                <OnlineGalleryView
                  onApplyParams={async (overrides, mode = 'replace') => {
                    await flushPendingOverrides();
                    const finalOverrides = { ...overrides };
                    if (mode === 'append') {
                      if (typeof overrides.prompt === 'string') {
                        const posParam = snapshot.compiledSchema.groups.prompt.find((p) => p.controlType === 'prompt');
                        const cur = String(posParam?.value ?? '').trim().replace(/,\s*$/, '');
                        if (cur) finalOverrides.prompt = `${cur}, ${overrides.prompt}`;
                      }
                      if (typeof overrides.negative_prompt === 'string') {
                        const negParam = snapshot.compiledSchema.groups.prompt.find((p) => p.controlType === 'negative-prompt');
                        const curNeg = String(negParam?.value ?? '').trim().replace(/,\s*$/, '');
                        if (curNeg) finalOverrides.negative_prompt = `${curNeg}, ${overrides.negative_prompt}`;
                      }
                    }
                    try {
                      const res = await api.updateParams(finalOverrides, snapshot.activeWorkflowId);
                      setSnapshot((prev) =>
                        prev ? { ...prev, activeWorkflow: res.workflow, compiledSchema: res.compiled } : prev,
                      );
                      setNav('studio');
                    } catch (err) {
                      showToast(err instanceof Error ? err.message : '应用画廊参数失败');
                    }
                  }}
                  onNotify={showToast}
                />
              </ErrorBoundary>
            )}

            {nav === 'library' && (
              <ErrorBoundary scopeName="提示词与画风库">
                <PromptLibraryView
                  onApplyPositive={(prompt, mode) => {
                    const posParam = snapshot.compiledSchema.groups.prompt.find((p) => p.controlType === 'prompt');
                    if (!posParam) { showToast('当前工作流未找到正面提示词参数'); return; }
                    const cur = String(posParam.value ?? '').trim();
                    const next = mode === 'replace' || !cur ? prompt : `${cur}, ${prompt}`;
                    applyLocalOverrides({ [posParam.id]: next });
                    setNav('studio');
                    showToast('已应用正面提示词到创作台');
                  }}
                  onApplyNegative={(prompt, mode) => {
                    const negParam = snapshot.compiledSchema.groups.prompt.find((p) => p.controlType === 'negative-prompt');
                    if (!negParam) { showToast('当前工作流未找到负面提示词参数'); return; }
                    const cur = String(negParam.value ?? '').trim();
                    const next = mode === 'replace' || !cur ? prompt : `${cur}, ${prompt}`;
                    applyLocalOverrides({ [negParam.id]: next });
                    setNav('studio');
                    showToast('已应用负面提示词到创作台');
                  }}
                  onApplyStyle={(positive, negative) => {
                    const overrides: Record<string, unknown> = {};
                    const posParam = snapshot.compiledSchema.groups.prompt.find((p) => p.controlType === 'prompt');
                    const negParam = snapshot.compiledSchema.groups.prompt.find((p) => p.controlType === 'negative-prompt');
                    if (posParam && positive) {
                      const cur = String(posParam.value ?? '').trim();
                      overrides[posParam.id] = cur ? `${cur}, ${positive}` : positive;
                    }
                    if (negParam && negative) {
                      const cur = String(negParam.value ?? '').trim();
                      overrides[negParam.id] = cur ? `${cur}, ${negative}` : negative;
                    }
                    applyLocalOverrides(overrides);
                    setNav('studio');
                    showToast('已将画风应用到当前工作流');
                  }}
                  onNotify={showToast}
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

            {nav === 'settings' && (
              <ErrorBoundary scopeName="软件设置">
                <SettingsView
                  theme={darkMode ? 'dark' : 'light'}
                  onSetTheme={(t) => setDarkMode(t === 'dark')}
                  fontScale={fontScale}
                  onSetFontScale={setFontScale}
                  fontWeight={fontWeight}
                  onSetFontWeight={setFontWeight}
                  fontFamily={fontFamily}
                  onSetFontFamily={setFontFamily}
                  customFontUrl={customFontUrl}
                  onSelectCustomFont={(url) => {
                    setCustomFontUrl(url);
                    setFontFamily('custom');
                  }}
                  density={density}
                  onSetDensity={setDensity}
                  animationsEnabled={animationsEnabled}
                  onSetAnimationsEnabled={setAnimationsEnabled}
                  soundEnabled={soundEnabled}
                  onSetSoundEnabled={setSoundEnabled}
                  kernelSettings={snapshot.kernelSettings}
                  onSaveKernelSettings={async (patch) => {
                    await api.updateKernelSettings(patch);
                    await loadState();
                  }}
                  onResetLayout={() => {
                    localStorage.removeItem('langbai-sidebar-w');
                    localStorage.removeItem('langbai-gallery-w');
                    setFontScale('md');
                    setFontWeight('500');
                    setFontFamily('noto');
                    setDensity('comfortable');
                    setAnimationsEnabled(true);
                  }}
                  onNotify={showToast}
                />
              </ErrorBoundary>
            )}
          </motion.div>
        </main>
      </div>

      {/* G5: Global Floating TaskTracker */}
      <TaskTracker tasks={trackedTasks} />

      {/* B2: Independent Lightbox for WorksView */}
      <LightboxModal
        jobs={snapshot.jobs}
        activeJobId={worksLightboxJobId}
        onSelectJobId={setWorksLightboxJobId}
        onClose={() => setWorksLightboxJobId(null)}
        onReuseJob={async (id) => {
          await api.reuseJob(id);
          await loadState();
          setNav('studio');
          showToast('已恢复该次生成的全部参数');
        }}
      />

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

      {/* Unified In-App Close Confirmation Modal (Replaces native Win32 dialog) */}
      <AnimatePresence>
        {closeModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
            onClick={() => setCloseModalOpen(false)}
            className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 8 }}
              transition={{ type: 'spring', stiffness: 380, damping: 30 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-2xl bg-panel border border-border-subtle shadow-2xl overflow-hidden"
            >
              <div className="px-5 pt-5 pb-3 space-y-1.5">
                <h3 className="text-sm font-semibold text-ink-primary">关闭 Langbai ComfyUI Workbench</h3>
                <p className="text-xs text-ink-muted leading-relaxed">
                  希望如何关闭窗口？（可在「设置 → 音频与提示」中随时更改默认行为）
                </p>
              </div>

              <div className="px-5 py-2 space-y-2">
                <button
                  type="button"
                  onClick={async () => {
                    const desktop = (window as unknown as {
                      langbaiDesktop?: { setCloseAction?: (a: string) => void; confirmTray?: () => void };
                    }).langbaiDesktop;
                    if (rememberCloseChoice) {
                      desktop?.setCloseAction?.('tray');
                      await api.updateAppConfig({ network: { closeAction: 'tray' } }).catch(() => {});
                    }
                    setCloseModalOpen(false);
                    desktop?.confirmTray?.();
                  }}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-accent hover:bg-accent-hover text-white text-xs font-medium text-left flex items-center justify-between transition-colors"
                >
                  <span>最小化到系统托盘（后台继续运行）</span>
                  <span className="text-[11px] opacity-80">推荐</span>
                </button>

                <button
                  type="button"
                  onClick={async () => {
                    const desktop = (window as unknown as {
                      langbaiDesktop?: { setCloseAction?: (a: string) => void; confirmQuit?: () => void };
                    }).langbaiDesktop;
                    if (rememberCloseChoice) {
                      desktop?.setCloseAction?.('quit');
                      await api.updateAppConfig({ network: { closeAction: 'quit' } }).catch(() => {});
                    }
                    setCloseModalOpen(false);
                    desktop?.confirmQuit?.();
                  }}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-surface-subtle hover:bg-rose-500/15 hover:text-rose-500 hover:border-rose-500/40 border border-border-subtle text-ink-primary text-xs font-medium text-left transition-colors"
                >
                  直接退出软件
                </button>
              </div>

              <div className="px-5 py-3.5 mt-1 border-t border-border-subtle flex items-center justify-between text-xs">
                <label className="inline-flex items-center gap-2 text-ink-muted cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={rememberCloseChoice}
                    onChange={(e) => setRememberCloseChoice(e.target.checked)}
                    className="rounded accent-accent"
                  />
                  <span>记住选择，不再询问</span>
                </label>
                <button
                  type="button"
                  onClick={() => setCloseModalOpen(false)}
                  className="px-3 py-1 rounded-lg bg-surface-subtle hover:bg-surface-hover text-ink-secondary transition-colors"
                >
                  取消
                </button>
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
    </MotionConfig>
  );
}
