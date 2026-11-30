export type InstanceType = 'local-managed' | 'local-external' | 'remote' | 'colab';

export type InstanceStatus = 'online' | 'offline' | 'starting' | 'installing' | 'updating' | 'error';

export interface ColabConfig {
  bridgeUrl?: string;
  apiToken?: string;
  totalCredits: number;
  initialUsedCredits: number;
  hourlyCreditRate: number; // e.g., T4: 1.96, L4: 4.82, A100: 13.08
  gpuTier: 'T4' | 'L4' | 'V100' | 'A100-40GB' | 'A100-80GB' | 'TPU-v2' | 'Custom';
  autoShutdownThresholdCredits?: number;
  simulateIfDisconnected?: boolean;
}

export interface ComfyInstance {
  id: string;
  name: string;
  type: InstanceType;
  url: string;
  authHeader?: string;
  localPath?: string;
  pythonPath?: string;
  launchArgs?: string[];
  status: InstanceStatus;
  latencyMs?: number;
  comfyVersion?: string;
  lastChecked?: number;
  colab?: ColabConfig;
}

export interface ColabDownloadTask {
  id: string;
  filename: string;
  targetDir: string; // checkpoints, loras, vae, controlnet, etc.
  url: string;
  progress: number; // 0-100
  downloadedBytes: number;
  totalBytes: number;
  speedMbps: number;
  etaSeconds: number;
  status: 'queued' | 'downloading' | 'completed' | 'failed';
  error?: string;
}

export interface ColabTelemetry {
  instanceId: string;
  connected: boolean;
  simulated: boolean;
  runtimeActive: boolean;
  startedAt: number;
  uptimeSeconds: number;
  gpuName: string;
  gpuVramTotalGb: number;
  gpuVramUsedGb: number;
  gpuUtilPercent: number;
  systemRamTotalGb: number;
  systemRamUsedGb: number;
  diskTotalGb: number;
  diskUsedGb: number;
  gpuTier: string;
  hourlyCreditRate: number;
  consumedCredits: number;
  remainingCredits: number;
  totalCredits: number;
  estimatedRemainingHours: number;
  downloads: ColabDownloadTask[];
  lastHeartbeat: number;
}

export interface GpuTelemetry {
  index: number;
  name: string;
  utilizationPercent: number;
  vramUsedMb: number;
  vramTotalMb: number;
  temperatureC?: number;
  powerDrawW?: number;
  powerLimitW?: number;
}

export interface SystemTelemetry {
  timestamp: number;
  platform: string;
  hostname: string;
  cpuModel: string;
  cpuCores: number;
  cpuUsagePercent: number;
  ramUsedGb: number;
  ramTotalGb: number;
  diskFreeGb: number;
  diskTotalGb: number;
  gpus: GpuTelemetry[];
  remoteComfyStats?: {
    comfyuiVersion?: string;
    pytorchVersion?: string;
    devices: Array<{
      name: string;
      type: string;
      vramTotalMb: number;
      vramFreeMb: number;
      torchVramTotalMb: number;
      torchVramFreeMb: number;
    }>;
  };
}

// ComfyUI /object_info schema types
export type ComfyInputSpec =
  | [string[], Record<string, unknown>?] // COMBO
  | [string, Record<string, unknown>?];  // INT, FLOAT, STRING, BOOLEAN, MODEL, IMAGE, etc.

export interface ComfyNodeSchema {
  input: {
    required?: Record<string, ComfyInputSpec>;
    optional?: Record<string, ComfyInputSpec>;
    hidden?: Record<string, unknown>;
  };
  output?: string[];
  output_name?: string[];
  name: string;
  display_name?: string;
  description?: string;
  category?: string;
  python_module?: string;
  output_node?: boolean;
}

export type ComfyObjectInfo = Record<string, ComfyNodeSchema>;

// ComfyUI API Prompt Format
export interface ComfyApiNode {
  class_type: string;
  inputs: Record<string, unknown>;
  _meta?: {
    title?: string;
  };
}

export type ComfyApiPrompt = Record<string, ComfyApiNode>;

// Semantic UI Compilation Types
export type SemanticGroupId =
  | 'prompt'
  | 'models'
  | 'canvas'
  | 'sampling'
  | 'plugins';

export type WidgetControlType =
  | 'prompt'
  | 'negative-prompt'
  | 'text'
  | 'number-slider'
  | 'number-input'
  | 'seed'
  | 'select'
  | 'toggle'
  | 'media-upload'
  | 'json-fallback';

