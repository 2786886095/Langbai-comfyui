import React, { useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Dices, Pin, PinOff, Upload, Code2, Lock, Unlock, Brush } from 'lucide-react';
import type { CompiledParam } from '@langbai/core';
import { api } from '../lib/api';
import { SearchableSelect } from './SearchableSelect';
import { MaskEditorModal } from './MaskEditorModal';
import { PromptEditor } from './PromptEditor';

interface ParamControlProps {
  param: CompiledParam;
  onChange: (paramId: string, value: unknown) => void;
  onTogglePin?: (paramId: string, pinned: boolean) => void;
  showNodeBadge?: boolean;
  hideLabelWhenMatchesNode?: boolean;
}

const PARAM_MEANINGS: Record<string, string> = {
  unet_name: '扩散主模型',
  ckpt_name: '大模型权重',
  clip_name: '文本编码器',
  clip_name1: '文本编码器 1',
  clip_name2: '文本编码器 2',
  vae_name: 'VAE 解码器',
  lora_name: 'LoRA 权重',
  control_net_name: 'ControlNet 模型',
  model_name: '模型文件',
  width: '画面宽度',
  height: '画面高度',
  batch_size: '单批张数',
  steps: '采样步数',
  cfg: '提示词相关性',
  guidance: '引导强度',
  seed: '随机种子',
  noise_seed: '噪声种子',
  sampler_name: '采样算法',
  scheduler: '步长调度器',
  denoise: '重绘幅度',
  strength: '控制强度',
  strength_model: '模型权重',
  strength_clip: '文本权重',
  start_percent: '起始生效',
  end_percent: '结束生效',
  shift: '时间步偏移',
  weight_dtype: '量化精度',
  type: '编码器架构',
  device: '运行设备',
  image: '输入底图',
  mask: '重绘遮罩',
  filename_prefix: '保存前缀',
  fps: '视频帧率',
  length: '视频帧数',
  frame_rate: '视频帧率',
  upscale_by: '放大倍率',
  scale_by: '缩放倍率',
  megapixels: '目标像素',
  clip_skip: 'CLIP 跳过层',
  stop_at_clip_layer: 'CLIP 跳过层',
  eta: '随机扰动',
  s_churn: '噪声搅动',
  positive: '正向提示词',
  negative: '负向提示词',
};

function getParamMeaning(param: CompiledParam): string {
  const key = param.inputKey.toLowerCase();
  if (PARAM_MEANINGS[key]) return PARAM_MEANINGS[key];
  if (key.includes('lora')) return 'LoRA 权重';
  if (key.includes('vae')) return 'VAE 解码器';
  if (key.includes('clip') || key.includes('text_encoder')) return '文本编码器';
  if (key.includes('unet') || key.includes('ckpt') || key.includes('model')) return '模型权重';
  if (key.includes('seed')) return '随机种子';
  if (key.includes('step')) return '采样步数';
  if (key.includes('cfg') || key.includes('guidance')) return '引导相关性';
  if (key.includes('denoise')) return '重绘幅度';
  if (key.includes('strength') || key.includes('weight')) return '作用强度';
  if (key.includes('width')) return '画面宽度';
  if (key.includes('height')) return '画面高度';
  return '';
}

