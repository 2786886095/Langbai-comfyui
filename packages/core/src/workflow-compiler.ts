import {
  ComfyApiPrompt,
  ComfyInputSpec,
  ComfyObjectInfo,
  CompiledNodeSummary,
  CompiledParam,
  CompiledWorkflowSchema,
  LoraStackItem,
  MissingNodeReport,
  SemanticGroupId,
  WidgetControlType,
  WorkflowRecord,
} from './types.js';

const CORE_NODE_MODULES = new Set([
  'nodes',
  'comfy_extras',
  'comfy_api_nodes',
  'comfy',
]);

function isLinkValue(val: unknown): val is [string, number] {
  return (
    Array.isArray(val) &&
    val.length === 2 &&
    typeof val[0] === 'string' &&
    typeof val[1] === 'number'
  );
}

function prettifyLabel(raw: string): string {
  return raw
    .replace(/_/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

function extractPluginPack(
  classType: string,
  pythonModule?: string,
  category?: string
): { isCustomNode: boolean; pluginPack: string } {
  if (pythonModule) {
    const root = pythonModule.split('.')[0];
    if (CORE_NODE_MODULES.has(root)) {
      return { isCustomNode: false, pluginPack: 'ComfyUI Core' };
    }
    const clean = pythonModule
      .replace(/^custom_nodes\./, '')
      .split('.')[0]
      .replace(/[-_]/g, ' ');
    return { isCustomNode: true, pluginPack: prettifyLabel(clean) };
  }

  // Fallback heuristics when offline (no /object_info)
  const coreClassHints = [
    'KSampler',
    'CheckpointLoader',
    'CLIPTextEncode',
    'EmptyLatentImage',
    'VAEDecode',
    'VAEEncode',
    'SaveImage',
    'PreviewImage',
    'LoadImage',
    'LoraLoader',
    'ControlNet',
    'UNETLoader',
    'DualCLIPLoader',
    'VAELoader',
    'FluxGuidance',
    'ModelSampling',
    'ImageScale',
    'UpscaleModelLoader',
  ];
  const looksCore = coreClassHints.some((hint) => classType.includes(hint));
  if (looksCore) {
    return { isCustomNode: false, pluginPack: 'ComfyUI Core' };
  }
  const catRoot = category?.split('/')[0];
  return {
    isCustomNode: true,
    pluginPack: catRoot ? prettifyLabel(catRoot) : 'Custom Plugin',
  };
}

const DEFAULT_OPTIONS_BY_KEY: Record<string, string[]> = {
  sampler_name: [
    'euler',
    'euler_ancestral',
    'dpmpp_2m',
    'dpmpp_2m_sde',
    'dpmpp_sde',
    'dpmpp_3m_sde',
    'uni_pc',
    'heun',
    'lcm',
    'ddim',
  ],
  scheduler: [
    'normal',
    'karras',
    'exponential',
    'sgm_uniform',
    'simple',
    'ddim_uniform',
    'beta',
  ],
  weight_dtype: ['default', 'fp8_e4m3fn', 'fp8_e4m3fn_fast', 'fp8_e5m2'],
  ckpt_name: [
    'juggernautXL_v9Rdphoto2Lightning.safetensors',
    'dreamshaperXL_v21TurboDPMSDE.safetensors',
    'sd_xl_base_1.0.safetensors',
    'realvisxlV50.safetensors',
  ],
  unet_name: [
    'flux1-dev-fp8.safetensors',
    'flux1-schnell-fp8.safetensors',
    'flux1-kontext-dev.safetensors',
    'wan2.1_t2v_14B_fp8.safetensors',
  ],
  lora_name: [
    'editorial_film_grain_v2.safetensors',
    'detail_tweaker_xl.safetensors',
    'studio_lighting_v1.safetensors',
    'add_more_details.safetensors',
  ],
  vae_name: [
    'ae.safetensors',
    'sdxl_vae.safetensors',
    'vae-ft-mse-840000-ema-pruned.safetensors',
  ],
  clip_name1: ['t5xxl_fp8_e4m3fn.safetensors', 't5xxl_fp16.safetensors'],
  clip_name2: ['clip_l.safetensors', 'clip_g.safetensors'],
};

function classifyGroupAndControl(
  classType: string,
  nodeTitle: string,
  inputKey: string,
  value: unknown,
  spec: ComfyInputSpec | undefined,
  isCustomNode: boolean,
  inferredNegative = false
): {
  group: SemanticGroupId;
  controlType: WidgetControlType;
  priority: number;
  autoPin: boolean;
  options?: string[];
  min?: number;
  max?: number;
  step?: number;
  multiline?: boolean;
  tooltip?: string;
} {
  const keyLower = inputKey.toLowerCase();
  const classLower = classType.toLowerCase();
  const titleLower = nodeTitle.toLowerCase();

  let specType = '';
  let specConfig: Record<string, unknown> = {};
  let options: string[] | undefined;

  if (spec) {
    if (Array.isArray(spec[0])) {
      specType = 'COMBO';
      options = spec[0].map(String);
    } else if (typeof spec[0] === 'string') {
      specType = spec[0];
    }
    if (spec[1] && typeof spec[1] === 'object') {
      specConfig = spec[1];
    }
  }

  // Fallback curated dropdown options when offline so model/sampler fields are ALWAYS proper lists
  if ((!options || options.length === 0) && DEFAULT_OPTIONS_BY_KEY[keyLower]) {
    const base = [...DEFAULT_OPTIONS_BY_KEY[keyLower]];
    if (typeof value === 'string' && value && !base.includes(value)) {
      base.unshift(value);
    }
    options = base;
  }

  const tooltip = typeof specConfig.tooltip === 'string' ? specConfig.tooltip : undefined;
  const multiline = Boolean(specConfig.multiline);
  const min = typeof specConfig.min === 'number' ? specConfig.min : undefined;
  const max = typeof specConfig.max === 'number' ? specConfig.max : undefined;
  const step = typeof specConfig.step === 'number' ? specConfig.step : undefined;

  // 1. Prompt & Guidance detection
  const isPromptNode =
    classLower.includes('cliptext') ||
    classLower.includes('prompt') ||
    classLower.includes('textencode') ||
    classLower.includes('t5') ||
    classLower.includes('wildcards');

  const isNegative =
    inferredNegative ||
    titleLower.includes('negative') ||
    titleLower.includes('负向') ||
    titleLower.includes('反向') ||
    keyLower.includes('negative');

  if (
    (isPromptNode && (keyLower === 'text' || keyLower.includes('prompt') || keyLower === 'string' || multiline)) ||
    keyLower === 'positive' ||
    keyLower === 'negative'
  ) {
    return {
      group: 'prompt',
      controlType: isNegative ? 'negative-prompt' : 'prompt',
      priority: isNegative ? 95 : 100,
      autoPin: true,
      multiline: true,
      tooltip,
    };
  }

  // 2. Media upload detection (LoadImage, LoadVideo, LoadAudio, etc.)
  if (
    (classLower.includes('loadimage') || classLower.includes('loadvideo') || specConfig.image_upload) &&
    (keyLower === 'image' || keyLower === 'video' || keyLower === 'audio')
  ) {
    return {
      group: 'canvas',
      controlType: 'media-upload',
      priority: 92,
      autoPin: true,
      options,
      tooltip,
    };
  }

  // 3. Models / LoRAs / VAE / ControlNet
  const isModelKey =
    keyLower.includes('ckpt') ||
    keyLower.includes('checkpoint') ||
    keyLower.includes('unet') ||
    keyLower.includes('lora') ||
    keyLower.includes('vae') ||
    keyLower.includes('clip_name') ||
    keyLower.includes('control_net') ||
    keyLower.includes('upscale_model') ||
    keyLower.includes('model_name');

  const isModelStrength =
    (classLower.includes('lora') || classLower.includes('controlnet') || classLower.includes('ipadapter')) &&
    (keyLower.includes('strength') || keyLower.includes('weight'));

  if (isModelKey || isModelStrength) {
    const isSelect = Boolean(options) || specType === 'COMBO' || typeof value === 'string';
    return {
      group: 'models',
      controlType: isSelect ? 'select' : 'number-slider',
      priority: keyLower.includes('ckpt') || keyLower.includes('unet') ? 90 : 75,
      autoPin: keyLower.includes('ckpt') || keyLower.includes('unet') || keyLower.includes('lora_name'),
      options,
      min: min ?? (isModelStrength ? -2 : undefined),
      max: max ?? (isModelStrength ? 2 : undefined),
      step: step ?? (isModelStrength ? 0.05 : undefined),
      tooltip,
    };
  }

  // 4. Canvas & Dimensions
  if (
    keyLower === 'width' ||
    keyLower === 'height' ||
    keyLower === 'batch_size' ||
    keyLower === 'length' ||
    keyLower === 'frame_rate' ||
    keyLower === 'fps'
  ) {
    const isDim = keyLower === 'width' || keyLower === 'height';
    return {
      group: 'canvas',
      controlType: 'number-slider',
      priority: isDim ? 85 : 70,
      autoPin: isDim,
      min: min ?? (isDim ? 256 : 1),
      max: max ?? (isDim ? 2048 : 16),
      step: step ?? (isDim ? 64 : 1),
      tooltip,
    };
  }

  // 5. Sampling & Control
  if (keyLower === 'seed' || keyLower === 'noise_seed') {
    return {
      group: 'sampling',
      controlType: 'seed',
      priority: 82,
      autoPin: true,
      min: 0,
      max: Number.MAX_SAFE_INTEGER,
      step: 1,
      tooltip,
    };
  }

  if (
    keyLower === 'steps' ||
    keyLower === 'cfg' ||
    keyLower === 'guidance' ||
    keyLower === 'denoise' ||
    keyLower === 'sampler_name' ||
    keyLower === 'scheduler'
  ) {
    const isCombo = Boolean(options) || keyLower === 'sampler_name' || keyLower === 'scheduler';
    return {
      group: 'sampling',
      controlType: isCombo ? 'select' : 'number-slider',
      priority: keyLower === 'steps' || keyLower === 'cfg' || keyLower === 'guidance' ? 84 : 74,
      autoPin: keyLower === 'steps' || keyLower === 'cfg' || keyLower === 'guidance',
      options,
      min: min ?? (keyLower === 'denoise' ? 0 : 1),
      max: max ?? (keyLower === 'denoise' ? 1 : keyLower === 'steps' ? 80 : 20),
      step: step ?? (keyLower === 'denoise' ? 0.05 : keyLower === 'cfg' || keyLower === 'guidance' ? 0.5 : 1),
      tooltip,
    };
  }

  // 6. Generic intelligent fallback for ANY third-party custom node!
  const targetGroup: SemanticGroupId = isCustomNode ? 'plugins' : 'sampling';

  if (options && options.length > 0) {
    return {
      group: targetGroup,
      controlType: 'select',
      priority: 50,
      autoPin: false,
      options,
      tooltip,
    };
  }

  if (specType === 'BOOLEAN' || typeof value === 'boolean') {
    return {
      group: targetGroup,
      controlType: 'toggle',
      priority: 48,
      autoPin: false,
      tooltip,
    };
  }

  if (specType === 'INT' || specType === 'FLOAT' || typeof value === 'number') {
    const isFloat = specType === 'FLOAT' || (typeof value === 'number' && !Number.isInteger(value));
    const hasBounds = min !== undefined && max !== undefined && max - min <= 10000;
    return {
      group: targetGroup,
      controlType: hasBounds ? 'number-slider' : 'number-input',
      priority: 46,
      autoPin: false,
      min,
      max,
      step: step ?? (isFloat ? 0.05 : 1),
      tooltip,
    };
  }

  if (specType === 'STRING' || typeof value === 'string') {
    return {
      group: targetGroup,
      controlType: multiline ? 'prompt' : 'text',
      priority: 44,
      autoPin: false,
      multiline,
      tooltip,
    };
  }

  return {
    group: 'plugins',
    controlType: 'json-fallback',
    priority: 20,
    autoPin: false,
    tooltip,
  };
}

/**
 * Compiles ANY ComfyUI API workflow + live /object_info into a clean,
 * zero-spaghetti semantic UI schema with 3-tier progressive disclosure.
 */
export function compileWorkflowToSchema(
  workflow: WorkflowRecord,
  objectInfo?: ComfyObjectInfo
): CompiledWorkflowSchema {
  const groups: Record<SemanticGroupId, CompiledParam[]> = {
    prompt: [],
    models: [],
    canvas: [],
    sampling: [],
    plugins: [],
  };

  const nodes: CompiledNodeSummary[] = [];
  const customPackSet = new Set<string>();
  const explicitPins = new Set(workflow.pinnedParamIds ?? []);
  const hasExplicitPins = explicitPins.size > 0;

  // Infer negative conditioning node IDs by walking sampler/controlnet `negative` input links
  const negativeNodeIds = new Set<string>();
  const positiveNodeIds = new Set<string>();
  for (const node of Object.values(workflow.prompt)) {
    const inp = node.inputs ?? {};
    if (isLinkValue(inp.negative)) negativeNodeIds.add(inp.negative[0]);
    if (isLinkValue(inp.positive)) positiveNodeIds.add(inp.positive[0]);
  }
  // If a node is shared as both positive & negative (e.g. Flux guidance), do not force-mark negative
  for (const id of positiveNodeIds) {
    negativeNodeIds.delete(id);
  }

  for (const [nodeId, node] of Object.entries(workflow.prompt)) {
    const schema = objectInfo?.[node.class_type];
    const nodeTitle =
      node._meta?.title ||
      schema?.display_name ||
      prettifyLabel(node.class_type);
    const nodeCategory = schema?.category || 'General';
    const { isCustomNode, pluginPack } = extractPluginPack(
      node.class_type,
      schema?.python_module,
      schema?.category
    );

    if (isCustomNode) {
      customPackSet.add(pluginPack);
    }

    const linkedInputs: Array<{ key: string; fromNodeId: string; fromSlot: number }> = [];
    const nodeParams: CompiledParam[] = [];

    const allSpecs: Record<string, ComfyInputSpec> = {
      ...(schema?.input?.optional ?? {}),
      ...(schema?.input?.required ?? {}),
    };

    for (const [inputKey, value] of Object.entries(node.inputs ?? {})) {
      if (isLinkValue(value)) {
        linkedInputs.push({
          key: inputKey,
          fromNodeId: value[0],
          fromSlot: value[1],
        });
        continue;
      }

      // Skip SaveImage internal filename_prefix from cluttering Focus Mode, keep in canvas/sampling
      const spec = allSpecs[inputKey];
      const classified = classifyGroupAndControl(
        node.class_type,
        nodeTitle,
        inputKey,
        value,
        spec,
        isCustomNode,
        negativeNodeIds.has(nodeId)
      );

      const paramId = `${nodeId}.${inputKey}`;
      const pinned = hasExplicitPins ? explicitPins.has(paramId) : classified.autoPin;

      const param: CompiledParam = {
        id: paramId,
        nodeId,
        nodeClass: node.class_type,
        nodeTitle,
        nodeCategory,
        isCustomNode,
        pluginPack,
        inputKey,
        label: prettifyLabel(inputKey),
        group: classified.group,
        controlType: classified.controlType,
        value,
        defaultValue: spec?.[1] && typeof spec[1] === 'object' ? (spec[1] as Record<string, unknown>).default : value,
        min: classified.min,
        max: classified.max,
        step: classified.step,
        options: classified.options,
        multiline: classified.multiline,
        tooltip: classified.tooltip,
        pinned,
        priority: classified.priority,
      };

      nodeParams.push(param);
      groups[param.group].push(param);
    }

    nodes.push({
      nodeId,
      classType: node.class_type,
      title: nodeTitle,
      category: nodeCategory,
      isCustomNode,
      pluginPack,
      linkedInputs,
      params: nodeParams,
    });
  }

  // Sort each group by priority desc
  for (const key of Object.keys(groups) as SemanticGroupId[]) {
    groups[key].sort((a, b) => b.priority - a.priority);
  }

  const allParams = Object.values(groups).flat();
  const pinnedParams = allParams
    .filter((p) => p.pinned)
    .sort((a, b) => b.priority - a.priority);

  return {
    workflowId: workflow.id,
    name: workflow.name,
    description: workflow.description,
    groups,
    pinnedParams,
    nodes,
    customNodePacks: Array.from(customPackSet),
    totalNodes: nodes.length,
    totalExposedParams: allParams.length,
  };
}

/**
 * Merges locally scanned disk models (from managed modelsRoot + user-selected directories)
 * into compiled workflow model dropdowns so users never have to type filenames manually.
 */
export function mergeLocalModelsIntoSchema(
  schema: CompiledWorkflowSchema,
  localModelsByCategory: Record<string, string[]>,
): CompiledWorkflowSchema {
  const mapParamToCategory = (p: CompiledParam): string | null => {
    const k = p.inputKey.toLowerCase();
    if (k === 'unet_name') return 'diffusion_models';
    if (k === 'ckpt_name') return 'checkpoints';
    if (k === 'lora_name') return 'loras';
    if (k === 'vae_name') return 'vae';
    if (k === 'clip_name' || k === 'clip_name1' || k === 'clip_name2') return 'text_encoders';
    if (k === 'control_net_name') return 'controlnet';
    if (k === 'model_name' && p.nodeClass.toLowerCase().includes('upscale')) return 'upscale_models';
    return null;
  };

  const applyToList = (list: CompiledParam[]) => {
    for (const p of list) {
      const cat = mapParamToCategory(p);
      if (!cat) continue;
      const diskFiles = localModelsByCategory[cat];
      if (!diskFiles || diskFiles.length === 0) continue;
      const existing = Array.isArray(p.options) ? p.options : [];
      const merged = Array.from(new Set([...(p.value ? [String(p.value)] : []), ...diskFiles, ...existing]));
      p.options = merged;
      p.controlType = 'select';
    }
  };

  for (const grp of Object.values(schema.groups)) applyToList(grp);
  applyToList(schema.pinnedParams);
  for (const n of schema.nodes) applyToList(n.params);
  return schema;
}

/**
 * Strips previously injected `langbai_lora_*` nodes and rewires downstream consumers
 * back to the original upstream model/clip source so LoRAs can be cleanly toggled or reused.
 */
export function stripInjectedLoraStack(prompt: ComfyApiPrompt): ComfyApiPrompt {
  const loraNodeIds = Object.keys(prompt).filter((id) => id.startsWith('langbai_lora_'));
  if (loraNodeIds.length === 0) return prompt;

  const cloned: ComfyApiPrompt = JSON.parse(JSON.stringify(prompt));
  const loraSet = new Set(loraNodeIds);

  const resolveUpstream = (ref: [string, number]): [string, number] => {
    let cur: [string, number] = ref;
    const visited = new Set<string>();
    while (loraSet.has(cur[0]) && !visited.has(cur[0])) {
      visited.add(cur[0]);
      const node = cloned[cur[0]];
      const key = cur[1] === 1 ? 'clip' : 'model';
      const up = node?.inputs?.[key];
      if (isLinkValue(up)) {
        cur = up;
      } else {
        break;
      }
    }
    return cur;
  };

  for (const [nodeId, node] of Object.entries(cloned)) {
    if (loraSet.has(nodeId) || !node.inputs) continue;
    for (const [k, v] of Object.entries(node.inputs)) {
      if (isLinkValue(v) && loraSet.has(v[0])) {
        node.inputs[k] = resolveUpstream(v);
      }
    }
  }

  for (const id of loraNodeIds) {
    delete cloned[id];
  }
  return cloned;
}

const MODEL_LOADER_CLASSES = new Set([
  'UNETLoader',
  'UnetLoaderGGUF',
  'CheckpointLoaderSimple',
  'CheckpointLoader',
  'CheckpointLoaderNF4',
  'DiffusionModelLoaderKJ',
]);

const CLIP_LOADER_CLASSES = new Set([
  'CLIPLoader',
  'CLIPLoaderGGUF',
  'DualCLIPLoader',
  'DualCLIPLoaderGGUF',
  'TripleCLIPLoader',
  'QuadrupleCLIPLoader',
]);

/**
 * Dynamically injects enabled LoRA stack nodes into a ComfyUI API prompt graph
 * right before submission — zero manual node wiring required!
 */
export function injectLoraStack(
  prompt: ComfyApiPrompt,
  loraStack?: LoraStackItem[],
): ComfyApiPrompt {
  const cleanBase = stripInjectedLoraStack(prompt);
  const activeLoras = (loraStack ?? []).filter((l) => l.enabled && l.name.trim());
  if (activeLoras.length === 0) return cleanBase;

  const cloned: ComfyApiPrompt = JSON.parse(JSON.stringify(cleanBase));
  let modelSource: [string, number] | null = null;
  let clipSource: [string, number] | null = null;

  for (const [nodeId, node] of Object.entries(cloned)) {
    const ct = node.class_type;
    if (!modelSource && (MODEL_LOADER_CLASSES.has(ct) || ct.startsWith('CheckpointLoader'))) {
      modelSource = [nodeId, 0];
      if (ct.startsWith('CheckpointLoader')) clipSource = [nodeId, 1];
    }
    if (!clipSource && CLIP_LOADER_CLASSES.has(ct)) {
      clipSource = [nodeId, 0];
    }
  }
  if (!modelSource) return cloned;

  const origModel = modelSource;
  const origClip = clipSource;
  let curModel: [string, number] = origModel;
  let curClip: [string, number] | null = origClip;

  const injectedIds = new Set<string>();
  activeLoras.forEach((lora, idx) => {
    const newId = `langbai_lora_${idx + 1}`;
    injectedIds.add(newId);
    if (curClip) {
      cloned[newId] = {
        class_type: 'LoraLoader',
        inputs: {
          lora_name: lora.name.trim(),
          strength_model: lora.strengthModel,
          strength_clip: lora.strengthClip,
          model: curModel,
          clip: curClip,
        },
        _meta: { title: `LoRA #${idx + 1}: ${lora.name}` },
      };
      curModel = [newId, 0];
      curClip = [newId, 1];
    } else {
      cloned[newId] = {
        class_type: 'LoraLoaderModelOnly',
        inputs: {
          lora_name: lora.name.trim(),
          strength_model: lora.strengthModel,
          model: curModel,
        },
        _meta: { title: `LoRA #${idx + 1}: ${lora.name}` },
      };
      curModel = [newId, 0];
    }
  });

  // Rewire all downstream consumers of the original model & clip outputs to the tail of the LoRA chain
  for (const [nodeId, node] of Object.entries(cloned)) {
    if (injectedIds.has(nodeId) || !node.inputs) continue;
    for (const [k, v] of Object.entries(node.inputs)) {
      if (Array.isArray(v) && v.length === 2) {
        if (v[0] === origModel[0] && v[1] === origModel[1]) {
          node.inputs[k] = curModel;
        } else if (origClip && curClip && v[0] === origClip[0] && v[1] === origClip[1]) {
          node.inputs[k] = curClip;
        }
      }
    }
  }

  return cloned;
}

const WIDGET_TYPES = new Set(['INT', 'FLOAT', 'STRING', 'BOOLEAN', 'COMBO']);
const CONTROL_AFTER_GENERATE_VALUES = new Set(['fixed', 'increment', 'decrement', 'randomize']);

function isWidgetInputSpec(spec: ComfyInputSpec | undefined): boolean {
  if (!spec) return false;
  const cfg = spec[1] && typeof spec[1] === 'object' ? (spec[1] as Record<string, unknown>) : {};
  if (cfg.forceInput === true) return false;
  if (Array.isArray(spec[0])) return true;
  if (typeof spec[0] === 'string') return WIDGET_TYPES.has(spec[0]);
  return false;
}

/**
 * Converts a ComfyUI UI-format workflow (with `nodes` array & `links`) into
 * an API prompt graph best-effort, or passes through an existing API prompt.
 */
export function normalizeWorkflowJson(
  raw: unknown,
  objectInfo?: ComfyObjectInfo
): { prompt: ComfyApiPrompt; sourceFormat: 'api' | 'ui-converted'; needsCompile?: boolean } {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid workflow JSON: expected an object.');
  }

  const obj = raw as Record<string, unknown>;

  // Already ComfyUI API format? (Keys are node IDs with `class_type` and `inputs`)
  const values = Object.values(obj);
  const looksLikeApi =
    !Array.isArray(obj.nodes) &&
    values.length > 0 &&
    values.every(
      (v) =>
        v &&
        typeof v === 'object' &&
        typeof (v as Record<string, unknown>).class_type === 'string'
    );

  if (looksLikeApi) {
    return { prompt: obj as ComfyApiPrompt, sourceFormat: 'api' };
  }

  // ComfyUI UI Graph format (`{ nodes: [...], links: [...] }`)
  if (Array.isArray(obj.nodes)) {
    const rawNodes = obj.nodes as Array<Record<string, unknown>>;
    const linksMap = new Map<number, [string, number]>();
    if (Array.isArray(obj.links)) {
      for (const link of obj.links) {
        if (Array.isArray(link) && link.length >= 4) {
          const linkId = Number(link[0]);
          const originNodeId = String(link[1]);
          const originSlot = Number(link[2]);
          linksMap.set(linkId, [originNodeId, originSlot]);
        }
      }
    }

    const mutedIds = new Set<string>();
    const rerouteIds = new Set<string>();
    const bypassNodes = new Map<string, Record<string, unknown>>();
    const rerouteUpstream = new Map<string, [string, number]>();

    for (const rn of rawNodes) {
      const id = String(rn.id);
      const type = String(rn.type || '');
      const mode = Number(rn.mode ?? 0);
      if (mode === 2) {
        mutedIds.add(id);
        continue;
      }
      if (mode === 4) {
        bypassNodes.set(id, rn);
      }
      if (type === 'Reroute') {
        rerouteIds.add(id);
        if (Array.isArray(rn.inputs)) {
          const firstInput = rn.inputs[0] as Record<string, unknown> | undefined;
          if (firstInput && typeof firstInput.link === 'number' && linksMap.has(firstInput.link)) {
            rerouteUpstream.set(id, linksMap.get(firstInput.link)!);
          }
        }
      }
    }

    const resolveRef = (initial: [string, number] | undefined): [string, number] | undefined => {
      let cur = initial;
      const visited = new Set<string>();
      while (cur) {
        const [nodeId, outSlot] = cur;
        if (visited.has(nodeId)) return undefined; // cycle
        visited.add(nodeId);

        if (mutedIds.has(nodeId)) return undefined;

        if (rerouteIds.has(nodeId)) {
          const up = rerouteUpstream.get(nodeId);
          if (!up) return undefined; // dangling Reroute with no upstream
          cur = up;
          continue;
        }

        const bypassed = bypassNodes.get(nodeId);
        if (bypassed) {
          // Pass-through: match output slot type to first connected input of same type (or fallback to slot index)
          const outputs = Array.isArray(bypassed.outputs) ? (bypassed.outputs as Array<Record<string, unknown>>) : [];
          const inputs = Array.isArray(bypassed.inputs) ? (bypassed.inputs as Array<Record<string, unknown>>) : [];
          const outType = outputs[outSlot]?.type;
          const matchingInput =
            (outType ? inputs.find((inp) => inp.type === outType && typeof inp.link === 'number') : undefined) ||
            (typeof inputs[outSlot]?.link === 'number' ? inputs[outSlot] : undefined) ||
            inputs.find((inp) => typeof inp.link === 'number');
          if (matchingInput && typeof matchingInput.link === 'number' && linksMap.has(matchingInput.link)) {
            cur = linksMap.get(matchingInput.link)!;
            continue;
          }
          return undefined;
        }

        return cur;
      }
      return undefined;
    };

    const resolveLink = (linkId: number): [string, number] | undefined => {
      return resolveRef(linksMap.get(linkId));
    };

    let needsCompile = false;
    const prompt: ComfyApiPrompt = {};
    for (const rawNode of rawNodes) {
      const nodeId = String(rawNode.id);
      const classType = String(rawNode.type || 'UnknownNode');
      const mode = Number(rawNode.mode ?? 0);

      // Skip visual-only, muted (mode=2), and bypassed (mode=4) nodes
      if (
        mode === 2 ||
        mode === 4 ||
        classType === 'Note' ||
        classType === 'Reroute' ||
        classType === 'MarkdownNote'
      ) {
        continue;
      }

      const inputs: Record<string, unknown> = {};
      const connectedNames = new Set<string>();

      if (Array.isArray(rawNode.inputs)) {
        for (const inp of rawNode.inputs as Array<Record<string, unknown>>) {
          const name = String(inp.name);
          const linkId = inp.link;
          if (typeof linkId === 'number') {
            const resolved = resolveLink(linkId);
            if (resolved) {
              inputs[name] = resolved;
              connectedNames.add(name);
            }
          }
        }
      }

      const rawWidgets = rawNode.widgets_values;
      const schema = objectInfo?.[classType];

      if (rawWidgets && typeof rawWidgets === 'object' && !Array.isArray(rawWidgets)) {
        // Object-shaped widgets_values (e.g. VHS_VideoCombine, rgthree)
        for (const [k, v] of Object.entries(rawWidgets as Record<string, unknown>)) {
          if (!connectedNames.has(k)) {
            inputs[k] = v;
          }
        }
      } else {
        const widgets = Array.isArray(rawWidgets) ? rawWidgets : [];
        if (schema) {
          const allInputEntries: Array<[string, ComfyInputSpec]> = [
            ...Object.entries(schema.input?.required ?? {}),
            ...Object.entries(schema.input?.optional ?? {}),
          ];
          const widgetEntries = allInputEntries.filter(([, spec]) => isWidgetInputSpec(spec));

          let wi = 0;
          for (const [key] of widgetEntries) {
            if (wi >= widgets.length) break;
            if (connectedNames.has(key)) {
              // Widget was converted to a linked input; LiteGraph still serializes its placeholder slot
              wi++;
              if (
                (key === 'seed' || key === 'noise_seed') &&
                typeof widgets[wi] === 'string' &&
                CONTROL_AFTER_GENERATE_VALUES.has(widgets[wi] as string)
              ) {
                wi++;
              }
              continue;
            }
            inputs[key] = widgets[wi++];
            // ComfyUI UI adds a hidden "control_after_generate" widget right after seed
            if (
              (key === 'seed' || key === 'noise_seed') &&
              typeof widgets[wi] === 'string' &&
              CONTROL_AFTER_GENERATE_VALUES.has(widgets[wi] as string)
            ) {
              wi++;
            }
          }
        } else {
          if (widgets.length > 0) needsCompile = true;
          widgets.forEach((val, idx) => {
            inputs[`param_${idx}`] = val;
          });
        }
      }

      prompt[nodeId] = {
        class_type: classType,
        inputs,
        _meta: {
          title: typeof rawNode.title === 'string' ? rawNode.title : classType,
        },
      };
    }

    // Final sanity pass: drop any dangling links pointing to omitted nodes
    for (const node of Object.values(prompt)) {
      for (const [k, v] of Object.entries(node.inputs)) {
        if (isLinkValue(v) && !prompt[v[0]]) {
          delete node.inputs[k];
        }
      }
    }

    return { prompt, sourceFormat: 'ui-converted', needsCompile };
  }

  throw new Error('Unrecognized ComfyUI workflow format. Please export as API format or standard ComfyUI JSON.');
}

/**
 * Applies partial parameter updates (from UI or MCP Agent) onto a cloned ComfyApiPrompt.
 * Supports keys in `nodeId.inputKey` format OR friendly aliases like `prompt`, `negative`, `steps`, `cfg`, `seed`, `width`, `height`.
 */
export function applyParamOverrides(
  basePrompt: ComfyApiPrompt,
  overrides: Record<string, unknown>,
  schema?: CompiledWorkflowSchema
): ComfyApiPrompt {
  const cloned: ComfyApiPrompt = JSON.parse(JSON.stringify(basePrompt));

  for (const [rawKey, value] of Object.entries(overrides)) {
    if (value === undefined) continue;

    // 1. Direct `nodeId.inputKey` match
    if (rawKey.includes('.')) {
      const dotIdx = rawKey.indexOf('.');
      const nodeId = rawKey.slice(0, dotIdx);
      const inputKey = rawKey.slice(dotIdx + 1);
      if (cloned[nodeId]?.inputs) {
        cloned[nodeId].inputs[inputKey] = value;
        continue;
      }
    }

    // 2. Semantic alias resolution for ergonomic MCP Agent calls
    if (schema) {
      const lower = rawKey.toLowerCase();
      let matched: CompiledParam | undefined;

      if (lower === 'prompt' || lower === 'positive_prompt' || lower === 'positive') {
        matched = schema.groups.prompt.find((p) => p.controlType === 'prompt');
      } else if (lower === 'negative_prompt' || lower === 'negative') {
        matched = schema.groups.prompt.find((p) => p.controlType === 'negative-prompt');
      } else {
        const all = Object.values(schema.groups).flat();
        matched =
          all.find((p) => p.inputKey.toLowerCase() === lower) ||
          all.find((p) => p.label.toLowerCase() === lower);
      }

      if (matched && cloned[matched.nodeId]?.inputs) {
        cloned[matched.nodeId].inputs[matched.inputKey] = value;
      }
    }
  }

  return cloned;
}

/**
 * Cross-checks all node `class_type`s in a workflow against the live ComfyUI
 * `/object_info` registry to detect missing custom nodes BEFORE execution fails.
 */
export function detectMissingNodes(
  prompt: ComfyApiPrompt,
  objectInfo?: ComfyObjectInfo
): MissingNodeReport[] {
  if (!objectInfo || Object.keys(objectInfo).length === 0) {
    return [];
  }

  const missingMap = new Map<string, { nodeIds: string[]; titles: string[] }>();

  for (const [nodeId, node] of Object.entries(prompt)) {
    if (!node?.class_type) continue;
    if (!Object.prototype.hasOwnProperty.call(objectInfo, node.class_type)) {
      const existing = missingMap.get(node.class_type) ?? { nodeIds: [], titles: [] };
      existing.nodeIds.push(nodeId);
      existing.titles.push(node._meta?.title || node.class_type);
      missingMap.set(node.class_type, existing);
    }
  }

  return Array.from(missingMap.entries()).map(([classType, info]) => ({
    classType,
    nodeIds: info.nodeIds,
    titles: info.titles,
    githubSearchUrl: `https://github.com/search?q=${encodeURIComponent(`"ComfyUI" "${classType}"`)}&type=code`,
  }));
}

