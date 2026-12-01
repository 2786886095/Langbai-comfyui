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
  injectLoraStack,
  KernelSettings,
  LoraStackItem,
  McpActivityEvent,
  mergeLocalModelsIntoSchema,
  normalizeWorkflowJson,
  PRESET_WORKFLOWS,
  stripInjectedLoraStack,
  WorkflowRecord,
} from '@langbai/core';
import { execFileSync, execSync } from 'node:child_process';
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
import { appUpdater } from './app-updater.js';
import { TagPackManager, type TagPackLanguage } from './tag-pack-manager.js';
import { AitagClient } from './aitag-client.js';
import { MultiGalleryClient, type UnifiedGallerySource } from './online-gallery.js';
import { PromptCodexManager } from './prompt-codex.js';
import { LibraryStore } from './library-store.js';
import { translatePrompt, type TranslateRequest } from './translator.js';
import {
  findLocalCustomNodesDir,
  installCustomNodePack,
  resolveMissingNodePacks,
} from './node-registry.js';
import os from 'node:os';

const DATA_DIR = process.env.LANGBAI_DATA_DIR || path.resolve(process.cwd(), '.workbench-data');
const tagPackManager = new TagPackManager(DATA_DIR);
const aitagClient = new AitagClient(DATA_DIR);
const multiGallery = new MultiGalleryClient();
const promptCodex = new PromptCodexManager(DATA_DIR);
const libraryStore = new LibraryStore(DATA_DIR);

// Sync saved proxyUrl into process.env on startup
const savedProxy = libraryStore.getAppConfig().network?.proxyUrl?.trim();
if (savedProxy) {
  process.env.HTTPS_PROXY = savedProxy;
  process.env.HTTP_PROXY = savedProxy;
}

const SKIP_SCAN_CHILDREN = new Set([
  '.cache',
  '.ext',
  '.launcher',
  '.git',
  'git',
  'python',
  'python_embeded',
  'python_embedded',
  'node_modules',
  'venv',
  '.venv',
  '__pycache__',
  'output',
  'input',
  'temp',
  'custom_nodes',
  'web',
]);

function parseExtraModelYamlRoots(yamlPath: string): string[] {
  const roots: string[] = [];
  if (!fs.existsSync(yamlPath)) return roots;
  try {
    const raw = fs.readFileSync(yamlPath, 'utf-8');
    const yamlDir = path.dirname(yamlPath);
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const m = /^base_path\s*:\s*(.+)$/i.exec(trimmed);
      if (!m) continue;
      const bp = m[1].trim().replace(/^["']|["']$/g, '');
      if (!bp) continue;
      const resolved = path.isAbsolute(bp) ? bp : path.resolve(yamlDir, bp);
      if (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()) {
        const subModels = path.join(resolved, 'models');
        if (fs.existsSync(subModels) && fs.statSync(subModels).isDirectory()) {
          roots.push(subModels);
        }
        roots.push(resolved);
      }
    }
  } catch {
    // ignore malformed yaml
  }
  return roots;
}

function resolveModelScanRoots(): string[] {
  const managed = store.getState().instances.find((i) => i.type === 'local-managed');
  const extraPaths = (store.getState().kernelSettings?.extraModelPaths ?? []).filter((p) => p.enabled && p.basePath);
  const candidates: string[] = [];
  if (managed?.localPath) candidates.push(managed.localPath);
  for (const ep of extraPaths) {
    if (ep.basePath.trim()) candidates.push(ep.basePath.trim());
  }

  const roots: string[] = [];
  const seen = new Set<string>();
  const addRoot = (dir: string) => {
    const normalized = path.resolve(dir);
    const key = process.platform === 'win32' ? normalized.toLowerCase() : normalized;
    if (seen.has(key)) return;
    try {
      if (fs.existsSync(normalized) && fs.statSync(normalized).isDirectory()) {
        seen.add(key);
        roots.push(normalized);
      }
    } catch {
      // ignore
    }
  };

  for (const bp of candidates) {
    if (!fs.existsSync(bp)) continue;
    // 1. Direct <bp>/models and <bp> itself
    const directModels = path.join(bp, 'models');
    if (fs.existsSync(directModels) && fs.statSync(directModels).isDirectory()) {
      addRoot(directModels);
    }
    addRoot(bp);
    for (const yRoot of parseExtraModelYamlRoots(path.join(bp, 'extra_model_paths.yaml'))) {
      addRoot(yRoot);
    }

    // 2. One-level nested ComfyUI installations (e.g. 秋葉整合包 ComfyUI-aki-v3\ComfyUI\models)
    try {
      for (const child of fs.readdirSync(bp, { withFileTypes: true })) {
        if (!child.isDirectory()) continue;
        if (SKIP_SCAN_CHILDREN.has(child.name.toLowerCase())) continue;
        const childDir = path.join(bp, child.name);
        const childModels = path.join(childDir, 'models');
        if (fs.existsSync(childModels) && fs.statSync(childModels).isDirectory()) {
          addRoot(childModels);
        }
        for (const yRoot of parseExtraModelYamlRoots(path.join(childDir, 'extra_model_paths.yaml'))) {
          addRoot(yRoot);
        }
      }
    } catch {
      // ignore unreadable dirs
    }
  }
  return roots;
}

function scanLocalModelsByCategory(): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  const categoryAliases: Record<string, string[]> = {
    checkpoints: ['checkpoints'],
    diffusion_models: ['diffusion_models', 'unet'],
    text_encoders: ['text_encoders', 'clip', 'clip_vision', 'LLM'],
    loras: ['loras'],
    vae: ['vae'],
    controlnet: ['controlnet'],
    upscale_models: ['upscale_models', 'latent_upscale_models'],
  };
  const scanRoots = resolveModelScanRoots();
  const MODEL_EXT = /\.(safetensors|ckpt|pt|pth|bin|gguf|onnx)$/i;
  const walk = (aliasRoot: string, dir: string, set: Set<string>, depth = 0) => {
    if (!fs.existsSync(dir) || depth > 3) return;
    try {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, e.name);
        if (e.isDirectory() && depth < 3) walk(aliasRoot, full, set, depth + 1);
        else if (e.isFile() && MODEL_EXT.test(e.name)) {
          set.add(path.relative(aliasRoot, full));
        }
      }
    } catch {
      // ignore
    }
  };
  for (const [catId, aliases] of Object.entries(categoryAliases)) {
    const set = new Set<string>();
    for (const rootDir of scanRoots) {
      for (const alias of aliases) {
        const aliasRoot = path.join(rootDir, alias);
        walk(aliasRoot, aliasRoot, set);
      }
    }
    if (set.size > 0) result[catId] = Array.from(set).sort();
  }
  return result;
}

function compileWithLocalModels(wf: WorkflowRecord, objectInfo?: ReturnType<typeof store.getObjectInfo>) {
  return mergeLocalModelsIntoSchema(compileWorkflowToSchema(wf, objectInfo), scanLocalModelsByCategory());
}

// Minimal zero-dependency ZIP writer (STORE method 0 — optimal for already-compressed PNG/JPEG/WebP)
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildStoreZip(files: Array<{ name: string; data: Buffer }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    const nameBuf = Buffer.from(file.name, 'utf-8');
    const crc = crc32(file.data);
    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8
    local.writeUInt16LE(0, 8); // STORE
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(file.data.length, 18);
    local.writeUInt32LE(file.data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    nameBuf.copy(local, 30);
    localParts.push(local, file.data);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(file.data.length, 20);
    central.writeUInt32LE(file.data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);
    centralParts.push(central);
    offset += local.length + file.data.length;
  }
  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, centralBuf, eocd]);
}

const PORT = Number(process.env.LANGBAI_PORT || 3900);
const CLIENT_ID = `langbai-workbench-${crypto.randomUUID().slice(0, 8)}`;

