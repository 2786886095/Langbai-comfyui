import crypto from 'node:crypto';
import { ColabDownloadTask, ColabTelemetry, ComfyInstance } from '@langbai/core';
import { fetchWithTimeout } from './comfy-client.js';

interface SimState {
  startedAt: number;
  runtimeActive: boolean;
  downloads: ColabDownloadTask[];
}

class ColabManager {
  private simStates = new Map<string, SimState>();

  private getOrCreateSim(instance: ComfyInstance): SimState {
    let sim = this.simStates.get(instance.id);
    if (!sim) {
      sim = {
        startedAt: Date.now() - 42 * 60 * 1000, // 42 min uptime for realistic demo
        runtimeActive: true,
        downloads: [
          {
            id: 'dl-flux-dev',
            filename: 'flux1-dev-fp8.safetensors',
            targetDir: 'diffusion_models',
            url: 'https://huggingface.co/Comfy-Org/flux1-dev/resolve/main/flux1-dev-fp8.safetensors',
            progress: 100,
            downloadedBytes: 11.9 * 1024 ** 3,
            totalBytes: 11.9 * 1024 ** 3,
            speedMbps: 0,
            etaSeconds: 0,
            status: 'completed',
          },
          {
            id: 'dl-t5xxl',
            filename: 't5xxl_fp8_e4m3fn.safetensors',
            targetDir: 'text_encoders',
            url: 'https://huggingface.co/comfyanonymous/flux_text_encoders/resolve/main/t5xxl_fp8_e4m3fn.safetensors',
            progress: 74,
            downloadedBytes: 3.62 * 1024 ** 3,
            totalBytes: 4.89 * 1024 ** 3,
            speedMbps: 168.4,
            etaSeconds: 8,
            status: 'downloading',
          },
        ],
      };
      this.simStates.set(instance.id, sim);
    }
    return sim;
  }

  async getTelemetry(instance: ComfyInstance): Promise<ColabTelemetry | null> {
    const cfg = instance.colab;
    if (!cfg) return null;

    // 1. Try real Colab Bridge sidecar first
    if (cfg.bridgeUrl && !cfg.bridgeUrl.includes('your-colab-bridge')) {
      try {
        const headers: Record<string, string> = {};
        if (cfg.apiToken) headers['Authorization'] = `Bearer ${cfg.apiToken}`;
        const res = await fetchWithTimeout(
          `${cfg.bridgeUrl.replace(/\/+$/, '')}/telemetry`,
          { headers },
          3500
        );
        if (res.ok) {
          const data = (await res.json()) as Partial<ColabTelemetry>;
          const uptimeSeconds = data.uptimeSeconds ?? 0;
          const rate = cfg.hourlyCreditRate || 13.08;
          const sessionCost = (uptimeSeconds / 3600) * rate;
          const consumedCredits = Number((cfg.initialUsedCredits + sessionCost).toFixed(2));
          const remainingCredits = Math.max(0, Number((cfg.totalCredits - consumedCredits).toFixed(2)));

          // Auto-shutdown credit guard: prevent accidental credit drain!
          if (
            data.runtimeActive !== false &&
            cfg.autoShutdownThresholdCredits !== undefined &&
            cfg.autoShutdownThresholdCredits > 0 &&
            remainingCredits <= cfg.autoShutdownThresholdCredits
          ) {
            void this.shutdownRuntime(instance);
          }

          return {
            instanceId: instance.id,
            connected: true,
            simulated: false,
            runtimeActive: data.runtimeActive ?? true,
            startedAt: data.startedAt ?? Date.now() - uptimeSeconds * 1000,
            uptimeSeconds,
            gpuName: data.gpuName || `NVIDIA ${cfg.gpuTier}`,
            gpuVramTotalGb: data.gpuVramTotalGb ?? 40,
            gpuVramUsedGb: data.gpuVramUsedGb ?? 0,
            gpuUtilPercent: data.gpuUtilPercent ?? 0,
            systemRamTotalGb: data.systemRamTotalGb ?? 83.5,
            systemRamUsedGb: data.systemRamUsedGb ?? 12.4,
            diskTotalGb: data.diskTotalGb ?? 235,
            diskUsedGb: data.diskUsedGb ?? 68,
            gpuTier: cfg.gpuTier,
            hourlyCreditRate: rate,
            consumedCredits,
            remainingCredits,
            totalCredits: cfg.totalCredits,
            estimatedRemainingHours: rate > 0 ? Number((remainingCredits / rate).toFixed(1)) : 0,
            downloads: data.downloads ?? [],
            lastHeartbeat: Date.now(),
          };
        }
      } catch {
        // Fall through to simulated mode if allowed
      }
    }

    if (!cfg.simulateIfDisconnected) {
      return {
        instanceId: instance.id,
        connected: false,
        simulated: false,
        runtimeActive: false,
        startedAt: Date.now(),
        uptimeSeconds: 0,
        gpuName: `NVIDIA ${cfg.gpuTier}`,
        gpuVramTotalGb: cfg.gpuTier.includes('A100') ? 40 : cfg.gpuTier === 'L4' ? 24 : 16,
        gpuVramUsedGb: 0,
        gpuUtilPercent: 0,
        systemRamTotalGb: 83.5,
        systemRamUsedGb: 0,
        diskTotalGb: 235,
        diskUsedGb: 0,
        gpuTier: cfg.gpuTier,
        hourlyCreditRate: cfg.hourlyCreditRate,
        consumedCredits: cfg.initialUsedCredits,
        remainingCredits: Math.max(0, cfg.totalCredits - cfg.initialUsedCredits),
        totalCredits: cfg.totalCredits,
        estimatedRemainingHours:
          cfg.hourlyCreditRate > 0
            ? Number(((cfg.totalCredits - cfg.initialUsedCredits) / cfg.hourlyCreditRate).toFixed(1))
            : 0,
        downloads: [],
        lastHeartbeat: Date.now(),
      };
    }

    // 2. Simulated Colab telemetry (clearly tagged simulated: true)
    const sim = this.getOrCreateSim(instance);
    // Advance simulated downloading tasks
    for (const dl of sim.downloads) {
      if (dl.status === 'downloading' && sim.runtimeActive) {
        dl.progress = Math.min(100, Number((dl.progress + 1.8).toFixed(1)));
        dl.downloadedBytes = Math.round((dl.progress / 100) * dl.totalBytes);
        dl.speedMbps = Number((145 + Math.random() * 45).toFixed(1));
        const remBytes = Math.max(0, dl.totalBytes - dl.downloadedBytes);
        dl.etaSeconds = dl.speedMbps > 0 ? Math.ceil(remBytes / (dl.speedMbps * 1024 * 1024)) : 0;
        if (dl.progress >= 100) {
          dl.status = 'completed';
          dl.speedMbps = 0;
          dl.etaSeconds = 0;
        }
      }
    }

    const uptimeSeconds = sim.runtimeActive
      ? Math.floor((Date.now() - sim.startedAt) / 1000)
      : 0;
    const rate = cfg.hourlyCreditRate || 13.08;
    const sessionCost = (uptimeSeconds / 3600) * rate;
    const consumedCredits = Number((cfg.initialUsedCredits + sessionCost).toFixed(2));
    const remainingCredits = Math.max(0, Number((cfg.totalCredits - consumedCredits).toFixed(2)));

    const vramTotal = cfg.gpuTier === 'A100-80GB' ? 80 : cfg.gpuTier === 'A100-40GB' ? 40 : cfg.gpuTier === 'L4' ? 24 : 16;

    return {
      instanceId: instance.id,
      connected: true,
      simulated: true,
      runtimeActive: sim.runtimeActive,
      startedAt: sim.startedAt,
      uptimeSeconds,
      gpuName: `NVIDIA ${cfg.gpuTier.replace('-', ' ')}`,
      gpuVramTotalGb: vramTotal,
      gpuVramUsedGb: sim.runtimeActive ? Number((vramTotal * 0.42 + Math.sin(Date.now() / 3000) * 0.8).toFixed(1)) : 0,
      gpuUtilPercent: sim.runtimeActive ? Math.round(28 + Math.sin(Date.now() / 2000) * 14) : 0,
      systemRamTotalGb: 83.5,
      systemRamUsedGb: sim.runtimeActive ? 16.4 : 0,
      diskTotalGb: 235.7,
      diskUsedGb: 78.2,
      gpuTier: cfg.gpuTier,
      hourlyCreditRate: rate,
      consumedCredits,
      remainingCredits,
      totalCredits: cfg.totalCredits,
      estimatedRemainingHours: rate > 0 ? Number((remainingCredits / rate).toFixed(1)) : 0,
      downloads: sim.downloads,
      lastHeartbeat: Date.now(),
    };
  }

