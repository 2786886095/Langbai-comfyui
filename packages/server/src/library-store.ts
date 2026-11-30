import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export interface PromptPresetItem {
  id: string;
  name: string;
  category: string;
  prompt: string;
  updatedAt: string;
}

export interface StylePresetItem {
  id: string;
  name: string;
  modelFamily: string;
  positive: string;
  negative: string;
  coverUrl?: string;
  sampleUrls?: string[];
  favorite: boolean;
  updatedAt: string;
}

export interface WorkGroupItem {
  id: string;
  name: string;
  createdAt: string;
}

export interface WorkMetaEntry {
  favorite?: boolean;
  groupId?: string;
  customName?: string;
}

export interface ExternalMcpServerItem {
  id: string;
  name: string;
  transport: 'http' | 'sse' | 'stdio';
  endpoint: string;
  enabled: boolean;
}

export interface ResolutionPresetItem {
  id: string;
  label: string;
  w: number;
  h: number;
  builtin?: boolean;
}

export interface AppConfigState {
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
  network: {
    proxyUrl: string;
    outputDir: string;
    filenamePrefix: string;
    closeAction: 'ask' | 'tray' | 'quit';
    gelbooruUserId?: string;
    gelbooruApiKey?: string;
  };
  resolutionPresets: ResolutionPresetItem[];
}

export interface LibraryState {
  positivePresets: PromptPresetItem[];
  negativePresets: PromptPresetItem[];
  stylePresets: StylePresetItem[];
  workGroups: WorkGroupItem[];
  workMeta: Record<string, WorkMetaEntry>;
  externalMcpServers: ExternalMcpServerItem[];
  appConfig: AppConfigState;
}

export const DEFAULT_RESOLUTION_PRESETS: ResolutionPresetItem[] = [
  { id: 'res-1-1', label: '1:1 正方形', w: 1024, h: 1024, builtin: true },
  { id: 'res-2-3', label: '2:3 竖版插画', w: 832, h: 1216, builtin: true },
  { id: 'res-3-2', label: '3:2 横版插画', w: 1216, h: 832, builtin: true },
  { id: 'res-3-4', label: '3:4 竖版人像', w: 896, h: 1152, builtin: true },
  { id: 'res-4-3', label: '4:3 横版构图', w: 1152, h: 896, builtin: true },
  { id: 'res-16-9', label: '16:9 宽屏壁纸', w: 1344, h: 768, builtin: true },
  { id: 'res-9-16', label: '9:16 手机竖屏', w: 768, h: 1344, builtin: true },
  { id: 'res-21-9', label: '21:9 电影宽银幕', w: 1536, h: 640, builtin: true },
];

export const DEFAULT_APP_CONFIG: AppConfigState = {
  ui: {
    theme: 'dark',
    fontScale: 'md',
    fontWeight: '500',
    fontFamily: 'noto',
    density: 'comfortable',
    animationsEnabled: true,
    autoCompare: false,
  },
  sound: {
    enabled: true,
    preset: 'chime',
    volume: 0.65,
    backgroundOnly: false,
  },
  translateApi: {
    provider: 'google',
    baseUrl: '',
    apiKey: '',
    model: 'gpt-4o-mini',
  },
  network: {
    proxyUrl: '',
    outputDir: '',
    filenamePrefix: 'Langbai',
    closeAction: 'ask',
  },
  resolutionPresets: DEFAULT_RESOLUTION_PRESETS,
};

