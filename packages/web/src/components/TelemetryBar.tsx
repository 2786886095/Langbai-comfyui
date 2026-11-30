import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Cpu,
  HardDrive,
  Flame,
  Moon,
  Sun,
  Command,
  Activity,
  Cloud,
  Server,
  Monitor,
  ChevronDown,
  Minus,
  Square,
  X,
  ExternalLink,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { ColabTelemetry, ComfyInstance, SystemTelemetry } from '@langbai/core';
import { Sparkline } from './Sparkline';

declare global {
  interface Window {
    langbaiDesktop?: {
      isDesktop: boolean;
      minimize: () => void;
      toggleMaximize: () => void;
      close: () => void;
    };
  }
}

interface TelemetryBarProps {
  activeInstance: ComfyInstance;
  telemetry: SystemTelemetry | null;
  colabTelemetry: ColabTelemetry | null;
  darkMode: boolean;
  soundEnabled: boolean;
  onToggleTheme: () => void;
  onToggleSound: () => void;
  onOpenPalette: () => void;
  onGoInstances: () => void;
}

export const TelemetryBar: React.FC<TelemetryBarProps> = ({
  activeInstance,
  telemetry,
  colabTelemetry,
  darkMode,
  soundEnabled,
  onToggleTheme,
  onToggleSound,
  onOpenPalette,
  onGoInstances,
}) => {
  const [showHardwareDrawer, setShowHardwareDrawer] = useState(false);
  const [cpuHist, setCpuHist] = useState<number[]>([]);
  const [gpuHist, setGpuHist] = useState<number[]>([]);
  const desktop = typeof window !== 'undefined' ? window.langbaiDesktop : undefined;

  const primaryGpu = telemetry?.gpus?.[0];
  useEffect(() => {
    if (!telemetry) return;
    setCpuHist((prev) => [...prev.slice(-29), telemetry.cpuUsagePercent]);
    if (primaryGpu) {
      setGpuHist((prev) => [...prev.slice(-29), primaryGpu.utilizationPercent]);
    }
  }, [telemetry?.timestamp]);
  const vramPct =
    primaryGpu && primaryGpu.vramTotalMb > 0
      ? Math.round((primaryGpu.vramUsedMb / primaryGpu.vramTotalMb) * 100)
      : 0;
  const ramPct =
    telemetry && telemetry.ramTotalGb > 0
      ? Math.round((telemetry.ramUsedGb / telemetry.ramTotalGb) * 100)
      : 0;

  return (
    <header className="app-drag sticky top-0 z-30 h-12 border-b studio-glass px-4 flex items-center justify-between gap-4 select-none">
      {/* Left: Brand + Active Instance Switcher */}
      <div className="app-no-drag flex items-center gap-3 min-w-0">
        <div className="flex items-center gap-2.5">
          <div className="h-7 w-7 rounded-md bg-[#2563EB] text-white flex items-center justify-center font-mono font-bold text-xs">
            LB
          </div>
          <div className="hidden sm:flex items-baseline gap-2">
            <span className="text-sm font-semibold text-zinc-900 dark:text-[#F3F4F6]">
              Langbai ComfyUI
            </span>
            <span className="text-[11px] font-mono text-zinc-500 dark:text-[#9AA1B2]">v1.0</span>
          </div>
        </div>

        <div className="h-4 w-px bg-zinc-300 dark:bg-obsidian-700 hidden sm:block" />

        <button
          onClick={onGoInstances}
          className="flex items-center gap-2 rounded-md border border-zinc-300 dark:border-obsidian-700 bg-zinc-50 dark:bg-obsidian-850 px-3 py-1 text-xs text-zinc-800 dark:text-[#E5E8F0] hover:bg-zinc-100 dark:hover:bg-obsidian-800 transition-colors max-w-[260px]"
        >
          <span
            className={`h-2 w-2 rounded-full shrink-0 ${
              activeInstance.status === 'online'
                ? 'bg-emerald-500'
                : activeInstance.type === 'colab' && colabTelemetry?.runtimeActive
                ? 'bg-amber-400'
                : 'bg-zinc-400 dark:bg-zinc-500'
            }`}
          />
          {activeInstance.type === 'colab' ? (
            <Cloud className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          ) : activeInstance.type === 'remote' ? (
            <Server className="w-3.5 h-3.5 text-blue-400 shrink-0" />
          ) : (
            <Monitor className="w-3.5 h-3.5 text-zinc-500 dark:text-[#B4B8C4] shrink-0" />
          )}
          <span className="truncate font-medium">{activeInstance.name}</span>
          {activeInstance.latencyMs !== undefined && activeInstance.status === 'online' && (
            <span className="font-mono text-[11px] text-emerald-500 shrink-0">
              {activeInstance.latencyMs}ms
            </span>
          )}
        </button>

        {activeInstance.type === 'colab' && colabTelemetry && (
          <button
            onClick={onGoInstances}
            className="hidden lg:flex items-center gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-xs font-mono text-amber-600 dark:text-amber-300"
          >
            <Flame className="w-3.5 h-3.5" />
            余 {colabTelemetry.remainingCredits.toFixed(1)} CU · {colabTelemetry.hourlyCreditRate}/h
          </button>
        )}

        <a
          href={activeInstance.url}
          target="_blank"
          rel="noreferrer"
          title={`在浏览器中打开原生 ComfyUI (${activeInstance.url})`}
          className="hidden xl:inline-flex items-center gap-1 rounded-md border border-zinc-300 dark:border-obsidian-700 bg-zinc-50 dark:bg-obsidian-850 px-2 py-1 text-[11px] text-zinc-700 dark:text-[#C2C7D4] hover:text-zinc-950 dark:hover:text-white transition-colors"
        >
          <ExternalLink className="w-3 h-3" />
          原生画布
        </a>
      </div>

      {/* Right: High-Contrast Hardware Telemetry + Utilities + Window Controls */}
      <div className="app-no-drag flex items-center gap-2">
        <div className="relative">
          <button
            type="button"
            onClick={() => setShowHardwareDrawer((v) => !v)}
            className="hidden md:flex items-center gap-3 rounded-md border border-zinc-300 dark:border-obsidian-700 bg-zinc-50 dark:bg-obsidian-850 px-3 py-1 text-xs font-mono text-zinc-800 dark:text-[#E5E8F0] hover:bg-zinc-100 dark:hover:bg-obsidian-800 transition-colors"
          >
            <span className="flex items-center gap-1.5">
              <Cpu className="w-3.5 h-3.5 text-blue-500 dark:text-blue-400" />
              CPU {telemetry?.cpuUsagePercent ?? 0}%
            </span>
            <span className="h-3.5 w-px bg-zinc-300 dark:bg-obsidian-700" />
            <span className="flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5 text-emerald-500 dark:text-emerald-400" />
              RAM {telemetry?.ramUsedGb ?? 0}/{telemetry?.ramTotalGb ?? 0}G
            </span>
            {primaryGpu && (
              <>
                <span className="h-3.5 w-px bg-zinc-300 dark:bg-obsidian-700" />
                <span className="flex items-center gap-1.5 font-medium">
                  GPU {primaryGpu.utilizationPercent}% · {(primaryGpu.vramUsedMb / 1024).toFixed(1)}/
                  {(primaryGpu.vramTotalMb / 1024).toFixed(0)}G
                  {primaryGpu.temperatureC ? ` · ${primaryGpu.temperatureC}°C` : ''}
                </span>
              </>
            )}
            <ChevronDown
              className={`w-3.5 h-3.5 text-zinc-500 dark:text-[#B4B8C4] transition-transform ${
                showHardwareDrawer ? 'rotate-180' : ''
              }`}
            />
          </button>

          <AnimatePresence>
            {showHardwareDrawer && telemetry && (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 4 }}
                transition={{ duration: 0.14 }}
                className="absolute right-0 mt-2 w-80 studio-card p-4 shadow-2xl z-50"
              >
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-semibold">实时硬件监控</span>
                  <span className="text-[11px] font-mono text-zinc-500 dark:text-[#9AA1B2]">
                    {telemetry.hostname}
                  </span>
                </div>

                <div className="space-y-3 text-xs">
                  <div>
                    <div className="flex justify-between mb-1">
                      <span className="text-zinc-600 dark:text-[#C2C7D4]">
                        CPU ({telemetry.cpuCores} Cores)
                      </span>
                      <span className="font-mono font-medium">{telemetry.cpuUsagePercent}%</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-zinc-200 dark:bg-obsidian-700 overflow-hidden">
                      <motion.div
                        animate={{ width: `${telemetry.cpuUsagePercent}%` }}
                        className="h-full rounded-full bg-blue-500"
                      />
                    </div>
                    {cpuHist.length > 1 && (
                      <div className="mt-1.5">
                        <Sparkline values={cpuHist} color="#3B82F6" height={22} />
                      </div>
                    )}
                  </div>

                  <div>
                    <div className="flex justify-between mb-1">
                      <span className="text-zinc-600 dark:text-[#C2C7D4]">系统内存 (RAM)</span>
                      <span className="font-mono font-medium">
                        {telemetry.ramUsedGb} / {telemetry.ramTotalGb} GB ({ramPct}%)
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-zinc-200 dark:bg-obsidian-700 overflow-hidden">
                      <motion.div
                        animate={{ width: `${ramPct}%` }}
                        className="h-full rounded-full bg-emerald-500"
                      />
                    </div>
                  </div>

                  {primaryGpu && (
                    <div className="pt-2.5 border-t">
                      <div className="flex justify-between mb-1">
                        <span className="font-medium truncate max-w-[190px]">{primaryGpu.name}</span>
                        <span className="font-mono text-zinc-600 dark:text-[#C2C7D4]">
                          {primaryGpu.temperatureC ? `${primaryGpu.temperatureC}°C` : ''}{' '}
                          {primaryGpu.powerDrawW ? `${Math.round(primaryGpu.powerDrawW)}W` : ''}
                        </span>
                      </div>
                      <div className="flex justify-between text-[11px] text-zinc-500 dark:text-[#9AA1B2] mb-1">
                        <span>显存 VRAM</span>
                        <span className="font-mono">
                          {(primaryGpu.vramUsedMb / 1024).toFixed(1)} /{' '}
                          {(primaryGpu.vramTotalMb / 1024).toFixed(1)} GB ({vramPct}%)
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-zinc-200 dark:bg-obsidian-700 overflow-hidden">
                        <motion.div
                          animate={{ width: `${vramPct}%` }}
                          className="h-full rounded-full bg-amber-500"
                        />
                      </div>
                      {gpuHist.length > 1 && (
                        <div className="mt-1.5">
                          <Sparkline values={gpuHist} color="#F59E0B" height={22} />
                        </div>
                      )}
                    </div>
                  )}

                  <div className="pt-2 border-t flex items-center justify-between text-xs text-zinc-600 dark:text-[#C2C7D4]">
                    <span className="flex items-center gap-1.5">
                      <HardDrive className="w-3.5 h-3.5" /> 磁盘可用
                    </span>
                    <span className="font-mono">
                      {telemetry.diskFreeGb} / {telemetry.diskTotalGb} GB
                    </span>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <button
          onClick={onOpenPalette}
          className="hidden sm:flex items-center gap-1 rounded-md border border-zinc-300 dark:border-obsidian-700 bg-zinc-50 dark:bg-obsidian-850 px-2.5 py-1 text-xs text-zinc-700 dark:text-[#D5D9E4] hover:bg-zinc-100 dark:hover:bg-obsidian-800 transition-colors"
          title="快捷指令 (Ctrl+K)"
        >
          <Command className="w-3.5 h-3.5" />
          <span className="font-mono">K</span>
        </button>

        <button
          onClick={onToggleSound}
          className="rounded-md border border-zinc-300 dark:border-obsidian-700 bg-zinc-50 dark:bg-obsidian-850 p-1.5 text-zinc-700 dark:text-[#D5D9E4] hover:bg-zinc-100 dark:hover:bg-obsidian-800 transition-colors"
          title={soundEnabled ? '关闭完成提示音' : '开启完成提示音'}
          aria-label={soundEnabled ? '关闭完成提示音' : '开启完成提示音'}
        >
          {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4 text-zinc-400" />}
        </button>

        <button
          onClick={onToggleTheme}
          className="rounded-md border border-zinc-300 dark:border-obsidian-700 bg-zinc-50 dark:bg-obsidian-850 p-1.5 text-zinc-700 dark:text-[#D5D9E4] hover:bg-zinc-100 dark:hover:bg-obsidian-800 transition-colors"
          title={darkMode ? '切换浅色主题' : '切换深色主题'}
        >
          {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>

        {desktop?.isDesktop && (
          <div className="flex items-center ml-1 pl-2 border-l border-zinc-300 dark:border-obsidian-700 gap-0.5">
            <button
              onClick={() => desktop.minimize()}
              className="p-1.5 rounded hover:bg-zinc-200 dark:hover:bg-obsidian-800 text-zinc-700 dark:text-[#D5D9E4]"
              aria-label="最小化"
            >
              <Minus className="w-4 h-4" />
            </button>
            <button
              onClick={() => desktop.toggleMaximize()}
              className="p-1.5 rounded hover:bg-zinc-200 dark:hover:bg-obsidian-800 text-zinc-700 dark:text-[#D5D9E4]"
              aria-label="最大化"
            >
              <Square className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => desktop.close()}
              className="p-1.5 rounded hover:bg-rose-600 hover:text-white text-zinc-700 dark:text-[#D5D9E4] transition-colors"
              aria-label="关闭"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    </header>
  );
};
