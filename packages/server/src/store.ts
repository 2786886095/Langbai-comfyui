import fs from 'node:fs';
import path from 'node:path';
import {
  ComfyInstance,
  ComfyObjectInfo,
  ExecutionJob,
  KernelSettings,
  McpActivityEvent,
  PRESET_WORKFLOWS,
  WorkflowRecord,
} from '@langbai/core';

export interface PersistedState {
  instances: ComfyInstance[];
  activeInstanceId: string;
  workflows: WorkflowRecord[];
  activeWorkflowId: string;
  jobs: ExecutionJob[];
  mcpEvents: McpActivityEvent[];
  kernelSettings: KernelSettings;
}

const DEFAULT_KERNEL_SETTINGS: KernelSettings = {
  useCnMirror: true,
  hfMirrorUrl: 'https://hf-mirror.com',
  gitMirrorPrefix: 'https://ghfast.top/',
  vramMode: 'auto',
  fp16Vae: false,
  cpuVae: false,
  previewMethod: 'auto',
  extraModelPaths: [],
};

const DATA_DIR = process.env.LANGBAI_DATA_DIR
  ? path.resolve(process.env.LANGBAI_DATA_DIR, 'runtime')
  : path.resolve(process.cwd(), '../../data/runtime');
const STATE_FILE = path.join(DATA_DIR, 'workbench-state.json');

const LOCAL_COMFY_DEFAULT = process.env.LANGBAI_DATA_DIR
  ? path.resolve(process.env.LANGBAI_DATA_DIR, 'comfyui-local')
  : path.resolve(process.cwd(), '../../data/comfyui-local');

const DEFAULT_INSTANCES: ComfyInstance[] = [
  {
    id: 'inst-local-default',
    name: '本机 ComfyUI (8188)',
    type: 'local-external',
    url: 'http://127.0.0.1:8188',
    status: 'offline',
  },
  {
    id: 'inst-local-managed',
    name: '工作台托管内核 (可一键下载维护)',
    type: 'local-managed',
    url: 'http://127.0.0.1:8189',
    localPath: LOCAL_COMFY_DEFAULT,
    launchArgs: ['--listen', '127.0.0.1', '--port', '8189'],
    status: 'offline',
  },
  {
    id: 'inst-remote-default',
    name: '远程 ComfyUI 服务器',
    type: 'remote',
    url: 'http://192.168.1.100:8188',
    status: 'offline',
  },
  {
    id: 'inst-colab-a100',
    name: 'Google Colab Pro (A100)',
    type: 'colab',
    url: '',
    status: 'offline',
    colab: {
      bridgeUrl: '',
      totalCredits: 100,
      initialUsedCredits: 0,
      hourlyCreditRate: 13.08,
      gpuTier: 'A100-40GB',
      autoShutdownThresholdCredits: 5,
    },
  },
];

class WorkbenchStore {
  private state: PersistedState;
  private objectInfoCache = new Map<string, ComfyObjectInfo>();

  constructor() {
    this.state = this.load();
  }

  private load(): PersistedState {
    try {
      if (fs.existsSync(STATE_FILE)) {
        const raw = fs.readFileSync(STATE_FILE, 'utf-8');
        const parsed = JSON.parse(raw) as Partial<PersistedState>;
        if (parsed.instances && parsed.instances.length > 0 && parsed.workflows && parsed.workflows.length > 0) {
          const instances = [...parsed.instances];
          if (!instances.some((i) => i.type === 'remote')) {
            const remoteDefault = DEFAULT_INSTANCES.find((i) => i.type === 'remote');
            if (remoteDefault) instances.push({ ...remoteDefault });
          }
          const workflows = [...parsed.workflows];
          const primaryIds = ['wf-anima-studio', 'wf-moss-studio', 'wf-krea2-studio'];
          const missingPrimary = PRESET_WORKFLOWS.filter(
            (p) => primaryIds.includes(p.id) && !workflows.some((w) => w.id === p.id),
          );
          if (missingPrimary.length > 0) {
            workflows.unshift(...JSON.parse(JSON.stringify(missingPrimary)));
          }
          // Reconcile stale running/queued jobs left over from an unexpected crash/restart
          const jobs = (parsed.jobs ?? []).map((j) =>
            j.status === 'running' || j.status === 'queued'
              ? {
                  ...j,
                  status: 'failed' as const,
                  finishedAt: j.finishedAt ?? Date.now(),
                  error: j.error || '服务已重启，上次未完成的任务已自动结束',
                }
              : j,
          );
          return {
            instances,
            activeInstanceId: parsed.activeInstanceId || instances[0].id,
            workflows,
            activeWorkflowId: parsed.activeWorkflowId || workflows[0].id,
            jobs,
            mcpEvents: parsed.mcpEvents ?? [],
            kernelSettings: { ...DEFAULT_KERNEL_SETTINGS, ...(parsed.kernelSettings ?? {}) },
          };
        }
      }
    } catch {
      try {
        if (fs.existsSync(STATE_FILE)) {
          fs.copyFileSync(STATE_FILE, `${STATE_FILE}.corrupt.${Date.now()}`);
        }
      } catch {
        // ignore backup error
      }
    }

    const clonedInstances: ComfyInstance[] = JSON.parse(JSON.stringify(DEFAULT_INSTANCES));
    return {
      instances: clonedInstances,
      activeInstanceId: clonedInstances[0].id,
      workflows: JSON.parse(JSON.stringify(PRESET_WORKFLOWS)),
      activeWorkflowId: PRESET_WORKFLOWS[0].id,
      jobs: [],
      mcpEvents: [],
      kernelSettings: { ...DEFAULT_KERNEL_SETTINGS },
    };
  }

