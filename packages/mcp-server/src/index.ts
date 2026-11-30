#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

function resolveServerUrl(): string {
  if (process.env.LANGBAI_SERVER_URL?.trim()) {
    return process.env.LANGBAI_SERVER_URL.trim().replace(/\/+$/, '');
  }
  // Auto-discover active port written by Electron desktop shell when default 3900 was busy
  const candidates = [
    process.env.LANGBAI_DATA_DIR ? path.join(process.env.LANGBAI_DATA_DIR, 'active-port.json') : '',
    process.env.APPDATA
      ? path.join(process.env.APPDATA, 'Langbai ComfyUI Workbench', 'workbench-data', 'active-port.json')
      : '',
    path.join(os.homedir(), '.config', 'Langbai ComfyUI Workbench', 'workbench-data', 'active-port.json'),
  ].filter(Boolean);
  for (const file of candidates) {
    try {
      if (fs.existsSync(file)) {
        const parsed = JSON.parse(fs.readFileSync(file, 'utf-8')) as { url?: string };
        if (parsed.url && /^http:\/\/127\.0\.0\.1:\d+$/.test(parsed.url)) {
          return parsed.url;
        }
      }
    } catch {
      // ignore
    }
  }
  return 'http://127.0.0.1:3900';
}

async function apiRequest<T = unknown>(
  pathname: string,
  init?: RequestInit,
  timeoutMs = 30_000,
): Promise<T> {
  const baseUrl = resolveServerUrl();
  let res: Response;
  try {
    res = await fetch(`${baseUrl}${pathname}`, {
      ...init,
      signal: init?.signal ?? AbortSignal.timeout(timeoutMs),
      headers: {
        'Content-Type': 'application/json',
        ...(init?.headers || {}),
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Cannot reach Langbai ComfyUI Workbench server at ${baseUrl}: ${msg}`);
  }
  const text = await res.text();
  let parsed: unknown;
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch {
    parsed = { raw: text };
  }
  if (!res.ok) {
    throw new Error(
      `Workbench API error (${res.status}): ${typeof parsed === 'object' ? JSON.stringify(parsed) : text}`
    );
  }
  return parsed as T;
}

async function emitActivity(
  id: string,
  toolName: string,
  argsSummary: string,
  status: 'running' | 'success' | 'error',
  startedAt: number,
  resultSummary?: string
): Promise<void> {
  try {
    const baseUrl = resolveServerUrl();
    await fetch(`${baseUrl}/api/mcp/events`, {
      method: 'POST',
      signal: AbortSignal.timeout(1500),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id,
        timestamp: startedAt,
        toolName,
        argsSummary,
        status,
        durationMs: Date.now() - startedAt,
        resultSummary,
      }),
    });
  } catch {
    // Non-fatal if workbench UI isn't reachable
  }
}

async function trackedTool<T>(
  toolName: string,
  args: unknown,
  handler: () => Promise<T>
) {
  const id = `mcp-${crypto.randomUUID().slice(0, 8)}`;
  const startedAt = Date.now();
  const argsSummary = JSON.stringify(args ?? {}).slice(0, 140);
  void emitActivity(id, toolName, argsSummary, 'running', startedAt);
  try {
    const result = await handler();
    const summary = JSON.stringify(result).slice(0, 180);
    void emitActivity(id, toolName, argsSummary, 'success', startedAt, summary);
    return {
      content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }],
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    void emitActivity(id, toolName, argsSummary, 'error', startedAt, msg);
    return {
      isError: true,
      content: [{ type: 'text' as const, text: `Error: ${msg}` }],
    };
  }
}

const server = new McpServer({
  name: 'langbai-comfyui-workbench',
  version: '1.0.0',
});

// 1. Full workbench state snapshot
server.tool(
  'get_workbench_state',
  'Inspect the entire Langbai ComfyUI Workbench state: active instance, active workflow, compiled parameters (including custom nodes), live hardware telemetry, Colab credits/downloads, and recent jobs.',
  {},
  async () =>
    trackedTool('get_workbench_state', {}, async () => {
      return await apiRequest('/api/state');
    })
);

// 2. List workflows
server.tool(
  'list_workflows',
  'List all ComfyUI workflows registered in the workbench along with the currently active workflow ID.',
  {},
  async () =>
    trackedTool('list_workflows', {}, async () => {
      return await apiRequest('/api/workflows');
    })
);

// 3. Switch active workflow
server.tool(
  'switch_workflow',
  'Switch the workbench active workflow by workflowId. Returns the newly compiled semantic parameter schema.',
  {
    workflowId: z.string().describe('Target workflow ID to activate'),
  },
  async ({ workflowId }) =>
    trackedTool('switch_workflow', { workflowId }, async () => {
      return await apiRequest(`/api/workflows/${encodeURIComponent(workflowId)}/activate`, {
        method: 'POST',
      });
    })
);

// 4. Import any ComfyUI workflow JSON
server.tool(
  'import_workflow',
  'Import any ComfyUI workflow JSON (API prompt format or standard ComfyUI UI graph format) into the workbench, automatically compiling all core and third-party custom nodes.',
  {
    name: z.string().describe('Workflow display name'),
    description: z.string().optional().describe('Optional workflow description'),
    tags: z.array(z.string()).optional().describe('Optional tags'),
    json: z.record(z.any()).describe('Raw ComfyUI workflow JSON object'),
  },
  async (args) =>
    trackedTool('import_workflow', { name: args.name }, async () => {
      return await apiRequest('/api/workflows/import', {
        method: 'POST',
        body: JSON.stringify(args),
      });
    })
);

// 5. Update active workflow parameters (live synced to UI)
server.tool(
  'update_workflow_params',
  'Modify one or more parameters on the user\'s current active workflow. Accepts either friendly semantic names (prompt, negative, steps, cfg, seed, width, height, denoise) or exact `nodeId.inputKey` paths for any custom node. Changes sync live to the UI.',
  {
    overrides: z
      .record(z.any())
      .describe('Key-value map of parameter overrides, e.g. {"prompt": "cyberpunk cat", "steps": 28, "40.detail_amount": 0.4}'),
  },
  async ({ overrides }) =>
    trackedTool('update_workflow_params', { overrides }, async () => {
      return await apiRequest('/api/workflows/active/params', {
        method: 'PATCH',
        body: JSON.stringify({ overrides }),
      });
    })
);

// 6. Run active workflow (defaults to user's current active workflow params!)
server.tool(
  'run_workflow',
  'Execute the user\'s currently active ComfyUI workflow. All unspecified parameters AUTOMATICALLY default to the user\'s current workflow values. Optional one-shot overrides can be supplied without permanently overwriting the workflow.',
  {
    overrides: z
      .record(z.any())
      .optional()
      .describe('Optional one-shot parameter overrides (e.g. {"prompt": "...", "seed": 12345}). Omit to use exact current workflow parameters.'),
    waitForCompletion: z
      .boolean()
      .optional()
      .default(true)
      .describe('Whether to poll until generation finishes and return output URLs.'),
  },
  async ({ overrides, waitForCompletion }) =>
    trackedTool('run_workflow', { overrides, waitForCompletion }, async () => {
      const res = await apiRequest<{ job: { id: string; status: string; outputs?: unknown[]; error?: string } }>('/api/execute', {
        method: 'POST',
        body: JSON.stringify({ overrides, triggeredBy: 'mcp-agent' }),
      });

      if (!waitForCompletion) return res;

      const jobId = res.job.id;
      let latest: { id: string; status: string; outputs?: unknown[]; error?: string } = res.job;
      for (let i = 0; i < 180; i++) {
        await new Promise((r) => setTimeout(r, 2000));
        try {
          const current = await apiRequest<{ id: string; status: string; outputs?: unknown[]; error?: string }>(
            `/api/jobs/${encodeURIComponent(jobId)}`,
          );
          latest = current;
          if (current.status === 'completed' || current.status === 'failed' || current.status === 'interrupted') {
            return { job: current };
          }
        } catch {
          // continue polling
        }
      }
      return { job: latest, note: 'Still running after 6 minutes; check get_workbench_state.' };
    })
);

// 7. Queue control
server.tool(
  'control_queue',
  'Interrupt the currently running ComfyUI generation or clear the pending queue.',
  {
    action: z.enum(['interrupt', 'clear']).describe('Queue control action'),
  },
  async ({ action }) =>
    trackedTool('control_queue', { action }, async () => {
      const endpoint = action === 'interrupt' ? '/api/execute/interrupt' : '/api/execute/clear';
      return await apiRequest(endpoint, { method: 'POST' });
    })
);

// 8. Search installed core & third-party custom nodes
server.tool(
  'search_installed_nodes',
  'Search /object_info of the connected ComfyUI instance to inspect any installed core or third-party custom node schemas and input specs.',
  {
    search: z.string().optional().describe('Keyword filter (node name, plugin pack, or category)'),
    refresh: z.boolean().optional().default(false).describe('Force refresh /object_info from ComfyUI'),
  },
  async ({ search, refresh }) =>
    trackedTool('search_installed_nodes', { search, refresh }, async () => {
      const qs = new URLSearchParams();
      if (search) qs.set('search', search);
      if (refresh) qs.set('refresh', 'true');
      return await apiRequest(`/api/nodes?${qs.toString()}`);
    })
);

// 9. Manage instances (Local / Remote / Colab)
server.tool(
  'manage_instances',
  'List, activate, probe, auto-detect, add, stop (power off local/Colab instance), or delete ComfyUI instances.',
  {
    action: z.enum(['list', 'activate', 'probe', 'auto_detect', 'add', 'stop', 'delete']).describe('Instance management action'),
    instanceId: z.string().optional().describe('Target instance ID (for activate/probe/stop/delete)'),
    instance: z
      .object({
        id: z.string().optional(),
        name: z.string(),
        type: z.enum(['local-managed', 'local-external', 'remote', 'colab']),
        url: z.string(),
        authHeader: z.string().optional(),
      })
      .optional()
      .describe('New or updated instance definition (for add)'),
  },
  async ({ action, instanceId, instance }) =>
    trackedTool('manage_instances', { action, instanceId }, async () => {
      if (action === 'list') return await apiRequest('/api/instances');
      if (action === 'auto_detect') return await apiRequest('/api/instances/auto-detect', { method: 'POST' });
      if (action === 'activate' && instanceId) {
        return await apiRequest(`/api/instances/${encodeURIComponent(instanceId)}/activate`, {
          method: 'POST',
        });
      }
      if (action === 'probe' && instanceId) {
        return await apiRequest(`/api/instances/${encodeURIComponent(instanceId)}/probe`, {
          method: 'POST',
        });
      }
      if (action === 'stop' && instanceId) {
        return await apiRequest(`/api/instances/${encodeURIComponent(instanceId)}/stop`, {
          method: 'POST',
        });
      }
      if (action === 'delete' && instanceId) {
        return await apiRequest(`/api/instances/${encodeURIComponent(instanceId)}`, {
          method: 'DELETE',
        });
      }
      if (action === 'add' && instance) {
        return await apiRequest('/api/instances', {
          method: 'POST',
          body: JSON.stringify(instance),
        });
      }
      throw new Error('Missing required parameters for manage_instances action.');
    })
);

// 10. Local ComfyUI kernel lifecycle & plugin installation
server.tool(
  'manage_local_kernel',
  'Manage the workbench-hosted local ComfyUI installation: check status, install ComfyUI from scratch, update core, update all custom nodes, install a new custom node from Git URL, repair dependencies, or start/stop the local server.',
  {
    action: z
      .enum(['status', 'install', 'update-core', 'update-nodes', 'install-node', 'repair-deps', 'start', 'stop'])
      .describe('Kernel lifecycle action'),
    repoUrl: z.string().optional().describe('Git repository URL (required when action is install-node)'),
  },
  async ({ action, repoUrl }) =>
    trackedTool('manage_local_kernel', { action, repoUrl }, async () => {
      if (action === 'status') return await apiRequest('/api/kernel/status');
      if (action === 'start') return await apiRequest('/api/kernel/start', { method: 'POST' });
      if (action === 'stop') return await apiRequest('/api/kernel/stop', { method: 'POST' });
      return await apiRequest('/api/kernel/task', {
        method: 'POST',
        body: JSON.stringify({ action, repoUrl }),
      });
    })
);

// 11. Google Colab dedicated control & billing guard
server.tool(
  'manage_colab_runtime',
  'Inspect Google Colab runtime telemetry (uptime, GPU specs, remaining/consumed credits, burn rate, model download progress), trigger a model download onto Colab, or manually shut down the Colab machine to stop billing.',
  {
    instanceId: z.string().describe('Colab instance ID (e.g. inst-colab-a100)'),
    action: z.enum(['telemetry', 'download-model', 'shutdown']).describe('Colab action'),
    url: z.string().optional().describe('Model download URL (for download-model)'),
    targetDir: z.string().optional().default('checkpoints').describe('ComfyUI models subfolder (checkpoints, loras, vae, diffusion_models, controlnet)'),
    filename: z.string().optional().describe('Optional target filename'),
  },
  async ({ instanceId, action, url, targetDir, filename }) =>
    trackedTool('manage_colab_runtime', { instanceId, action, targetDir }, async () => {
      if (action === 'telemetry') {
        return await apiRequest(`/api/colab/${encodeURIComponent(instanceId)}/telemetry`);
      }
      if (action === 'download-model') {
        if (!url) throw new Error('url is required for download-model');
        return await apiRequest(`/api/colab/${encodeURIComponent(instanceId)}/download`, {
          method: 'POST',
          body: JSON.stringify({ url, targetDir, filename }),
        });
      }
      return await apiRequest(`/api/colab/${encodeURIComponent(instanceId)}/shutdown`, {
        method: 'POST',
      });
    })
);

// 12. Real-time hardware telemetry
server.tool(
  'get_system_telemetry',
  'Read real-time computer hardware status (GPU utilization, VRAM, temperature, power draw, CPU, RAM, Disk, and active ComfyUI device stats).',
  {},
  async () =>
    trackedTool('get_system_telemetry', {}, async () => {
      const state = await apiRequest<{ telemetry: unknown; colabTelemetry: unknown }>('/api/state');
      return { telemetry: state.telemetry, colabTelemetry: state.colabTelemetry };
    })
);

// 13. Download a model directly to local ComfyUI models/ folder (with CN mirror support)
server.tool(
  'download_local_model',
  'Download a model file (Checkpoint, UNET, LoRA, VAE, ControlNet, Upscaler) directly into the local managed ComfyUI models directory, automatically respecting CN mirror settings.',
  {
    url: z.string().describe('Direct download URL (HuggingFace / Civitai / etc.)'),
    targetDir: z.string().default('checkpoints').describe('Models subfolder: checkpoints, diffusion_models, loras, vae, text_encoders, controlnet, upscale_models'),
    filename: z.string().optional().describe('Optional target filename'),
  },
  async ({ url, targetDir, filename }) =>
    trackedTool('download_local_model', { targetDir, filename }, async () => {
      return await apiRequest('/api/models/download', {
        method: 'POST',
        body: JSON.stringify({ url, targetDir, filename }),
      });
    })
);

// 14. Run an X-Axis parameter comparison sweep on the active workflow
server.tool(
  'run_parameter_sweep',
  'Execute a multi-value X-axis parameter comparison sweep on the active workflow (e.g. comparing steps [15, 22, 30] or cfg [3.5, 5.5, 7.5]). All other parameters inherit the current workflow.',
  {
    paramId: z.string().min(1).describe('Exact nodeId.inputKey parameter ID (from get_workbench_state compiledSchema)'),
    values: z.array(z.union([z.string(), z.number(), z.boolean()])).min(1).max(12).describe('Array of candidate values to sweep (1-12 items)'),
  },
  async ({ paramId, values }) =>
    trackedTool('run_parameter_sweep', { paramId, count: values.length }, async () => {
      return await apiRequest('/api/execute', {
        method: 'POST',
        body: JSON.stringify({ sweep: { paramId, values }, triggeredBy: 'mcp-agent' }),
      });
    })
);

// 15. Configure local ComfyUI VRAM flags, CN mirror, and extra_model_paths.yaml
server.tool(
  'manage_kernel_settings',
  'Inspect or update local ComfyUI startup VRAM optimization flags (--lowvram/--medvram/--fp16-vae/--cpu-vae), CN mirror acceleration, and extra_model_paths.yaml shared directories.',
  {
    patch: z
      .object({
        useCnMirror: z.boolean().optional(),
        hfMirrorUrl: z.string().optional(),
        gitMirrorPrefix: z.string().optional(),
        vramMode: z.enum(['auto', 'highvram', 'normalvram', 'medvram', 'lowvram']).optional(),
        fp16Vae: z.boolean().optional(),
        cpuVae: z.boolean().optional(),
        previewMethod: z.enum(['auto', 'latent2rgb', 'taesd', 'none']).optional(),
        extraModelPaths: z
          .array(
            z.object({
              id: z.string(),
              name: z.string(),
              basePath: z.string(),
              enabled: z.boolean(),
            }),
          )
          .optional(),
      })
      .optional()
      .describe('Optional partial settings update; omit to read current settings'),
  },
  async ({ patch }) =>
    trackedTool('manage_kernel_settings', { patch }, async () => {
      if (!patch) return await apiRequest('/api/kernel/settings');
      return await apiRequest('/api/kernel/settings', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
    })
);

// 16. Reuse exact parameters from any historical execution job
server.tool(
  'reuse_job_params',
  'Restore the exact workflow and parameters snapshot from a previous execution job back into the active Studio workflow.',
  {
    jobId: z.string().describe('Historical job ID from get_workbench_state'),
  },
  async ({ jobId }) =>
    trackedTool('reuse_job_params', { jobId }, async () => {
      return await apiRequest(`/api/jobs/${encodeURIComponent(jobId)}/reuse`, { method: 'POST' });
    })
);

// 17. G6: Manage prompt presets & style library (permanent delete requires explicit confirmation)
server.tool(
  'manage_prompt_library',
  'List, save, or delete positive presets, negative presets, and style presets (with cover/model family). Permanent deletion requires confirmPermanentDelete=true.',
  {
    action: z.enum(['list', 'save_positive', 'delete_positive', 'save_negative', 'delete_negative', 'save_style', 'delete_style']),
    id: z.string().optional(),
    name: z.string().optional(),
    category: z.string().optional(),
    modelFamily: z.string().optional(),
    prompt: z.string().optional(),
    positive: z.string().optional(),
    negative: z.string().optional(),
    coverUrl: z.string().optional(),
    favorite: z.boolean().optional(),
    confirmPermanentDelete: z.boolean().optional().describe('Must be true for delete_* actions after user confirmation'),
  },
  async (args) =>
    trackedTool('manage_prompt_library', { action: args.action, id: args.id, name: args.name }, async () => {
      if (args.action === 'list') return await apiRequest('/api/library');
      if (args.action.startsWith('delete_') && !args.confirmPermanentDelete) {
        return { blocked: true, message: '永久删除操作必须在桌面端获得用户确认并传入 confirmPermanentDelete=true' };
      }
      if (args.action === 'save_positive') {
        return await apiRequest('/api/library/positive', {
          method: 'POST',
          body: JSON.stringify({ id: args.id, name: args.name, category: args.category, prompt: args.prompt }),
        });
      }
      if (args.action === 'delete_positive' && args.id) {
        return await apiRequest(`/api/library/positive/${encodeURIComponent(args.id)}`, { method: 'DELETE' });
      }
      if (args.action === 'save_negative') {
        return await apiRequest('/api/library/negative', {
          method: 'POST',
          body: JSON.stringify({ id: args.id, name: args.name, category: args.category, prompt: args.prompt }),
        });
      }
      if (args.action === 'delete_negative' && args.id) {
        return await apiRequest(`/api/library/negative/${encodeURIComponent(args.id)}`, { method: 'DELETE' });
      }
      if (args.action === 'save_style') {
        return await apiRequest('/api/library/styles', {
          method: 'POST',
          body: JSON.stringify({
            id: args.id,
            name: args.name,
            category: args.category,
            modelFamily: args.modelFamily,
            positive: args.positive,
            negative: args.negative,
            coverUrl: args.coverUrl,
            favorite: args.favorite,
          }),
        });
      }
      if (args.action === 'delete_style' && args.id) {
        return await apiRequest(`/api/library/styles/${encodeURIComponent(args.id)}`, { method: 'DELETE' });
      }
      throw new Error('Invalid manage_prompt_library arguments');
    })
);

// 18. G6: Manage works collection, favorites & groups
server.tool(
  'manage_works_collection',
  'Organize generated works: create/rename/delete groups, favorite works, or assign a work to a group.',
  {
    action: z.enum(['list', 'create_group', 'rename_group', 'delete_group', 'update_work']),
    groupId: z.string().optional(),
    jobId: z.string().optional(),
    name: z.string().optional(),
    favorite: z.boolean().optional(),
    customName: z.string().optional(),
    confirmPermanentDelete: z.boolean().optional(),
  },
  async (args) =>
    trackedTool('manage_works_collection', { action: args.action, groupId: args.groupId, jobId: args.jobId }, async () => {
      if (args.action === 'list') {
        const [library, jobsRes] = await Promise.all([
          apiRequest<Record<string, unknown>>('/api/library'),
          apiRequest<{ jobs: unknown[] }>('/api/jobs'),
        ]);
        return {
          workGroups: library.workGroups,
          workMeta: library.workMeta,
          works: jobsRes.jobs,
        };
      }
      if (args.action === 'create_group' && args.name) {
        return await apiRequest('/api/works/groups', { method: 'POST', body: JSON.stringify({ name: args.name }) });
      }
      if (args.action === 'rename_group' && args.groupId && args.name) {
        return await apiRequest(`/api/works/groups/${encodeURIComponent(args.groupId)}`, { method: 'PATCH', body: JSON.stringify({ name: args.name }) });
      }
      if (args.action === 'delete_group' && args.groupId) {
        if (!args.confirmPermanentDelete) return { blocked: true, message: '删除分组需要传入 confirmPermanentDelete=true' };
        return await apiRequest(`/api/works/groups/${encodeURIComponent(args.groupId)}`, { method: 'DELETE' });
      }
      if (args.action === 'update_work' && args.jobId) {
        return await apiRequest(`/api/works/${encodeURIComponent(args.jobId)}/meta`, {
          method: 'PATCH',
          body: JSON.stringify({ favorite: args.favorite, groupId: args.groupId, customName: args.customName }),
        });
      }
      throw new Error('Invalid manage_works_collection arguments');
    })
);

// 19. G6: Search 510k offline Danbooru multilingual tag dictionary
server.tool(
  'search_tag_dictionary',
  'Search the installed 510,583-entry offline Danbooru multilingual tag dictionary by English tag or Chinese/Japanese/Korean translation.',
  {
    query: z.string().describe('Search keyword in English or CJK'),
    limit: z.number().int().min(1).max(50).default(20),
  },
  async ({ query, limit }) =>
    trackedTool('search_tag_dictionary', { query, limit }, async () => {
      return await apiRequest(`/api/tagpacks/search?q=${encodeURIComponent(query)}&limit=${limit}`);
    })
);

// 20. Full-privilege unified app & API configuration (UI, sound, translate API, resolution presets, kernel settings, external MCP)
server.tool(
  'manage_app_config',
  'Read or modify ANY workbench setting or API configuration in real time: theme, typography (fontScale/fontWeight/fontFamily/density), animations, autoCompare, completion sound, translation API (provider/baseUrl/apiKey/model), custom resolution presets, ComfyUI kernel settings, and external MCP client servers.',
  {
    action: z.enum(['get', 'patch', 'add_resolution', 'delete_resolution', 'save_external_mcp', 'delete_external_mcp']).default('get'),
    patch: z
      .object({
        ui: z.record(z.unknown()).optional(),
        sound: z.record(z.unknown()).optional(),
        translateApi: z
          .object({
            provider: z.enum(['google', 'openai']).optional(),
            baseUrl: z.string().optional(),
            apiKey: z.string().optional(),
            model: z.string().optional(),
          })
          .optional(),
        network: z
          .object({
            proxyUrl: z.string().optional(),
            outputDir: z.string().optional(),
            filenamePrefix: z.string().optional(),
            closeAction: z.enum(['ask', 'tray', 'quit']).optional(),
            gelbooruUserId: z.string().optional(),
            gelbooruApiKey: z.string().optional(),
          })
          .optional(),
        resolutionPresets: z
          .array(z.object({ id: z.string(), label: z.string(), w: z.number(), h: z.number() }))
          .optional(),
        kernelSettings: z.record(z.unknown()).optional(),
      })
      .optional(),
    resolution: z.object({ id: z.string().optional(), label: z.string().optional(), w: z.number().optional(), h: z.number().optional() }).optional(),
    externalMcp: z
      .object({
        id: z.string().optional(),
        name: z.string().optional(),
        transport: z.enum(['http', 'sse', 'stdio']).optional(),
        endpoint: z.string().optional(),
        enabled: z.boolean().optional(),
      })
      .optional(),
  },
  async (args) =>
    trackedTool('manage_app_config', { action: args.action }, async () => {
      if (args.action === 'get') return await apiRequest('/api/config');
      if (args.action === 'patch') {
        return await apiRequest('/api/config', { method: 'PATCH', body: JSON.stringify(args.patch || {}) });
      }
      if (args.action === 'add_resolution' && args.resolution?.w && args.resolution?.h) {
        return await apiRequest('/api/config/resolutions', { method: 'POST', body: JSON.stringify(args.resolution) });
      }
      if (args.action === 'delete_resolution' && args.resolution?.id) {
        return await apiRequest(`/api/config/resolutions/${encodeURIComponent(args.resolution.id)}`, { method: 'DELETE' });
      }
      if (args.action === 'save_external_mcp' && args.externalMcp?.name && args.externalMcp?.endpoint) {
        return await apiRequest('/api/mcp/external', { method: 'POST', body: JSON.stringify(args.externalMcp) });
      }
      if (args.action === 'delete_external_mcp' && args.externalMcp?.id) {
        return await apiRequest(`/api/mcp/external/${encodeURIComponent(args.externalMcp.id)}`, { method: 'DELETE' });
      }
      throw new Error('Invalid manage_app_config arguments');
    })
);

// 21. Manage offline 510k multilingual Danbooru tag packs
server.tool(
  'manage_tag_packs',
  'Inspect status, activate an installed offline Danbooru tag pack (zh-CN/zh-TW/ja-JP/ko-KR), or trigger resumable download.',
  {
    action: z.enum(['status', 'activate', 'download']).default('status'),
    language: z.enum(['zh-CN', 'zh-TW', 'ja-JP', 'ko-KR']).optional(),
  },
  async ({ action, language }) =>
    trackedTool('manage_tag_packs', { action, language }, async () => {
      if (action === 'status') return await apiRequest('/api/tagpacks/status');
      if (action === 'activate' && language) {
        return await apiRequest('/api/tagpacks/activate', { method: 'POST', body: JSON.stringify({ language }) });
      }
      if (action === 'download' && language) {
        return await apiRequest('/api/tagpacks/download', { method: 'POST', body: JSON.stringify({ language }) });
      }
      throw new Error('language is required for activate/download');
    })
);

// 22. Query all 8 online galleries & manage gallery cache
server.tool(
  'manage_online_gallery',
  'Search any of the 8 integrated online galleries (aitag, danbooru, safebooru, gelbooru, quicktag, nax, tags-gallery, artist-ranking), inspect AITag work details, or clear local image cache.',
  {
    action: z.enum(['search', 'aitag_detail', 'cache_stats', 'clear_cache']).default('search'),
    source: z.enum(['aitag', 'danbooru', 'safebooru', 'gelbooru', 'quicktag', 'nax', 'tags-gallery', 'artist-ranking']).default('aitag'),
    query: z.string().optional(),
    page: z.number().int().min(1).default(1),
    workId: z.number().int().optional(),
  },
  async ({ action, source, query, page, workId }) =>
    trackedTool('manage_online_gallery', { action, source, query, page }, async () => {
      if (action === 'cache_stats') return await apiRequest('/api/gallery/cache');
      if (action === 'clear_cache') return await apiRequest('/api/gallery/cache', { method: 'DELETE' });
      if (action === 'aitag_detail') {
        if (!workId || workId <= 0) {
          throw new Error('workId (positive integer) is required for aitag_detail');
        }
        return await apiRequest(`/api/gallery/work/${workId}`);
      }
      if (source === 'aitag') {
        return await apiRequest(`/api/gallery/search?page=${page}&q=${encodeURIComponent(query || '')}`);
      }
      return await apiRequest(`/api/gallery/unified?source=${encodeURIComponent(source)}&page=${page}&q=${encodeURIComponent(query || '')}`);
    })
);

// 23. Full workflow studio controls (rename, duplicate, reset, delete, seedPolicy, loraStack, pin/unpin)
server.tool(
  'manage_workflow_studio',
  'Manage workflow metadata and studio controls: rename, duplicate, reset to preset defaults, delete, set seedPolicy (randomize/fixed/increment), set quick loraStack, or pin/unpin any parameter in Focus Mode.',
  {
    action: z.enum(['rename', 'duplicate', 'reset', 'delete', 'set_seed_policy', 'set_lora_stack', 'pin_param']),
    workflowId: z.string().optional().describe('Target workflow ID (defaults to active workflow for pin_param)'),
    name: z.string().optional(),
    seedPolicy: z.enum(['randomize', 'fixed', 'increment']).optional(),
    loraStack: z
      .array(
        z.object({
          id: z.string(),
          name: z.string(),
          strengthModel: z.number(),
          strengthClip: z.number(),
          enabled: z.boolean(),
        }),
      )
      .optional(),
    paramId: z.string().optional(),
    pinned: z.boolean().optional(),
  },
  async (args) =>
    trackedTool('manage_workflow_studio', { action: args.action, workflowId: args.workflowId }, async () => {
      if (args.action === 'pin_param' && args.paramId !== undefined && args.pinned !== undefined) {
        return await apiRequest('/api/workflows/active/pin', {
          method: 'POST',
          body: JSON.stringify({ paramId: args.paramId, pinned: args.pinned }),
        });
      }
      const wfId = args.workflowId;
      if (!wfId) throw new Error('workflowId is required for this manage_workflow_studio action');
      if (args.action === 'rename' && args.name) {
        return await apiRequest(`/api/workflows/${encodeURIComponent(wfId)}`, {
          method: 'PATCH',
          body: JSON.stringify({ name: args.name }),
        });
      }
      if (args.action === 'set_seed_policy' && args.seedPolicy) {
        return await apiRequest(`/api/workflows/${encodeURIComponent(wfId)}`, {
          method: 'PATCH',
          body: JSON.stringify({ seedPolicy: args.seedPolicy }),
        });
      }
      if (args.action === 'set_lora_stack' && args.loraStack) {
        return await apiRequest(`/api/workflows/${encodeURIComponent(wfId)}`, {
          method: 'PATCH',
          body: JSON.stringify({ loraStack: args.loraStack }),
        });
      }
      if (args.action === 'duplicate') {
        return await apiRequest(`/api/workflows/${encodeURIComponent(wfId)}/duplicate`, { method: 'POST' });
      }
      if (args.action === 'reset') {
        return await apiRequest(`/api/workflows/${encodeURIComponent(wfId)}/reset`, { method: 'POST' });
      }
      if (args.action === 'delete') {
        return await apiRequest(`/api/workflows/${encodeURIComponent(wfId)}`, { method: 'DELETE' });
      }
      throw new Error('Invalid manage_workflow_studio arguments');
    })
);

// 24. Detect & one-click install missing custom node packs for the active workflow
server.tool(
  'install_missing_nodes',
  'Install missing ComfyUI custom node GitHub repositories into the local ComfyUI custom_nodes directory (with automatic requirements.txt installation).',
  {
    repos: z
      .array(
        z.object({
          repoUrl: z.string().describe('GitHub HTTPS repo URL'),
          packTitle: z.string().optional(),
        }),
      )
      .min(1)
      .describe('List of missing custom node repositories to install'),
  },
  async ({ repos }) =>
    trackedTool('install_missing_nodes', { count: repos.length }, async () => {
      return await apiRequest('/api/nodes/install-missing', {
        method: 'POST',
        body: JSON.stringify({ repos }),
      }, 180_000);
    })
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error('[langbai-mcp-server] Fatal error:', err);
  process.exit(1);
});
