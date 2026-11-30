import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PRESET_WORKFLOWS,
  compileWorkflowToSchema,
  applyParamOverrides,
  injectLoraStack,
  stripInjectedLoraStack,
  normalizeWorkflowJson,
  detectMissingNodes,
  extractComfyMetadataFromPng,
} from '../dist/index.js';

test('compileWorkflowToSchema classifies core and custom nodes into 5 semantic groups', () => {
  const wf = PRESET_WORKFLOWS.find((w) => w.id === 'wf-sdxl-lora') ?? PRESET_WORKFLOWS[0];
  const compiled = compileWorkflowToSchema(wf);

  assert.equal(compiled.workflowId, wf.id);
  assert.ok(compiled.pinnedParams.length >= 5, 'Should have pinned core params');
  assert.ok(compiled.groups.prompt.length >= 1, 'Should classify prompt group');
  assert.ok(compiled.groups.models.length >= 1, 'Should classify models group');
  assert.ok(compiled.groups.plugins.length >= 1, 'Should isolate custom plugin nodes');

  const ckpt = compiled.groups.models.find((p) => p.inputKey === 'ckpt_name');
  assert.ok(ckpt, 'Should expose ckpt_name');
  assert.equal(ckpt.controlType, 'select');
  assert.ok(Array.isArray(ckpt.options) && ckpt.options.length >= 2, 'Should provide dropdown options even offline');
});