export const ParamControl: React.FC<ParamControlProps> = ({
  param,
  onChange,
  onTogglePin,
  showNodeBadge = false,
  hideLabelWhenMatchesNode = false,
}) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [seedLocked, setSeedLocked] = useState(false);
  const [maskOpen, setMaskOpen] = useState(false);

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const uploaded = await api.uploadMedia(file);
      onChange(param.id, uploaded.name);
    } catch (err) {
      window.dispatchEvent(
        new CustomEvent('langbai:toast', {
          detail: `上传图片到 ComfyUI 失败：${err instanceof Error ? err.message : '请确认实例在线'}`,
        }),
      );
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="group py-3 border-b border-zinc-200 dark:border-obsidian-700/70 last:border-b-0">
      {/* Crisp High-Contrast Row Header */}
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-xs font-medium text-zinc-900 dark:text-[#ECEFF5] truncate">
            {hideLabelWhenMatchesNode &&
            (param.controlType === 'prompt' || param.controlType === 'negative-prompt')
              ? param.label
              : param.controlType === 'prompt'
              ? param.nodeTitle || '正向提示词'
              : param.controlType === 'negative-prompt'
              ? param.nodeTitle || '负向提示词'
              : param.label}
          </span>
          {param.controlType !== 'prompt' && param.controlType !== 'negative-prompt' && (() => {
            const meaning = getParamMeaning(param);
            const badgeText = meaning || (showNodeBadge || param.isCustomNode ? param.nodeTitle : '');
            if (!badgeText) return null;
            return (
              <span
                title={showNodeBadge || param.isCustomNode ? `${badgeText} · 节点: ${param.nodeTitle}` : badgeText}
                className="rounded bg-zinc-200/80 dark:bg-obsidian-800 px-1.5 py-0.5 text-[11px] font-medium text-zinc-700 dark:text-[#C4CAD6] truncate max-w-[150px]"
              >
                {badgeText}
              </span>
            );
          })()}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {param.controlType === 'number-slider' && (
            <span className="font-mono text-xs font-semibold text-blue-600 dark:text-blue-400">
              {String(param.value)}
            </span>
          )}
          {onTogglePin && (
            <button
              type="button"
              onClick={() => onTogglePin(param.id, !param.pinned)}
              title={param.pinned ? '从常用面板取消置顶' : '置顶到常用面板'}
              className={`rounded p-1 transition-colors ${
                param.pinned
                  ? 'text-blue-600 dark:text-blue-400 bg-blue-500/10'
                  : 'text-zinc-500 dark:text-[#9AA1B2] opacity-60 group-hover:opacity-100 hover:bg-zinc-200 dark:hover:bg-obsidian-800'
              }`}
            >
              {param.pinned ? <Pin className="w-3.5 h-3.5" /> : <PinOff className="w-3.5 h-3.5" />}
            </button>
          )}
        </div>
      </div>

      {/* Control Input */}
      {(param.controlType === 'prompt' || param.controlType === 'negative-prompt') && (
        <PromptEditor
          label=""
          value={String(param.value ?? '')}
          isNegative={param.controlType === 'negative-prompt'}
          onChange={(next) => onChange(param.id, next)}
          onOpenCodex={() => window.dispatchEvent(new CustomEvent('langbai:navigate', { detail: 'library' }))}
          onGoSettings={() => window.dispatchEvent(new CustomEvent('langbai:navigate', { detail: 'settings' }))}
          onNotify={(msg) => window.dispatchEvent(new CustomEvent('langbai:toast', { detail: msg }))}
        />
      )}

      {param.controlType === 'text' && (
        <input
          type="text"
          value={String(param.value ?? '')}
          onChange={(e) => onChange(param.id, e.target.value)}
          className="w-full rounded-md border border-zinc-300 dark:border-obsidian-700 bg-zinc-50 dark:bg-obsidian-850 px-3 py-1.5 text-xs text-zinc-900 dark:text-[#F3F4F6] focus:border-blue-500 focus:outline-none"
        />
      )}

      {param.controlType === 'number-slider' && (
        <div className="flex items-center gap-3">
          <input
            type="range"
            min={param.min ?? 0}
            max={param.max ?? 100}
            step={param.step ?? 1}
            value={Number(param.value ?? 0)}
            onChange={(e) => onChange(param.id, Number(e.target.value))}
            className="flex-1"
          />
          <input
            type="number"
            min={param.min}
            max={param.max}
            step={param.step ?? 1}
            value={Number(param.value ?? 0)}
            onChange={(e) => onChange(param.id, Number(e.target.value))}
            className="w-20 rounded-md border border-zinc-300 dark:border-obsidian-700 bg-zinc-50 dark:bg-obsidian-850 px-2 py-1 text-right font-mono text-xs text-zinc-900 dark:text-[#F3F4F6] focus:border-blue-500 focus:outline-none"
          />
        </div>
      )}

      {param.controlType === 'number-input' && (
        <input
          type="number"
          step={param.step ?? 1}
          value={Number(param.value ?? 0)}
          onChange={(e) => onChange(param.id, Number(e.target.value))}
          className="w-full rounded-md border border-zinc-300 dark:border-obsidian-700 bg-zinc-50 dark:bg-obsidian-850 px-3 py-1.5 font-mono text-xs text-zinc-900 dark:text-[#F3F4F6] focus:border-blue-500 focus:outline-none"
        />
      )}

      {param.controlType === 'seed' && (
        <div className="flex items-center gap-1.5">
          <input
            type="number"
            disabled={seedLocked}
            value={Number(param.value ?? 0)}
            onChange={(e) => onChange(param.id, Number(e.target.value))}
            className="flex-1 rounded-md border border-zinc-300 dark:border-obsidian-700 bg-zinc-50 dark:bg-obsidian-850 px-3 py-1.5 font-mono text-xs text-zinc-900 dark:text-[#F3F4F6] focus:border-blue-500 focus:outline-none disabled:opacity-60"
          />
          <button
            type="button"
            onClick={() => setSeedLocked((v) => !v)}
            className={`rounded-md border px-2 py-1.5 text-xs inline-flex items-center gap-1 transition-colors ${
              seedLocked
                ? 'border-blue-500 bg-blue-500/15 text-blue-600 dark:text-blue-400'
                : 'btn-secondary'
            }`}
            title={seedLocked ? '已锁定种子输入框' : '点击锁定种子输入框'}
          >
            {seedLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
          </button>
          <motion.button
            whileTap={{ scale: 0.94 }}
            type="button"
            disabled={seedLocked}
            onClick={() => onChange(param.id, Math.floor(Math.random() * 9999999999))}
            className="btn-secondary rounded-md px-2.5 py-1.5 text-xs inline-flex items-center gap-1 disabled:opacity-50"
            title="生成新随机种子"
          >
            <Dices className="w-3.5 h-3.5" />
            随机
          </motion.button>
        </div>
      )}

      {param.controlType === 'select' && (
        <SearchableSelect
          value={String(param.value ?? '')}
          options={param.options ?? []}
          onChange={(next) => onChange(param.id, next)}
          placeholder="搜索或选择..."
        />
      )}

      {param.controlType === 'toggle' && (
        <button
          type="button"
          onClick={() => onChange(param.id, !param.value)}
          className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
            param.value ? 'bg-[#2563EB]' : 'bg-zinc-300 dark:bg-obsidian-700'
          }`}
        >
          <motion.span
            layout
            transition={{ type: 'spring', stiffness: 520, damping: 36 }}
            className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow ${
              param.value ? 'translate-x-[18px]' : 'translate-x-1'
            }`}
          />
        </button>
      )}

      {param.controlType === 'media-upload' && (
        <div className="flex items-center gap-1.5">
          <input
            ref={fileRef}
            type="file"
            accept="image/*,video/*"
            onChange={handleFile}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="flex-1 flex items-center justify-center gap-2 rounded-md border border-dashed border-zinc-400 dark:border-obsidian-700 bg-zinc-50 dark:bg-obsidian-850 px-3 py-2 text-xs text-zinc-700 dark:text-[#D5D9E4] hover:border-blue-500 transition-colors truncate"
          >
            <Upload className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">
              {uploading ? '上传中...' : String(param.value || '上传参考图')}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setMaskOpen(true)}
            className="btn-secondary rounded-md px-2.5 py-2 text-xs inline-flex items-center gap-1 shrink-0"
            title="打开局部重绘遮罩画板"
          >
            <Brush className="w-3.5 h-3.5" />
            遮罩
          </button>
          <MaskEditorModal
            open={maskOpen}
            onClose={() => setMaskOpen(false)}
            onSaveUploaded={(filename) => onChange(param.id, filename)}
          />
        </div>
      )}

      {param.controlType === 'json-fallback' && (
        <div className="flex items-center gap-2 rounded-md bg-zinc-100 dark:bg-obsidian-850 px-2.5 py-1.5 text-xs font-mono text-zinc-600 dark:text-[#B4B8C4]">
          <Code2 className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">{JSON.stringify(param.value)}</span>
        </div>
      )}
    </div>
  );
};
