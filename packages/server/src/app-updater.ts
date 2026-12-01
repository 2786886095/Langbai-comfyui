import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { nodeHttpGet } from './aitag-client.js';

const REPO_OWNER = '2786886095';
const REPO_NAME = 'Langbai-comfyui';
const LATEST_RELEASE_API = `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/releases/latest`;
const ALLOWED_RELEASE_PREFIX = `https://github.com/${REPO_OWNER}/${REPO_NAME}/releases/download/`;

export interface AppUpdateInfo {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  releaseUrl: string;
  releaseNotes: string;
  publishedAt: string;
  assetName: string;
  assetSize: number;
  downloadUrl: string;
  isPortable: boolean;
  checkedAt: number;
}

export interface AppUpdateDownloadState {
  status: 'idle' | 'downloading' | 'ready' | 'error';
  progress: number;
  downloadedBytes: number;
  totalBytes: number;
  speedMbps: number;
  filePath?: string;
  assetName?: string;
  error?: string;
}

function parseSemver(v: string): [number, number, number] {
  const clean = v.trim().replace(/^v/i, '').split('-')[0];
  const parts = clean.split('.').map((n) => Number.parseInt(n, 10) || 0);
  return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
}

export function isNewerVersion(latest: string, current: string): boolean {
  const [lMaj, lMin, lPat] = parseSemver(latest);
  const [cMaj, cMin, cPat] = parseSemver(current);
  if (lMaj !== cMaj) return lMaj > cMaj;
  if (lMin !== cMin) return lMin > cMin;
  return lPat > cPat;
}

type ProgressListener = (state: AppUpdateDownloadState) => void;

class AppUpdater {
  private lastInfo: AppUpdateInfo | null = null;
  private state: AppUpdateDownloadState = {
    status: 'idle',
    progress: 0,
    downloadedBytes: 0,
    totalBytes: 0,
    speedMbps: 0,
  };
  private controller: AbortController | null = null;
  private listeners = new Set<ProgressListener>();

  subscribe(fn: ProgressListener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    const snap = { ...this.state };
    for (const l of this.listeners) l(snap);
  }

  getCurrentVersion(): string {
    return (process.env.LANGBAI_APP_VERSION || '1.0.1').trim();
  }

  isPortable(): boolean {
    return process.env.LANGBAI_IS_PORTABLE === '1';
  }

  getState(): { info: AppUpdateInfo | null; download: AppUpdateDownloadState } {
    return { info: this.lastInfo, download: { ...this.state } };
  }