  save(): void {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const tmpFile = `${STATE_FILE}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
      fs.writeFileSync(tmpFile, JSON.stringify(this.state, null, 2), 'utf-8');
      fs.renameSync(tmpFile, STATE_FILE);
    } catch (err) {
      console.error('[store] Failed to persist state:', err);
    }
  }

  getState(): PersistedState {
    return this.state;
  }

  getActiveInstance(): ComfyInstance {
    return (
      this.state.instances.find((i) => i.id === this.state.activeInstanceId) ??
      this.state.instances[0]
    );
  }

  setActiveInstance(id: string): ComfyInstance | undefined {
    const found = this.state.instances.find((i) => i.id === id);
    if (!found) return undefined;
    this.state.activeInstanceId = id;
    this.save();
    return found;
  }

  upsertInstance(instance: ComfyInstance): ComfyInstance {
    const idx = this.state.instances.findIndex((i) => i.id === instance.id);
    if (idx >= 0) {
      this.state.instances[idx] = { ...this.state.instances[idx], ...instance };
    } else {
      this.state.instances.push(instance);
    }
    this.save();
    return instance;
  }

  deleteInstance(id: string): boolean {
    if (this.state.instances.length <= 1) return false;
    const before = this.state.instances.length;
    this.state.instances = this.state.instances.filter((i) => i.id !== id);
    if (this.state.activeInstanceId === id) {
      this.state.activeInstanceId = this.state.instances[0].id;
    }
    this.save();
    return this.state.instances.length < before;
  }

  getActiveWorkflow(): WorkflowRecord {
    return (
      this.state.workflows.find((w) => w.id === this.state.activeWorkflowId) ??
      this.state.workflows[0]
    );
  }

  setActiveWorkflow(id: string): WorkflowRecord | undefined {
    const found = this.state.workflows.find((w) => w.id === id);
    if (!found) return undefined;
    this.state.activeWorkflowId = id;
    this.save();
    return found;
  }

  upsertWorkflow(wf: WorkflowRecord): WorkflowRecord {
    const idx = this.state.workflows.findIndex((w) => w.id === wf.id);
    if (idx >= 0) {
      this.state.workflows[idx] = wf;
    } else {
      this.state.workflows.unshift(wf);
    }
    this.save();
    return wf;
  }

  deleteWorkflow(id: string): boolean {
    if (this.state.workflows.length <= 1) return false;
    const before = this.state.workflows.length;
    this.state.workflows = this.state.workflows.filter((w) => w.id !== id);
    if (this.state.activeWorkflowId === id) {
      this.state.activeWorkflowId = this.state.workflows[0].id;
    }
    this.save();
    return this.state.workflows.length < before;
  }

  addJob(job: ExecutionJob): void {
    this.state.jobs.unshift(job);
    if (this.state.jobs.length > 50) {
      this.state.jobs = this.state.jobs.slice(0, 50);
    }
    this.save();
  }

  updateJob(id: string, patch: Partial<ExecutionJob>): ExecutionJob | undefined {
    const job = this.state.jobs.find((j) => j.id === id);
    if (!job) return undefined;
    Object.assign(job, patch);
    this.save();
    return job;
  }

  deleteJob(id: string): boolean {
    const before = this.state.jobs.length;
    this.state.jobs = this.state.jobs.filter((j) => j.id !== id);
    this.save();
    return this.state.jobs.length < before;
  }

  getKernelSettings(): KernelSettings {
    return this.state.kernelSettings;
  }

  updateKernelSettings(patch: Partial<KernelSettings>): KernelSettings {
    this.state.kernelSettings = { ...this.state.kernelSettings, ...patch };
    this.save();
    return this.state.kernelSettings;
  }

  logMcpEvent(event: McpActivityEvent): void {
    const idx = this.state.mcpEvents.findIndex((e) => e.id === event.id);
    if (idx >= 0) {
      this.state.mcpEvents[idx] = event;
    } else {
      this.state.mcpEvents.unshift(event);
      if (this.state.mcpEvents.length > 100) {
        this.state.mcpEvents = this.state.mcpEvents.slice(0, 100);
      }
    }
    this.save();
  }

  getObjectInfo(instanceId: string): ComfyObjectInfo | undefined {
    return this.objectInfoCache.get(instanceId);
  }

  setObjectInfo(instanceId: string, info: ComfyObjectInfo): void {
    this.objectInfoCache.set(instanceId, info);
  }
}

export const store = new WorkbenchStore();
