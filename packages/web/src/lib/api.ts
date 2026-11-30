import type {
  ColabTelemetry,
  ComfyInstance,
  CompiledWorkflowSchema,
  ExecutionJob,
  KernelSettings,
  KernelTaskProgress,
  McpActivityEvent,
  MissingNodeReport,
  SystemTelemetry,
  WorkflowRecord,
} from '@langbai/core';

export interface WorkbenchSnapshot {
  instances: ComfyInstance[];
  activeInstanceId: string;
  activeInstance: ComfyInstance;
  workflows: WorkflowRecord[];
  activeWorkflowId: string;
  activeWorkflow: WorkflowRecord;
  compiledSchema: CompiledWorkflowSchema;
  missingNodes: MissingNodeReport[];
  objectInfoCount: number;
  jobs: ExecutionJob[];
  mcpEvents: McpActivityEvent[];
  telemetry: SystemTelemetry;
  colabTelemetry: ColabTelemetry | null;
  kernelTask: KernelTaskProgress | null;
  kernelSettings: KernelSettings;
  managedRunning: boolean;
}

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  getState: () => req<WorkbenchSnapshot>('/api/state'),

  activateInstance: (id: string) =>
    req<{ activeInstance: ComfyInstance }>(`/api/instances/${encodeURIComponent(id)}/activate`, {
      method: 'POST',
    }),

  probeInstance: (id: string) =>
    req<{ instance: ComfyInstance }>(`/api/instances/${encodeURIComponent(id)}/probe`, {
      method: 'POST',
    }),

  createInstance: (instance: Partial<ComfyInstance>) =>
    req<ComfyInstance>('/api/instances', {
      method: 'POST',
      body: JSON.stringify(instance),
    }),

  deleteInstance: (id: string) =>
    req<{ ok: boolean }>(`/api/instances/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  activateWorkflow: (id: string) =>
    req<{ workflow: WorkflowRecord; compiled: CompiledWorkflowSchema }>(
      `/api/workflows/${encodeURIComponent(id)}/activate`,
      { method: 'POST' }
    ),

  importWorkflow: (payload: { name?: string; description?: string; json: unknown }) =>
    req<{ workflow: WorkflowRecord; compiled: CompiledWorkflowSchema }>('/api/workflows/import', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateParams: (overrides: Record<string, unknown>) =>
    req<{ workflow: WorkflowRecord; compiled: CompiledWorkflowSchema }>('/api/workflows/active/params', {
      method: 'PATCH',
      body: JSON.stringify({ overrides }),
    }),

  togglePin: (paramId: string, pinned: boolean) =>
    req<{ workflow: WorkflowRecord; compiled: CompiledWorkflowSchema }>('/api/workflows/active/pin', {
      method: 'POST',
      body: JSON.stringify({ paramId, pinned }),
    }),

  executeWorkflow: (options?: {
    overrides?: Record<string, unknown>;
    batchCount?: number;
    sweep?: { paramId: string; values: unknown[] };
  }) =>
    req<{ job: ExecutionJob; jobs?: ExecutionJob[] }>('/api/execute', {
      method: 'POST',
      body: JSON.stringify({ ...(options || {}), triggeredBy: 'user' }),
    }),

  favoriteJob: (id: string, favorite: boolean) =>
    req<ExecutionJob>(`/api/jobs/${encodeURIComponent(id)}/favorite`, {
      method: 'PATCH',
      body: JSON.stringify({ favorite }),
    }),

  deleteJob: (id: string) =>
    req<{ ok: boolean }>(`/api/jobs/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  reuseJob: (id: string) =>
    req<{ workflow: WorkflowRecord; compiled: CompiledWorkflowSchema }>(
      `/api/jobs/${encodeURIComponent(id)}/reuse`,
      { method: 'POST' }
    ),

  updateKernelSettings: (patch: Partial<KernelSettings>) =>
    req<KernelSettings>('/api/kernel/settings', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  interruptExecution: () => req<{ ok: boolean }>('/api/execute/interrupt', { method: 'POST' }),

  uploadMedia: async (file: File) => {
    const form = new FormData();
    form.append('file', file);
    const res = await fetch('/api/media/upload', { method: 'POST', body: form });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Upload failed');
    return data as { name: string; subfolder: string; type: string };
  },

  getKernelStatus: () =>
    req<{
      installation: {
        installed: boolean;
        hasVenv: boolean;
        hasManager: boolean;
        customNodesCount: number;
        path: string;
      };
      running: boolean;
      activeTask: KernelTaskProgress | null;
    }>('/api/kernel/status'),

  runKernelTask: (action: KernelTaskProgress['action'], repoUrl?: string) =>
    req<KernelTaskProgress>('/api/kernel/task', {
      method: 'POST',
      body: JSON.stringify({ action, repoUrl }),
    }),

  startLocalKernel: () => req<{ started: boolean; message: string }>('/api/kernel/start', { method: 'POST' }),
  stopLocalKernel: () => req<{ stopped: boolean; message: string }>('/api/kernel/stop', { method: 'POST' }),

  getColabTelemetry: (instanceId: string) =>
    req<ColabTelemetry>(`/api/colab/${encodeURIComponent(instanceId)}/telemetry`),

  colabDownload: (instanceId: string, url: string, targetDir: string, filename?: string) =>
    req(`/api/colab/${encodeURIComponent(instanceId)}/download`, {
      method: 'POST',
      body: JSON.stringify({ url, targetDir, filename }),
    }),

  colabShutdown: (instanceId: string) =>
    req<{ success: boolean; message: string }>(`/api/colab/${encodeURIComponent(instanceId)}/shutdown`, {
      method: 'POST',
    }),

  colabRestartSim: (instanceId: string) =>
    req(`/api/colab/${encodeURIComponent(instanceId)}/restart-sim`, { method: 'POST' }),

  deleteWorkflow: (id: string) =>
    req<{ ok: boolean }>(`/api/workflows/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  duplicateWorkflow: (id: string) =>
    req<{ workflow: WorkflowRecord }>(`/api/workflows/${encodeURIComponent(id)}/duplicate`, {
      method: 'POST',
    }),

  updateWorkflowMeta: (
    id: string,
    patch: Partial<Pick<WorkflowRecord, 'name' | 'description' | 'tags' | 'seedPolicy'>>
  ) =>
    req<{ workflow: WorkflowRecord }>(`/api/workflows/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  getModels: () =>
    req<{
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
      downloads: Array<{
        id: string;
        filename: string;
        targetDir: string;
        url: string;
        progress: number;
        speedMbps: number;
        etaSeconds: number;
        status: 'queued' | 'downloading' | 'completed' | 'failed';
        error?: string;
      }>;
    }>('/api/models'),

  downloadLocalModel: (url: string, targetDir: string, filename?: string) =>
    req('/api/models/download', {
      method: 'POST',
      body: JSON.stringify({ url, targetDir, filename }),
    }),

  searchNodes: (search = '', refresh = false) =>
    req<{
      instanceId: string;
      total: number;
      nodes: Array<{
        name: string;
        display_name?: string;
        category?: string;
        python_module?: string;
        description?: string;
      }>;
    }>(`/api/nodes?search=${encodeURIComponent(search)}&refresh=${refresh}`),
};