const DEFAULT_LIBRARY: LibraryState = {
  positivePresets: [
    {
      id: 'pos-masterpiece',
      name: '通用高清起手',
      category: '画质',
      prompt: 'masterpiece, best quality, ultra-detailed, crisp focus, rich lighting',
      updatedAt: '2026-11-26T00:00:00.000Z',
    },
    {
      id: 'pos-cinematic',
      name: '电影感人像光影',
      category: '光影',
      prompt: 'cinematic lighting, soft rim light, shallow depth of field, 85mm lens, film grain',
      updatedAt: '2026-11-26T00:00:00.000Z',
    },
  ],
  negativePresets: [
    {
      id: 'neg-standard',
      name: '通用安全负面词',
      category: '通用',
      prompt: 'lowres, bad anatomy, bad hands, text, error, missing fingers, extra digit, cropped, worst quality, low quality, jpeg artifacts, signature, watermark, blurry',
      updatedAt: '2026-11-26T00:00:00.000Z',
    },
    {
      id: 'neg-anime',
      name: '二次元精细负面词',
      category: '二次元',
      prompt: 'lowres, bad anatomy, bad hands, multiple views, 3d, realistic, photo, worst quality, low quality, blurry, watermark, artist name, extra limbs, fused fingers',
      updatedAt: '2026-11-26T00:00:00.000Z',
    },
  ],
  stylePresets: [
    {
      id: 'style-cel-anime',
      name: '清透赛璐璐动画风',
      modelFamily: 'SDXL / Illustrious',
      positive: 'anime style, cel shading, clean lineart, vibrant colors, crisp highlights',
      negative: '3d, photorealistic, muddy colors, sketch, noisy',
      favorite: true,
      updatedAt: '2026-11-26T00:00:00.000Z',
    },
    {
      id: 'style-flux-editorial',
      name: 'Flux 胶片人像杂志风',
      modelFamily: 'Flux',
      positive: 'editorial photography, medium format film, natural skin texture, warm window light, Kodak Portra 400',
      negative: 'plastic skin, oversaturated, cgi, cartoon',
      favorite: false,
      updatedAt: '2026-11-26T00:00:00.000Z',
    },
  ],
  workGroups: [
    { id: 'grp-featured', name: '精选成片', createdAt: '2026-11-26T00:00:00.000Z' },
    { id: 'grp-drafts', name: '草图抽卡', createdAt: '2026-11-26T00:00:00.000Z' },
  ],
  workMeta: {},
  externalMcpServers: [],
  appConfig: DEFAULT_APP_CONFIG,
};

export class LibraryStore {
  private readonly filePath: string;
  private state: LibraryState;

  constructor(dataDir: string) {
    this.filePath = path.join(dataDir, 'library-state.json');
    this.state = this.load();
  }

