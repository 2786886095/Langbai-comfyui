import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const TEST_PORT = 3987;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const TMP_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'langbai-srv-test-'));

let child;

test.before(async () => {
  child = spawn(process.execPath, ['dist/index.js'], {
    cwd: path.resolve(import.meta.dirname, '..'),
    env: {
      ...process.env,
      LANGBAI_PORT: String(TEST_PORT),
      LANGBAI_DATA_DIR: TMP_DATA,
    },
    stdio: 'pipe',
  });

  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`${BASE_URL}/api/health`);
      if (res.ok) return;
    } catch {
      // wait
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Test server failed to start');
});

test.after(() => {
  if (child) child.kill('SIGTERM');
  fs.rmSync(TMP_DATA, { recursive: true, force: true });
});

test('GET /api/state returns compiled schema, telemetry, instances, and kernelSettings', async () => {
  const res = await fetch(`${BASE_URL}/api/state`);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.ok(data.activeWorkflow?.id);
  assert.ok(data.compiledSchema?.pinnedParams?.length >= 5);
  assert.ok(Array.isArray(data.instances));
  assert.ok(typeof data.telemetry?.cpuCores === 'number');
  assert.equal(data.kernelSettings?.useCnMirror, true);
});

test('PATCH /api/workflows/active/params updates semantic aliases and custom node params', async () => {
  const res = await fetch(`${BASE_URL}/api/workflows/active/params`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      overrides: {
        prompt: 'test studio camera lighting',
        steps: 30,
        '31.cfg': 5.0,
      },
    }),
  });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.workflow.prompt['6'].inputs.text, 'test studio camera lighting');
  assert.equal(data.workflow.prompt['31'].inputs.steps, 30);
  assert.equal(data.workflow.prompt['31'].inputs.cfg, 5.0);
});

test('POST /api/workflows/import compiles custom workflow and duplicate/delete work cleanly', async () => {
  const imported = await fetch(`${BASE_URL}/api/workflows/import`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'API Integration Test Flow',
      json: {
        '1': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'test.safetensors' } },
        '2': { class_type: 'CustomMagicFilterNode', inputs: { intensity: 0.75, enabled: true } },
      },
    }),
  });
  assert.equal(imported.status, 200);
  const { workflow, compiled } = await imported.json();
  assert.equal(workflow.name, 'API Integration Test Flow');
  assert.ok(compiled.groups.plugins.some((p) => p.nodeClass === 'CustomMagicFilterNode'));

  const dup = await fetch(`${BASE_URL}/api/workflows/${workflow.id}/duplicate`, { method: 'POST' });
  assert.equal(dup.status, 200);
  const { workflow: copy } = await dup.json();
  assert.ok(copy.name.includes('副本'));

  const del = await fetch(`${BASE_URL}/api/workflows/${copy.id}`, { method: 'DELETE' });
  assert.equal(del.status, 200);
});

test('Colab telemetry returns honest disconnected state when no bridgeUrl is configured', async () => {
  const t1 = await (await fetch(`${BASE_URL}/api/colab/inst-colab-a100/telemetry`)).json();
  assert.equal(t1.connected, false);
  assert.equal(t1.simulated, false);
  assert.equal(t1.runtimeActive, false);

  const dl = await fetch(`${BASE_URL}/api/colab/inst-colab-a100/download`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url: 'https://example.com/test_lora.safetensors',
      targetDir: 'loras',
    }),
  });
  assert.equal(dl.status, 400);

  const sd = await fetch(`${BASE_URL}/api/colab/inst-colab-a100/shutdown`, { method: 'POST' });
  assert.equal(sd.status, 200);
  const sdData = await sd.json();
  assert.equal(sdData.success, false);
});

test('Kernel settings persistence and MCP audit event recording work cleanly', async () => {
  const patchRes = await fetch(`${BASE_URL}/api/kernel/settings`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ vramMode: 'lowvram', cpuVae: true }),
  });
  assert.equal(patchRes.status, 200);
  const updated = await patchRes.json();
  assert.equal(updated.vramMode, 'lowvram');
  assert.equal(updated.cpuVae, true);

  const evRes = await fetch(`${BASE_URL}/api/mcp/events`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: 'ev-test-1',
      timestamp: Date.now(),
      toolName: 'run_workflow',
      argsSummary: '{}',
      status: 'success',
      durationMs: 12,
    }),
  });
  assert.equal(evRes.status, 200);
  const list = await (await fetch(`${BASE_URL}/api/mcp/events`)).json();
  assert.ok(list.events.some((e) => e.id === 'ev-test-1'));
});

test('PATCH /api/workflows/:id persists rename and seedPolicy cleanly', async () => {
  const state = await (await fetch(`${BASE_URL}/api/state`)).json();
  const wfId = state.activeWorkflow.id;

  const patch = await fetch(`${BASE_URL}/api/workflows/${wfId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Renamed Pro Workflow', seedPolicy: 'increment' }),
  });
  assert.equal(patch.status, 200);
  const { workflow } = await patch.json();
  assert.equal(workflow.name, 'Renamed Pro Workflow');
  assert.equal(workflow.seedPolicy, 'increment');

  const models = await (await fetch(`${BASE_URL}/api/models`)).json();
  assert.ok(Array.isArray(models.downloads));
});

test('Security & validation guards reject shell injection, path traversal, and empty sweep', async () => {
  const badNode = await fetch(`${BASE_URL}/api/kernel/task`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'install-node', repoUrl: 'https://github.com/a/b & calc.exe' }),
  });
  assert.equal(badNode.status, 409);

  const badDl = await fetch(`${BASE_URL}/api/models/download`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: 'https://example.com/a.safetensors', targetDir: '../../evil', filename: 'a.safetensors' }),
  });
  assert.equal(badDl.status, 400);

  const badSweep = await fetch(`${BASE_URL}/api/execute`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sweep: { paramId: '31.steps', values: [] } }),
  });
  assert.equal(badSweep.status, 400);
});
