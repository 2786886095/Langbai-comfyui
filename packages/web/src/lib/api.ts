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

  stopInstance: (id: string) =>
    req<{ ok: boolean; message: string }>(`/api/instances/${encodeURIComponent(id)}/stop`, {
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
    req<{ workflow: WorkflowRecord; compiled: CompiledWorkflowSchema; missingNodes?: WorkbenchSnapshot['missingNodes'] }>(
      `/api/workflows/${encodeURIComponent(id)}/activate`,
      { method: 'POST' }
    ),

  importWorkflow: (payload: { name?: string; description?: string; json: unknown }) =>
    req<{ workflow: WorkflowRecord; compiled: CompiledWorkflowSchema; missingNodes?: WorkbenchSnapshot['missingNodes'] }>('/api/workflows/import', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateParams: (overrides: Record<string, unknown>, workflowId?: string) =>
    req<{ workflow: WorkflowRecord; compiled: CompiledWorkflowSchema }>('/api/workflows/active/params', {
      method: 'PATCH',
      body: JSON.stringify({ overrides, workflowId }),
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
    patch: Partial<Pick<WorkflowRecord, 'name' | 'description' | 'tags' | 'seedPolicy' | 'loraStack'>>
  ) =>
    req<{ workflow: WorkflowRecord }>(`/api/workflows/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  resetWorkflow: (id: string) =>
    req<{ workflow: WorkflowRecord; compiled: CompiledWorkflowSchema }>(`/api/workflows/${encodeURIComponent(id)}/reset`, {
      method: 'POST',
    }),

  autoDetectInstance: () =>
    req<{ found: boolean; instance?: ComfyInstance; latencyMs?: number; message?: string }>('/api/instances/auto-detect', {
      method: 'POST',
    }),

  getSystemProxy: () => req<{ proxyUrl: string }>('/api/network/system-proxy'),

  getModels: () =>
    req<{
      modelsRoot: string;
      scanDirs?: Array<{ id: string; name: string; basePath: string; enabled: boolean }>;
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

  cancelLocalModelDownload: (id: string) =>
    req(`/api/models/download/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  addModelScanDir: (basePath: string, name?: string) =>
    req('/api/models/directories', { method: 'POST', body: JSON.stringify({ basePath, name }) }),

  removeModelScanDir: (id: string) =>
    req(`/api/models/directories/${encodeURIComponent(id)}`, { method: 'DELETE' }),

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

  installMissingNodePack: (repoUrl: string) =>
    req<{ ok: boolean; targetDir: string; message: string }>('/api/nodes/install-missing', {
      method: 'POST',
      body: JSON.stringify({ repoUrl }),
    }),

  // ---- A1 / A2: Offline Multilingual Tag Pack ----
  getTagPackStatus: () =>
    req<{
      active: 'zh-CN' | 'zh-TW' | 'ja-JP' | 'ko-KR' | null;
      installed: Array<'zh-CN' | 'zh-TW' | 'ja-JP' | 'ko-KR'>;
      sharedFromNovelAi: Array<'zh-CN' | 'zh-TW' | 'ja-JP' | 'ko-KR'>;
      updatedAt: string;
      totalCount: number;
      manifest: Record<string, { count: number; size: number; file: string }>;
      download: {
        active: boolean;
        language: string | null;
        phase: string;
        receivedBytes: number;
        totalBytes: number;
        progress: number;
        error?: string;
      };
    }>('/api/tagpacks/status'),

  activateTagPack: (language: 'zh-CN' | 'zh-TW' | 'ja-JP' | 'ko-KR') =>
    req('/api/tagpacks/activate', { method: 'POST', body: JSON.stringify({ language }) }),

  downloadTagPack: (language: 'zh-CN' | 'zh-TW' | 'ja-JP' | 'ko-KR') =>
    req('/api/tagpacks/download', { method: 'POST', body: JSON.stringify({ language }) }),

  searchTagPack: (q: string, limit = 20, category?: number) =>
    req<{ rows: Array<{ tag: string; translated: string; category: number; count: number }> }>(
      `/api/tagpacks/search?q=${encodeURIComponent(q)}&limit=${limit}${category !== undefined ? `&category=${category}` : ''}`,
    ),

  browseTagPack: (params: { category?: number | 'all'; q?: string; page?: number; pageSize?: number; sort?: 'popular' | 'alphabetical' }) => {
    const qs = new URLSearchParams();
    if (params.category !== undefined) qs.set('category', String(params.category));
    if (params.q) qs.set('q', params.q);
    if (params.page) qs.set('page', String(params.page));
    if (params.pageSize) qs.set('pageSize', String(params.pageSize));
    if (params.sort) qs.set('sort', params.sort);
    return req<{ rows: Array<{ tag: string; translated: string; category: number; count: number }>; total: number; page: number; pageSize: number }>(
      `/api/tagpacks/browse?${qs.toString()}`,
    );
  },

  // ---- A6: Translate ----
  translatePrompt: (payload: {
    text: string;
    provider?: 'google' | 'openai';
    openaiBaseUrl?: string;
    openaiApiKey?: string;
    openaiModel?: string;
  }) => req<{ translated: string; provider: string }>('/api/translate', { method: 'POST', body: JSON.stringify(payload) }),

  // ---- A8: Prompt Codex ----
  getCodex: () =>
    req<{
      generatedAt: string;
      sourceSite: string;
      source: 'cache' | 'live' | 'builtin';
      books: Array<{ id: string; title: string; sourceUrl: string; adult: boolean }>;
      entries: Array<{ id: string; bookId: string; section: string; category: string; title: string; prompt: string; adult: boolean; sourceUrl: string }>;
    }>('/api/codex'),

  updateCodex: () => req('/api/codex/update', { method: 'POST' }),

  // ---- A5 / C1 / G6: Library ----
  getLibrary: () =>
    req<{
      positivePresets: Array<{ id: string; name: string; category: string; prompt: string; updatedAt: string }>;
      negativePresets: Array<{ id: string; name: string; category: string; prompt: string; updatedAt: string }>;
      stylePresets: Array<{
        id: string;
        name: string;
        modelFamily: string;
        positive: string;
        negative: string;
        coverUrl?: string;
        sampleUrls?: string[];
        favorite: boolean;
        updatedAt: string;
      }>;
      workGroups: Array<{ id: string; name: string; createdAt: string }>;
      workMeta: Record<string, { favorite?: boolean; groupId?: string; customName?: string }>;
      externalMcpServers: Array<{ id: string; name: string; transport: 'http' | 'sse' | 'stdio'; endpoint: string; enabled: boolean }>;
    }>('/api/library'),

  savePositivePreset: (item: { id?: string; name: string; category?: string; prompt: string }) =>
    req('/api/library/positive', { method: 'POST', body: JSON.stringify(item) }),
  deletePositivePreset: (id: string) => req(`/api/library/positive/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  saveNegativePreset: (item: { id?: string; name: string; category?: string; prompt: string }) =>
    req('/api/library/negative', { method: 'POST', body: JSON.stringify(item) }),
  deleteNegativePreset: (id: string) => req(`/api/library/negative/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  saveStylePreset: (item: {
    id?: string;
    name: string;
    modelFamily?: string;
    positive: string;
    negative?: string;
    coverUrl?: string;
    favorite?: boolean;
  }) => req('/api/library/styles', { method: 'POST', body: JSON.stringify(item) }),
  deleteStylePreset: (id: string) => req(`/api/library/styles/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  createWorkGroup: (name: string) => req('/api/works/groups', { method: 'POST', body: JSON.stringify({ name }) }),
  renameWorkGroup: (id: string, name: string) => req(`/api/works/groups/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ name }) }),
  deleteWorkGroup: (id: string) => req(`/api/works/groups/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  updateWorkMeta: (jobId: string, patch: { favorite?: boolean; groupId?: string; customName?: string }) =>
    req(`/api/works/${encodeURIComponent(jobId)}/meta`, { method: 'PATCH', body: JSON.stringify(patch) }),

  saveExternalMcp: (item: { id?: string; name: string; transport: 'http' | 'sse' | 'stdio'; endpoint: string; enabled: boolean }) =>
    req('/api/mcp/external', { method: 'POST', body: JSON.stringify(item) }),
  deleteExternalMcp: (id: string) => req(`/api/mcp/external/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // ---- C3: Online Gallery ----
  getGalleryConfig: () =>
    req<{ assetBaseUrl: string; availableYears: number[]; availableMonths: string[] }>('/api/gallery/config'),

  searchGallery: (params: { page?: number; pageSize?: number; q?: string; prompt?: string; sort?: 'new' | 'monthly'; timeRange?: string }) => {
    const qs = new URLSearchParams();
    if (params.page) qs.set('page', String(params.page));
    if (params.pageSize) qs.set('pageSize', String(params.pageSize));
    if (params.q) qs.set('q', params.q);
    if (params.prompt) qs.set('prompt', params.prompt);
    if (params.sort) qs.set('sort', params.sort);
    if (params.timeRange) qs.set('timeRange', params.timeRange);
    return req<{
      page: number;
      pageSize: number;
      total: number;
      items: Array<{
        id: number;
        userId: string;
        title: string;
        caption: string;
        tags: string[];
        createDate: string;
        aiType: string;
        totalView: number;
        totalBookmarks: number;
        imageCount: number;
        thumbUrl?: string;
      }>;
    }>(`/api/gallery/search?${qs.toString()}`);
  },

  getGalleryWork: (id: number) =>
    req<{
      work: {
        id: number;
        userId: string;
        title: string;
        caption: string;
        tags: string[];
        createDate: string;
        aiType: string;
        totalView: number;
        totalBookmarks: number;
        imageCount: number;
      };
      images: Array<{
        id: number;
        workId: number;
        authorId: string;
        imageType: string;
        model: string;
        fileName: string;
        aiJson: unknown;
        promptText: string;
      }>;
    }>(`/api/gallery/work/${id}`),

  getGalleryCache: () => req<{ fileCount: number; totalBytes: number }>('/api/gallery/cache'),
  clearGalleryCache: () => req<{ removedFiles: number }>('/api/gallery/cache', { method: 'DELETE' }),

  searchUnifiedGallery: (params: {
    source: 'danbooru' | 'safebooru' | 'gelbooru' | 'quicktag' | 'nax' | 'tags-gallery' | 'artist-ranking';
    q?: string;
    page?: number;
    pageSize?: number;
    collectionId?: string;
    category?: string;
    sort?: string;
    modelVersion?: 'v5' | 'v4-5';
    safeOnly?: boolean;
  }) => {
    const qs = new URLSearchParams({ source: params.source });
    if (params.q) qs.set('q', params.q);
    if (params.page) qs.set('page', String(params.page));
    if (params.pageSize) qs.set('pageSize', String(params.pageSize));
    if (params.collectionId) qs.set('collectionId', params.collectionId);
    if (params.category) qs.set('category', params.category);
    if (params.sort) qs.set('sort', params.sort);
    if (params.modelVersion) qs.set('modelVersion', params.modelVersion);
    if (params.safeOnly) qs.set('safeOnly', '1');
    return req<{
      source: string;
      page: number;
      pageSize: number;
      total: number;
      hasMore: boolean;
      collections?: Array<{ id: string; title: string; subtitle?: string; count?: number; model?: string }>;
      items: Array<{
        source: string;
        id: string;
        kind: 'work' | 'collection' | 'artist';
        title: string;
        author: string;
        previewUrl: string;
        displayUrl: string;
        downloadUrl: string;
        sampleUrls?: string[];
        width?: number;
        height?: number;
        score?: number;
        postCount?: number;
        rating?: string;
        sourceUrl?: string;
        prompt?: string;
        negativePrompt?: string;
        tags?: {
          artists: string[];
          characters: string[];
          copyrights: string[];
          general: string[];
          meta: string[];
        };
        collectionId?: string;
        entryCount?: number;
      }>;
    }>(`/api/gallery/unified?${qs.toString()}`);
  },

  // ---- G8: Diagnostics ----
  getDiagnostics: () => req<Record<string, unknown>>('/api/diagnostics'),

  // ---- Unified App Config & Custom Resolution Presets ----
  getAppConfig: () =>
    req<{
      appConfig: {
        ui: {
          theme: 'dark' | 'light';
          fontScale: 'sm' | 'md' | 'lg' | 'xl';
          fontWeight: '400' | '500' | '600';
          fontFamily: 'noto' | 'system' | 'rounded';
          density: 'comfortable' | 'compact';
          animationsEnabled: boolean;
          autoCompare: boolean;
        };
        sound: {
          enabled: boolean;
          preset: 'chime' | 'crystal' | 'soft-bell' | 'retro' | 'custom';
          volume: number;
          backgroundOnly: boolean;
        };
        translateApi: {
          provider: 'google' | 'openai';
          baseUrl: string;
          apiKey: string;
          model: string;
        };
        network?: {
          proxyUrl: string;
          outputDir: string;
          filenamePrefix: string;
          closeAction: 'ask' | 'tray' | 'quit';
          gelbooruUserId?: string;
          gelbooruApiKey?: string;
        };
        resolutionPresets: Array<{ id: string; label: string; w: number; h: number; builtin?: boolean }>;
      };
    }>('/api/config'),

  updateAppConfig: (patch: Record<string, unknown>) =>
    req('/api/config', { method: 'PATCH', body: JSON.stringify(patch) }),

  addResolutionPreset: (item: { label: string; w: number; h: number }) =>
    req<{ resolutionPresets: Array<{ id: string; label: string; w: number; h: number; builtin?: boolean }> }>(
      '/api/config/resolutions',
      { method: 'POST', body: JSON.stringify(item) },
    ),

  deleteResolutionPreset: (id: string) =>
    req<{ resolutionPresets: Array<{ id: string; label: string; w: number; h: number; builtin?: boolean }> }>(
      `/api/config/resolutions/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
    ),

  // ---- Custom User Fonts ----
  listCustomFonts: () =>
    req<{ fonts: Array<{ filename: string; name: string; url: string; sizeBytes: number }> }>('/api/fonts'),

  uploadCustomFont: async (file: File) => {
    const fd = new FormData();
    fd.append('font', file);
    const res = await fetch('/api/fonts/upload', { method: 'POST', body: fd });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || '字体上传失败');
    return data as { filename: string; name: string; url: string; sizeBytes: number };
  },

  deleteCustomFont: (filename: string) =>
    req<{ ok: boolean }>(`/api/fonts/${encodeURIComponent(filename)}`, { method: 'DELETE' }),

  // ---- In-App GitHub Release Updater ----
  checkAppUpdate: () =>
    req<{
      currentVersion: string;
      latestVersion: string;
      hasUpdate: boolean;
      releaseUrl: string;
      releaseNotes: string;
      publishedAt: string;
      assetName: string;
      assetSize: number;
      downloadUrl: string;
      isPortable: boolean;
      checkedAt: number;
      download: {
        status: 'idle' | 'downloading' | 'ready' | 'error';
        progress: number;
        downloadedBytes: number;
        totalBytes: number;
        speedMbps: number;
        filePath?: string;
        assetName?: string;
        error?: string;
      };
    }>('/api/app/update/check'),

  getAppUpdateStatus: () =>
    req<{
      currentVersion: string;
      isPortable: boolean;
      info: {
        currentVersion: string;
        latestVersion: string;
        hasUpdate: boolean;
        releaseUrl: string;
        releaseNotes: string;
        publishedAt: string;
        assetName: string;
        assetSize: number;
        downloadUrl: string;
        isPortable: boolean;
        checkedAt: number;
      } | null;
      download: {
        status: 'idle' | 'downloading' | 'ready' | 'error';
        progress: number;
        downloadedBytes: number;
        totalBytes: number;
        speedMbps: number;
        filePath?: string;
        assetName?: string;
        error?: string;
      };
    }>('/api/app/update/status'),

  downloadAppUpdate: (payload?: { downloadUrl?: string; assetName?: string }) =>
    req<{
      status: 'idle' | 'downloading' | 'ready' | 'error';
      progress: number;
      downloadedBytes: number;
      totalBytes: number;
      speedMbps: number;
      filePath?: string;
      assetName?: string;
      error?: string;
    }>('/api/app/update/download', { method: 'POST', body: JSON.stringify(payload || {}) }),

  cancelAppUpdate: () =>
    req<{ ok: boolean }>('/api/app/update/cancel', { method: 'POST' }),
};
