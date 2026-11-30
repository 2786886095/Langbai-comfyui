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

export interface LibraryState {
  positivePresets: PromptPresetItem[];
  negativePresets: PromptPresetItem[];
  stylePresets: StylePresetItem[];
  workGroups: WorkGroupItem[];
  workMeta: Record<string, WorkMetaEntry>;
  externalMcpServers: ExternalMcpServerItem[];
}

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
        };
      }
    } catch {
      // fallback
    }
    return structuredClone(DEFAULT_LIBRARY);
  }

  private save(): void {
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2), 'utf-8');
    fs.renameSync(tmp, this.filePath);
  }

  getState(): LibraryState {
    return this.state;
  }

  upsertPositivePreset(input: Partial<PromptPresetItem> & { name: string; prompt: string }): PromptPresetItem {
    const now = new Date().toISOString();
    if (input.id) {
      const idx = this.state.positivePresets.findIndex((p) => p.id === input.id);
      if (idx >= 0) {
        this.state.positivePresets[idx] = { ...this.state.positivePresets[idx], ...input, updatedAt: now };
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
}
