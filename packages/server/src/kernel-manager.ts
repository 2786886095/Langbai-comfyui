import { spawn, execFileSync, ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ComfyInstance, KernelSettings, KernelTaskProgress } from '@langbai/core';

const SAFE_GITHUB_REPO_RE = /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\.git)?\/?$/;
const SAFE_HTTPS_URL_RE = /^https:\/\/[A-Za-z0-9.-]+(?:\/[A-Za-z0-9_./~%-]*)?$/;

function killProcessTree(pid: number): void {
  try {
    if (process.platform === 'win32') {
      execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], {
        stdio: 'ignore',
        timeout: 5000,
      });
    } else {
      try {
        process.kill(-pid, 'SIGTERM');
      } catch {
        process.kill(pid, 'SIGTERM');
      }
    }
  } catch {
    // process may already have exited
  }
}

type LogListener = (task: KernelTaskProgress) => void;

class KernelManager {
  private managedProcess: ChildProcess | null = null;
  private activeTask: KernelTaskProgress | null = null;
  private listeners = new Set<LogListener>();

  subscribe(listener: LogListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(task: KernelTaskProgress): void {
    for (const l of this.listeners) {
      l(task);
    }
  }

  getActiveTask(): KernelTaskProgress | null {
    return this.activeTask;
  }

  isManagedRunning(): boolean {
    return Boolean(this.managedProcess && !this.managedProcess.killed);
  }

  getInstallationStatus(localPath: string): {
    installed: boolean;
    hasVenv: boolean;
    hasManager: boolean;
    customNodesCount: number;
    path: string;
  } {
    const installed = fs.existsSync(path.join(localPath, 'main.py'));
    const venvDir = path.join(localPath, '.venv');
    const hasVenv = fs.existsSync(venvDir);
    const customNodesDir = path.join(localPath, 'custom_nodes');
    const hasManager = fs.existsSync(path.join(customNodesDir, 'ComfyUI-Manager'));
    let customNodesCount = 0;
    if (fs.existsSync(customNodesDir)) {
      customNodesCount = fs
        .readdirSync(customNodesDir, { withFileTypes: true })
        .filter((d) => d.isDirectory() && !d.name.startsWith('.')).length;
    }
    return {
      installed,
      hasVenv,
      hasManager,
      customNodesCount,
      path: localPath,
    };
  }

  private runCommandStep(
    task: KernelTaskProgress,
    cmd: string,
    args: string[],
    cwd: string
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      task.logs.push(`$ ${cmd} ${args.join(' ')}`);
      this.emit(task);

      const child = spawn(cmd, args, { cwd, shell: false });
      child.stdout.on('data', (chunk) => {
        const lines = String(chunk)
          .split(/\r?\n/)
          .filter(Boolean);
        task.logs.push(...lines);
        if (task.logs.length > 300) task.logs = task.logs.slice(-300);
        this.emit(task);
      });
      child.stderr.on('data', (chunk) => {
        const lines = String(chunk)
          .split(/\r?\n/)
          .filter(Boolean);
        task.logs.push(...lines);
        if (task.logs.length > 300) task.logs = task.logs.slice(-300);
        this.emit(task);
      });
      child.on('error', (err) => reject(err));
      child.on('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(`Command exited with code ${code}`));
      });
    });
  }

  async startKernelTask(
    action: KernelTaskProgress['action'],
    localPath: string,
    extra?: { repoUrl?: string; cudaIndexUrl?: string }
  ): Promise<KernelTaskProgress> {
    if (this.activeTask && this.activeTask.status === 'running') {
      throw new Error('Another kernel maintenance task is already running.');
    }
    if (action === 'install-node') {
      const repoUrl = extra?.repoUrl?.trim() || '';
      if (!repoUrl || !SAFE_GITHUB_REPO_RE.test(repoUrl)) {
        throw new Error('Invalid GitHub repository URL. Must match https://github.com/<owner>/<repo>');
      }
    }
    if (extra?.cudaIndexUrl && !SAFE_HTTPS_URL_RE.test(extra.cudaIndexUrl.trim())) {
      throw new Error('Invalid cudaIndexUrl. Must be a clean https:// URL.');
    }

    const task: KernelTaskProgress = {
      taskId: crypto.randomUUID(),
      action,
      status: 'running',
      progress: 5,
      logs: [`[Langbai Kernel] Starting task: ${action}`],
      startedAt: Date.now(),
    };
    this.activeTask = task;
    this.emit(task);

    // Run asynchronously so HTTP request returns immediately
    void this.executeTask(task, localPath, extra);
    return task;
  }

  private async executeTask(
    task: KernelTaskProgress,
    localPath: string,
    extra?: { repoUrl?: string; cudaIndexUrl?: string }
  ): Promise<void> {
    try {
      const parentDir = path.dirname(localPath);
      fs.mkdirSync(parentDir, { recursive: true });
      const pythonBin =
        process.platform === 'win32'
          ? path.join(localPath, '.venv', 'Scripts', 'python.exe')
          : path.join(localPath, '.venv', 'bin', 'python');
      const pipBin =
        process.platform === 'win32'
          ? path.join(localPath, '.venv', 'Scripts', 'pip.exe')
          : path.join(localPath, '.venv', 'bin', 'pip');

      if (task.action === 'install') {
        if (!fs.existsSync(path.join(localPath, 'main.py'))) {
          task.progress = 15;
          await this.runCommandStep(
            task,
            'git',
            ['clone', '--depth', '1', 'https://github.com/comfyanonymous/ComfyUI.git', localPath],
            parentDir
          );
        }
        task.progress = 40;
        if (!fs.existsSync(pythonBin)) {
          await this.runCommandStep(task, 'python', ['-m', 'venv', '.venv'], localPath);
        }
        task.progress = 60;
        const torchIndex = extra?.cudaIndexUrl || 'https://download.pytorch.org/whl/cu124';
        await this.runCommandStep(
          task,
          pipBin,
          ['install', '--upgrade', 'pip', 'torch', 'torchvision', 'torchaudio', '--index-url', torchIndex],
          localPath
        );
        task.progress = 80;
        await this.runCommandStep(task, pipBin, ['install', '-r', 'requirements.txt'], localPath);

        // Install ComfyUI-Manager automatically for plugin ecosystem
        const managerDir = path.join(localPath, 'custom_nodes', 'ComfyUI-Manager');
        if (!fs.existsSync(managerDir)) {
          task.progress = 90;
          await this.runCommandStep(
            task,
            'git',
            ['clone', '--depth', '1', 'https://github.com/ltdrdata/ComfyUI-Manager.git', managerDir],
            localPath
          );
        }
      } else if (task.action === 'update-core') {
        task.progress = 30;
        await this.runCommandStep(task, 'git', ['pull', '--ff-only'], localPath);
        task.progress = 75;
        if (fs.existsSync(pipBin)) {
          await this.runCommandStep(task, pipBin, ['install', '-r', 'requirements.txt'], localPath);
        }
      } else if (task.action === 'update-nodes') {
        const customNodesDir = path.join(localPath, 'custom_nodes');
        if (fs.existsSync(customNodesDir)) {
          const entries = fs
            .readdirSync(customNodesDir, { withFileTypes: true })
            .filter((d) => d.isDirectory() && fs.existsSync(path.join(customNodesDir, d.name, '.git')));
          for (let i = 0; i < entries.length; i++) {
            const nodeDir = path.join(customNodesDir, entries[i].name);
            task.progress = Math.round(((i + 1) / Math.max(1, entries.length)) * 90);
            await this.runCommandStep(task, 'git', ['pull', '--ff-only'], nodeDir);
          }
        }
      } else if (task.action === 'install-node') {
        const repoUrl = extra?.repoUrl?.trim();
        if (!repoUrl || !SAFE_GITHUB_REPO_RE.test(repoUrl)) {
          throw new Error('Invalid GitHub repository URL.');
        }
        const repoName = repoUrl.replace(/\/+$/, '').split('/').pop()?.replace(/\.git$/, '') || `node-${Date.now()}`;
        if (!/^[A-Za-z0-9_.-]+$/.test(repoName) || repoName === '.' || repoName === '..') {
          throw new Error('Invalid repository folder name.');
        }
        const customNodesDir = path.join(localPath, 'custom_nodes');
        fs.mkdirSync(customNodesDir, { recursive: true });
        const targetDir = path.join(customNodesDir, repoName);
        task.progress = 35;
        await this.runCommandStep(task, 'git', ['clone', '--depth', '1', repoUrl, targetDir], customNodesDir);
        const reqPath = path.join(targetDir, 'requirements.txt');
        if (fs.existsSync(reqPath) && fs.existsSync(pipBin)) {
          task.progress = 75;
          await this.runCommandStep(task, pipBin, ['install', '-r', reqPath], targetDir);
        }
      } else if (task.action === 'repair-deps') {
        task.progress = 40;
        if (fs.existsSync(pipBin)) {
          await this.runCommandStep(
            task,
            pipBin,
            ['install', '--upgrade', '-r', 'requirements.txt'],
            localPath
          );
        } else {
          throw new Error('Local ComfyUI venv not found. Please install ComfyUI first.');
        }
      }

      task.progress = 100;
      task.status = 'completed';
      task.finishedAt = Date.now();
      task.logs.push(`[Langbai Kernel] Task ${task.action} completed successfully.`);
      this.emit(task);
    } catch (err) {
      task.status = 'failed';
      task.finishedAt = Date.now();
      task.logs.push(`[Langbai Kernel] Error: ${err instanceof Error ? err.message : String(err)}`);
      this.emit(task);
    }
  }

  writeExtraModelPathsYaml(localPath: string, settings: KernelSettings): void {
    if (!fs.existsSync(localPath)) return;
    const enabled = (settings.extraModelPaths ?? []).filter((e) => e.enabled && e.basePath.trim());
    const yamlPath = path.join(localPath, 'extra_model_paths.yaml');
    const HEADER = '# Managed by Langbai ComfyUI Workbench';
    if (enabled.length === 0) {
      // Only remove the file if it was managed by Langbai (preserve user-authored YAML!)
      if (fs.existsSync(yamlPath)) {
        try {
          const existing = fs.readFileSync(yamlPath, 'utf-8');
          if (existing.startsWith(HEADER)) {
            fs.unlinkSync(yamlPath);
          }
        } catch {
          // ignore
        }
      }
      return;
    }

    const blocks = enabled.map((entry, idx) => {
      const safeKey = `langbai_shared_${idx + 1}`;
      const normalized = entry.basePath.replace(/\\/g, '/').replace(/"/g, '\\"');
      return [
        `${safeKey}:`,
        `  base_path: "${normalized}"`,
        `  checkpoints: models/checkpoints/`,
        `  diffusion_models: models/diffusion_models/`,
        `  unet: models/unet/`,
        `  loras: models/loras/`,
        `  vae: models/vae/`,
        `  controlnet: models/controlnet/`,
        `  clip: models/clip/`,
        `  text_encoders: models/text_encoders/`,
        `  upscale_models: models/upscale_models/`,
      ].join('\n');
    });

    // Preserve any user-authored content outside our managed block if file exists and wasn't purely ours
    const managedSection = `${HEADER}\n${blocks.join('\n\n')}\n`;
    fs.writeFileSync(yamlPath, managedSection, 'utf-8');
  }

  startLocalComfy(
    instance: ComfyInstance,
    settings?: KernelSettings
  ): { started: boolean; pid?: number; message: string } {
    const localPath = instance.localPath;
    if (!localPath || !fs.existsSync(path.join(localPath, 'main.py'))) {
      return {
        started: false,
        message: '本地托管路径未检测到 ComfyUI，请先点击「一键下载安装 ComfyUI 内核」。',
      };
    }

    if (this.managedProcess && !this.managedProcess.killed) {
      return { started: true, pid: this.managedProcess.pid, message: '托管 ComfyUI 已在运行中。' };
    }

    if (settings) {
      this.writeExtraModelPathsYaml(localPath, settings);
    }

    const pythonBin =
      instance.pythonPath ||
      (process.platform === 'win32'
        ? path.join(localPath, '.venv', 'Scripts', 'python.exe')
        : path.join(localPath, '.venv', 'bin', 'python'));

    const executable = fs.existsSync(pythonBin) ? pythonBin : 'python';
    const args = ['main.py', ...(instance.launchArgs ?? ['--listen', '127.0.0.1', '--port', '8189'])];

    if (settings) {
      if (settings.vramMode && settings.vramMode !== 'auto') args.push(`--${settings.vramMode}`);
      if (settings.fp16Vae) args.push('--fp16-vae');
      if (settings.cpuVae) args.push('--cpu-vae');
      if (settings.previewMethod && settings.previewMethod !== 'none') {
        args.push('--preview-method', settings.previewMethod);
      }
    }

    const env: NodeJS.ProcessEnv = { ...process.env };
    if (settings?.useCnMirror && settings.hfMirrorUrl) {
      env.HF_ENDPOINT = settings.hfMirrorUrl;
    }

    const child = spawn(executable, args, {
      cwd: localPath,
      stdio: ['ignore', 'pipe', 'pipe'],
      env,
      shell: false,
      detached: process.platform !== 'win32',
    });
    this.managedProcess = child;

    // Continuously drain stdout/stderr so OS pipe buffer (64KB) never deadlocks ComfyUI
    child.stdout?.on('data', () => {});
    child.stderr?.on('data', () => {});
    child.on('error', () => {
      if (this.managedProcess === child) this.managedProcess = null;
    });
    child.on('exit', () => {
      if (this.managedProcess === child) {
        this.managedProcess = null;
      }
    });

    return {
      started: true,
      pid: child.pid,
      message: `已启动本地 ComfyUI (PID: ${child.pid})`,
    };
  }

  stopLocalComfy(): { stopped: boolean; message: string } {
    const child = this.managedProcess;
    if (!child) {
      return { stopped: true, message: '没有正在运行的托管 ComfyUI 进程。' };
    }
    this.managedProcess = null;
    if (child.pid) {
      killProcessTree(child.pid);
    } else {
      try {
        child.kill('SIGTERM');
      } catch {
        // ignore
      }
    }
    return { stopped: true, message: '已终止托管 ComfyUI 进程树。' };
  }
}

export const kernelManager = new KernelManager();