  async triggerModelDownload(
    instance: ComfyInstance,
    url: string,
    targetDir: string,
    filename?: string
  ): Promise<ColabDownloadTask> {
    const resolvedName = filename || url.split('/').pop()?.split('?')[0] || `model_${Date.now()}.safetensors`;
    const cfg = instance.colab;

    if (cfg?.bridgeUrl && !cfg.bridgeUrl.includes('your-colab-bridge')) {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (cfg.apiToken) headers['Authorization'] = `Bearer ${cfg.apiToken}`;
      const res = await fetchWithTimeout(
        `${cfg.bridgeUrl.replace(/\/+$/, '')}/download`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({ url, targetDir, filename: resolvedName }),
        },
        8000
      );
      if (res.ok) {
        return (await res.json()) as ColabDownloadTask;
      }
    }

    // Simulated queue
    const sim = this.getOrCreateSim(instance);
    const task: ColabDownloadTask = {
      id: `dl-${crypto.randomUUID().slice(0, 8)}`,
      filename: resolvedName,
      targetDir,
      url,
      progress: 2,
      downloadedBytes: 80 * 1024 * 1024,
      totalBytes: 4.2 * 1024 ** 3,
      speedMbps: 175.2,
      etaSeconds: 24,
      status: 'downloading',
    };
    sim.downloads.unshift(task);
    return task;
  }

  async shutdownRuntime(instance: ComfyInstance): Promise<{ success: boolean; message: string }> {
    const cfg = instance.colab;
    if (cfg?.bridgeUrl && !cfg.bridgeUrl.includes('your-colab-bridge')) {
      try {
        const headers: Record<string, string> = {};
        if (cfg.apiToken) headers['Authorization'] = `Bearer ${cfg.apiToken}`;
        const res = await fetchWithTimeout(
          `${cfg.bridgeUrl.replace(/\/+$/, '')}/shutdown`,
          { method: 'POST', headers },
          5000
        );
        if (res.ok) {
          return {
            success: true,
            message: '已向 Colab Runtime 发送销毁与释放指令 (google.colab.runtime.unassign)，停止计费。',
          };
        }
      } catch (err) {
        return {
          success: false,
          message: `Colab 桥接关闭失败: ${err instanceof Error ? err.message : String(err)}`,
        };
      }
    }

    const sim = this.getOrCreateSim(instance);
    sim.runtimeActive = false;
    return {
      success: true,
      message: '已关闭 Colab 模拟算力实例，计费已停止。',
    };
  }

  restartSimulated(instance: ComfyInstance): void {
    const sim = this.getOrCreateSim(instance);
    sim.runtimeActive = true;
    sim.startedAt = Date.now();
  }
}

export const colabManager = new ColabManager();
