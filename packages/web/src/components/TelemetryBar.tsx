import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Cpu,
  HardDrive,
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
  Volume2,
  VolumeX,
  Settings,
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
  onGoSettings: () => void;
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
  onGoSettings,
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
    <header className="app-drag sticky top-0 z-30 h-12 border-b studio-glass px-4 flex items-center justify-between gap-3 select-none">
      {/* Left: Brand + Active Instance Pill (Strictly single-line, zero wrap!) */}
      <div className="app-no-drag flex items-center gap-3 min-w-0">
        <div className="flex items-center gap-2 shrink-0 whitespace-nowrap">
          <img
            src="/icon.png"
            alt="Langbai ComfyUI"
            className="h-7 w-7 rounded-md object-cover shadow-sm ring-1 ring-blue-500/30"
          />
          <span className="hidden sm:inline text-sm font-semibold text-zinc-900 dark:text-[#ECEFF5] whitespace-nowrap">
            Langbai ComfyUI
          </span>
        </div>

        <div className="h-4 w-px bg-zinc-300 dark:bg-obsidian-700 hidden sm:block shrink-0" />

        <motion.button
          whileHover={{ y: -0.5 }}
          whileTap={{ scale: 0.97 }}
          onClick={onGoInstances}
          className="flex items-center gap-2 rounded-md border border-zinc-300 dark:border-obsidian-700 bg-zinc-50 dark:bg-obsidian-850 px-3 py-1 text-xs font-medium text-zinc-800 dark:text-[#ECEFF5] hover:bg-zinc-100 dark:hover:bg-obsidian-800 transition-colors whitespace-nowrap shrink-0 max-w-[240px]"
        >
          <span
            className={`h-2 w-2 rounded-full shrink-0 ${
              activeInstance.status === 'online'
                ? 'bg-emerald-500'
                : activeInstance.type === 'colab' && colabTelemetry?.connected
                ? 'bg-amber-400'
                : 'bg-zinc-400 dark:bg-zinc-500'
            }`}
          />
          {activeInstance.type === 'colab' ? (
            <Cloud className="w-3.5 h-3.5 text-amber-500 shrink-0" />
          ) : activeInstance.type === 'remote' ? (
            <Server className="w-3.5 h-3.5 text-blue-500 shrink-0" />
          ) : (
            <Monitor className="w-3.5 h-3.5 text-zinc-500 dark:text-[#B4B8C4] shrink-0" />
          )}
          <span className="truncate">{activeInstance.name}</span>
          {activeInstance.latencyMs !== undefined && activeInstance.status === 'online' && (
            <span className="font-mono text-[11px] text-emerald-500 shrink-0">
              {activeInstance.latencyMs}ms
            </span>
          )}
        </motion.button>
      </div>

      {/* Right: Compact Single-Line Telemetry + Grouped Action Icons + Window Controls */}
      <div className="app-no-drag flex items-center gap-2 shrink-0">
        <div className="relative">
          <motion.button
            whileTap={{ scale: 0.98 }}
            type="button"
            onClick={() => setShowHardwareDrawer((v) => !v)}
            className="hidden lg:flex items-center gap-2.5 rounded-md border border-zinc-300 dark:border-obsidian-700 bg-zinc-50 dark:bg-obsidian-850 px-3 py-1 text-xs font-mono text-zinc-800 dark:text-[#ECEFF5] hover:bg-zinc-100 dark:hover:bg-obsidian-800 transition-colors whitespace-nowrap"
          >
            <span className="flex items-center gap-1">
              <Cpu className="w-3.5 h-3.5 text-blue-500" />
              CPU {telemetry?.cpuUsagePercent ?? 0}%
            </span>
            <span className="text-zinc-300 dark:text-obsidian-700">|</span>
            <span className="flex items-center gap-1">
              <Activity className="w-3.5 h-3.5 text-emerald-500" />
              RAM {telemetry?.ramUsedGb ?? 0}/{telemetry?.ramTotalGb ?? 0}G
            </span>
            {primaryGpu && (
              <>
                <span className="text-zinc-300 dark:text-obsidian-700">|</span>
                <span className="font-semibold">
                  GPU {primaryGpu.utilizationPercent}% · {(primaryGpu.vramUsedMb / 1024).toFixed(1)}G
                  {primaryGpu.temperatureC ? ` · ${primaryGpu.temperatureC}°C` : ''}
                </span>
              </>
            )}
            <ChevronDown
              className={`w-3.5 h-3.5 text-zinc-500 dark:text-[#B4B8C4] transition-transform ${
                showHardwareDrawer ? 'rotate-180' : ''
              }`}
            />
          </motion.button>

          <AnimatePresence>
            {showHardwareDrawer && telemetry && (
              <motion.div
                initial={{ opacity: 0, y: 6, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 4, scale: 0.97 }}
                transition={{ type: 'spring', stiffness: 460, damping: 32 }}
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
                      <span className="font-mono font-semibold">{telemetry.cpuUsagePercent}%</span>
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
                      <span className="font-mono font-semibold">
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
                        <span className="font-semibold truncate max-w-[190px]">{primaryGpu.name}</span>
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

        {/* Clean Unified Icon Group */}
        <div className="flex items-center rounded-md border border-zinc-300 dark:border-obsidian-700 bg-zinc-50 dark:bg-obsidian-850 p-0.5 gap-0.5">
          <button
            onClick={onOpenPalette}
            className="hidden sm:flex items-center gap-1 rounded px-2 py-1 text-xs font-mono text-zinc-700 dark:text-[#D5D9E4] hover:bg-zinc-200/70 dark:hover:bg-obsidian-800 transition-colors"
            title="快捷指令 (Ctrl+K)"
          >
            <Command className="w-3.5 h-3.5" />
            <span>K</span>
          </button>

          <button
            onClick={onToggleSound}
            className="rounded p-1.5 text-zinc-700 dark:text-[#D5D9E4] hover:bg-zinc-200/70 dark:hover:bg-obsidian-800 transition-colors"
            title={soundEnabled ? '关闭完成提示音' : '开启完成提示音'}
            aria-label={soundEnabled ? '关闭完成提示音' : '开启完成提示音'}
          >
            {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5 text-zinc-400" />}
          </button>

          <button
            onClick={onToggleTheme}
            className="rounded p-1.5 text-zinc-700 dark:text-[#D5D9E4] hover:bg-zinc-200/70 dark:hover:bg-obsidian-800 transition-colors"
            title={darkMode ? '切换浅色主题' : '切换深色主题'}
            aria-label={darkMode ? '切换浅色主题' : '切换深色主题'}
          >
            {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          </button>

          <button
            onClick={onGoSettings}
            className="rounded p-1.5 text-zinc-700 dark:text-[#D5D9E4] hover:bg-zinc-200/70 dark:hover:bg-obsidian-800 transition-colors"
            title="软件设置"
            aria-label="软件设置"
          >
            <Settings className="w-3.5 h-3.5" />
          </button>
        </div>

        {desktop?.isDesktop && (
          <div className="flex items-center pl-1.5 border-l border-zinc-300 dark:border-obsidian-700 gap-0.5">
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