  async checkForUpdate(): Promise<AppUpdateInfo> {
    const currentVersion = this.getCurrentVersion();
    const isPortable = this.isPortable();

    // 1. Primary: GitHub REST API (gives full changelog & asset sizes)
    try {
      const res = await nodeHttpGet(
        LATEST_RELEASE_API,
        {
          Accept: 'application/vnd.github+json',
          'User-Agent': `Langbai-ComfyUI-Workbench/${currentVersion}`,
        },
        10_000,
      );
      if (res.status >= 200 && res.status < 300) {
        const data = JSON.parse(res.body.toString('utf-8')) as {
          tag_name?: string;
          html_url?: string;
          body?: string;
          published_at?: string;
          assets?: Array<{ name?: string; size?: number; browser_download_url?: string }>;
        };

        const latestVersion = (data.tag_name || '').trim().replace(/^v/i, '') || currentVersion;
        const assets = Array.isArray(data.assets) ? data.assets : [];
        const exeAssets = assets.filter((a) => (a.name || '').toLowerCase().endsWith('.exe'));
        const preferred =
          (isPortable
            ? exeAssets.find((a) => /portable/i.test(a.name || ''))
            : exeAssets.find((a) => /setup/i.test(a.name || ''))) ??
          exeAssets[0];

        const info: AppUpdateInfo = {
          currentVersion,
          latestVersion,
          hasUpdate: isNewerVersion(latestVersion, currentVersion),
          releaseUrl: data.html_url || `https://github.com/${REPO_OWNER}/${REPO_NAME}/releases`,
          releaseNotes: (data.body || '').slice(0, 4000),
          publishedAt: data.published_at || '',
          assetName: preferred?.name || '',
          assetSize: Number(preferred?.size) || 0,
          downloadUrl: preferred?.browser_download_url || '',
          isPortable,
          checkedAt: Date.now(),
        };
        this.lastInfo = info;
        return info;
      }
    } catch {
      // Fall through to rate-limit-free web release check
    }

    // 2. Fallback: github.com/releases/latest HTML (no 60 req/hr API IP rate limit!)
    const webUrl = `https://github.com/${REPO_OWNER}/${REPO_NAME}/releases/latest`;
    const webRes = await nodeHttpGet(
      webUrl,
      {
        Accept: 'text/html',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      },
      12_000,
    );
    if (webRes.status < 200 || webRes.status >= 300) {
      throw new Error(`检查 GitHub 最新版本失败 (HTTP ${webRes.status})`);
    }
    const html = webRes.body.toString('utf-8');
    const tagMatch =
      html.match(/\/releases\/tag\/(v?\d+\.\d+\.\d+(?:-[\w.-]+)?)/i) ||
      html.match(/\/releases\/expanded_assets\/(v?\d+\.\d+\.\d+(?:-[\w.-]+)?)/i);
    if (!tagMatch?.[1]) {
      throw new Error('未能从 GitHub Releases 页面解析最新版本号');
    }
    const rawTag = tagMatch[1];
    const latestVersion = rawTag.replace(/^v/i, '');

    // Also fetch expanded_assets fragment to get exact .exe asset filenames
    const assetsUrl = `https://github.com/${REPO_OWNER}/${REPO_NAME}/releases/expanded_assets/${encodeURIComponent(rawTag)}`;
    let assetNames: string[] = [];
    try {
      const assetsRes = await nodeHttpGet(
        assetsUrl,
        {
          Accept: 'text/html',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        },
        10_000,
      );
      if (assetsRes.status >= 200 && assetsRes.status < 300) {
        const assetsHtml = assetsRes.body.toString('utf-8');
        const re = new RegExp(`/${REPO_OWNER}/${REPO_NAME}/releases/download/[^"']+?/([^/"']+?\\.exe)`, 'gi');
        const found = new Set<string>();
        for (const m of assetsHtml.matchAll(re)) {
          if (m[1]) found.add(decodeURIComponent(m[1]));
        }
        assetNames = Array.from(found);
      }
    } catch {
      // fallback to conventional asset name
    }

    const fallbackName = isPortable
      ? `Langbai-ComfyUI-Workbench-${latestVersion}-x64-Portable.exe`
      : `Langbai-ComfyUI-Workbench-Setup-${latestVersion}-x64.exe`;
    const preferredName =
      (isPortable
        ? assetNames.find((n) => /portable/i.test(n))
        : assetNames.find((n) => /setup/i.test(n))) ??
      assetNames[0] ??
      fallbackName;

    const info: AppUpdateInfo = {
      currentVersion,
      latestVersion,
      hasUpdate: isNewerVersion(latestVersion, currentVersion),
      releaseUrl: `https://github.com/${REPO_OWNER}/${REPO_NAME}/releases/tag/${rawTag}`,
      releaseNotes: `最新版本 ${rawTag} 已发布，点击下方按钮一键下载更新，或在 GitHub Release 页面查看完整更新说明。`,
      publishedAt: '',
      assetName: preferredName,
      assetSize: 0,
      downloadUrl: `${ALLOWED_RELEASE_PREFIX}${encodeURIComponent(rawTag)}/${encodeURIComponent(preferredName)}`,
      isPortable,
      checkedAt: Date.now(),
    };
    this.lastInfo = info;
    return info;
  }

  cancelDownload(): void {
    if (this.controller) {
      this.controller.abort(new Error('用户已取消更新下载'));
      this.controller = null;
    }
    if (this.state.status === 'downloading') {
      this.state = {
        status: 'idle',
        progress: 0,
        downloadedBytes: 0,
        totalBytes: 0,
        speedMbps: 0,
      };
      this.emit();
    }
  }

