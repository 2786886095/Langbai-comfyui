import React, { useEffect, useMemo, useState } from 'react';
import { Grid2x2, Play, X } from 'lucide-react';
import type { CompiledParam } from '@langbai/core';

interface SweepModalProps {
  open: boolean;
  params: CompiledParam[];
  onClose: () => void;
  onRunSweep: (paramId: string, values: unknown[]) => Promise<void>;
}

function suggestValuesForParam(param?: CompiledParam): string {
  if (!param) return '15, 22, 30';
  const k = param.inputKey.toLowerCase();
  if (param.controlType === 'select' && param.options && param.options.length > 0) {
    return param.options.slice(0, 3).join(', ');
  }
  if (k === 'steps') return '15, 22, 30';
  if (k === 'cfg' || k === 'guidance') return '2.5, 4.0, 6.5';
  if (k === 'denoise') return '0.45, 0.65, 0.85';
  const cur = Number(param.value);
  if (Number.isFinite(cur) && cur > 0) {
    const low = Number((cur * 0.75).toFixed(2));
    const high = Number((cur * 1.25).toFixed(2));
    return `${low}, ${cur}, ${high}`;
  }
  return '1, 2, 3';
}

export const SweepModal: React.FC<SweepModalProps> = ({
  open,
  params,
  onClose,
  onRunSweep,
}) => {
  const sweepable = useMemo(
    () =>
      params.filter(
        (p) =>
          p.controlType === 'number-slider' ||
          p.controlType === 'number-input' ||
          p.controlType === 'select'
      ),
    [params]
  );

  // Prefer numeric sampling params (steps / cfg / guidance / denoise) as default instead of model name!
  const defaultParam = useMemo(() => {
    return (
      sweepable.find((p) => ['steps', 'guidance', 'cfg', 'denoise'].includes(p.inputKey.toLowerCase())) ||
      sweepable.find((p) => p.controlType === 'number-slider') ||
      sweepable[0]
    );
  }, [sweepable]);

  const [selectedId, setSelectedId] = useState(defaultParam?.id || '');
  const [rawValues, setRawValues] = useState(() => suggestValuesForParam(defaultParam));
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open && defaultParam) {
      setSelectedId(defaultParam.id);
      setRawValues(suggestValuesForParam(defaultParam));
    }
  }, [open, defaultParam]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const target = sweepable.find((p) => p.id === selectedId) ?? defaultParam;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!target) return;
    const parts = rawValues
      .split(/[,，\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length === 0) return;

    const parsed = parts.map((v) =>
      target.controlType === 'number-slider' || target.controlType === 'number-input'
        ? Number(v)
        : v
    );
    setSubmitting(true);
    try {
      await onRunSweep(target.id, parsed);
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <form
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSubmit}
        className="studio-card max-w-md w-full p-5 space-y-4"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Grid2x2 className="w-4 h-4 text-blue-500" />
            参数对比批跑 (X-Axis Sweep)
          </div>
          <button
            type="button"
            aria-label="关闭"
            title="关闭 (Esc)"
            onClick={onClose}
            className="p-1 rounded text-zinc-500 hover:text-zinc-900 dark:hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-zinc-600 dark:text-[#B4B8C4] leading-relaxed">
          无需在 ComfyUI 里连 XY Plot 节点：选择任意参数并输入多组候选值，工作台将自动依次排队出图并在右侧历史中标记每组参数。
        </p>

        <div className="space-y-3 text-xs">
          <label className="block space-y-1.5">
            <span className="font-medium">选择对比参数</span>
            <select
              value={target?.id || ''}
              onChange={(e) => {
                const next = sweepable.find((p) => p.id === e.target.value);
                setSelectedId(e.target.value);
                setRawValues(suggestValuesForParam(next));
              }}
              className="w-full rounded-md border border-zinc-300 dark:border-obsidian-700 bg-zinc-50 dark:bg-obsidian-850 px-3 py-2 text-xs font-mono"
            >
              {sweepable.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label} ({p.nodeTitle})
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1.5">
            <span className="font-medium">候选值列表（用逗号分隔，最多 12 组）</span>
            <input
              type="text"
              required
              value={rawValues}
              onChange={(e) => setRawValues(e.target.value)}
              placeholder="例如：15, 22, 30"
              className="w-full rounded-md border border-zinc-300 dark:border-obsidian-700 bg-zinc-50 dark:bg-obsidian-850 px-3 py-2 font-mono text-xs"
            />
          </label>
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="btn-secondary rounded-md px-3.5 py-1.5 text-xs">
            取消
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="btn-primary rounded-md px-4 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            {submitting ? '提交中...' : '开始批跑对比'}
          </button>
        </div>
      </form>
    </div>
  );
};
