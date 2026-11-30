import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PRESET_WORKFLOWS,
  compileWorkflowToSchema,
  applyParamOverrides,
  normalizeWorkflowJson,
  detectMissingNodes,
  extractComfyMetadataFromPng,
} from '../dist/index.js';

test('compileWorkflowToSchema classifies core and custom nodes into 5 semantic groups', () => {
  const wf = PRESET_WORKFLOWS[0];
  const compiled = compileWorkflowToSchema(wf);

  assert.equal(compiled.workflowId, wf.id);
  assert.ok(compiled.pinnedParams.length >= 5, 'Should have pinned core params');
  assert.ok(compiled.groups.prompt.length >= 1, 'Should classify prompt group');
  assert.ok(compiled.groups.models.length >= 1, 'Should classify models group');
  assert.ok(compiled.groups.plugins.length >= 1, 'Should isolate custom plugin nodes');

  const unet = compiled.groups.models.find((p) => p.inputKey === 'unet_name');
  assert.ok(unet, 'Should expose unet_name');
  assert.equal(unet.controlType, 'select');
  assert.ok(Array.isArray(unet.options) && unet.options.length >= 2, 'Should provide dropdown options even offline');
});

test('applyParamOverrides supports both nodeId.inputKey and semantic aliases', () => {
  const wf = PRESET_WORKFLOWS.find((w) => w.id === 'wf-flux-studio') ?? PRESET_WORKFLOWS[0];
  const schema = compileWorkflowToSchema(wf);

  const next = applyParamOverrides(
    wf.prompt,
    {
      prompt: 'architectural glass pavilion at dawn',
      steps: 32,
      '40.detail_amount': 0.6,
    },
    schema
  );

  assert.equal(next['6'].inputs.text, 'architectural glass pavilion at dawn');
  assert.equal(next['31'].inputs.steps, 32);
  assert.equal(next['40'].inputs.detail_amount, 0.6);
  // Original must stay untouched
  assert.notEqual(wf.prompt['31'].inputs.steps, 32);
});

test('normalizeWorkflowJson converts ComfyUI UI graph format into API prompt', () => {
  const uiGraph = {
    nodes: [
      { id: 1, type: 'CheckpointLoaderSimple', widgets_values: ['sdxl.safetensors'], inputs: [] },
      {
        id: 2,
        type: 'KSampler',
        widgets_values: [12345, 'fixed', 20, 7.0, 'euler', 'normal', 1.0],
        inputs: [{ name: 'model', link: 10 }],
      },
    ],
    links: [[10, 1, 0, 2, 0, 'MODEL']],
  };

  const { prompt, sourceFormat } = normalizeWorkflowJson(uiGraph);
  assert.equal(sourceFormat, 'ui-converted');
  assert.equal(prompt['1'].class_type, 'CheckpointLoaderSimple');
  assert.deepEqual(prompt['2'].inputs.model, ['1', 0]);
});

test('detectMissingNodes flags unknown custom node classes against /object_info', () => {
  const wf = PRESET_WORKFLOWS.find((w) => w.id === 'wf-flux-studio') ?? PRESET_WORKFLOWS[0];
  const fakeObjectInfo = {
    UNETLoader: { name: 'UNETLoader', input: {} },
    DualCLIPLoader: { name: 'DualCLIPLoader', input: {} },
    VAELoader: { name: 'VAELoader', input: {} },
    CLIPTextEncode: { name: 'CLIPTextEncode', input: {} },
    FluxGuidance: { name: 'FluxGuidance', input: {} },
    EmptySD3LatentImage: { name: 'EmptySD3LatentImage', input: {} },
    KSampler: { name: 'KSampler', input: {} },
    VAEDecode: { name: 'VAEDecode', input: {} },
    SaveImage: { name: 'SaveImage', input: {} },
    // Intentionally missing: DetailDaemonSamplerNode
  };

  const missing = detectMissingNodes(wf.prompt, fakeObjectInfo);
  assert.equal(missing.length, 1);
  assert.equal(missing[0].classType, 'DetailDaemonSamplerNode');
  assert.ok(missing[0].githubSearchUrl.includes('DetailDaemonSamplerNode'));
});

test('extractComfyMetadataFromPng parses binary PNG tEXt prompt chunk', () => {
  const sig = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const payloadText = 'prompt\0' + JSON.stringify({ '1': { class_type: 'SaveImage', inputs: {} } });
  const payloadBytes = new TextEncoder().encode(payloadText);

  const chunk = new Uint8Array(12 + payloadBytes.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, payloadBytes.length, false);
  chunk.set(new TextEncoder().encode('tEXt'), 4);
  chunk.set(payloadBytes, 8);
  // CRC left as 0 (not validated by parser)

  const iend = Uint8Array.from([0, 0, 0, 0, 73, 69, 78, 68, 0, 0, 0, 0]);
  const full = new Uint8Array(sig.length + chunk.length + iend.length);
  full.set(sig, 0);
  full.set(chunk, sig.length);
  full.set(iend, sig.length + chunk.length);

  const meta = extractComfyMetadataFromPng(full);
  assert.ok(meta.prompt);
  assert.equal(meta.prompt['1'].class_type, 'SaveImage');
});

test('normalizeWorkflowJson resolves chained Reroute nodes seamlessly', () => {
  const uiGraph = {
    nodes: [
      { id: 1, type: 'CheckpointLoaderSimple', widgets_values: ['flux.safetensors'], inputs: [] },
      { id: 10, type: 'Reroute', inputs: [{ name: '', link: 100 }] },
      { id: 11, type: 'Reroute', inputs: [{ name: '', link: 101 }] },
      { id: 2, type: 'KSampler', widgets_values: [42, 'fixed', 20, 7, 'euler', 'normal', 1], inputs: [{ name: 'model', link: 102 }] },
    ],
    links: [
      [100, 1, 0, 10, 0, 'MODEL'],
      [101, 10, 0, 11, 0, 'MODEL'],
      [102, 11, 0, 2, 0, 'MODEL'],
    ],
  };

  const { prompt } = normalizeWorkflowJson(uiGraph);
  assert.equal(prompt['10'], undefined, 'Reroute nodes should be stripped');
  assert.equal(prompt['11'], undefined, 'Reroute nodes should be stripped');
  assert.deepEqual(prompt['2'].inputs.model, ['1', 0], 'KSampler should link directly to CheckpointLoaderSimple');
});