  async startDownload(
    dataDir: string,
    downloadUrl?: string,
    assetName?: string,
  ): Promise<AppUpdateDownloadState> {
    if (this.state.status === 'downloading') {
      return { ...this.state };
    }
    const info = this.lastInfo ?? (await this.checkForUpdate());
    const targetUrl = (downloadUrl || info.downloadUrl || '').trim();
    const rawName = (assetName || info.assetName || '').trim();
    const safeName = path.basename(rawName.replace(/\\/g, '/'));

    if (!targetUrl.startsWith(ALLOWED_RELEASE_PREFIX)) {
      throw new Error('仅允许从官方 GitHub Releases 下载更新安装包');
    }
    if (!safeName || !safeName.toLowerCase().endsWith('.exe')) {
      throw new Error('无效的更新包文件名');
    }

    const updatesDir = path.join(dataDir, 'updates');
    fs.mkdirSync(updatesDir, { recursive: true });
    const destPath = path.join(updatesDir, safeName);
    const partPath = `${destPath}.${process.pid}.part`;

    // If exact file already downloaded and matches expected size, mark ready immediately
    if (fs.existsSync(destPath) && info.assetSize > 0) {
      const stat = fs.statSync(destPath);
      if (stat.size === info.assetSize) {
        this.state = {
          status: 'ready',
          progress: 100,
          downloadedBytes: stat.size,
          totalBytes: stat.size,
          speedMbps: 0,
          filePath: destPath,
          assetName: safeName,
        };
        this.emit();
        return { ...this.state };
      }
    }

    const ctrl = new AbortController();
    this.controller = ctrl;
    this.state = {
      status: 'downloading',
      progress: 0,
      downloadedBytes: 0,
      totalBytes: info.assetSize || 0,
      speedMbps: 0,
      assetName: safeName,
    };
    this.emit();

    void (async () => {
      try {
        const res = await fetch(targetUrl, {
          redirect: 'follow',
          headers: { 'User-Agent': `Langbai-ComfyUI-Workbench/${this.getCurrentVersion()}` },
          signal: ctrl.signal,
        });
        if (!res.ok || !res.body) {
          throw new Error(`下载更新失败 (HTTP ${res.status})`);
        }
        const total = Number(res.headers.get('content-length') || info.assetSize || 0);
        this.state.totalBytes = Number.isFinite(total) ? total : 0;

        const writer = fs.createWriteStream(partPath);
        const reader = Readable.fromWeb(res.body as unknown as import('node:stream/web').ReadableStream);
        const t0 = Date.now();
        let downloaded = 0;
        let lastEmit = 0;

        await new Promise<void>((resolve, reject) => {
          const onAbort = () => {
            reader.destroy(new Error('已取消下载'));
            writer.destroy();
            reject(new Error('已取消下载'));
          };
          ctrl.signal.addEventListener('abort', onAbort, { once: true });
          reader.on('data', (chunk: Buffer) => {
            downloaded += chunk.length;
            const now = Date.now();
            if (now - lastEmit > 350) {
              lastEmit = now;
              const elapsed = Math.max(0.05, (now - t0) / 1000);
              const bps = downloaded / elapsed;
              this.state.downloadedBytes = downloaded;
              this.state.speedMbps = Number((bps / (1024 * 1024)).toFixed(2));
              if (this.state.totalBytes > 0) {
                this.state.progress = Math.min(99.9, Number(((downloaded / this.state.totalBytes) * 100).toFixed(1)));
              }
              this.emit();
            }
          });
          reader.on('error', reject);
          writer.on('error', reject);
          writer.on('finish', () => {
            ctrl.signal.removeEventListener('abort', onAbort);
            resolve();
          });
          reader.pipe(writer);
        });

        fs.renameSync(partPath, destPath);
        this.controller = null;
        this.state = {
          status: 'ready',
          progress: 100,
          downloadedBytes: downloaded,
          totalBytes: this.state.totalBytes || downloaded,
          speedMbps: 0,
          filePath: destPath,
          assetName: safeName,
        };
        this.emit();
      } catch (err) {
        this.controller = null;
        try {
          if (fs.existsSync(partPath)) fs.unlinkSync(partPath);
        } catch {
          // ignore
        }
        if (ctrl.signal.aborted) {
          this.state = { status: 'idle', progress: 0, downloadedBytes: 0, totalBytes: 0, speedMbps: 0 };
        } else {
          this.state = {
            status: 'error',
            progress: 0,
            downloadedBytes: 0,
            totalBytes: 0,
            speedMbps: 0,
            error: err instanceof Error ? err.message : String(err),
          };
        }
        this.emit();
      }
    })();

    return { ...this.state };
  }
}

export const appUpdater = new AppUpdater();
