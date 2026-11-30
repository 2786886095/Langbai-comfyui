import React, { useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Dices, Pin, PinOff, Upload, Code2, Lock, Unlock, Trash2, Brush, Tag } from 'lucide-react';
import type { CompiledParam } from '@langbai/core';
import { api } from '../lib/api';
import { SearchableSelect } from './SearchableSelect';
import { MaskEditorModal } from './MaskEditorModal';

const POSITIVE_CHIPS = [
  { label: '柔光摄影', text: 'soft directional studio daylight, natural shadows' },
  { label: '中画幅质感', text: 'Hasselblad medium format, crisp micro-texture, 85mm' },
  { label: '电影色调', text: 'subtle Kodak Portra color grading, cinematic depth of field' },
  { label: '极简建筑', text: 'minimalist architectural composition, clean geometry' },
];

const NEGATIVE_CHIPS = [
  { label: '通用防崩', text: 'lowres, blurry, artifacts, watermark, text, jpeg artifacts' },
  { label: '人像防畸形', text: 'bad anatomy, extra fingers, deformed hands, mutated' },
];

function adjustPromptWeight(
  text: string,
  selStart: number,
  selEnd: number,
  delta: number
): { nextText: string; nextStart: number; nextEnd: number } | null {
  if (selStart === selEnd) return null;
  const selected = text.slice(selStart, selEnd);
  const weightedMatch = selected.match(/^\((.+):(\d+(?:\.\d+)?)\)$/);
  let replacement: string;
  if (weightedMatch) {
    const inner = weightedMatch[1];
    const nextW = Math.max(0.1, Math.min(2.5, Number((Number(weightedMatch[2]) + delta).toFixed(2))));
    replacement = Math.abs(nextW - 1.0) < 0.01 ? inner : `(${inner}:${nextW.toFixed(1)})`;
  } else {
    const nextW = Number((1.0 + delta).toFixed(2));
    replacement = `(${selected}:${nextW.toFixed(1)})`;
  }
  const nextText = text.slice(0, selStart) + replacement + text.slice(selEnd);
  return { nextText, nextStart: selStart, nextEnd: selStart + replacement.length };
}

interface ParamControlProps {
  param: CompiledParam;
  onChange: (paramId: string, value: unknown) => void;
  onTogglePin?: (paramId: string, pinned: boolean) => void;
  showNodeBadge?: boolean;
  hideLabelWhenMatchesNode?: boolean;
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
  const [showChips, setShowChips] = useState(false);

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const uploaded = await api.uploadMedia(file);
      onChange(param.id, uploaded.name);
    } catch {
      onChange(param.id, file.name);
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
          {(showNodeBadge || param.isCustomNode) &&
            param.controlType !== 'prompt' &&
            param.controlType !== 'negative-prompt' && (
              <span className="rounded bg-zinc-200/80 dark:bg-obsidian-800 px-1.5 py-0.5 text-[11px] font-mono text-zinc-600 dark:text-[#B4B8C4] truncate max-w-[140px]">
                {param.nodeTitle}
              </span>
            )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {(param.controlType === 'prompt' || param.controlType === 'negative-prompt') && (
            <>
              <button
                type="button"
                onClick={() => setShowChips((v) => !v)}
                title="插入常用提示词片段"
                className={`rounded px-1.5 py-0.5 text-[11px] inline-flex items-center gap-1 transition-colors ${
                  showChips
                    ? 'bg-blue-500/15 text-blue-600 dark:text-blue-400'
                    : 'text-zinc-500 dark:text-[#9AA1B2] hover:bg-zinc-200 dark:hover:bg-obsidian-800'
                }`}
              >
                <Tag className="w-3 h-3" />
                词库
              </button>
              <button
                type="button"
                onClick={() => onChange(param.id, '')}
                title="清空提示词"
                className="text-zinc-500 dark:text-[#9AA1B2] hover:text-rose-500 transition-colors p-0.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </>
          )}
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
        <div className="space-y-1.5">
          {showChips && (
            <div className="flex flex-wrap gap-1.5 pb-1">
              {(param.controlType === 'negative-prompt' ? NEGATIVE_CHIPS : POSITIVE_CHIPS).map((c) => (
                <button
                  key={c.label}
                  type="button"
                  onClick={() => {
                    const cur = String(param.value ?? '').trim();
                    const next = cur ? `${cur}, ${c.text}` : c.text;
                    onChange(param.id, next);
                  }}
                  className="rounded border border-zinc-300 dark:border-obsidian-700 bg-zinc-100 dark:bg-obsidian-850 px-2 py-0.5 text-[11px] text-zinc-700 dark:text-[#D5D9E4] hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-300 transition-colors"
                >
                  + {c.label}
                </button>
              ))}
            </div>
          )}
          <textarea
            rows={param.controlType === 'prompt' ? 5 : 2}
            value={String(param.value ?? '')}
            onChange={(e) => onChange(param.id, e.target.value)}
            onKeyDown={(e) => {
              if (e.ctrlKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
                const ta = e.currentTarget;
                const adjusted = adjustPromptWeight(
                  ta.value,
                  ta.selectionStart,
                  ta.selectionEnd,
                  e.key === 'ArrowUp' ? 0.1 : -0.1
                );
                if (adjusted) {
                  e.preventDefault();
                  onChange(param.id, adjusted.nextText);
                  requestAnimationFrame(() => {
                    ta.setSelectionRange(adjusted.nextStart, adjusted.nextEnd);
                  });
                }
              }
            }}
            placeholder={
              param.controlType === 'prompt'
                ? '输入画面主体、构图、光线、材质描述...（选中词语按 Ctrl+↑/↓ 调节权重）'
                : '输入负向排除词 (lowres, blurry...)'
            }
            className="w-full resize-y rounded-md border border-zinc-300 dark:border-obsidian-700 bg-zinc-50 dark:bg-obsidian-850 px-3 py-2 text-[13px] leading-relaxed text-zinc-900 dark:text-[#F3F4F6] placeholder:text-zinc-400 dark:placeholder:text-[#808799] focus:border-blue-500 focus:outline-none"
          />
          <div className="flex justify-between text-[11px] font-mono text-zinc-500 dark:text-[#9AA1B2]">
            <span>选中文本按 Ctrl+↑/↓ 调权重</span>
            <span>{String(param.value ?? '').length} 字符</span>
          </div>
        </div>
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
            value={Number(param.value ?? 0)}
            onChange={(e) => onChange(param.id, Number(e.target.value))}
            className="flex-1 rounded-md border border-zinc-300 dark:border-obsidian-700 bg-zinc-50 dark:bg-obsidian-850 px-3 py-1.5 font-mono text-xs text-zinc-900 dark:text-[#F3F4F6] focus:border-blue-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setSeedLocked((v) => !v)}
            className={`rounded-md border px-2 py-1.5 text-xs inline-flex items-center gap-1 transition-colors ${
              seedLocked
                ? 'border-blue-500 bg-blue-500/15 text-blue-600 dark:text-blue-400'
                : 'btn-secondary'
            }`}
            title={seedLocked ? '已锁定种子' : '点击锁定种子'}
          >
            {seedLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
          </button>
          <motion.button
            whileTap={{ scale: 0.94 }}
            type="button"
            onClick={() => onChange(param.id, Math.floor(Math.random() * 9999999999))}
            className="btn-secondary rounded-md px-2.5 py-1.5 text-xs inline-flex items-center gap-1"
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
