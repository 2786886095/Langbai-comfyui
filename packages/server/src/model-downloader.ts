import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import type { ColabDownloadTask, KernelSettings } from '@langbai/core';

type DownloadListener = (tasks: ColabDownloadTask[]) => void;

const ALLOWED_MODEL_DIRS = new Set([
  'checkpoints',
  'diffusion_models',
  'unet',
  'loras',
  'vae',
  'clip',
  'text_encoders',
  'controlnet',
  'upscale_models',
  'embeddings',
  'clip_vision',
  'ipadapter',
  'style_models',
  'ultralytics',
]);

class LocalModelDownloader {
  private tasks: ColabDownloadTask[] = [];
  private listeners = new Set<DownloadListener>();
  private controllers = new Map<string, AbortController>();
  private activeTargets = new Set<string>();

  subscribe(fn: DownloadListener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    const snap = [...this.tasks];
    for (const l of this.listeners) l(snap);
  }

  list(): ColabDownloadTask[] {
    return this.tasks;
  }

  cancelDownload(id: string): boolean {
    const task = this.tasks.find((t) => t.id === id);
    if (!task) return false;
    const ctrl = this.controllers.get(id);
    if (ctrl) {
      ctrl.abort(new Error('用户已取消下载'));
      this.controllers.delete(id);
    }
    if (task.status === 'downloading' || task.status === 'queued') {
      task.status = 'failed';
      task.error = '已取消下载';
      task.speedMbps = 0;
      task.etaSeconds = 0;
      this.emit();
    }
    return true;
  }

  private rewriteUrlForMirror(url: string, settings?: KernelSettings): string {
    if (settings?.useCnMirror && settings.hfMirrorUrl) {
      return url.replace(/^https:\/\/huggingface\.co/i, settings.hfMirrorUrl.replace(/\/+$/, ''));
    }
    return url;
  }

  async startDownload(
    modelsRoot: string,
    rawUrl: string,
    targetDir: string,
    filename?: string,
    settings?: KernelSettings
  ): Promise<ColabDownloadTask> {
    const cleanDir = (targetDir || 'checkpoints').trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    if (!ALLOWED_MODEL_DIRS.has(cleanDir)) {
      throw new Error(`不允许的模型目标目录: ${cleanDir}`);
    }
    const rawName =
      filename?.trim() ||
      rawUrl.split('/').pop()?.split('?')[0] ||
      `model_${Date.now()}.safetensors`;
    const resolvedName = path.basename(rawName.replace(/\\/g, '/'));
    if (!resolvedName || resolvedName === '.' || resolvedName === '..' || resolvedName.includes('..')) {
      throw new Error(`非法模型文件名: ${rawName}`);
    }
    const downloadUrl = this.rewriteUrlForMirror(rawUrl.trim(), settings);
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(downloadUrl);
    } catch {
      throw new Error('无效的下载链接 URL');
    }
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      throw new Error('仅支持 http/https 下载链接');
    }

    const rootResolved = path.resolve(modelsRoot);
    const destDir = path.resolve(rootResolved, cleanDir);
    const destPath = path.resolve(destDir, resolvedName);
    if (!destPath.startsWith(rootResolved + path.sep)) {
      throw new Error('目标路径越界，已拒绝下载');
    }
    if (this.activeTargets.has(destPath)) {
      throw new Error(`该模型文件正在下载中: ${resolvedName}`);
    }

    const task: ColabDownloadTask = {
      id: `local-dl-${crypto.randomUUID().slice(0, 8)}`,
      filename: resolvedName,
      targetDir: cleanDir,
      url: downloadUrl,
      progress: 0,
      downloadedBytes: 0,
      totalBytes: 0,
      speedMbps: 0,
      etaSeconds: 0,
      status: 'queued',
    };

    this.tasks.unshift(task);
    if (this.tasks.length > 30) this.tasks = this.tasks.slice(0, 30);
    this.emit();

    void this.runDownload(task, destDir, destPath);
    return task;
  }

  private async runDownload(task: ColabDownloadTask, destDir: string, destPath: string): Promise<void> {
    fs.mkdirSync(destDir, { recursive: true });
    const tempPath = `${destPath}.${task.id}.part`;
    const controller = new AbortController();
    this.controllers.set(task.id, controller);
    this.activeTargets.add(destPath);

    try {
      task.status = 'downloading';
      this.emit();

      const res = await fetch(task.url, {
        headers: { 'User-Agent': 'Langbai-ComfyUI-Workbench/1.0' },
        signal: controller.signal,
      });
      if (!res.ok || !res.body) {
        throw new Error(`HTTP ${res.status} ${res.statusText}`);
      }

      const total = Number(res.headers.get('content-length') || 0);
      task.totalBytes = Number.isFinite(total) ? total : 0;

      const writer = fs.createWriteStream(tempPath);
      const reader = Readable.fromWeb(res.body as unknown as import('node:stream/web').ReadableStream);
      const t0 = Date.now();
      let downloaded = 0;
      let lastEmit = 0;

      await new Promise<void>((resolve, reject) => {
        const onAbort = () => {
          reader.destroy(new Error('用户已取消下载'));
          writer.destroy();
          reject(new Error('已取消下载'));
        };
        controller.signal.addEventListener('abort', onAbort, { once: true });
        reader.on('data', (chunk: Buffer) => {
          downloaded += chunk.length;
          const now = Date.now();
          if (now - lastEmit > 400) {
            lastEmit = now;
            const elapsedSec = Math.max(0.05, (now - t0) / 1000);
            const bps = downloaded / elapsedSec;
            task.downloadedBytes = downloaded;
            task.speedMbps = Number((bps / (1024 * 1024)).toFixed(2));
            if (task.totalBytes > 0) {
              task.progress = Math.min(99.9, Number(((downloaded / task.totalBytes) * 100).toFixed(1)));
              task.etaSeconds = Math.ceil(Math.max(0, task.totalBytes - downloaded) / Math.max(1, bps));
            }
            this.emit();
          }
        });
        reader.on('error', reject);
        writer.on('error', reject);
        writer.on('finish', () => {
          controller.signal.removeEventListener('abort', onAbort);
          resolve();
        });
        reader.pipe(writer);
      });

      this.controllers.delete(task.id);
      this.activeTargets.delete(destPath);
      fs.renameSync(tempPath, destPath);
      task.downloadedBytes = downloaded;
      task.totalBytes = task.totalBytes || downloaded;
      task.progress = 100;
      task.speedMbps = 0;
      task.etaSeconds = 0;
      task.status = 'completed';
      this.emit();
    } catch (err) {
      this.controllers.delete(task.id);
      this.activeTargets.delete(destPath);
      try {
        if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
      } catch {
        // ignore cleanup error
      }
      task.status = 'failed';
      task.error = controller.signal.aborted ? '已取消下载' : err instanceof Error ? err.message : String(err);
      task.speedMbps = 0;
      task.etaSeconds = 0;
      this.emit();
    }
  }
}

export const localModelDownloader = new LocalModelDownloader();
