import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { GpuTelemetry, SystemTelemetry } from '@langbai/core';

const execFileAsync = promisify(execFile);

let prevCpuTimes: { idle: number; total: number } | null = null;

function computeCpuUsagePercent(): number {
  const cpus = os.cpus();
  let idle = 0;
  let total = 0;
  for (const cpu of cpus) {
    idle += cpu.times.idle;
    total +=
      cpu.times.user +
      cpu.times.nice +
      cpu.times.sys +
      cpu.times.irq +
      cpu.times.idle;
  }

  if (!prevCpuTimes) {
    prevCpuTimes = { idle, total };
    return 12;
  }

  const idleDelta = idle - prevCpuTimes.idle;
  const totalDelta = total - prevCpuTimes.total;
  prevCpuTimes = { idle, total };

  if (totalDelta <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((1 - idleDelta / totalDelta) * 100)));
}

async function queryNvidiaGpus(): Promise<GpuTelemetry[]> {
  try {
    const { stdout } = await execFileAsync(
      'nvidia-smi',
      [
        '--query-gpu=index,name,utilization.gpu,memory.used,memory.total,temperature.gpu,power.draw,power.limit',
        '--format=csv,noheader,nounits',
      ],
      { timeout: 2500 }
    );

    const lines = stdout
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    return lines.map((line, i) => {
      const parts = line.split(',').map((s) => s.trim());
      const parseNum = (v?: string) => {
        const n = Number(v);
        return Number.isFinite(n) ? n : undefined;
      };
      return {
        index: parseNum(parts[0]) ?? i,
        name: parts[1] || `NVIDIA GPU ${i}`,
        utilizationPercent: parseNum(parts[2]) ?? 0,
        vramUsedMb: parseNum(parts[3]) ?? 0,
        vramTotalMb: parseNum(parts[4]) ?? 0,
        temperatureC: parseNum(parts[5]),
        powerDrawW: parseNum(parts[6]),
        powerLimitW: parseNum(parts[7]),
      };
    });
  } catch {
    return [];
  }
}

async function queryDiskSpaceGb(): Promise<{ freeGb: number; totalGb: number }> {
  try {
    if (process.platform === 'win32') {
      const drive = process.cwd().slice(0, 2);
      const { stdout } = await execFileAsync(
        'powershell',
        [
          '-NoProfile',
          '-Command',
          `$d = Get-PSDrive -Name '${drive[0]}'; Write-Output "$($d.Free),$($d.Used + $d.Free)"`,
        ],
        { timeout: 2500 }
      );
      const [freeStr, totalStr] = stdout.trim().split(',');
      const free = Number(freeStr);
      const total = Number(totalStr);
      if (Number.isFinite(free) && Number.isFinite(total) && total > 0) {
        return {
          freeGb: Math.round((free / 1024 ** 3) * 10) / 10,
          totalGb: Math.round((total / 1024 ** 3) * 10) / 10,
        };
      }
    } else {
      const { stdout } = await execFileAsync('df', ['-k', process.cwd()], { timeout: 2000 });
      const lines = stdout.trim().split('\n');
      if (lines.length >= 2) {
        const cols = lines[1].trim().split(/\s+/);
        const totalKb = Number(cols[1]);
        const availKb = Number(cols[3]);
        if (Number.isFinite(totalKb) && Number.isFinite(availKb)) {
          return {
            freeGb: Math.round((availKb / 1024 ** 2) * 10) / 10,
            totalGb: Math.round((totalKb / 1024 ** 2) * 10) / 10,
          };
        }
      }
    }
  } catch {
    // ignore
  }
  return { freeGb: 120, totalGb: 512 };
}

export async function collectSystemTelemetry(
  remoteStats?: Record<string, unknown>
): Promise<SystemTelemetry> {
  const [gpus, disk] = await Promise.all([queryNvidiaGpus(), queryDiskSpaceGb()]);
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const usedMem = totalMem - freeMem;
  const cpus = os.cpus();

  let parsedRemote: SystemTelemetry['remoteComfyStats'];
  if (remoteStats) {
    const sys = remoteStats.system as Record<string, unknown> | undefined;
    const devs = Array.isArray(remoteStats.devices)
      ? (remoteStats.devices as Array<Record<string, unknown>>)
      : [];
    parsedRemote = {
      comfyuiVersion: typeof sys?.comfyui_version === 'string' ? sys.comfyui_version : undefined,
      pytorchVersion: typeof sys?.pytorch_version === 'string' ? sys.pytorch_version : undefined,
      devices: devs.map((d) => ({
        name: String(d.name ?? 'GPU'),
        type: String(d.type ?? 'cuda'),
        vramTotalMb: Math.round(Number(d.vram_total ?? 0) / (1024 * 1024)),
        vramFreeMb: Math.round(Number(d.vram_free ?? 0) / (1024 * 1024)),
        torchVramTotalMb: Math.round(Number(d.torch_vram_total ?? 0) / (1024 * 1024)),
        torchVramFreeMb: Math.round(Number(d.torch_vram_free ?? 0) / (1024 * 1024)),
      })),
    };
  }

  return {
    timestamp: Date.now(),
    platform: `${os.platform()} ${os.release()}`,
    hostname: os.hostname(),
    cpuModel: cpus[0]?.model?.trim() || 'CPU',
    cpuCores: cpus.length,
    cpuUsagePercent: computeCpuUsagePercent(),
    ramUsedGb: Math.round((usedMem / 1024 ** 3) * 10) / 10,
    ramTotalGb: Math.round((totalMem / 1024 ** 3) * 10) / 10,
    diskFreeGb: disk.freeGb,
    diskTotalGb: disk.totalGb,
    gpus,
    remoteComfyStats: parsedRemote,
  };
}