test('applyParamOverrides supports both nodeId.inputKey and semantic aliases', () => {
  const wf = PRESET_WORKFLOWS.find((w) => w.id === 'wf-sdxl-lora') ?? PRESET_WORKFLOWS[0];
  const schema = compileWorkflowToSchema(wf);

  const next = applyParamOverrides(
    wf.prompt,
    {
      prompt: 'architectural glass pavilion at dawn',
      steps: 32,
      '22.guide_size': 640,
    },
    schema
  );

  assert.equal(next['6'].inputs.text, 'architectural glass pavilion at dawn');
  assert.equal(next['3'].inputs.steps, 32);
  assert.equal(next['22'].inputs.guide_size, 640);
  // Original must stay untouched
  assert.notEqual(wf.prompt['3'].inputs.steps, 32);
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
  const wf = PRESET_WORKFLOWS.find((w) => w.id === 'wf-sdxl-lora') ?? PRESET_WORKFLOWS[0];
  const fakeObjectInfo = {
    CheckpointLoaderSimple: { name: 'CheckpointLoaderSimple', input: {} },
    LoraLoader: { name: 'LoraLoader', input: {} },
    CLIPTextEncode: { name: 'CLIPTextEncode', input: {} },
    EmptyLatentImage: { name: 'EmptyLatentImage', input: {} },
    KSampler: { name: 'KSampler', input: {} },
    VAEDecode: { name: 'VAEDecode', input: {} },
    SaveImage: { name: 'SaveImage', input: {} },
    UltralyticsDetectorProvider: { name: 'UltralyticsDetectorProvider', input: {} },
    // Intentionally missing: FaceDetailer
  };

  const missing = detectMissingNodes(wf.prompt, fakeObjectInfo);
  assert.equal(missing.length, 1);
  assert.equal(missing[0].classType, 'FaceDetailer');
  assert.ok(missing[0].githubSearchUrl.includes('FaceDetailer'));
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

test('normalizeWorkflowJson respects Mute (mode=2), Bypass (mode=4), and dangling Reroute', () => {
  const uiGraph = {
    nodes: [
      { id: 1, type: 'CheckpointLoaderSimple', widgets_values: ['sdxl.safetensors'], inputs: [], outputs: [{ type: 'MODEL' }] },
      { id: 2, type: 'LoraLoader', mode: 4, inputs: [{ name: 'model', type: 'MODEL', link: 10 }], outputs: [{ type: 'MODEL' }] },
      { id: 3, type: 'SaveImage', mode: 2, inputs: [{ name: 'images', type: 'IMAGE', link: 11 }] },
      { id: 4, type: 'Reroute', inputs: [{ name: '', link: null }] },
      { id: 5, type: 'KSampler', inputs: [{ name: 'model', link: 12 }, { name: 'latent_image', link: 13 }] },
    ],
    links: [
      [10, 1, 0, 2, 0, 'MODEL'],
      [12, 2, 0, 5, 0, 'MODEL'],
      [13, 4, 0, 5, 1, 'LATENT'],
    ],
  };

  const { prompt } = normalizeWorkflowJson(uiGraph);
  assert.equal(prompt['2'], undefined, 'Bypassed node should be omitted');
  assert.equal(prompt['3'], undefined, 'Muted node should be omitted');
  assert.equal(prompt['4'], undefined, 'Dangling Reroute should be omitted');
  assert.deepEqual(prompt['5'].inputs.model, ['1', 0], 'Bypassed node should pass MODEL through');
  assert.equal(prompt['5'].inputs.latent_image, undefined, 'Dangling Reroute link should be dropped');
});

test('injectLoraStack strips prior langbai_lora_* chain cleanly when disabled', () => {
  const base = {
    '1': { class_type: 'UNETLoader', inputs: { unet_name: 'anima.safetensors' } },
    '2': { class_type: 'KSampler', inputs: { model: ['1', 0], steps: 20 } },
  };
  const injected = injectLoraStack(base, [
    { id: 'l1', name: 'style_a.safetensors', strengthModel: 0.8, strengthClip: 0.8, enabled: true },
  ]);
  assert.ok(injected.langbai_lora_1);
  assert.deepEqual(injected['2'].inputs.model, ['langbai_lora_1', 0]);

  const stripped = injectLoraStack(injected, []);
  assert.equal(stripped.langbai_lora_1, undefined);
  assert.deepEqual(stripped['2'].inputs.model, ['1', 0]);
  assert.deepEqual(stripInjectedLoraStack(injected)['2'].inputs.model, ['1', 0]);
});

test('compileWorkflowToSchema infers unnamed negative CLIPTextEncode via sampler link', () => {
  const wf = {
    id: 'wf-neg-infer',
    name: 'Unnamed Prompts',
    description: '',
    tags: [],
    createdAt: 0,
    updatedAt: 0,
    pinnedParamIds: [],
    sourceFormat: 'api',
    prompt: {
      '6': { class_type: 'CLIPTextEncode', inputs: { text: 'sunny beach' } },
      '7': { class_type: 'CLIPTextEncode', inputs: { text: 'blurry, lowres' } },
      '3': { class_type: 'KSampler', inputs: { positive: ['6', 0], negative: ['7', 0], steps: 20 } },
    },
  };
  const schema = compileWorkflowToSchema(wf);
  const next = applyParamOverrides(wf.prompt, { negative_prompt: 'bad hands' }, schema);
  assert.equal(next['7'].inputs.text, 'bad hands');
  assert.equal(next['6'].inputs.text, 'sunny beach');
});

test('extractComfyMetadataFromPng decodes Latin-1 tEXt without mojibake', () => {
  const sig = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]);
  // "café" in ISO-8859-1 is 0x63 0x61 0x66 0xe9
  const jsonStr = '{"1":{"class_type":"CLIPTextEncode","inputs":{"text":"caf\u00e9"}}}';
  const raw = 'prompt\0' + jsonStr;
  const payloadBytes = Uint8Array.from(raw, (ch) => ch.charCodeAt(0) & 0xff);
  const chunk = new Uint8Array(12 + payloadBytes.length);
  new DataView(chunk.buffer).setUint32(0, payloadBytes.length, false);
  chunk.set(new TextEncoder().encode('tEXt'), 4);
  chunk.set(payloadBytes, 8);
  const iend = Uint8Array.from([0, 0, 0, 0, 73, 69, 78, 68, 0, 0, 0, 0]);
  const full = new Uint8Array(sig.length + chunk.length + iend.length);
  full.set(sig, 0);
  full.set(chunk, sig.length);
  full.set(iend, sig.length + chunk.length);

  const meta = extractComfyMetadataFromPng(full);
  assert.equal(meta.prompt['1'].inputs.text, 'café');
});
