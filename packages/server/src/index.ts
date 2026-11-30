import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import express from 'express';
import cors from 'cors';
import multer from 'multer';
import { WebSocketServer, WebSocket } from 'ws';
import {
  applyParamOverrides,
  ComfyInstance,
  compileWorkflowToSchema,
  detectMissingNodes,
  ExecutionJob,
  KernelSettings,
  McpActivityEvent,
  normalizeWorkflowJson,
  WorkflowRecord,
} from '@langbai/core';
import { store } from './store.js';
import {
  clearComfyQueue,
  fetchComfyHistory,
  fetchObjectInfo,
  interruptComfy,
  probeComfyInstance,
  submitComfyPrompt,
  uploadImageToComfy,
} from './comfy-client.js';
import { comfyWsBridge } from './comfy-ws.js';
import { collectSystemTelemetry } from './telemetry.js';
import { kernelManager } from './kernel-manager.js';
import { colabManager } from './colab-manager.js';
import { localModelDownloader } from './model-downloader.js';

const PORT = Number(process.env.LANGBAI_PORT || 3900);
const CLIENT_ID = `langbai-workbench-${crypto.randomUUID().slice(0, 8)}`;

const app = express();
app.use(cors());
app.use(express.json({ limit: '20mb' }));

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024 } });

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

function broadcast(type: string, payload: unknown): void {
  const message = JSON.stringify({ type, payload, timestamp: Date.now() });
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(message);
    }
  }
}

kernelManager.subscribe((task) => {
  broadcast('kernel:progress', task);
});

localModelDownloader.subscribe((tasks) => {
  broadcast('models:downloads', tasks);
});

comfyWsBridge.setListener((ev) => {
  if (ev.previewDataUrl) {
    broadcast('job:preview', { dataUrl: ev.previewDataUrl });
    return;
  }
  if (!ev.promptId) return;
  const job = store.getState().jobs.find((j) => j.promptId === ev.promptId);
  if (!job) return;

  if (ev.nodeId) {
    job.currentNode = ev.nodeId;
    job.currentNodeTitle =
      job.promptSnapshot?.[ev.nodeId]?._meta?.title ||
      job.promptSnapshot?.[ev.nodeId]?.class_type ||
      `Node #${ev.nodeId}`;
  }
  if (ev.step !== undefined && ev.maxSteps !== undefined && ev.maxSteps > 0) {
    job.currentStep = ev.step;
    job.maxSteps = ev.maxSteps;
    job.progress = Math.min(98, Math.round((ev.step / ev.maxSteps) * 100));
  }
  if (ev.error) {
    job.status = 'failed';
    job.error = ev.error;
    job.finishedAt = Date.now();
    job.durationMs = job.finishedAt - job.startedAt;
  }
  store.updateJob(job.id, job);
  broadcast('job:updated', job);
});

let latestRemoteStats: Record<string, unknown> | undefined;

async function refreshActiveInstanceHealth() {
  const active = store.getActiveInstance();
  const probe = await probeComfyInstance(active);
  active.status = probe.online ? 'online' : 'offline';
  active.latencyMs = probe.latencyMs;
  active.lastChecked = Date.now();
  latestRemoteStats = probe.systemStats;

  if (probe.online) {
    comfyWsBridge.connect(active, CLIENT_ID);
    if (!store.getObjectInfo(active.id)) {
      const info = await fetchObjectInfo(active);
      if (info) {
        store.setObjectInfo(active.id, info);
        broadcast('nodes:updated', { instanceId: active.id, count: Object.keys(info).length });
      }
    }
  } else {
    comfyWsBridge.disconnect();
  }
}

// Background telemetry loop (every 2.5s)
setInterval(async () => {
  try {
    const telemetry = await collectSystemTelemetry(latestRemoteStats);
    broadcast('telemetry:system', telemetry);

    const active = store.getActiveInstance();
    if (active.type === 'colab') {
      const colabStats = await colabManager.getTelemetry(active);
      if (colabStats) {
        broadcast('telemetry:colab', colabStats);
      }
    }
  } catch {
    // non-fatal
  }
}, 2500);

// Background instance probe loop (every 8s)
setInterval(() => {
  void refreshActiveInstanceHealth();
}, 8000);
void refreshActiveInstanceHealth();

