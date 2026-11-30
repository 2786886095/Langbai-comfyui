import { ColabDownloadTask, ColabTelemetry, ComfyInstance } from '@langbai/core';
import { fetchWithTimeout } from './comfy-client.js';

class ColabManager {
  private autoShutdownLastAt = new Map<string, number>();

  async getTelemetry(instance: ComfyInstance): Promise<ColabTelemetry | null> {
    const cfg = instance.colab;
    if (!cfg) return null;

    const vramFallback =
      cfg.gpuTier === 'A100-80GB'
        ? 80
        : cfg.gpuTier === 'A100-40GB'
        ? 40
        : cfg.gpuTier === 'L4'
        ? 24
        : 16;

    // Only connect to a real configured Colab Bridge URL (no fake/simulated data!)
    if (cfg.bridgeUrl && cfg.bridgeUrl.trim() && !cfg.bridgeUrl.includes('your-colab-bridge')) {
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
          const rate = cfg.hourlyCreditRate ?? 13.08;
          const sessionCost = (uptimeSeconds / 3600) * rate;
          const consumedCredits = Number((cfg.initialUsedCredits + sessionCost).toFixed(2));
          const remainingCredits = Math.max(0, Number((cfg.totalCredits - consumedCredits).toFixed(2)));

          // Auto-shutdown credit guard (deduplicated with 60s cooldown)
          if (
            data.runtimeActive !== false &&
            cfg.autoShutdownThresholdCredits !== undefined &&
            cfg.autoShutdownThresholdCredits > 0 &&
            remainingCredits <= cfg.autoShutdownThresholdCredits
          ) {
            const last = this.autoShutdownLastAt.get(instance.id) ?? 0;
            if (Date.now() - last > 60_000) {
              this.autoShutdownLastAt.set(instance.id, Date.now());
              void this.shutdownRuntime(instance);
            }
          }

          return {
            instanceId: instance.id,
            connected: true,
            simulated: false,
            runtimeActive: data.runtimeActive ?? true,
            startedAt: data.startedAt ?? Date.now() - uptimeSeconds * 1000,
            uptimeSeconds,
            gpuName: data.gpuName || `NVIDIA ${cfg.gpuTier}`,
            gpuVramTotalGb: data.gpuVramTotalGb ?? vramFallback,
            gpuVramUsedGb: data.gpuVramUsedGb ?? 0,
            gpuUtilPercent: data.gpuUtilPercent ?? 0,
            systemRamTotalGb: data.systemRamTotalGb ?? 0,
            systemRamUsedGb: data.systemRamUsedGb ?? 0,
            diskTotalGb: data.diskTotalGb ?? 0,
            diskUsedGb: data.diskUsedGb ?? 0,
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
        // Fall through to honest disconnected state
      }
    }

    const remaining = Math.max(0, Number((cfg.totalCredits - cfg.initialUsedCredits).toFixed(2)));
    return {
      instanceId: instance.id,
      connected: false,
      simulated: false,
      runtimeActive: false,
      startedAt: 0,
      uptimeSeconds: 0,
      gpuName: `NVIDIA ${cfg.gpuTier.replace('-', ' ')}`,
      gpuVramTotalGb: vramFallback,
      gpuVramUsedGb: 0,
      gpuUtilPercent: 0,
      systemRamTotalGb: 0,
      systemRamUsedGb: 0,
      diskTotalGb: 0,
      diskUsedGb: 0,
      gpuTier: cfg.gpuTier,
      hourlyCreditRate: cfg.hourlyCreditRate,
      consumedCredits: cfg.initialUsedCredits,
      remainingCredits: remaining,
      totalCredits: cfg.totalCredits,
      estimatedRemainingHours:
        cfg.hourlyCreditRate > 0 ? Number((remaining / cfg.hourlyCreditRate).toFixed(1)) : 0,
      downloads: [],
      lastHeartbeat: 0,
    };
  }

  async triggerModelDownload(
    instance: ComfyInstance,
    url: string,
    targetDir: string,
    filename?: string
  ): Promise<ColabDownloadTask> {
    const resolvedName =
      filename || url.split('/').pop()?.split('?')[0] || `model_${Date.now()}.safetensors`;
    const cfg = instance.colab;

    if (!cfg?.bridgeUrl || cfg.bridgeUrl.includes('your-colab-bridge')) {
      throw new Error('请先在 Colab 实例中配置真实的 Colab Bridge URL 后再下发模型下载。');
    }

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
    if (!res.ok) {
      throw new Error(`Colab Bridge 返回错误 (${res.status}): ${await res.text()}`);
    }
    return (await res.json()) as ColabDownloadTask;
  }

  async shutdownRuntime(instance: ComfyInstance): Promise<{ success: boolean; message: string }> {
    const cfg = instance.colab;
    if (!cfg?.bridgeUrl || cfg.bridgeUrl.includes('your-colab-bridge')) {
      return {
        success: false,
        message: '尚未连接到真实 Colab Bridge，无法发送关机指令。',
      };
    }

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
          message: '已向 Colab Bridge 提交关机请求，请在 Colab 页面确认运行时已断开。',
        };
      }
      return {
        success: false,
        message: `Colab Bridge 拒绝关机 (${res.status})`,
      };
    } catch (err) {
      return {
        success: false,
        message: `Colab Bridge 关机请求失败: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }
}

export const colabManager = new ColabManager();