export interface CompiledParam {
  id: string; // `${nodeId}.${inputKey}`
  nodeId: string;
  nodeClass: string;
  nodeTitle: string;
  nodeCategory: string;
  isCustomNode: boolean;
  pluginPack: string;
  inputKey: string;
  label: string;
  group: SemanticGroupId;
  controlType: WidgetControlType;
  value: unknown;
  defaultValue?: unknown;
  min?: number;
  max?: number;
  step?: number;
  options?: string[];
  multiline?: boolean;
  tooltip?: string;
  pinned: boolean; // Shown in Focus Mode
  priority: number; // Higher = shown earlier
}

export interface CompiledNodeSummary {
  nodeId: string;
  classType: string;
  title: string;
  category: string;
  isCustomNode: boolean;
  pluginPack: string;
  linkedInputs: Array<{ key: string; fromNodeId: string; fromSlot: number }>;
  params: CompiledParam[];
}

export interface CompiledWorkflowSchema {
  workflowId: string;
  name: string;
  description: string;
  groups: Record<SemanticGroupId, CompiledParam[]>;
  pinnedParams: CompiledParam[];
  nodes: CompiledNodeSummary[];
  customNodePacks: string[];
  totalNodes: number;
  totalExposedParams: number;
}

export type SeedPolicy = 'randomize' | 'fixed' | 'increment';

export interface LoraStackItem {
  id: string;
  name: string;
  strengthModel: number;
  strengthClip: number;
  enabled: boolean;
}

export interface WorkflowRecord {
  id: string;
  name: string;
  description: string;
  tags: string[];
  createdAt: number;
  updatedAt: number;
  prompt: ComfyApiPrompt;
  pinnedParamIds: string[]; // User-customized pins for Focus Mode
  seedPolicy?: SeedPolicy;
  loraStack?: LoraStackItem[];
  sourceFormat: 'api' | 'ui-converted';
  rawUiGraph?: unknown;
  needsCompile?: boolean;
}

export interface ExecutionJob {
  id: string;
  promptId?: string;
  workflowId: string;
  workflowName: string;
  instanceId: string;
  triggeredBy: 'user' | 'mcp-agent';
  status: 'queued' | 'running' | 'completed' | 'failed' | 'interrupted';
  progress: number; // 0-100
  currentNode?: string;
  currentNodeTitle?: string;
  currentStep?: number;
  maxSteps?: number;
  startedAt: number;
  finishedAt?: number;
  durationMs?: number;
  favorite?: boolean;
  sweepLabel?: string;
  promptSnapshot?: ComfyApiPrompt;
  basePromptSnapshot?: ComfyApiPrompt;
  loraStackSnapshot?: LoraStackItem[];
  paramsSummary?: Array<{ id: string; label: string; value: string }>;
  outputs: Array<{
    filename: string;
    subfolder: string;
    type: string;
    url: string;
    mediaType: 'image' | 'video' | 'audio' | 'file';
  }>;
  error?: string;
}

export interface MissingNodeReport {
  classType: string;
  nodeIds: string[];
  titles: string[];
  githubSearchUrl: string;
  repoUrl?: string;
  packTitle?: string;
}

export interface ExtraModelPathEntry {
  id: string;
  name: string;
  basePath: string;
  enabled: boolean;
}

export interface KernelSettings {
  useCnMirror: boolean;
  hfMirrorUrl: string;
  gitMirrorPrefix: string;
  vramMode: 'auto' | 'highvram' | 'normalvram' | 'medvram' | 'lowvram';
  fp16Vae: boolean;
  cpuVae: boolean;
  previewMethod: 'auto' | 'latent2rgb' | 'taesd' | 'none';
  extraModelPaths: ExtraModelPathEntry[];
}

export interface McpActivityEvent {
  id: string;
  timestamp: number;
  toolName: string;
  argsSummary: string;
  status: 'running' | 'success' | 'error';
  durationMs?: number;
  resultSummary?: string;
}

export interface KernelTaskProgress {
  taskId: string;
  action: 'install' | 'update-core' | 'update-nodes' | 'install-node' | 'repair-deps';
  status: 'running' | 'completed' | 'failed';
  progress: number;
  logs: string[];
  startedAt: number;
  finishedAt?: number;
}