const app = express();
app.use(
  cors({
    origin: (origin, callback) => {
      // Allow non-browser clients (MCP/curl/Electron file://) and localhost/127.0.0.1 dev/prod frontends
      if (!origin || /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(origin)) {
        callback(null, true);
      } else {
        callback(null, false);
      }
    },
  }),
);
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

appUpdater.subscribe((state) => {
  broadcast('app:update-progress', state);
});

comfyWsBridge.setListener((ev) => {
  if (ev.previewDataUrl) {
    broadcast('job:preview', { dataUrl: ev.previewDataUrl });
    return;
  }
  if (!ev.promptId) return;
  const job = store.getState().jobs.find((j) => j.promptId === ev.promptId);
  if (!job) return;
  // Never overwrite a terminal job state with late progress frames
  if (job.status === 'completed' || job.status === 'failed' || job.status === 'interrupted') {
    return;
  }

  let terminal = false;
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
  if (ev.interrupted) {
    job.status = 'interrupted';
    job.error = '任务已手动中断';
    job.finishedAt = Date.now();
    job.durationMs = job.finishedAt - job.startedAt;
    terminal = true;
  } else if (ev.error) {
    job.status = 'failed';
    job.error = ev.error;
    job.finishedAt = Date.now();
    job.durationMs = job.finishedAt - job.startedAt;
    terminal = true;
  }
  if (terminal) {
    store.updateJob(job.id, job);
  }
  broadcast('job:updated', job);
});

let latestRemoteStats: Record<string, unknown> | undefined;
let missedProbeCount = 0;

async function refreshActiveInstanceHealth() {
  const active = store.getActiveInstance();
  const probe = await probeComfyInstance(active);
  active.status = probe.online ? 'online' : 'offline';
  active.latencyMs = probe.latencyMs;
  active.lastChecked = Date.now();
  latestRemoteStats = probe.systemStats;

  if (probe.online) {
    missedProbeCount = 0;
    comfyWsBridge.connect(active, CLIENT_ID);
    if (!store.getObjectInfo(active.id)) {
      const info = await fetchObjectInfo(active);
      if (info) {
        store.setObjectInfo(active.id, info);
        // Re-compile any offline-imported UI workflows now that /object_info is available
        for (const wf of store.getState().workflows) {
          if (wf.needsCompile && wf.rawUiGraph) {
            try {
              const recompiled = normalizeWorkflowJson(wf.rawUiGraph, info);
              wf.prompt = recompiled.prompt;
              wf.needsCompile = false;
              wf.updatedAt = Date.now();
              store.upsertWorkflow(wf);
            } catch {
              // ignore
            }
          }
        }
        broadcast('nodes:updated', { instanceId: active.id, count: Object.keys(info).length });
      }
    }
  } else {
    missedProbeCount += 1;
    const hasRunningJob = store
      .getState()
      .jobs.some((j) => j.instanceId === active.id && (j.status === 'running' || j.status === 'queued'));
    if (!hasRunningJob && missedProbeCount >= 2) {
      comfyWsBridge.disconnect();
    }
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
  res.json({ ok: true, name: 'Langbai ComfyUI Workbench', version: appUpdater.getCurrentVersion(), clientId: CLIENT_ID });
});