// ============ API ROUTES ============

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, name: 'Langbai ComfyUI Workbench', version: '1.0.0', clientId: CLIENT_ID });
});

// Full workbench state snapshot
app.get('/api/state', async (_req, res) => {
  const state = store.getState();
  const activeInstance = store.getActiveInstance();
  const activeWorkflow = store.getActiveWorkflow();
  const objectInfo = store.getObjectInfo(activeInstance.id);
  const compiled = compileWorkflowToSchema(activeWorkflow, objectInfo);
  const missingNodes = detectMissingNodes(activeWorkflow.prompt, objectInfo);
  const telemetry = await collectSystemTelemetry(latestRemoteStats);
  const colabTelemetry =
    activeInstance.type === 'colab'
      ? await colabManager.getTelemetry(activeInstance)
      : null;

  res.json({
    ...state,
    activeInstance,
    activeWorkflow,
    compiledSchema: compiled,
    missingNodes,
    objectInfoCount: objectInfo ? Object.keys(objectInfo).length : 0,
    telemetry,
    colabTelemetry,
    kernelTask: kernelManager.getActiveTask(),
    managedRunning: kernelManager.isManagedRunning(),
  });
});

// ---- Instances ----
app.get('/api/instances', (_req, res) => {
  res.json({
    instances: store.getState().instances,
    activeInstanceId: store.getState().activeInstanceId,
  });
});

app.post('/api/instances', (req, res) => {
  const body = req.body as Partial<ComfyInstance>;
  if (!body.name || !body.url || !body.type) {
    res.status(400).json({ error: 'name, url, and type are required' });
    return;
  }
  const inst: ComfyInstance = {
    id: body.id || `inst-${crypto.randomUUID().slice(0, 8)}`,
    name: body.name,
    type: body.type,
    url: body.url,
    authHeader: body.authHeader,
    localPath: body.localPath,
    pythonPath: body.pythonPath,
    launchArgs: body.launchArgs,
    status: 'offline',
    colab: body.colab,
  };
  store.upsertInstance(inst);
  broadcast('instances:updated', store.getState().instances);
  res.json(inst);
});

app.post('/api/instances/:id/activate', async (req, res) => {
  const inst = store.setActiveInstance(req.params.id);
  if (!inst) {
    res.status(404).json({ error: 'Instance not found' });
    return;
  }
  await refreshActiveInstanceHealth();
  broadcast('state:changed', { activeInstanceId: inst.id });
  res.json({ activeInstance: inst });
});

app.post('/api/instances/:id/probe', async (req, res) => {
  const inst = store.getState().instances.find((i) => i.id === req.params.id);
  if (!inst) {
    res.status(404).json({ error: 'Instance not found' });
    return;
  }
  const probe = await probeComfyInstance(inst);
  inst.status = probe.online ? 'online' : 'offline';
  inst.latencyMs = probe.latencyMs;
  inst.lastChecked = Date.now();
  if (probe.online) {
    const info = await fetchObjectInfo(inst);
    if (info) store.setObjectInfo(inst.id, info);
  }
  store.save();
  broadcast('instances:updated', store.getState().instances);
  res.json({ instance: inst, probe });
});

app.delete('/api/instances/:id', (req, res) => {
  const ok = store.deleteInstance(req.params.id);
  if (!ok) {
    res.status(400).json({ error: 'Cannot delete instance (not found or last remaining)' });
    return;
  }
  broadcast('instances:updated', store.getState().instances);
  res.json({ ok: true });
});

// ---- Local Kernel Lifecycle ----
app.get('/api/kernel/status', (_req, res) => {
  const managed = store.getState().instances.find((i) => i.type === 'local-managed');
  const localPath = managed?.localPath || path.resolve(process.cwd(), '../../data/comfyui-local');
  res.json({
    installation: kernelManager.getInstallationStatus(localPath),
    running: kernelManager.isManagedRunning(),
    activeTask: kernelManager.getActiveTask(),
  });
});

