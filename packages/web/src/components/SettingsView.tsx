import React from 'react';
import { motion } from 'framer-motion';
import {
  Palette,
  Volume2,
  Globe,
  Keyboard,
  Info,
  RotateCcw,
  Sun,
  Moon,
  Sparkles,
} from 'lucide-react';
import type { KernelSettings } from '@langbai/core';
import { api } from '../lib/api';
import { playCompletionChime } from '../lib/completion-sound';
import { SearchableSelect } from './SearchableSelect';

export interface UiPreferences {
  fontWeight: 400 | 500 | 600;
  fontSize: 12 | 13 | 14;
  reducedMotion: boolean;
}

interface SettingsViewProps {
  darkMode: boolean;
  soundEnabled: boolean;
  prefs: UiPreferences;
  kernelSettings: KernelSettings;
  onToggleTheme: (dark: boolean) => void;
  onToggleSound: (enabled: boolean) => void;
  onChangePrefs: (patch: Partial<UiPreferences>) => void;
  onRefreshState: () => Promise<void>;
  onToast: (msg: string) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  darkMode,
  soundEnabled,
  prefs,
  kernelSettings,
  onToggleTheme,
  onToggleSound,
  onChangePrefs,
  onRefreshState,
  onToast,
}) => {
  return (
    <div className="max-w-4xl mx-auto space-y-5 pb-8">
      <div>
        <h2 className="text-base font-semibold">软件设置</h2>
        <p className="text-xs text-zinc-500 dark:text-[#9AA1B2] mt-0.5">
          自定义工作台的外观、字体粗细、交互动效、提示音、镜像源与快捷键偏好
        </p>
      </div>

      {/* 1. Appearance, Typography & Motion */}
      <section className="studio-card p-5 space-y-4">
        <div className="flex items-center gap-2 text-sm font-semibold pb-2 border-b">
          <Palette className="w-4 h-4 text-blue-500" />
          外观、字体与交互动画
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          {/* Theme */}
          <div className="space-y-1.5">
            <div className="font-semibold">界面主题</div>
            <div className="grid grid-cols-2 gap-2">
              <motion.button
                whileTap={{ scale: 0.97 }}
                type="button"
                onClick={() => onToggleTheme(true)}
                className={`rounded-md border py-2 px-3 inline-flex items-center justify-center gap-2 transition-colors ${
                  darkMode
                    ? 'border-blue-500 bg-blue-500/15 text-blue-600 dark:text-blue-300 font-semibold'
                    : 'btn-secondary'
                }`}
              >
                <Moon className="w-3.5 h-3.5" /> 深色护眼
              </motion.button>
              <motion.button
                whileTap={{ scale: 0.97 }}
                type="button"
                onClick={() => onToggleTheme(false)}
                className={`rounded-md border py-2 px-3 inline-flex items-center justify-center gap-2 transition-colors ${
                  !darkMode
                    ? 'border-blue-500 bg-blue-500/15 text-blue-600 dark:text-blue-300 font-semibold'
                    : 'btn-secondary'
                }`}
              >
                <Sun className="w-3.5 h-3.5" /> 浅色画廊
              </motion.button>
            </div>
          </div>

          {/* Font Weight */}
          <div className="space-y-1.5">
            <div className="font-semibold">界面字体粗细</div>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { value: 400, label: '常规' },
                  { value: 500, label: '舒适 (推荐)' },
                  { value: 600, label: '清晰加粗' },
                ] as const
              ).map((opt) => (
                <motion.button
                  key={opt.value}
                  whileTap={{ scale: 0.97 }}
                  type="button"
                  onClick={() => onChangePrefs({ fontWeight: opt.value })}
                  className={`rounded-md border py-2 px-2 transition-colors ${
                    prefs.fontWeight === opt.value
                      ? 'border-blue-500 bg-blue-500/15 text-blue-600 dark:text-blue-300 font-semibold'
                      : 'btn-secondary'
                  }`}
                >
                  {opt.label}
                </motion.button>
              ))}
            </div>
          </div>

          {/* Font Size */}
          <div className="space-y-1.5">
            <div className="font-semibold">全局字号</div>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { value: 12, label: '紧凑 (12px)' },
                  { value: 13, label: '标准 (13px)' },
                  { value: 14, label: '大号 (14px)' },
                ] as const
              ).map((opt) => (
                <motion.button
                  key={opt.value}
                  whileTap={{ scale: 0.97 }}
                  type="button"
                  onClick={() => onChangePrefs({ fontSize: opt.value })}
                  className={`rounded-md border py-2 px-2 transition-colors ${
                    prefs.fontSize === opt.value
                      ? 'border-blue-500 bg-blue-500/15 text-blue-600 dark:text-blue-300 font-semibold'
                      : 'btn-secondary'
                  }`}
                >
                  {opt.label}
                </motion.button>
              ))}
            </div>
          </div>

          {/* Motion */}
          <div className="space-y-1.5">
            <div className="font-semibold">交互动画效果</div>
            <div className="grid grid-cols-2 gap-2">
              <motion.button
                whileTap={{ scale: 0.97 }}
                type="button"
                onClick={() => onChangePrefs({ reducedMotion: false })}
                className={`rounded-md border py-2 px-3 inline-flex items-center justify-center gap-1.5 transition-colors ${
                  !prefs.reducedMotion
                    ? 'border-blue-500 bg-blue-500/15 text-blue-600 dark:text-blue-300 font-semibold'
                    : 'btn-secondary'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" /> 流畅弹簧动效
              </motion.button>
              <motion.button
                whileTap={{ scale: 0.97 }}
                type="button"
                onClick={() => onChangePrefs({ reducedMotion: true })}
                className={`rounded-md border py-2 px-3 transition-colors ${
                  prefs.reducedMotion
                    ? 'border-blue-500 bg-blue-500/15 text-blue-600 dark:text-blue-300 font-semibold'
                    : 'btn-secondary'
                }`}
              >
                精简减弱动效
              </motion.button>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Sound & Generation */}
      <section className="studio-card p-5 space-y-4">
        <div className="flex items-center gap-2 text-sm font-semibold pb-2 border-b">
          <Volume2 className="w-4 h-4 text-emerald-500" />
          生成提示音与批量保护
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <div>
            <div className="font-semibold">生图完成提示音</div>
            <div className="text-zinc-500 dark:text-[#9AA1B2] mt-0.5">
              出图结束时播放轻柔双音提示，切到其他窗口也能第一时间知道
            </div>
          </div>
          <div className="flex items-center gap-2">
            <motion.button
              whileTap={{ scale: 0.96 }}
              type="button"
              onClick={() => playCompletionChime()}
              className="btn-secondary rounded-md px-3 py-1.5 text-xs"
            >
              试听提示音
            </motion.button>
            <button
              type="button"
              onClick={() => onToggleSound(!soundEnabled)}
              className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                soundEnabled ? 'btn-primary' : 'btn-secondary'
              }`}
            >
              {soundEnabled ? '已开启' : '已静音'}
            </button>
          </div>
        </div>
      </section>

      {/* 3. Network, Mirrors & Local Kernel Defaults */}
      <section className="studio-card p-5 space-y-4">
        <div className="flex items-center gap-2 text-sm font-semibold pb-2 border-b">
          <Globe className="w-4 h-4 text-amber-500" />
          网络镜像与本机默认启动参数
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <label className="space-y-1.5">
            <span className="font-semibold">HuggingFace 镜像地址</span>
            <input
              type="url"
              defaultValue={kernelSettings.hfMirrorUrl}
              onBlur={async (e) => {
                if (e.target.value.trim() === kernelSettings.hfMirrorUrl) return;
                await api.updateKernelSettings({ hfMirrorUrl: e.target.value.trim() });
                await onRefreshState();
                onToast('已保存镜像地址');
              }}
              className="w-full rounded-md border bg-zinc-50 dark:bg-obsidian-850 px-3 py-1.5 font-mono"
            />
          </label>

          <div className="space-y-1.5">
            <span className="font-semibold">默认显存优化模式</span>
            <SearchableSelect
              value={kernelSettings.vramMode}
              options={[
                { value: 'auto', label: '自动 (Default)' },
                { value: 'highvram', label: '--highvram (24G+)' },
                { value: 'normalvram', label: '--normalvram (12-16G)' },
                { value: 'medvram', label: '--medvram (8-12G)' },
                { value: 'lowvram', label: '--lowvram (6-8G 省显存)' },
              ]}
              onChange={async (v) => {
                await api.updateKernelSettings({ vramMode: v as KernelSettings['vramMode'] });
                await onRefreshState();
                onToast('已更新默认显存模式');
              }}
              allowCustom={false}
              searchable={false}
            />
          </div>
        </div>
      </section>

      {/* 4. Shortcuts & Reset Layout */}
      <section className="studio-card p-5 space-y-4">
        <div className="flex items-center justify-between pb-2 border-b">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Keyboard className="w-4 h-4 text-blue-500" />
            常用快捷键与布局重置
          </div>
          <motion.button
            whileTap={{ scale: 0.96 }}
            type="button"
            onClick={() => {
              localStorage.removeItem('langbai-sidebar-w');
              localStorage.removeItem('langbai-gallery-w');
              onChangePrefs({ fontWeight: 500, fontSize: 13, reducedMotion: false });
              onToast('已重置面板宽度与默认排版设置');
            }}
            className="btn-secondary rounded-md px-3 py-1.5 text-xs inline-flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            恢复默认布局
          </motion.button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
          {[
            ['Ctrl + Enter', '立即运行当前工作流'],
            ['Ctrl + K', '打开全局快捷指令面板'],
            ['Ctrl + ↑ / ↓', '调节提示词中选中词条的权重'],
            ['Ctrl + 滚轮', '缩放画布视图（双击切换 100%/150%）'],
            ['← / → / Esc', '独立大图 Lightbox 翻页与关闭'],
            ['Ctrl + Z', '遮罩画板撤销上一笔'],
          ].map(([key, desc]) => (
            <div
              key={key}
              className="flex items-center justify-between rounded-md border bg-zinc-50 dark:bg-obsidian-850 px-3 py-2"
            >
              <span className="text-zinc-600 dark:text-[#C2C7D4]">{desc}</span>
              <kbd className="rounded border bg-white dark:bg-obsidian-900 px-2 py-0.5 font-mono text-[11px]">
                {key}
              </kbd>
            </div>
          ))}
        </div>
      </section>

      {/* 5. About */}
      <section className="studio-card p-4 flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500 dark:text-[#9AA1B2]">
        <div className="flex items-center gap-2">
          <Info className="w-4 h-4" />
          <span>Langbai ComfyUI Workbench v1.0.0 · MIT Open Source</span>
        </div>
        <span className="font-mono">github.com/2786886095/Langbai-comfyui</span>
      </section>
    </div>
  );
};