// ---- In-App GitHub Release Updater ----
app.get('/api/app/update/check', async (_req, res) => {
  try {
    const info = await appUpdater.checkForUpdate();
    res.json({ ...info, download: appUpdater.getState().download });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.get('/api/app/update/status', (_req, res) => {
  res.json({
    currentVersion: appUpdater.getCurrentVersion(),
    isPortable: appUpdater.isPortable(),
    ...appUpdater.getState(),
  });
});

app.post('/api/app/update/download', async (req, res) => {
  try {
    const { downloadUrl, assetName } = (req.body || {}) as { downloadUrl?: string; assetName?: string };
    const state = await appUpdater.startDownload(DATA_DIR, downloadUrl, assetName);
    res.json(state);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post('/api/app/update/cancel', (_req, res) => {
  appUpdater.cancelDownload();
  res.json({ ok: true });
});

app.get('/api/mcp/client-config', (_req, res) => {
  const serverUrl = `http://127.0.0.1:${PORT}`;
  const electronExec = process.env.LANGBAI_ELECTRON_EXEC?.trim();
  const mcpEntry =
    process.env.LANGBAI_MCP_ENTRY?.trim() ||
    path.resolve(process.cwd(), '../mcp-server/dist/index.js');

  const serverConfig = electronExec
    ? {
        command: electronExec,
        args: [mcpEntry],
        env: {
          ELECTRON_RUN_AS_NODE: '1',
          LANGBAI_SERVER_URL: serverUrl,
        },
      }
    : {
        command: 'node',
        args: [mcpEntry],
        env: {
          LANGBAI_SERVER_URL: serverUrl,
        },
      };

  res.json({
    packaged: Boolean(electronExec),
    mcpServers: {
      'langbai-comfyui': serverConfig,
    },
  });
});

// Full workbench state snapshot
app.get('/api/state', async (_req, res) => {
  const state = store.getState();
  const activeInstance = store.getActiveInstance();
  const activeWorkflow = store.getActiveWorkflow();
  const objectInfo = store.getObjectInfo(activeInstance.id);
  const compiled = compileWithLocalModels(activeWorkflow, objectInfo);
  const rawMissingNodes = detectMissingNodes(activeWorkflow.prompt, objectInfo);
  const packLookup = await resolveMissingNodePacks(
    rawMissingNodes.map((m) => m.classType),
    DATA_DIR,
    state.kernelSettings?.useCnMirror !== false,
  ).catch(() => new Map());
  const missingNodes = rawMissingNodes.map((m) => {
    const hit = packLookup.get(m.classType);
    return hit ? { ...m, repoUrl: hit.repoUrl, packTitle: hit.packTitle } : m;
  });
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

app.post('/api/instances/auto-detect', async (_req, res) => {
  const candidates = ['http://127.0.0.1:8188', 'http://127.0.0.1:8189', 'http://127.0.0.1:8000'];
  for (const url of candidates) {
    const existing = store.getState().instances.find((i) => i.url.replace(/\/+$/, '') === url);
    const probeTarget: ComfyInstance = existing ?? {
      id: `inst-auto-${url.split(':').pop()}`,
      name: `本机 ComfyUI (${url.split(':').pop()})`,
      type: 'local-external',
      url,
      status: 'offline',
    };
    const probe = await probeComfyInstance(probeTarget);
    if (probe.online) {
      probeTarget.status = 'online';
      probeTarget.latencyMs = probe.latencyMs;
      probeTarget.lastChecked = Date.now();
      store.upsertInstance(probeTarget);
      store.setActiveInstance(probeTarget.id);
      const info = await fetchObjectInfo(probeTarget);
      if (info) store.setObjectInfo(probeTarget.id, info);
      store.save();
      broadcast('instances:updated', store.getState().instances);
      res.json({ found: true, instance: probeTarget, latencyMs: probe.latencyMs });
      return;
    }
  }
  res.json({ found: false, message: '未在 8188 / 8189 / 8000 端口检测到运行中的 ComfyUI' });
});

app.post('/api/instances/:id/stop', async (req, res) => {
  const inst = store.getState().instances.find((i) => i.id === req.params.id);
  if (!inst) {
    res.status(404).json({ error: 'Instance not found' });
    return;
  }

  if (inst.type === 'colab') {
    const result = await colabManager.shutdownRuntime(inst);
    if (result.success) {
      inst.status = 'offline';
      store.save();
      broadcast('instances:updated', store.getState().instances);
    }
    res.json({ ok: result.success, message: result.message });
    return;
  }

  if (inst.type === 'local-managed') {
    kernelManager.stopLocalComfy();
    inst.status = 'offline';
    store.save();
    broadcast('instances:updated', store.getState().instances);
    res.json({ ok: true, message: `已停止托管内核 ${inst.name}` });
    return;
  }

  // Local external ComfyUI (only loopback 127.0.0.1 / localhost / ::1 allowed + process identity check)
  try {
    const u = new URL(inst.url);
    const isLocal = u.hostname === '127.0.0.1' || u.hostname === 'localhost' || u.hostname === '[::1]' || u.hostname === '::1';
    const portNum = Number(u.port) || (u.protocol === 'https:' ? 443 : 80);
    if (!isLocal || !Number.isInteger(portNum) || portNum < 1024) {
      res.status(400).json({ error: '远程服务器不支持从本机直接强杀进程，请在远端主机关闭。' });
      return;
    }

    if (process.platform === 'win32') {
      const out = execSync('netstat -ano -p tcp', { encoding: 'utf-8', timeout: 4000 });
      const pids = new Set<string>();
      for (const line of out.split(/\r?\n/)) {
        if (!line.includes('LISTENING')) continue;
        const cols = line.trim().split(/\s+/);
        const localAddr = cols[1] || '';
        const pid = cols[cols.length - 1] || '';
        if (localAddr.endsWith(`:${portNum}`) && /^\d+$/.test(pid) && Number(pid) > 4) {
          pids.add(pid);
        }
      }
      if (pids.size === 0) {
        inst.status = 'offline';
        store.save();
        broadcast('instances:updated', store.getState().instances);
        res.json({ ok: true, message: `端口 ${portNum} 当前未在运行` });
        return;
      }
      const verifiedPids: string[] = [];
      for (const pid of pids) {
        try {
          const cmdInfo = execFileSync(
            'powershell',
            [
              '-NoProfile',
              '-Command',
              `(Get-CimInstance Win32_Process -Filter "ProcessId=${pid}" | Select-Object -ExpandProperty CommandLine) -join ' '`,
            ],
            { encoding: 'utf-8', timeout: 3000 },
          ).toLowerCase();
          if (cmdInfo.includes('python') && (cmdInfo.includes('main.py') || cmdInfo.includes('comfyui'))) {
            verifiedPids.push(pid);
          }
        } catch {
          // skip unverified PID
        }
      }
      if (verifiedPids.length === 0) {
        res.status(409).json({
          error: `端口 ${portNum} 监听的进程不是 ComfyUI (Python main.py)，为避免误杀其他软件已取消操作。`,
        });
        return;
      }
      for (const pid of verifiedPids) {
        execFileSync('taskkill', ['/PID', pid, '/T', '/F'], { timeout: 5000, stdio: 'ignore' });
      }
      inst.status = 'offline';
      store.save();
      broadcast('instances:updated', store.getState().instances);
      res.json({ ok: true, message: `已关闭本机 ComfyUI 实例 ${inst.name}（端口 ${portNum}，已释放显存）` });
      return;
    }
    res.status(400).json({ error: '当前系统暂不支持按端口自动关闭外部进程' });
  } catch (err) {
    res.status(400).json({ error: `关闭实例失败：${err instanceof Error ? err.message : String(err)}` });
  }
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
  try {
    const task = await colabManager.triggerModelDownload(inst, url, targetDir || 'checkpoints', filename);
    broadcast('colab:download', task);
    res.json(task);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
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
  const compiled = compileWithLocalModels(wf, objectInfo);
  res.json({ workflow: wf, compiled });
});

app.post('/api/workflows/:id/activate', (req, res) => {
  const wf = store.setActiveWorkflow(req.params.id);
  if (!wf) {
    res.status(404).json({ error: 'Workflow not found' });
    return;
  }
  const objectInfo = store.getObjectInfo(store.getActiveInstance().id);
  const compiled = compileWithLocalModels(wf, objectInfo);
  const missingNodes = detectMissingNodes(wf.prompt, objectInfo);
  broadcast('workflow:activated', { workflow: wf, compiled, missingNodes });
  res.json({ workflow: wf, compiled, missingNodes });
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
    const { prompt, sourceFormat, needsCompile } = normalizeWorkflowJson(json, objectInfo);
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
      rawUiGraph: sourceFormat === 'ui-converted' ? json : undefined,
      needsCompile: Boolean(needsCompile),
    };
    store.upsertWorkflow(wf);
    store.setActiveWorkflow(wf.id);
    const compiled = compileWithLocalModels(wf, objectInfo);
    const missingNodes = detectMissingNodes(wf.prompt, objectInfo);
    broadcast('workflow:activated', { workflow: wf, compiled, missingNodes });
    res.json({ workflow: wf, compiled, missingNodes });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// Update parameters on active workflow (used by UI and MCP Agent!)
app.patch('/api/workflows/active/params', (req, res) => {
  const { overrides, workflowId } = req.body as { overrides: Record<string, unknown>; workflowId?: string };
  if (!overrides || typeof overrides !== 'object') {
    res.status(400).json({ error: 'overrides object is required' });
    return;
  }
  const wf = workflowId
    ? store.getState().workflows.find((w) => w.id === workflowId) ?? store.getActiveWorkflow()
    : store.getActiveWorkflow();
  const objectInfo = store.getObjectInfo(store.getActiveInstance().id);
  const currentSchema = compileWithLocalModels(wf, objectInfo);
  wf.prompt = applyParamOverrides(wf.prompt, overrides, currentSchema);
  wf.updatedAt = Date.now();
  store.upsertWorkflow(wf);

  const compiled = compileWithLocalModels(wf, objectInfo);
  if (wf.id === store.getActiveWorkflow().id) {
    broadcast('workflow:updated', { workflow: wf, compiled });
  }
  res.json({ workflow: wf, compiled });
});

// Toggle pin for Focus Mode on any custom or core node parameter
app.post('/api/workflows/active/pin', (req, res) => {
  const { paramId, pinned } = req.body as { paramId: string; pinned: boolean };
  const wf = store.getActiveWorkflow();
  const objectInfo = store.getObjectInfo(store.getActiveInstance().id);
  const currentSchema = compileWithLocalModels(wf, objectInfo);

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
  const compiled = compileWithLocalModels(wf, objectInfo);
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
  const { name, description, tags, seedPolicy, loraStack } = req.body as Partial<WorkflowRecord>;
  if (typeof name === 'string' && name.trim()) wf.name = name.trim();
  if (typeof description === 'string') wf.description = description.trim();
  if (Array.isArray(tags)) wf.tags = tags.map(String).filter(Boolean);
  if (seedPolicy === 'fixed' || seedPolicy === 'randomize' || seedPolicy === 'increment') {
    wf.seedPolicy = seedPolicy;
  }
  if (Array.isArray(loraStack)) {
    wf.loraStack = loraStack as LoraStackItem[];
  }
  wf.updatedAt = Date.now();
  store.upsertWorkflow(wf);
  broadcast('state:changed', { workflows: store.getState().workflows });
  res.json({ workflow: wf });
});

app.post('/api/workflows/:id/reset', (req, res) => {
  const preset = PRESET_WORKFLOWS.find((w) => w.id === req.params.id);
  if (!preset) {
    res.status(404).json({ error: '仅内置预设工作流支持一键恢复默认参数' });
    return;
  }
  const fresh: WorkflowRecord = JSON.parse(JSON.stringify(preset));
  fresh.updatedAt = Date.now();
  store.upsertWorkflow(fresh);
  const compiled = compileWithLocalModels(fresh, store.getObjectInfo(store.getActiveInstance().id));
  broadcast('workflow:updated', { workflow: fresh, compiled });
  res.json({ workflow: fresh, compiled });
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
    { id: 'checkpoints', aliases: ['checkpoints'], label: '大模型 (Checkpoints)', objectInfoNode: 'CheckpointLoaderSimple', inputKey: 'ckpt_name' },
    { id: 'diffusion_models', aliases: ['diffusion_models', 'unet'], label: 'UNET / Anima / Moss / Flux', objectInfoNode: 'UNETLoader', inputKey: 'unet_name' },
    { id: 'text_encoders', aliases: ['text_encoders', 'clip', 'clip_vision', 'LLM'], label: '文本编码器 (Qwen / CLIP / T5)', objectInfoNode: 'CLIPLoader', inputKey: 'clip_name' },
    { id: 'loras', aliases: ['loras'], label: 'LoRA 权重', objectInfoNode: 'LoraLoader', inputKey: 'lora_name' },
    { id: 'vae', aliases: ['vae'], label: 'VAE 解码器', objectInfoNode: 'VAELoader', inputKey: 'vae_name' },
    { id: 'controlnet', aliases: ['controlnet'], label: 'ControlNet', objectInfoNode: 'ControlNetLoader', inputKey: 'control_net_name' },
    { id: 'adapters', aliases: ['anima_reference_adapters', 'ipadapter', 'embeddings'], label: '适配器 / Embeddings', objectInfoNode: 'IPAdapterModelLoader', inputKey: 'ipadapter_file' },
    { id: 'upscale_models', aliases: ['upscale_models', 'latent_upscale_models'], label: '放大模型 (Upscalers)', objectInfoNode: 'UpscaleModelLoader', inputKey: 'model_name' },
  ];

  const active = store.getActiveInstance();
  const managed = store.getState().instances.find((i) => i.type === 'local-managed');
  const modelsRoot = managed?.localPath ? path.join(managed.localPath, 'models') : '';
  const scanRoots = resolveModelScanRoots();
  const info = store.getObjectInfo(active.id);
  const MODEL_EXT = /\.(safetensors|ckpt|pt|pth|bin|gguf|onnx)$/i;

  const items: Array<{
    name: string;
    category: string;
    categoryLabel: string;
    source: 'local-disk' | 'comfy-api';
    sizeMb?: number;
    path?: string;
  }> = [];

  const scanDirFiles = (aliasRoot: string, dir: string, catId: string, catLabel: string, seen: Set<string>, depth = 0) => {
    if (!fs.existsSync(dir) || depth > 3) return;
    try {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory() && depth < 3) {
          scanDirFiles(aliasRoot, full, catId, catLabel, seen, depth + 1);
        } else if (entry.isFile() && MODEL_EXT.test(entry.name)) {
          const relName = path.relative(aliasRoot, full);
          if (seen.has(relName)) continue;
          seen.add(relName);
          const stat = fs.statSync(full);
          items.push({
            name: relName,
            category: catId,
            categoryLabel: catLabel,
            source: 'local-disk',
            sizeMb: Math.round(stat.size / (1024 * 1024)),
            path: full,
          });
        }
      }
    } catch {
      // ignore unreadable directories
    }
  };

  for (const cat of categories) {
    const seen = new Set<string>();
    for (const rootDir of scanRoots) {
      for (const alias of cat.aliases) {
        const aliasRoot = path.join(rootDir, alias);
        scanDirFiles(aliasRoot, aliasRoot, cat.id, cat.label, seen);
      }
    }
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

  // Also scan flat model files directly inside a user-selected folder
  const flatSeen = new Set(items.map((i) => i.name));
  for (const rootDir of scanRoots) {
    if (!fs.existsSync(rootDir)) continue;
    try {
      for (const entry of fs.readdirSync(rootDir, { withFileTypes: true })) {
        if (entry.isFile() && MODEL_EXT.test(entry.name) && !flatSeen.has(entry.name)) {
          flatSeen.add(entry.name);
          const full = path.join(rootDir, entry.name);
          const stat = fs.statSync(full);
          items.push({
            name: entry.name,
            category: 'diffusion_models',
            categoryLabel: 'UNET / Anima / Moss / Flux',
            source: 'local-disk',
            sizeMb: Math.round(stat.size / (1024 * 1024)),
            path: full,
          });
        }
      }
    } catch {
      // ignore
    }
  }

  res.json({
    modelsRoot,
    scanDirs: store.getState().kernelSettings?.extraModelPaths ?? [],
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
    : path.join(DATA_DIR, 'comfyui-local', 'models');
  try {
    const task = await localModelDownloader.startDownload(
      modelsRoot,
      url,
      targetDir || 'checkpoints',
      filename,
      store.getKernelSettings()
    );
    res.json(task);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.delete('/api/models/download/:id', (req, res) => {
  const ok = localModelDownloader.cancelDownload(req.params.id);
  res.json({ ok, downloads: localModelDownloader.list() });
});

app.post('/api/models/directories', (req, res) => {
  const { basePath, name } = (req.body || {}) as { basePath?: string; name?: string };
  const clean = basePath?.trim();
  if (!clean) {
    res.status(400).json({ error: '目录路径不能为空' });
    return;
  }
  if (!fs.existsSync(clean)) {
    res.status(400).json({ error: `目录不存在：${clean}` });
    return;
  }
  const cur = store.getState().kernelSettings.extraModelPaths ?? [];
  if (!cur.some((p) => p.basePath.toLowerCase() === clean.toLowerCase())) {
    const next = [
      ...cur,
      {
        id: `dir-${crypto.randomUUID().slice(0, 8)}`,
        name: name?.trim() || path.basename(clean) || clean,
        basePath: clean,
        enabled: true,
      },
    ];
    store.updateKernelSettings({ extraModelPaths: next });
    const wf = store.getActiveWorkflow();
    const compiled = compileWithLocalModels(wf, store.getObjectInfo(store.getActiveInstance().id));
    broadcast('workflow:updated', { workflow: wf, compiled });
  }
  res.json({ scanDirs: store.getState().kernelSettings.extraModelPaths, resolvedRoots: resolveModelScanRoots() });
});

app.delete('/api/models/directories/:id', (req, res) => {
  const cur = store.getState().kernelSettings.extraModelPaths ?? [];
  const next = cur.filter((p) => p.id !== req.params.id);
  store.updateKernelSettings({ extraModelPaths: next });
  const wf = store.getActiveWorkflow();
  const compiled = compileWithLocalModels(wf, store.getObjectInfo(store.getActiveInstance().id));
  broadcast('workflow:updated', { workflow: wf, compiled });
  res.json({ scanDirs: next, resolvedRoots: resolveModelScanRoots() });
});

app.post('/api/nodes/install-missing', async (req, res) => {
  const { repoUrl } = (req.body || {}) as { repoUrl?: string };
  if (!repoUrl?.trim()) {
    res.status(400).json({ error: '缺少插件仓库地址 (repoUrl)' });
    return;
  }
  const managed = store.getState().instances.find((i) => i.type === 'local-managed');
  const extraDirs = (store.getState().kernelSettings?.extraModelPaths ?? []).map((p) => p.basePath);
  const found = findLocalCustomNodesDir([
    ...extraDirs,
    ...(managed?.localPath ? [managed.localPath] : []),
  ]);
  if (!found) {
    res.status(400).json({
      error: '未找到本机 ComfyUI 的 custom_nodes 目录。请先在「模型库 → 选择目录检测模型」中挂载你的 ComfyUI 根目录，或手动克隆仓库。',
    });
    return;
  }
  try {
    const ks = store.getKernelSettings();
    const out = await installCustomNodePack({
      repoUrl: repoUrl.trim(),
      customNodesDir: found.customNodesDir,
      pythonExe: found.pythonExe,
      useCnMirror: ks.useCnMirror,
      gitMirrorPrefix: ks.gitMirrorPrefix,
    });
    res.json(out);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// ---- Nodes / Plugins Introspection (/object_info) ----
app.get('/api/nodes', async (req, res) => {
  const active = store.getActiveInstance();
  let info = store.getObjectInfo(active.id);
  if (!info || req.query.refresh === 'true') {
    const fetched = await fetchObjectInfo(active);
    if (fetched) {
      store.setObjectInfo(active.id, fetched);
      info = fetched;
      broadcast('nodes:updated', { instanceId: active.id, count: Object.keys(fetched).length });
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
  if (sweep !== undefined) {
    if (!sweep.paramId || !Array.isArray(sweep.values) || sweep.values.length === 0) {
      res.status(400).json({ error: 'sweep.paramId and a non-empty sweep.values array (1–12 items) are required' });
      return;
    }
  }
  const runs: Array<{
    runOverrides: Record<string, unknown>;
    sweepLabel?: string;
    seedUpdates?: Array<{ nodeId: string; inputKey: string; value: number }>;
  }> = [];
  if (sweep && sweep.paramId && Array.isArray(sweep.values) && sweep.values.length > 0) {
    for (const val of sweep.values.slice(0, 12)) {
      runs.push({
        runOverrides: { ...(overrides || {}), [sweep.paramId]: val },
        sweepLabel: `${sweep.paramId.split('.').pop()}=${String(val)}`,
      });
    }
  } else {
    const count = Math.max(1, Math.min(8, Number(batchCount) || 1));
    const seedParams = schema.groups.sampling.filter((p) => p.controlType === 'seed');
    const policy = activeWorkflow.seedPolicy || 'randomize';

    for (let i = 0; i < count; i++) {
      const nextOverrides: Record<string, unknown> = { ...(overrides || {}) };
      const seedUpdates: Array<{ nodeId: string; inputKey: string; value: number }> = [];

      for (const seedParam of seedParams) {
        const hasExplicitSeed =
          Object.prototype.hasOwnProperty.call(nextOverrides, seedParam.id) ||
          Object.prototype.hasOwnProperty.call(nextOverrides, 'seed') ||
          Object.prototype.hasOwnProperty.call(nextOverrides, 'noise_seed');
        if (hasExplicitSeed) continue;

        const baseSeed = Number(seedParam.value ?? 0);
        if (policy === 'randomize') {
          const rnd = Math.floor(Math.random() * 9999999999);
          nextOverrides[seedParam.id] = rnd;
          seedUpdates.push({ nodeId: seedParam.nodeId, inputKey: seedParam.inputKey, value: rnd });
        } else if (policy === 'increment') {
          const nextSeed = baseSeed + i + 1;
          nextOverrides[seedParam.id] = nextSeed;
          seedUpdates.push({ nodeId: seedParam.nodeId, inputKey: seedParam.inputKey, value: nextSeed });
        }
      }
      runs.push({
        runOverrides: nextOverrides,
        sweepLabel: count > 1 ? `Batch ${i + 1}/${count}` : undefined,
        seedUpdates: seedUpdates.length > 0 ? seedUpdates : undefined,
      });
    }
  }

  const createdJobs: ExecutionJob[] = [];
  let lastError: string | null = null;
  let workflowSeedMutated = false;

  for (const run of runs) {
    const basePrompt =
      Object.keys(run.runOverrides).length > 0
        ? applyParamOverrides(activeWorkflow.prompt, run.runOverrides, schema)
        : JSON.parse(JSON.stringify(activeWorkflow.prompt));
    const finalPrompt = injectLoraStack(basePrompt, activeWorkflow.loraStack);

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
      basePromptSnapshot: stripInjectedLoraStack(basePrompt),
      loraStackSnapshot: activeWorkflow.loraStack ? JSON.parse(JSON.stringify(activeWorkflow.loraStack)) : undefined,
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
      // Persist seed progression ONLY after ComfyUI accepts the submission
      if (run.seedUpdates) {
        for (const su of run.seedUpdates) {
          if (activeWorkflow.prompt[su.nodeId]?.inputs) {
            activeWorkflow.prompt[su.nodeId].inputs[su.inputKey] = su.value;
            workflowSeedMutated = true;
          }
        }
      }
      void pollComfyJobCompletion(activeInstance, job);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      let friendly = `无法连接到 ComfyUI 实例 (${activeInstance.url})：${errMsg}`;
      const jsonIdx = errMsg.indexOf('{');
      if (errMsg.includes('ComfyUI /prompt error (400)') && jsonIdx >= 0) {
        try {
          const parsed = JSON.parse(errMsg.slice(jsonIdx)) as {
            error?: { message?: string };
            node_errors?: Record<string, { class_type?: string; errors?: Array<{ type?: string; message?: string; details?: string; extra_info?: { input_name?: string; received_value?: unknown } }> }>;
          };
          const details: string[] = [];
          for (const [nid, ne] of Object.entries(parsed.node_errors || {})) {
            for (const e of ne.errors || []) {
              if (e.type === 'value_not_in_list') {
                details.push(`节点 #${nid} (${ne.class_type}) 的 ${e.extra_info?.input_name}="${e.extra_info?.received_value}" 不在本机模型列表中`);
              } else {
                details.push(`节点 #${nid} (${ne.class_type}): ${e.message || e.details}`);
              }
            }
          }
          friendly =
            details.length > 0
              ? `工作流参数校验失败：${details.join('；')}。请在左侧参数栏重新选择本机已安装的模型或安装缺失插件。`
              : `工作流参数校验失败：${parsed.error?.message || errMsg}`;
        } catch {
          // keep fallback
        }
      }
      lastError = friendly;
      job.status = 'failed';
      job.error = lastError;
      job.finishedAt = Date.now();
      job.durationMs = job.finishedAt - job.startedAt;
      store.updateJob(job.id, job);
      broadcast('job:updated', job);
      break;
    }
  }

  if (workflowSeedMutated) {
    activeWorkflow.updatedAt = Date.now();
    store.upsertWorkflow(activeWorkflow);
    const updatedCompiled = compileWithLocalModels(activeWorkflow, objectInfo);
    broadcast('workflow:updated', { workflow: activeWorkflow, compiled: updatedCompiled });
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
  const cleanPrompt = stripInjectedLoraStack(job.basePromptSnapshot ?? job.promptSnapshot);
  const existingWf = store.getState().workflows.find((w) => w.id === job.workflowId);
  let wf: WorkflowRecord;
  if (existingWf) {
    wf = existingWf;
    wf.prompt = JSON.parse(JSON.stringify(cleanPrompt));
    if (job.loraStackSnapshot !== undefined) {
      wf.loraStack = JSON.parse(JSON.stringify(job.loraStackSnapshot));
    }
    wf.updatedAt = Date.now();
  } else {
    // Original workflow was deleted — create a restored copy instead of overwriting an unrelated active workflow!
    wf = {
      id: `wf-restored-${crypto.randomUUID().slice(0, 6)}`,
      name: `${job.workflowName || '历史任务'} (恢复)`,
      description: '从历史任务快照恢复的工作流副本',
      tags: ['Restored'],
      createdAt: Date.now(),
      updatedAt: Date.now(),
      prompt: JSON.parse(JSON.stringify(cleanPrompt)),
      pinnedParamIds: [],
      loraStack: job.loraStackSnapshot ? JSON.parse(JSON.stringify(job.loraStackSnapshot)) : undefined,
      sourceFormat: 'api',
    };
  }
  store.upsertWorkflow(wf);
  store.setActiveWorkflow(wf.id);
  const objectInfo = store.getObjectInfo(store.getActiveInstance().id);
  const compiled = compileWithLocalModels(wf, objectInfo);
  const missingNodes = detectMissingNodes(wf.prompt, objectInfo);
  broadcast('workflow:activated', { workflow: wf, compiled, missingNodes });
  res.json({ workflow: wf, compiled, missingNodes });
});

async function pollComfyJobCompletion(instance: ComfyInstance, job: ExecutionJob) {
  if (!job.promptId) return;
  const maxPolls = 180; // up to 6 min
  for (let i = 0; i < maxPolls; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    // Respect terminal states already set by WS execution_error / execution_interrupted / clear
    if (job.status === 'completed' || job.status === 'failed' || job.status === 'interrupted') {
      return;
    }
    const history = await fetchComfyHistory(instance, job.promptId);
    const entry = history?.[job.promptId] as Record<string, unknown> | undefined;
    if (!entry) {
      continue;
    }

    // Check ComfyUI history status before marking completed!
    const statusObj = entry.status as { status_str?: string; completed?: boolean; messages?: unknown[] } | undefined;
    const isErrorStatus = statusObj?.status_str === 'error';
    const messages = Array.isArray(statusObj?.messages) ? statusObj.messages : [];
    const hasInterruptedMsg = messages.some(
      (m) => Array.isArray(m) && String(m[0]) === 'execution_interrupted',
    );
    if (hasInterruptedMsg) {
      job.status = 'interrupted';
      job.error = job.error || '任务已中断';
      job.finishedAt = Date.now();
      job.durationMs = job.finishedAt - job.startedAt;
      store.updateJob(job.id, job);
      broadcast('job:updated', job);
      return;
    }
    if (isErrorStatus || statusObj?.completed === false) {
      const errMsgTuple = messages.find((m) => Array.isArray(m) && String(m[0]) === 'execution_error') as
        | [string, Record<string, unknown>]
        | undefined;
      job.status = 'failed';
      job.error =
        job.error ||
        (typeof errMsgTuple?.[1]?.exception_message === 'string'
          ? errMsgTuple[1].exception_message
          : 'ComfyUI 执行失败');
      job.finishedAt = Date.now();
      job.durationMs = job.finishedAt - job.startedAt;
      store.updateJob(job.id, job);
      broadcast('job:updated', job);
      return;
    }

    const outputsObj = (entry.outputs || {}) as Record<string, Record<string, unknown>>;
    const outputs: ExecutionJob['outputs'] = [];
    for (const nodeOut of Object.values(outputsObj)) {
      const images = Array.isArray(nodeOut.images) ? nodeOut.images : [];
      const gifs = Array.isArray(nodeOut.gifs) ? nodeOut.gifs : [];
      const videos = Array.isArray(nodeOut.videos) ? nodeOut.videos : [];
      const audio = Array.isArray(nodeOut.audio) ? nodeOut.audio : [];
      for (const item of [...images, ...gifs, ...videos, ...audio] as Array<Record<string, string>>) {
        const fname = item.filename || '';
        const qs = new URLSearchParams({
          filename: fname,
          subfolder: item.subfolder || '',
          type: item.type || 'output',
          instanceId: instance.id,
        });
        const isVideo = /\.(mp4|webm|gif|mov|mkv)$/i.test(fname);
        const isAudio = /\.(wav|mp3|flac|ogg|m4a)$/i.test(fname);
        outputs.push({
          filename: fname,
          subfolder: item.subfolder || '',
          type: item.type || 'output',
          url: `/api/media/view?${qs.toString()}`,
          mediaType: isVideo ? 'video' : isAudio ? 'audio' : 'image',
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

  // Timeout reached without completion — avoid leaving Studio permanently locked in `running`
  if (job.status === 'running' || job.status === 'queued') {
    job.status = 'failed';
    job.error = '等待 ComfyUI 渲染结果超时（超过 6 分钟），请检查 ComfyUI 控制台或重试。';
    job.finishedAt = Date.now();
    job.durationMs = job.finishedAt - job.startedAt;
    store.updateJob(job.id, job);
    broadcast('job:updated', job);
  }
}

app.post('/api/execute/interrupt', async (req, res) => {
  const { instanceId } = (req.body || {}) as { instanceId?: string };
  const runningJob = store.getState().jobs.find((j) => j.status === 'running');
  const targetInst =
    (instanceId ? store.getState().instances.find((i) => i.id === instanceId) : undefined) ??
    (runningJob ? store.getState().instances.find((i) => i.id === runningJob.instanceId) : undefined) ??
    store.getActiveInstance();
  const ok = await interruptComfy(targetInst);
  if (ok) {
    for (const j of store.getState().jobs) {
      if (j.instanceId === targetInst.id && j.status === 'running') {
        j.status = 'interrupted';
        j.error = '已手动中断执行';
        j.finishedAt = Date.now();
        j.durationMs = j.finishedAt - j.startedAt;
        store.updateJob(j.id, j);
        broadcast('job:updated', j);
      }
    }
  }
  res.json({ ok, instanceId: targetInst.id });
});

app.post('/api/execute/clear', async (req, res) => {
  const { instanceId } = (req.body || {}) as { instanceId?: string };
  const targetInst =
    (instanceId ? store.getState().instances.find((i) => i.id === instanceId) : undefined) ??
    store.getActiveInstance();
  const ok = await clearComfyQueue(targetInst);
  if (ok) {
    for (const j of store.getState().jobs) {
      if (j.instanceId === targetInst.id && (j.status === 'queued' || j.status === 'running')) {
        j.status = 'interrupted';
        j.error = '队列已清空';
        j.finishedAt = Date.now();
        j.durationMs = j.finishedAt - j.startedAt;
        store.updateJob(j.id, j);
        broadcast('job:updated', j);
      }
    }
  }
  res.json({ ok, instanceId: targetInst.id });
});

app.get('/api/jobs', (_req, res) => {
  res.json({ jobs: store.getState().jobs });
});

app.get('/api/jobs/:id', (req, res) => {
  const job = store.getState().jobs.find((j) => j.id === req.params.id);
  if (!job) {
    res.status(404).json({ error: 'Job not found' });
    return;
  }
  res.json(job);
});

// ---- Media Proxy & Upload ----
app.post('/api/media/upload', upload.single('file'), async (req, res) => {
  if (!req.file) {
    res.status(400).json({ error: 'file is required' });
    return;
  }
  const active = store.getActiveInstance();
  const safeName = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
  try {
    const uploaded = await uploadImageToComfy(
      active,
      req.file.buffer,
      safeName,
      req.file.mimetype
    );
    res.json(uploaded);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.get('/api/media/view', async (req, res) => {
  const requestedId = typeof req.query.instanceId === 'string' && req.query.instanceId.trim() ? req.query.instanceId.trim() : undefined;
  const inst = requestedId
    ? store.getState().instances.find((i) => i.id === requestedId)
    : store.getActiveInstance();
  if (!inst) {
    res.status(404).json({ error: '原生成实例已被删除，无法拉取该历史作品。' });
    return;
  }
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

// ---- A1 / A2: Offline Multilingual Danbooru Tag Pack (510k+ tags) ----
app.get('/api/tagpacks/status', (_req, res) => {
  res.json(tagPackManager.getStatus());
});

app.post('/api/tagpacks/activate', (req, res) => {
  try {
    const { language } = (req.body || {}) as { language?: TagPackLanguage };
    if (!language) {
      res.status(400).json({ error: '缺少 language 参数' });
      return;
    }
    res.json(tagPackManager.activate(language));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post('/api/tagpacks/download', async (req, res) => {
  const { language } = (req.body || {}) as { language?: TagPackLanguage };
  if (!language) {
    res.status(400).json({ error: '缺少 language 参数' });
    return;
  }
  // Fire and let client poll /api/tagpacks/status or listen via WS
  void tagPackManager.downloadAndInstall(language)
    .then((status) => broadcast('tagpack:status', status))
    .catch(() => broadcast('tagpack:status', tagPackManager.getStatus()));
  res.json({ started: true, status: tagPackManager.getStatus() });
});

app.get('/api/tagpacks/search', (req, res) => {
  const q = String(req.query.q || '');
  const limit = Number(req.query.limit || 24);
  const category = req.query.category !== undefined && req.query.category !== '' ? Number(req.query.category) : undefined;
  res.json({ rows: tagPackManager.search(q, limit, category) });
});

app.get('/api/tagpacks/browse', (req, res) => {
  const category = req.query.category !== undefined && req.query.category !== '' && req.query.category !== 'all'
    ? Number(req.query.category)
    : undefined;
  const query = String(req.query.q || '');
  const page = Number(req.query.page || 1);
  const pageSize = Number(req.query.pageSize || 24);
  const sort = req.query.sort === 'alphabetical' ? 'alphabetical' : 'popular';
  res.json(tagPackManager.browse({ category, query, page, pageSize, sort }));
});

// ---- A6: Prompt Translation ----
app.post('/api/translate', async (req, res) => {
  try {
    const result = await translatePrompt((req.body || {}) as TranslateRequest);
    res.json(result);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// ---- A8: Prompt Codex (Offline Handbook + Manual Update) ----
app.get('/api/codex', (_req, res) => {
  res.json(promptCodex.load());
});

app.post('/api/codex/update', async (_req, res) => {
  try {
    const snapshot = await promptCodex.updateFromWeb();
    res.json(snapshot);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// ---- A5 / C1 / G6: Presets, Style Library, Work Groups & External MCP Client ----
app.get('/api/library', (_req, res) => {
  res.json(libraryStore.getState());
});

app.post('/api/library/positive', (req, res) => {
  const body = req.body as { id?: string; name?: string; category?: string; prompt?: string };
  if (!body?.name || !body?.prompt) {
    res.status(400).json({ error: '名称和提示词不能为空' });
    return;
  }
  const item = libraryStore.upsertPositivePreset({ id: body.id, name: body.name, category: body.category, prompt: body.prompt });
  res.json(item);
});

app.delete('/api/library/positive/:id', (req, res) => {
  res.json({ ok: libraryStore.deletePositivePreset(req.params.id) });
});

app.post('/api/library/negative', (req, res) => {
  const body = req.body as { id?: string; name?: string; category?: string; prompt?: string };
  if (!body?.name || !body?.prompt) {
    res.status(400).json({ error: '名称和负面词不能为空' });
    return;
  }
  const item = libraryStore.upsertNegativePreset({ id: body.id, name: body.name, category: body.category, prompt: body.prompt });
  res.json(item);
});

app.delete('/api/library/negative/:id', (req, res) => {
  res.json({ ok: libraryStore.deleteNegativePreset(req.params.id) });
});

app.post('/api/library/styles', (req, res) => {
  const body = req.body as {
    id?: string;
    name?: string;
    modelFamily?: string;
    positive?: string;
    negative?: string;
    coverUrl?: string;
    sampleUrls?: string[];
    favorite?: boolean;
  };
  if (!body?.name || !body?.positive) {
    res.status(400).json({ error: '画风名称和正面词不能为空' });
    return;
  }
  const item = libraryStore.upsertStylePreset({ ...body, name: body.name, positive: body.positive });
  res.json(item);
});

app.delete('/api/library/styles/:id', (req, res) => {
  res.json({ ok: libraryStore.deleteStylePreset(req.params.id) });
});

app.post('/api/works/groups', (req, res) => {
  const { name } = (req.body || {}) as { name?: string };
  if (!name?.trim()) {
    res.status(400).json({ error: '分组名称不能为空' });
    return;
  }
  res.json(libraryStore.createWorkGroup(name));
});

app.patch('/api/works/groups/:id', (req, res) => {
  const { name } = (req.body || {}) as { name?: string };
  const updated = libraryStore.renameWorkGroup(req.params.id, name || '');
  if (!updated) {
    res.status(404).json({ error: '分组不存在' });
    return;
  }
  res.json(updated);
});

app.delete('/api/works/groups/:id', (req, res) => {
  res.json({ ok: libraryStore.deleteWorkGroup(req.params.id) });
});

app.patch('/api/works/:jobId/meta', (req, res) => {
  const patch = (req.body || {}) as { favorite?: boolean; groupId?: string; customName?: string };
  const meta = libraryStore.updateWorkMeta(req.params.jobId, patch);
  if (patch.favorite !== undefined) {
    store.updateJob(req.params.jobId, { favorite: Boolean(patch.favorite) });
  }
  res.json(meta);
});

app.post('/api/works/export-zip', async (req, res) => {
  const { jobIds } = (req.body || {}) as { jobIds?: string[] };
  const targetJobs = store.getState().jobs.filter((j) =>
    j.outputs.length > 0 && (!jobIds || jobIds.length === 0 || jobIds.includes(j.id)),
  );
  if (targetJobs.length === 0) {
    res.status(400).json({ error: '没有可导出的图片作品' });
    return;
  }
  const files: Array<{ name: string; data: Buffer }> = [];
  const metaMap = libraryStore.getState().workMeta;
  for (const job of targetJobs.slice(0, 60)) {
    const inst = store.getState().instances.find((i) => i.id === job.instanceId) ?? store.getActiveInstance();
    for (let idx = 0; idx < job.outputs.length; idx++) {
      const out = job.outputs[idx];
      try {
        const qs = new URLSearchParams({
          filename: out.filename,
          subfolder: out.subfolder || '',
          type: out.type || 'output',
        });
        const upstream = await fetch(`${inst.url.replace(/\/+$/, '')}/view?${qs.toString()}`, {
          headers: inst.authHeader ? { Authorization: inst.authHeader } : undefined,
          signal: AbortSignal.timeout(15_000),
        });
        if (!upstream.ok) continue;
        const buf = Buffer.from(await upstream.arrayBuffer());
        const customName = metaMap[job.id]?.customName;
        const ext = path.extname(out.filename) || '.png';
        const safeName = customName
          ? `${customName.replace(/[<>:"/\\|?*]/g, '_')}${job.outputs.length > 1 ? `_${idx + 1}` : ''}${ext}`
          : `${job.id}_${out.filename}`;
        files.push({ name: safeName, data: buf });
      } catch {
        // skip unreachable image
      }
    }
  }
  if (files.length === 0) {
    res.status(502).json({ error: '无法从 ComfyUI 拉取所选图片，请确认实例在线' });
    return;
  }
  const zipBuf = buildStoreZip(files);
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="langbai-works-${Date.now()}.zip"`);
  res.send(zipBuf);
});

app.post('/api/mcp/external', (req, res) => {
  const body = req.body as { id?: string; name?: string; transport?: 'http' | 'sse' | 'stdio'; endpoint?: string; enabled?: boolean };
  if (!body?.name || !body?.endpoint) {
    res.status(400).json({ error: '名称和地址不能为空' });
    return;
  }
  res.json(libraryStore.upsertExternalMcpServer({ ...body, name: body.name, endpoint: body.endpoint }));
});

app.delete('/api/mcp/external/:id', (req, res) => {
  res.json({ ok: libraryStore.deleteExternalMcpServer(req.params.id) });
});

// ---- Unified App Config & Custom Resolution Presets (Full-Privilege MCP + Live UI Sync) ----
app.get('/api/config', (_req, res) => {
  res.json({
    appConfig: libraryStore.getAppConfig(),
    kernelSettings: store.getState().kernelSettings,
    externalMcpServers: libraryStore.getState().externalMcpServers,
  });
});

app.patch('/api/config', (req, res) => {
  const body = (req.body || {}) as {
    ui?: Record<string, unknown>;
    sound?: Record<string, unknown>;
    translateApi?: Record<string, unknown>;
    network?: Record<string, unknown>;
    resolutionPresets?: Array<{ id: string; label: string; w: number; h: number; builtin?: boolean }>;
    kernelSettings?: Partial<KernelSettings>;
  };
  const nextAppConfig = libraryStore.updateAppConfig({
    ui: body.ui as never,
    sound: body.sound as never,
    translateApi: body.translateApi as never,
    network: body.network as never,
    resolutionPresets: body.resolutionPresets,
  });
  if (body.network && typeof body.network.proxyUrl === 'string') {
    const p = body.network.proxyUrl.trim();
    if (p) {
      process.env.HTTPS_PROXY = p;
      process.env.HTTP_PROXY = p;
    } else {
      delete process.env.HTTPS_PROXY;
      delete process.env.HTTP_PROXY;
    }
  }
  if (body.kernelSettings) {
    store.updateKernelSettings(body.kernelSettings);
  }
  broadcast('config:updated', {
    appConfig: nextAppConfig,
    kernelSettings: store.getState().kernelSettings,
  });
  res.json({
    appConfig: nextAppConfig,
    kernelSettings: store.getState().kernelSettings,
  });
});

app.get('/api/network/system-proxy', (_req, res) => {
  if (process.platform !== 'win32') {
    res.json({ proxyUrl: process.env.HTTPS_PROXY || process.env.HTTP_PROXY || '' });
    return;
  }
  try {
    const out = execSync(
      'reg query "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings" /v ProxyServer',
      { encoding: 'utf-8', timeout: 3000 },
    );
    const m = out.match(/ProxyServer\s+REG_SZ\s+(.+)/i);
    const raw = m?.[1]?.trim() || '';
    const proxyUrl = raw ? (raw.startsWith('http') ? raw : `http://${raw}`) : '';
    res.json({ proxyUrl });
  } catch {
    res.json({ proxyUrl: '' });
  }
});

app.post('/api/config/resolutions', (req, res) => {
  const { label, w, h } = (req.body || {}) as { label?: string; w?: number; h?: number };
  if (!w || !h) {
    res.status(400).json({ error: '宽和高不能为空' });
    return;
  }
  const presets = libraryStore.addResolutionPreset({ label: label || `${w}×${h}`, w, h });
  broadcast('config:updated', { appConfig: libraryStore.getAppConfig() });
  res.json({ resolutionPresets: presets });
});

app.delete('/api/config/resolutions/:id', (req, res) => {
  const presets = libraryStore.deleteResolutionPreset(req.params.id);
  broadcast('config:updated', { appConfig: libraryStore.getAppConfig() });
  res.json({ resolutionPresets: presets });
});

// ---- Custom User Font Import (.ttf / .otf / .woff2 / .woff) ----
const FONTS_DIR = path.join(DATA_DIR, 'custom-fonts');
fs.mkdirSync(FONTS_DIR, { recursive: true });

app.get('/api/fonts', (_req, res) => {
  try {
    const files = fs
      .readdirSync(FONTS_DIR)
      .filter((f) => /\.(ttf|otf|woff2|woff)$/i.test(f))
      .map((filename) => ({
        filename,
        name: filename.replace(/\.(ttf|otf|woff2|woff)$/i, ''),
        url: `/api/fonts/file/${encodeURIComponent(filename)}`,
        sizeBytes: fs.statSync(path.join(FONTS_DIR, filename)).size,
      }));
    res.json({ fonts: files });
  } catch {
    res.json({ fonts: [] });
  }
});

app.post('/api/fonts/upload', upload.single('font'), (req, res) => {
  const file = req.file;
  if (!file) {
    res.status(400).json({ error: '请选择字体文件 (.ttf / .otf / .woff2 / .woff)' });
    return;
  }
  const origName = Buffer.from(file.originalname, 'latin1').toString('utf8');
  if (!/\.(ttf|otf|woff2|woff)$/i.test(origName)) {
    res.status(400).json({ error: '仅支持 .ttf / .otf / .woff2 / .woff 格式字体' });
    return;
  }
  const safeName = origName.replace(/[<>:"/\\|?*]/g, '_');
  fs.writeFileSync(path.join(FONTS_DIR, safeName), file.buffer);
  res.json({
    filename: safeName,
    name: safeName.replace(/\.(ttf|otf|woff2|woff)$/i, ''),
    url: `/api/fonts/file/${encodeURIComponent(safeName)}`,
    sizeBytes: file.size,
  });
});

app.get('/api/fonts/file/:filename', (req, res) => {
  const safe = path.basename(req.params.filename);
  const target = path.join(FONTS_DIR, safe);
  if (!fs.existsSync(target)) {
    res.status(404).end();
    return;
  }
  res.setHeader('Cache-Control', 'public, max-age=31536000');
  res.sendFile(target);
});

app.delete('/api/fonts/:filename', (req, res) => {
  const safe = path.basename(req.params.filename);
  const target = path.join(FONTS_DIR, safe);
  try {
    if (fs.existsSync(target)) fs.unlinkSync(target);
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: '删除字体失败' });
  }
});

// ---- C3: Online Gallery (AITag Proxy + Local Cache) ----
app.get('/api/gallery/config', async (_req, res) => {
  try {
    res.json(await aitagClient.getConfig());
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.get('/api/gallery/search', async (req, res) => {
  try {
    const result = await aitagClient.search({
      page: Number(req.query.page || 1),
      pageSize: Number(req.query.pageSize || 12),
      query: String(req.query.q || ''),
      prompt: String(req.query.prompt || ''),
      sort: req.query.sort === 'monthly' ? 'monthly' : 'new',
      timeRange: String(req.query.timeRange || ''),
    });
    res.json(result);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.get('/api/gallery/work/:id', async (req, res) => {
  try {
    res.json(await aitagClient.getWork(Number(req.params.id)));
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// Unified multi-source gallery (Danbooru, Safebooru, Gelbooru, QuickTagCloud, NAX, TAGs·V4.5, Artist Ranking)
app.get('/api/gallery/unified', async (req, res) => {
  const source = String(req.query.source || 'danbooru') as Exclude<UnifiedGallerySource, 'aitag'>;
  const netCfg = libraryStore.getAppConfig().network;
  try {
    const result = await multiGallery.search({
      source,
      query: String(req.query.q || ''),
      page: Number(req.query.page || 1),
      pageSize: Number(req.query.pageSize || 24),
      collectionId: String(req.query.collectionId || ''),
      category: String(req.query.category || ''),
      sort: String(req.query.sort || ''),
      modelVersion: req.query.modelVersion === 'v4-5' ? 'v4-5' : 'v5',
      safeOnly: req.query.safeOnly === '1' || req.query.safeOnly === 'true',
      gelbooruUserId: String(req.query.gelbooruUserId || netCfg.gelbooruUserId || ''),
      gelbooruApiKey: String(req.query.gelbooruApiKey || netCfg.gelbooruApiKey || ''),
    });
    res.json(result);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.get('/api/gallery/image', async (req, res) => {
  const url = String(req.query.url || '');
  if (!url) {
    res.status(400).end();
    return;
  }
  try {
    const { buffer, contentType } = await aitagClient.fetchCachedImage(url);
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(buffer);
  } catch {
    res.status(502).end();
  }
});

app.get('/api/gallery/cache', (_req, res) => {
  res.json(aitagClient.getCacheStats());
});

app.delete('/api/gallery/cache', (_req, res) => {
  res.json(aitagClient.clearCache());
});

// ---- G8: Diagnostics Export ----
app.get('/api/diagnostics', (_req, res) => {
  const st = store.getState();
  const activeInst = store.getActiveInstance();
  res.json({
    generatedAt: new Date().toISOString(),
    appVersion: '1.0.0',
    platform: process.platform,
    arch: process.arch,
    nodeVersion: process.version,
    osRelease: os.release(),
    totalMemoryGB: Number((os.totalmem() / 1024 ** 3).toFixed(1)),
    dataDir: DATA_DIR,
    activeInstance: {
      id: activeInst.id,
      name: activeInst.name,
      type: activeInst.type,
      url: activeInst.url,
      status: activeInst.status,
    },
    instanceCount: st.instances.length,
    workflowCount: st.workflows.length,
    jobCount: st.jobs.length,
    tagPack: tagPackManager.getStatus(),
    galleryCache: aitagClient.getCacheStats(),
    recentMcpEvents: st.mcpEvents.slice(0, 20),
  });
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

const shutdownGracefully = () => {
  try {
    kernelManager.stopLocalComfy();
  } catch {
    // ignore
  }
  try {
    comfyWsBridge.disconnect();
  } catch {
    // ignore
  }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
};
process.on('SIGTERM', shutdownGracefully);
process.on('SIGINT', shutdownGracefully);