app.post('/api/kernel/task', async (req, res) => {
  try {
    const { action, repoUrl, cudaIndexUrl, localPath } = req.body as {
      action: 'install' | 'update-core' | 'update-nodes' | 'install-node' | 'repair-deps';
      repoUrl?: string;
      cudaIndexUrl?: string;
      localPath?: string;
    };
    const managed = store.getState().instances.find((i) => i.type === 'local-managed');
    const targetPath = localPath || managed?.localPath || path.resolve(process.cwd(), '../../data/comfyui-local');
    const task = await kernelManager.startKernelTask(action, targetPath, { repoUrl, cudaIndexUrl });
    res.json(task);
  } catch (err) {
    res.status(409).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.get('/api/kernel/settings', (_req, res) => {
  res.json(store.getKernelSettings());
});

app.patch('/api/kernel/settings', (req, res) => {
  const patch = req.body as Partial<KernelSettings>;
  const updated = store.updateKernelSettings(patch);
  const managed = store.getState().instances.find((i) => i.type === 'local-managed');
  if (managed?.localPath) {
    kernelManager.writeExtraModelPathsYaml(managed.localPath, updated);
  }
  broadcast('state:changed', { kernelSettings: updated });
  res.json(updated);
});

app.post('/api/kernel/start', (_req, res) => {
  const managed = store.getState().instances.find((i) => i.type === 'local-managed');
  if (!managed) {
    res.status(404).json({ error: 'No local-managed instance configured' });
    return;
  }
  const result = kernelManager.startLocalComfy(managed, store.getKernelSettings());
  res.json(result);
});

app.post('/api/kernel/stop', (_req, res) => {
  res.json(kernelManager.stopLocalComfy());
});

// ---- Colab Optimization Endpoints ----
app.get('/api/colab/:instanceId/telemetry', async (req, res) => {
  const inst = store.getState().instances.find((i) => i.id === req.params.instanceId);
  if (!inst || inst.type !== 'colab') {
    res.status(404).json({ error: 'Colab instance not found' });
    return;
  }
  const telemetry = await colabManager.getTelemetry(inst);
  res.json(telemetry);
});

app.post('/api/colab/:instanceId/download', async (req, res) => {
  const inst = store.getState().instances.find((i) => i.id === req.params.instanceId);
  if (!inst || inst.type !== 'colab') {
    res.status(404).json({ error: 'Colab instance not found' });
    return;
  }
  const { url, targetDir, filename } = req.body as {
    url: string;
    targetDir: string;
    filename?: string;
  };
  if (!url) {
    res.status(400).json({ error: 'url is required' });
    return;
  }
  const task = await colabManager.triggerModelDownload(inst, url, targetDir || 'checkpoints', filename);
  broadcast('colab:download', task);
  res.json(task);
});

app.post('/api/colab/:instanceId/shutdown', async (req, res) => {
  const inst = store.getState().instances.find((i) => i.id === req.params.instanceId);
  if (!inst || inst.type !== 'colab') {
    res.status(404).json({ error: 'Colab instance not found' });
    return;
  }
  const result = await colabManager.shutdownRuntime(inst);
  const telemetry = await colabManager.getTelemetry(inst);
  broadcast('telemetry:colab', telemetry);
  res.json(result);
});

app.post('/api/colab/:instanceId/restart-sim', async (req, res) => {
  const inst = store.getState().instances.find((i) => i.id === req.params.instanceId);
  if (!inst || inst.type !== 'colab') {
    res.status(404).json({ error: 'Colab instance not found' });
    return;
  }
  colabManager.restartSimulated(inst);
  const telemetry = await colabManager.getTelemetry(inst);
  broadcast('telemetry:colab', telemetry);
  res.json({ ok: true, telemetry });
});

// ---- Workflows & Universal Compiler ----
app.get('/api/workflows', (_req, res) => {
  res.json({
    workflows: store.getState().workflows,
    activeWorkflowId: store.getState().activeWorkflowId,
  });
});

app.get('/api/workflows/active/compiled', (_req, res) => {
  const wf = store.getActiveWorkflow();
  const objectInfo = store.getObjectInfo(store.getActiveInstance().id);
  const compiled = compileWorkflowToSchema(wf, objectInfo);
  res.json({ workflow: wf, compiled });
});

app.post('/api/workflows/:id/activate', (req, res) => {
  const wf = store.setActiveWorkflow(req.params.id);
  if (!wf) {
    res.status(404).json({ error: 'Workflow not found' });
    return;
  }
  const compiled = compileWorkflowToSchema(wf, store.getObjectInfo(store.getActiveInstance().id));
  broadcast('workflow:activated', { workflow: wf, compiled });
  res.json({ workflow: wf, compiled });
});

app.post('/api/workflows/import', (req, res) => {
  try {
    const { name, description, tags, json } = req.body as {
      name?: string;
      description?: string;
      tags?: string[];
      json: unknown;
    };
    const objectInfo = store.getObjectInfo(store.getActiveInstance().id);
    const { prompt, sourceFormat } = normalizeWorkflowJson(json, objectInfo);
    const wf: WorkflowRecord = {
      id: `wf-${crypto.randomUUID().slice(0, 8)}`,
      name: name?.trim() || `导入工作流 ${new Date().toLocaleTimeString()}`,
      description: description?.trim() || '从 ComfyUI JSON 自动编译适配，所有自定义节点均已自动收纳。',
      tags: tags && tags.length > 0 ? tags : ['Imported', sourceFormat === 'ui-converted' ? 'UI-Converted' : 'API'],
      createdAt: Date.now(),
      updatedAt: Date.now(),
      prompt,
      pinnedParamIds: [],
      sourceFormat,
    };
    store.upsertWorkflow(wf);
    store.setActiveWorkflow(wf.id);
    const compiled = compileWorkflowToSchema(wf, objectInfo);
    broadcast('workflow:activated', { workflow: wf, compiled });
    res.json({ workflow: wf, compiled });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// Update parameters on active workflow (used by UI and MCP Agent!)
app.patch('/api/workflows/active/params', (req, res) => {
  const { overrides } = req.body as { overrides: Record<string, unknown> };
  if (!overrides || typeof overrides !== 'object') {
    res.status(400).json({ error: 'overrides object is required' });
    return;
  }
  const wf = store.getActiveWorkflow();
  const objectInfo = store.getObjectInfo(store.getActiveInstance().id);
  const currentSchema = compileWorkflowToSchema(wf, objectInfo);
  wf.prompt = applyParamOverrides(wf.prompt, overrides, currentSchema);
  wf.updatedAt = Date.now();
  store.upsertWorkflow(wf);

  const compiled = compileWorkflowToSchema(wf, objectInfo);
  broadcast('workflow:updated', { workflow: wf, compiled });
  res.json({ workflow: wf, compiled });
});

// Toggle pin for Focus Mode on any custom or core node parameter
app.post('/api/workflows/active/pin', (req, res) => {
  const { paramId, pinned } = req.body as { paramId: string; pinned: boolean };
  const wf = store.getActiveWorkflow();
  const objectInfo = store.getObjectInfo(store.getActiveInstance().id);
  const currentSchema = compileWorkflowToSchema(wf, objectInfo);

  // Materialize implicit pins on first manual edit
  const pinSet = new Set(
    wf.pinnedParamIds.length > 0
      ? wf.pinnedParamIds
      : currentSchema.pinnedParams.map((p) => p.id)
  );
  if (pinned) pinSet.add(paramId);
  else pinSet.delete(paramId);

  wf.pinnedParamIds = Array.from(pinSet);
  wf.updatedAt = Date.now();
  store.upsertWorkflow(wf);
  const compiled = compileWorkflowToSchema(wf, objectInfo);
  broadcast('workflow:updated', { workflow: wf, compiled });
  res.json({ workflow: wf, compiled });
});

app.delete('/api/workflows/:id', (req, res) => {
  const ok = store.deleteWorkflow(req.params.id);
  if (!ok) {
    res.status(400).json({ error: 'Cannot delete workflow' });
    return;
  }
  broadcast('state:changed', { workflows: store.getState().workflows });
  res.json({ ok: true });
});

app.patch('/api/workflows/:id', (req, res) => {
  const wf = store.getState().workflows.find((w) => w.id === req.params.id);
  if (!wf) {
    res.status(404).json({ error: 'Workflow not found' });
    return;
  }
  const { name, description, tags, seedPolicy } = req.body as Partial<WorkflowRecord>;
  if (typeof name === 'string' && name.trim()) wf.name = name.trim();
  if (typeof description === 'string') wf.description = description.trim();
  if (Array.isArray(tags)) wf.tags = tags.map(String).filter(Boolean);
  if (seedPolicy === 'fixed' || seedPolicy === 'randomize' || seedPolicy === 'increment') {
    wf.seedPolicy = seedPolicy;
  }
  wf.updatedAt = Date.now();
  store.upsertWorkflow(wf);
  broadcast('state:changed', { workflows: store.getState().workflows });
  res.json({ workflow: wf });
});

app.post('/api/workflows/:id/duplicate', (req, res) => {
  const src = store.getState().workflows.find((w) => w.id === req.params.id);
  if (!src) {
    res.status(404).json({ error: 'Workflow not found' });
    return;
  }
  const copy: WorkflowRecord = {
    ...JSON.parse(JSON.stringify(src)),
    id: `wf-${crypto.randomUUID().slice(0, 8)}`,
    name: `${src.name} (副本)`,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  store.upsertWorkflow(copy);
  broadcast('state:changed', { workflows: store.getState().workflows });
  res.json({ workflow: copy });
});

// ---- Local & Remote Models Inventory ----
app.get('/api/models', (_req, res) => {
  const categories = [
    { id: 'checkpoints', label: '大模型 (Checkpoints)', objectInfoNode: 'CheckpointLoaderSimple', inputKey: 'ckpt_name' },
    { id: 'diffusion_models', label: 'UNET / Flux / Wan', objectInfoNode: 'UNETLoader', inputKey: 'unet_name' },
    { id: 'loras', label: 'LoRA 权重', objectInfoNode: 'LoraLoader', inputKey: 'lora_name' },
    { id: 'vae', label: 'VAE 解码器', objectInfoNode: 'VAELoader', inputKey: 'vae_name' },
    { id: 'controlnet', label: 'ControlNet', objectInfoNode: 'ControlNetLoader', inputKey: 'control_net_name' },
    { id: 'upscale_models', label: '放大模型 (Upscalers)', objectInfoNode: 'UpscaleModelLoader', inputKey: 'model_name' },
  ];

  const active = store.getActiveInstance();
  const managed = store.getState().instances.find((i) => i.type === 'local-managed');
  const modelsRoot = managed?.localPath ? path.join(managed.localPath, 'models') : '';
  const info = store.getObjectInfo(active.id);

  const items: Array<{
    name: string;
    category: string;
    categoryLabel: string;
    source: 'local-disk' | 'comfy-api';
    sizeMb?: number;
    path?: string;
  }> = [];

  for (const cat of categories) {
    const seen = new Set<string>();

    // 1. Scan local disk if exists
    if (modelsRoot) {
      const dir = path.join(modelsRoot, cat.id);
      if (fs.existsSync(dir)) {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          if (entry.isFile() && /\.(safetensors|ckpt|pt|pth|bin|gguf|onnx)$/i.test(entry.name)) {
            const full = path.join(dir, entry.name);
            const stat = fs.statSync(full);
            seen.add(entry.name);
            items.push({
              name: entry.name,
              category: cat.id,
              categoryLabel: cat.label,
              source: 'local-disk',
              sizeMb: Math.round(stat.size / (1024 * 1024)),
              path: full,
            });
          }
        }
      }
    }

    // 2. Merge live ComfyUI /object_info model lists
    const spec = info?.[cat.objectInfoNode]?.input?.required?.[cat.inputKey];
    if (spec && Array.isArray(spec[0])) {
      for (const name of spec[0].map(String)) {
        if (!seen.has(name)) {
          seen.add(name);
          items.push({
            name,
            category: cat.id,
            categoryLabel: cat.label,
            source: 'comfy-api',
          });
        }
      }
    }
  }

  res.json({
    modelsRoot,
    total: items.length,
    categories: categories.map((c) => ({ id: c.id, label: c.label })),
    models: items,
    downloads: localModelDownloader.list(),
  });
});

app.get('/api/models/downloads', (_req, res) => {
  res.json({ downloads: localModelDownloader.list() });
});

app.post('/api/models/download', async (req, res) => {
  const { url, targetDir, filename } = req.body as {
    url?: string;
    targetDir?: string;
    filename?: string;
  };
  if (!url?.trim()) {
    res.status(400).json({ error: 'url is required' });
    return;
  }
  const managed = store.getState().instances.find((i) => i.type === 'local-managed');
  const modelsRoot = managed?.localPath
    ? path.join(managed.localPath, 'models')
    : path.resolve(process.cwd(), '../../data/comfyui-local/models');
  const task = await localModelDownloader.startDownload(
    modelsRoot,
    url,
    targetDir || 'checkpoints',
    filename,
    store.getKernelSettings()
  );
  res.json(task);
});

// ---- Nodes / Plugins Introspection (/object_info) ----
app.get('/api/nodes', async (req, res) => {
  const active = store.getActiveInstance();
  let info = store.getObjectInfo(active.id);
  if (!info && req.query.refresh === 'true') {
    const fetched = await fetchObjectInfo(active);
    if (fetched) {
      store.setObjectInfo(active.id, fetched);
      info = fetched;
    }
  }
  const search = String(req.query.search || '').toLowerCase();
  const list = Object.values(info ?? {})
    .filter((n) => {
      if (!search) return true;
      return (
        n.name.toLowerCase().includes(search) ||
        (n.display_name || '').toLowerCase().includes(search) ||
        (n.category || '').toLowerCase().includes(search) ||
        (n.python_module || '').toLowerCase().includes(search)
      );
    })
    .slice(0, 200);

  res.json({
    instanceId: active.id,
    total: info ? Object.keys(info).length : 0,
    nodes: list,
  });
});

// ---- Execution, Batch & Parameter Sweep ----
app.post('/api/execute', async (req, res) => {
  const {
    overrides,
    triggeredBy = 'user',
    batchCount = 1,
    sweep,
  } = (req.body || {}) as {
    overrides?: Record<string, unknown>;
    triggeredBy?: 'user' | 'mcp-agent';
    batchCount?: number;
    sweep?: { paramId: string; values: unknown[] };
  };

  const activeInstance = store.getActiveInstance();
  const activeWorkflow = store.getActiveWorkflow();
  const objectInfo = store.getObjectInfo(activeInstance.id);
  const schema = compileWorkflowToSchema(activeWorkflow, objectInfo);

  // Build run matrix (either parameter sweep or batchCount with seed stepping)
  const runs: Array<{ runOverrides: Record<string, unknown>; sweepLabel?: string }> = [];
  if (sweep && sweep.paramId && Array.isArray(sweep.values) && sweep.values.length > 0) {
    for (const val of sweep.values.slice(0, 12)) {
      runs.push({
        runOverrides: { ...(overrides || {}), [sweep.paramId]: val },
        sweepLabel: `${sweep.paramId.split('.').pop()}=${String(val)}`,
      });
    }
  } else {
    const count = Math.max(1, Math.min(8, Number(batchCount) || 1));
    const seedParam = schema.groups.sampling.find((p) => p.controlType === 'seed');
    const policy = activeWorkflow.seedPolicy || 'randomize';
    const baseSeed = Number(seedParam?.value ?? 0);

    for (let i = 0; i < count; i++) {
      const nextOverrides: Record<string, unknown> = { ...(overrides || {}) };
      const hasExplicitSeed =
        seedParam &&
        (Object.prototype.hasOwnProperty.call(nextOverrides, seedParam.id) ||
          Object.prototype.hasOwnProperty.call(nextOverrides, 'seed'));

      if (seedParam && !hasExplicitSeed) {
        if (policy === 'randomize' && (i > 0 || triggeredBy === 'user')) {
          const rnd = Math.floor(Math.random() * 9999999999);
          nextOverrides[seedParam.id] = rnd;
          // Also persist latest seed back to workflow for transparency when single run
          if (i === 0 && count === 1 && activeWorkflow.prompt[seedParam.nodeId]?.inputs) {
            activeWorkflow.prompt[seedParam.nodeId].inputs[seedParam.inputKey] = rnd;
            store.upsertWorkflow(activeWorkflow);
          }
        } else if (policy === 'increment') {
          const nextSeed = baseSeed + i + 1;
          nextOverrides[seedParam.id] = nextSeed;
          if (i === count - 1 && activeWorkflow.prompt[seedParam.nodeId]?.inputs) {
            activeWorkflow.prompt[seedParam.nodeId].inputs[seedParam.inputKey] = nextSeed;
            store.upsertWorkflow(activeWorkflow);
          }
        }
        // If policy === 'fixed', keep exact baseSeed unchanged!
      }
      runs.push({
        runOverrides: nextOverrides,
        sweepLabel: count > 1 ? `Batch ${i + 1}/${count}` : undefined,
      });
    }
  }

  const createdJobs: ExecutionJob[] = [];
  let lastError: string | null = null;

  for (const run of runs) {
    const finalPrompt =
      Object.keys(run.runOverrides).length > 0
        ? applyParamOverrides(activeWorkflow.prompt, run.runOverrides, schema)
        : JSON.parse(JSON.stringify(activeWorkflow.prompt));

    const compiledForSnapshot = compileWorkflowToSchema(
      { ...activeWorkflow, prompt: finalPrompt },
      objectInfo
    );
    const paramsSummary = compiledForSnapshot.pinnedParams.map((p) => ({
      id: p.id,
      label: p.controlType === 'prompt' ? '正向提示词' : p.controlType === 'negative-prompt' ? '负向提示词' : p.label,
      value: String(p.value ?? ''),
    }));

    const job: ExecutionJob = {
      id: `job-${crypto.randomUUID().slice(0, 8)}`,
      workflowId: activeWorkflow.id,
      workflowName: activeWorkflow.name,
      instanceId: activeInstance.id,
      triggeredBy,
      status: 'queued',
      progress: 5,
      startedAt: Date.now(),
      sweepLabel: run.sweepLabel,
      promptSnapshot: finalPrompt,
      paramsSummary,
      outputs: [],
    };
    store.addJob(job);
    broadcast('job:updated', job);
    createdJobs.push(job);

    try {
      const submitted = await submitComfyPrompt(activeInstance, finalPrompt, CLIENT_ID);
      job.promptId = submitted.prompt_id;
      job.status = 'running';
      job.progress = 10;
      store.updateJob(job.id, job);
      broadcast('job:updated', job);
      void pollComfyJobCompletion(activeInstance, job);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      lastError = `无法连接到 ComfyUI 实例 (${activeInstance.url})：${errMsg}`;
      job.status = 'failed';
      job.error = lastError;
      job.finishedAt = Date.now();
      job.durationMs = job.finishedAt - job.startedAt;
      store.updateJob(job.id, job);
      broadcast('job:updated', job);
      break;
    }
  }

  if (lastError) {
    const pausedRemaining = Math.max(0, runs.length - createdJobs.length);
    const protectedMsg =
      pausedRemaining > 0
        ? `${lastError}（批量保护已触发：已暂停剩余 ${pausedRemaining} 条批次，不会自动重发）`
        : lastError;
    res.status(502).json({
      job: createdJobs[0],
      jobs: createdJobs,
      pausedRemaining,
      error: protectedMsg,
    });
    return;
  }
  res.json({ job: createdJobs[0], jobs: createdJobs, mode: 'live' });
});

app.patch('/api/jobs/:id/favorite', (req, res) => {
  const { favorite } = req.body as { favorite: boolean };
  const updated = store.updateJob(req.params.id, { favorite: Boolean(favorite) });
  if (!updated) {
    res.status(404).json({ error: 'Job not found' });
    return;
  }
  broadcast('job:updated', updated);
  res.json(updated);
});

app.delete('/api/jobs/:id', (req, res) => {
  const ok = store.deleteJob(req.params.id);
  if (!ok) {
    res.status(404).json({ error: 'Job not found' });
    return;
  }
  broadcast('state:changed', { jobs: store.getState().jobs });
  res.json({ ok: true });
});

app.post('/api/jobs/:id/reuse', (req, res) => {
  const job = store.getState().jobs.find((j) => j.id === req.params.id);
  if (!job || !job.promptSnapshot) {
    res.status(404).json({ error: 'Job snapshot not found' });
    return;
  }
  const wf =
    store.getState().workflows.find((w) => w.id === job.workflowId) ?? store.getActiveWorkflow();
  wf.prompt = JSON.parse(JSON.stringify(job.promptSnapshot));
  wf.updatedAt = Date.now();
  store.upsertWorkflow(wf);
  store.setActiveWorkflow(wf.id);
  const compiled = compileWorkflowToSchema(wf, store.getObjectInfo(store.getActiveInstance().id));
  broadcast('workflow:activated', { workflow: wf, compiled });
  res.json({ workflow: wf, compiled });
});

async function pollComfyJobCompletion(instance: ComfyInstance, job: ExecutionJob) {
  if (!job.promptId) return;
  const maxPolls = 180; // up to 6 min
  for (let i = 0; i < maxPolls; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    const history = await fetchComfyHistory(instance, job.promptId);
    const entry = history?.[job.promptId] as Record<string, unknown> | undefined;
    if (!entry) {
      job.progress = Math.min(90, job.progress + 5);
      store.updateJob(job.id, job);
      broadcast('job:updated', job);
      continue;
    }

    const outputsObj = (entry.outputs || {}) as Record<string, Record<string, unknown>>;
    const outputs: ExecutionJob['outputs'] = [];
    for (const nodeOut of Object.values(outputsObj)) {
      const images = Array.isArray(nodeOut.images) ? nodeOut.images : [];
      const gifs = Array.isArray(nodeOut.gifs) ? nodeOut.gifs : [];
      for (const item of [...images, ...gifs] as Array<Record<string, string>>) {
        const qs = new URLSearchParams({
          filename: item.filename || '',
          subfolder: item.subfolder || '',
          type: item.type || 'output',
          instanceId: instance.id,
        });
        const isVideo = /\.(mp4|webm|gif)$/i.test(item.filename || '');
        outputs.push({
          filename: item.filename,
          subfolder: item.subfolder || '',
          type: item.type || 'output',
          url: `/api/media/view?${qs.toString()}`,
          mediaType: isVideo ? 'video' : 'image',
        });
      }
    }

    job.status = 'completed';
    job.progress = 100;
    job.outputs = outputs;
    job.finishedAt = Date.now();
    job.durationMs = job.finishedAt - job.startedAt;
    store.updateJob(job.id, job);
    broadcast('job:updated', job);
    return;
  }
}

app.post('/api/execute/interrupt', async (_req, res) => {
  const ok = await interruptComfy(store.getActiveInstance());
  res.json({ ok });
});

app.post('/api/execute/clear', async (_req, res) => {
  const ok = await clearComfyQueue(store.getActiveInstance());
  res.json({ ok });
});

app.get('/api/jobs', (_req, res) => {
  res.json({ jobs: store.getState().jobs });
});

// ---- Media Proxy & Upload ----
app.post('/api/media/upload', upload.single('file'), async (req, res) => {
  if (!req.file) {
    res.status(400).json({ error: 'file is required' });
    return;
  }
  const active = store.getActiveInstance();
  try {
    const uploaded = await uploadImageToComfy(
      active,
      req.file.buffer,
      req.file.originalname,
      req.file.mimetype
    );
    res.json(uploaded);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.get('/api/media/view', async (req, res) => {
  const instanceId = String(req.query.instanceId || store.getActiveInstance().id);
  const inst = store.getState().instances.find((i) => i.id === instanceId) ?? store.getActiveInstance();
  const qs = new URLSearchParams({
    filename: String(req.query.filename || ''),
    subfolder: String(req.query.subfolder || ''),
    type: String(req.query.type || 'output'),
  });
  try {
    const upstream = await fetch(`${inst.url.replace(/\/+$/, '')}/view?${qs.toString()}`, {
      headers: inst.authHeader ? { Authorization: inst.authHeader } : undefined,
    });
    if (!upstream.ok) {
      res.status(upstream.status).end();
      return;
    }
    const contentType = upstream.headers.get('content-type');
    if (contentType) res.setHeader('Content-Type', contentType);
    const buf = Buffer.from(await upstream.arrayBuffer());
    res.send(buf);
  } catch {
    res.status(502).end();
  }
});

// ---- MCP Activity Telemetry ----
app.post('/api/mcp/events', (req, res) => {
  const event = req.body as McpActivityEvent;
  if (!event?.id || !event?.toolName) {
    res.status(400).json({ error: 'Invalid MCP event' });
    return;
  }
  store.logMcpEvent(event);
  broadcast('mcp:event', event);
  res.json({ ok: true });
});

app.get('/api/mcp/events', (_req, res) => {
  res.json({ events: store.getState().mcpEvents });
});

// Serve built web assets in production or Electron desktop bundle
const webDistDir = process.env.LANGBAI_WEB_DIST
  ? path.resolve(process.env.LANGBAI_WEB_DIST)
  : path.resolve(process.cwd(), '../web/dist');
if (fs.existsSync(webDistDir)) {
  app.use(express.static(webDistDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/ws')) {
      next();
      return;
    }
    res.sendFile(path.join(webDistDir, 'index.html'));
  });
}

server.listen(PORT, '127.0.0.1', () => {
  console.log(`✦ Langbai ComfyUI Workbench Server listening on http://127.0.0.1:${PORT}`);
});