  private load(): LibraryState {
    try {
      if (fs.existsSync(this.filePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf-8')) as Partial<LibraryState>;
        return {
          positivePresets: parsed.positivePresets ?? DEFAULT_LIBRARY.positivePresets,
          negativePresets: parsed.negativePresets ?? DEFAULT_LIBRARY.negativePresets,
          stylePresets: parsed.stylePresets ?? DEFAULT_LIBRARY.stylePresets,
          workGroups: parsed.workGroups ?? DEFAULT_LIBRARY.workGroups,
          workMeta: parsed.workMeta ?? {},
          externalMcpServers: parsed.externalMcpServers ?? [],
          appConfig: {
            ui: { ...DEFAULT_APP_CONFIG.ui, ...(parsed.appConfig?.ui ?? {}) },
            sound: { ...DEFAULT_APP_CONFIG.sound, ...(parsed.appConfig?.sound ?? {}) },
            translateApi: { ...DEFAULT_APP_CONFIG.translateApi, ...(parsed.appConfig?.translateApi ?? {}) },
            network: { ...DEFAULT_APP_CONFIG.network, ...(parsed.appConfig?.network ?? {}) },
            resolutionPresets:
              Array.isArray(parsed.appConfig?.resolutionPresets) && parsed.appConfig.resolutionPresets.length > 0
                ? parsed.appConfig.resolutionPresets
                : DEFAULT_RESOLUTION_PRESETS,
          },
        };
      }
    } catch {
      try {
        if (fs.existsSync(this.filePath)) {
          fs.copyFileSync(this.filePath, `${this.filePath}.corrupt.${Date.now()}`);
        }
      } catch {
        // ignore backup error
      }
    }
    return structuredClone(DEFAULT_LIBRARY);
  }

  private save(): void {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      const tmp = `${this.filePath}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2), 'utf-8');
      fs.renameSync(tmp, this.filePath);
    } catch (err) {
      console.error('[library-store] Failed to persist library state:', err);
    }
  }

  getState(): LibraryState {
    return this.state;
  }

  upsertPositivePreset(input: Partial<PromptPresetItem> & { name: string; prompt: string }): PromptPresetItem {
    const now = new Date().toISOString();
    if (input.id) {
      const idx = this.state.positivePresets.findIndex((p) => p.id === input.id);
      if (idx >= 0) {
        const prev = this.state.positivePresets[idx];
        this.state.positivePresets[idx] = {
          ...prev,
          name: input.name.trim() || prev.name,
          prompt: input.prompt,
          category: input.category?.trim() || prev.category,
          updatedAt: now,
        };
        this.save();
        return this.state.positivePresets[idx];
      }
    }
    const item: PromptPresetItem = {
      id: input.id || `pos-${randomUUID().slice(0, 8)}`,
      name: input.name.trim(),
      category: input.category?.trim() || '自定义',
      prompt: input.prompt,
      updatedAt: now,
    };
    this.state.positivePresets.unshift(item);
    this.save();
    return item;
  }

  deletePositivePreset(id: string): boolean {
    const before = this.state.positivePresets.length;
    this.state.positivePresets = this.state.positivePresets.filter((p) => p.id !== id);
    if (this.state.positivePresets.length !== before) {
      this.save();
      return true;
    }
    return false;
  }

  upsertNegativePreset(input: Partial<PromptPresetItem> & { name: string; prompt: string }): PromptPresetItem {
    const now = new Date().toISOString();
    if (input.id) {
      const idx = this.state.negativePresets.findIndex((p) => p.id === input.id);
      if (idx >= 0) {
        this.state.negativePresets[idx] = { ...this.state.negativePresets[idx], ...input, updatedAt: now };
        this.save();
        return this.state.negativePresets[idx];
      }
    }
    const item: PromptPresetItem = {
      id: input.id || `neg-${randomUUID().slice(0, 8)}`,
      name: input.name.trim(),
      category: input.category?.trim() || '自定义',
      prompt: input.prompt,
      updatedAt: now,
    };
    this.state.negativePresets.unshift(item);
    this.save();
    return item;
  }

  deleteNegativePreset(id: string): boolean {
    const before = this.state.negativePresets.length;
    this.state.negativePresets = this.state.negativePresets.filter((p) => p.id !== id);
    if (this.state.negativePresets.length !== before) {
      this.save();
      return true;
    }
    return false;
  }

  upsertStylePreset(input: Partial<StylePresetItem> & { name: string; positive: string }): StylePresetItem {
    const now = new Date().toISOString();
    if (input.id) {
      const idx = this.state.stylePresets.findIndex((p) => p.id === input.id);
      if (idx >= 0) {
        this.state.stylePresets[idx] = { ...this.state.stylePresets[idx], ...input, updatedAt: now };
        this.save();
        return this.state.stylePresets[idx];
      }
    }
    const item: StylePresetItem = {
      id: input.id || `style-${randomUUID().slice(0, 8)}`,
      name: input.name.trim(),
      modelFamily: input.modelFamily?.trim() || '通用',
      positive: input.positive,
      negative: input.negative ?? '',
      coverUrl: input.coverUrl,
      sampleUrls: input.sampleUrls ?? [],
      favorite: Boolean(input.favorite),
      updatedAt: now,
    };
    this.state.stylePresets.unshift(item);
    this.save();
    return item;
  }

  deleteStylePreset(id: string): boolean {
    const before = this.state.stylePresets.length;
    this.state.stylePresets = this.state.stylePresets.filter((p) => p.id !== id);
    if (this.state.stylePresets.length !== before) {
      this.save();
      return true;
    }
    return false;
  }

  createWorkGroup(name: string): WorkGroupItem {
    const group: WorkGroupItem = {
      id: `grp-${randomUUID().slice(0, 8)}`,
      name: name.trim() || '未命名分组',
      createdAt: new Date().toISOString(),
    };
    this.state.workGroups.push(group);
    this.save();
    return group;
  }

  renameWorkGroup(id: string, name: string): WorkGroupItem | null {
    const g = this.state.workGroups.find((x) => x.id === id);
    if (!g) return null;
    g.name = name.trim() || g.name;
    this.save();
    return g;
  }

  deleteWorkGroup(id: string): boolean {
    const before = this.state.workGroups.length;
    this.state.workGroups = this.state.workGroups.filter((g) => g.id !== id);
    if (this.state.workGroups.length !== before) {
      for (const meta of Object.values(this.state.workMeta)) {
        if (meta.groupId === id) delete meta.groupId;
      }
      this.save();
      return true;
    }
    return false;
  }

  updateWorkMeta(jobId: string, patch: Partial<WorkMetaEntry>): WorkMetaEntry {
    const cur = this.state.workMeta[jobId] ?? {};
    const next: WorkMetaEntry = { ...cur, ...patch };
    if (patch.groupId === '') delete next.groupId;
    this.state.workMeta[jobId] = next;
    this.save();
    return next;
  }

  upsertExternalMcpServer(input: Partial<ExternalMcpServerItem> & { name: string; endpoint: string }): ExternalMcpServerItem {
    if (input.id) {
      const idx = this.state.externalMcpServers.findIndex((s) => s.id === input.id);
      if (idx >= 0) {
        this.state.externalMcpServers[idx] = { ...this.state.externalMcpServers[idx], ...input };
        this.save();
        return this.state.externalMcpServers[idx];
      }
    }
    const item: ExternalMcpServerItem = {
      id: input.id || `mcp-${randomUUID().slice(0, 8)}`,
      name: input.name.trim(),
      transport: input.transport ?? 'http',
      endpoint: input.endpoint.trim(),
      enabled: input.enabled ?? true,
    };
    this.state.externalMcpServers.push(item);
    this.save();
    return item;
  }

  deleteExternalMcpServer(id: string): boolean {
    const before = this.state.externalMcpServers.length;
    this.state.externalMcpServers = this.state.externalMcpServers.filter((s) => s.id !== id);
    if (this.state.externalMcpServers.length !== before) {
      this.save();
      return true;
    }
    return false;
  }

  getAppConfig(): AppConfigState {
    return this.state.appConfig;
  }

  updateAppConfig(patch: {
    ui?: Partial<AppConfigState['ui']>;
    sound?: Partial<AppConfigState['sound']>;
    translateApi?: Partial<AppConfigState['translateApi']>;
    network?: Partial<AppConfigState['network']>;
    resolutionPresets?: ResolutionPresetItem[];
  }): AppConfigState {
    if (patch.ui) this.state.appConfig.ui = { ...this.state.appConfig.ui, ...patch.ui };
    if (patch.sound) this.state.appConfig.sound = { ...this.state.appConfig.sound, ...patch.sound };
    if (patch.translateApi) {
      this.state.appConfig.translateApi = { ...this.state.appConfig.translateApi, ...patch.translateApi };
    }
    if (patch.network) {
      this.state.appConfig.network = { ...this.state.appConfig.network, ...patch.network };
    }
    if (Array.isArray(patch.resolutionPresets)) {
      this.state.appConfig.resolutionPresets = patch.resolutionPresets;
    }
    this.save();
    return this.state.appConfig;
  }

  addResolutionPreset(input: { label: string; w: number; h: number }): ResolutionPresetItem[] {
    const w = Math.max(64, Math.min(8192, Math.round(Number(input.w) || 1024)));
    const h = Math.max(64, Math.min(8192, Math.round(Number(input.h) || 1024)));
    const item: ResolutionPresetItem = {
      id: `res-${randomUUID().slice(0, 8)}`,
      label: input.label.trim() || `${w}×${h}`,
      w,
      h,
    };
    this.state.appConfig.resolutionPresets = [...this.state.appConfig.resolutionPresets, item];
    this.save();
    return this.state.appConfig.resolutionPresets;
  }

  deleteResolutionPreset(id: string): ResolutionPresetItem[] {
    this.state.appConfig.resolutionPresets = this.state.appConfig.resolutionPresets.filter((r) => r.id !== id);
    this.save();
    return this.state.appConfig.resolutionPresets;
  }
}
