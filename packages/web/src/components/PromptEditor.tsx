import React, { useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Tag,
  Trash2,
  Blocks,
  FileText,
  Bookmark,
  Plus,
  Minus,
  X,
  Save,
} from 'lucide-react';
import { PromptCapsules } from './PromptCapsules';
import { searchTagDictionary, type TagEntry } from '../lib/tag-dictionary';

interface PromptPreset {
  id: string;
  name: string;
  text: string;
}

const PRESET_KEY_POS = 'langbai-prompt-presets-pos';
const PRESET_KEY_NEG = 'langbai-prompt-presets-neg';

function loadPresets(isNegative: boolean): PromptPreset[] {
  try {
    const raw = localStorage.getItem(isNegative ? PRESET_KEY_NEG : PRESET_KEY_POS);
    if (raw) return JSON.parse(raw) as PromptPreset[];
  } catch {
    // ignore
  }
  return isNegative
    ? [
        {
          id: 'neg-clean',
          name: '通用干净防崩',
          text: 'lowres, blurry, bad anatomy, extra fingers, deformed hands, watermark, text, jpeg artifacts, worst quality',
        },
      ]
    : [
        {
          id: 'pos-studio',
          name: '棚拍商业质感',
          text: 'soft directional studio daylight, Hasselblad medium format, crisp micro-texture, neutral gray backdrop',
        },
      ];
}

function savePresets(isNegative: boolean, list: PromptPreset[]) {
  localStorage.setItem(isNegative ? PRESET_KEY_NEG : PRESET_KEY_POS, JSON.stringify(list));
}

function parseChunks(raw: string): Array<{ text: string; weight: number }> {
  return raw
    .split(/[,，\n]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((chunk) => {
      const m = chunk.match(/^\((.+):(\d+(?:\.\d+)?)\)$/);
      if (m) {
        return { text: m[1].trim(), weight: Number(m[2]) };
      }
      return { text: chunk, weight: 1.0 };
    });
}

function serializeChunks(chunks: Array<{ text: string; weight: number }>): string {
  return chunks
    .map((c) =>
      Math.abs(c.weight - 1.0) < 0.01 ? c.text : `(${c.text}:${c.weight.toFixed(1)})`
    )
    .join(', ');
}

function adjustSelectionWeight(
  text: string,
  selStart: number,
  selEnd: number,
  delta: number
): { nextText: string; nextStart: number; nextEnd: number } | null {
  if (selStart === selEnd) return null;
  const selected = text.slice(selStart, selEnd);
  const m = selected.match(/^\((.+):(\d+(?:\.\d+)?)\)$/);
  let replacement: string;
  if (m) {
    const nextW = Math.max(0.1, Math.min(2.5, Number((Number(m[2]) + delta).toFixed(2))));
    replacement = Math.abs(nextW - 1.0) < 0.01 ? m[1] : `(${m[1]}:${nextW.toFixed(1)})`;
  } else {
    const nextW = Number((1.0 + delta).toFixed(2));
    replacement = `(${selected}:${nextW.toFixed(1)})`;
  }
  const nextText = text.slice(0, selStart) + replacement + text.slice(selEnd);
  return { nextText, nextStart: selStart, nextEnd: selStart + replacement.length };
}

interface PromptEditorProps {
  value: string;
  isNegative: boolean;
  onChange: (next: string) => void;
}

export const PromptEditor: React.FC<PromptEditorProps> = ({ value, isNegative, onChange }) => {
  const [chunkMode, setChunkMode] = useState(false);
  const [showCapsules, setShowCapsules] = useState(false);
  const [showPresets, setShowPresets] = useState(false);
  const [presets, setPresets] = useState<PromptPreset[]>(() => loadPresets(isNegative));
  const [presetName, setPresetName] = useState('');
  const [acItems, setAcItems] = useState<TagEntry[]>([]);
  const [acIndex, setAcIndex] = useState(0);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const chunks = useMemo(() => parseChunks(value), [value]);

  const updateAutocomplete = (text: string, cursor: number) => {
    const before = text.slice(0, cursor);
    const lastSep = Math.max(before.lastIndexOf(','), before.lastIndexOf('，'), before.lastIndexOf('\n'));
    const token = before.slice(lastSep + 1).trim();
    if (token.length >= 1) {
      const hits = searchTagDictionary(token, isNegative, 7);
      setAcItems(hits);
      setAcIndex(0);
    } else {
      setAcItems([]);
    }
  };

  const applyAutocomplete = (entry: TagEntry) => {
    const ta = textareaRef.current;
    const cursor = ta ? ta.selectionStart : value.length;
    const before = value.slice(0, cursor);
    const after = value.slice(cursor);
    const lastSep = Math.max(before.lastIndexOf(','), before.lastIndexOf('，'), before.lastIndexOf('\n'));
    const prefix = lastSep >= 0 ? before.slice(0, lastSep + 1) + ' ' : '';
    const nextText = `${prefix}${entry.en}${after.trimStart().startsWith(',') ? '' : ', '}${after.trimStart()}`;
    onChange(nextText);
    setAcItems([]);
    requestAnimationFrame(() => ta?.focus());
  };

  const handleSavePreset = () => {
    if (!presetName.trim() || !value.trim()) return;
    const next = [{ id: `pr-${Date.now()}`, name: presetName.trim(), text: value }, ...presets];
    setPresets(next);
    savePresets(isNegative, next);
    setPresetName('');
  };

  return (
    <div className="space-y-2">
      {/* Compact Prompt Workstation Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setChunkMode((v) => !v)}
            className={`rounded px-2 py-0.5 text-[11px] inline-flex items-center gap-1 border transition-colors ${
              chunkMode
                ? 'border-blue-500 bg-blue-500/15 text-blue-600 dark:text-blue-300 font-semibold'
                : 'btn-secondary'
            }`}
            title="在纯文本与词块胶囊模式间切换"
          >
            {chunkMode ? <FileText className="w-3 h-3" /> : <Blocks className="w-3 h-3" />}
            {chunkMode ? '文本' : '词块'}
          </button>

          <button
            type="button"
            onClick={() => {
              setShowCapsules((v) => !v);
              setShowPresets(false);
            }}
            className={`rounded px-2 py-0.5 text-[11px] inline-flex items-center gap-1 border transition-colors ${
              showCapsules
                ? 'border-blue-500 bg-blue-500/15 text-blue-600 dark:text-blue-300 font-semibold'
                : 'btn-secondary'
            }`}
          >
            <Tag className="w-3 h-3" />
            词库
          </button>

          <button
            type="button"
            onClick={() => {
              setShowPresets((v) => !v);
              setShowCapsules(false);
            }}
            className={`rounded px-2 py-0.5 text-[11px] inline-flex items-center gap-1 border transition-colors ${
              showPresets
                ? 'border-blue-500 bg-blue-500/15 text-blue-600 dark:text-blue-300 font-semibold'
                : 'btn-secondary'
            }`}
          >
            <Bookmark className="w-3 h-3" />
            预设 ({presets.length})
          </button>
        </div>

        <button
          type="button"
          onClick={() => onChange('')}
          title="清空提示词"
          className="text-zinc-500 dark:text-[#9AA1B2] hover:text-rose-500 p-0.5 transition-colors"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* 2-Level Prompt Capsules Drawer */}
      <AnimatePresence>
        {showCapsules && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <PromptCapsules
              isNegative={isNegative}
              onAppendTag={(tag) => {
                const cur = value.trim();
                onChange(cur ? `${cur}, ${tag}` : tag);
              }}
            />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Saved Prompt Presets Drawer */}
      <AnimatePresence>
        {showPresets && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div className="rounded-md border border-zinc-300 dark:border-obsidian-700 bg-zinc-50 dark:bg-obsidian-950 p-2.5 space-y-2">
              <div className="flex gap-1.5">
                <input
                  value={presetName}
                  onChange={(e) => setPresetName(e.target.value)}
                  placeholder="命名保存当前提示词..."
                  className="flex-1 rounded border bg-white dark:bg-obsidian-850 px-2 py-1 text-xs"
                />
                <button
                  type="button"
                  onClick={handleSavePreset}
                  className="btn-primary rounded px-2.5 py-1 text-xs inline-flex items-center gap-1"
                >
                  <Save className="w-3 h-3" /> 保存
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {presets.map((pr) => (
                  <div
                    key={pr.id}
                    className="inline-flex items-center rounded border border-zinc-300 dark:border-obsidian-700 bg-white dark:bg-obsidian-850 text-xs overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => onChange(pr.text)}
                      title={`点击应用：${pr.text}`}
                      className="px-2 py-0.5 hover:text-blue-600 dark:hover:text-blue-400"
                    >
                      {pr.name}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const next = presets.filter((x) => x.id !== pr.id);
                        setPresets(next);
                        savePresets(isNegative, next);
                      }}
                      className="px-1 py-0.5 text-zinc-400 hover:text-rose-500 border-l"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Editor Body: Chunk Pills Mode vs Autocomplete Textarea */}
      {chunkMode ? (
        <div className="min-h-[112px] rounded-md border border-zinc-300 dark:border-obsidian-700 bg-zinc-50 dark:bg-obsidian-850 p-2.5 flex flex-wrap gap-1.5 content-start">
          {chunks.length === 0 ? (
            <span className="text-xs text-zinc-500 dark:text-[#9AA1B2]">
              暂无词块，可点击上方「词库」或切回「文本」输入
            </span>
          ) : (
            chunks.map((c, idx) => (
              <div
                key={`${c.text}-${idx}`}
                className="inline-flex items-center gap-1 rounded-md border border-zinc-300 dark:border-obsidian-700 bg-white dark:bg-obsidian-900 px-2 py-1 text-xs shadow-sm"
              >
                <span className="max-w-[180px] truncate">{c.text}</span>
                {Math.abs(c.weight - 1.0) >= 0.01 && (
                  <span className="font-mono text-[11px] text-blue-600 dark:text-blue-400 font-semibold">
                    {c.weight.toFixed(1)}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const next = [...chunks];
                    next[idx] = { ...c, weight: Math.max(0.2, Number((c.weight - 0.1).toFixed(1))) };
                    onChange(serializeChunks(next));
                  }}
                  className="text-zinc-400 hover:text-blue-500 p-0.5"
                  title="降低权重 -0.1"
                >
                  <Minus className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const next = [...chunks];
                    next[idx] = { ...c, weight: Math.min(2.5, Number((c.weight + 0.1).toFixed(1))) };
                    onChange(serializeChunks(next));
                  }}
                  className="text-zinc-400 hover:text-blue-500 p-0.5"
                  title="增加权重 +0.1"
                >
                  <Plus className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => onChange(serializeChunks(chunks.filter((_, i) => i !== idx)))}
                  className="text-zinc-400 hover:text-rose-500 p-0.5"
                  title="删除词块"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="relative">
          <textarea
            ref={textareaRef}
            rows={isNegative ? 2 : 5}
            value={value}
            onChange={(e) => {
              onChange(e.target.value);
              updateAutocomplete(e.target.value, e.target.selectionStart);
            }}
            onBlur={() => setTimeout(() => setAcItems([]), 160)}
            onKeyDown={(e) => {
              if (acItems.length > 0) {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setAcIndex((i) => Math.min(acItems.length - 1, i + 1));
                  return;
                }
                if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setAcIndex((i) => Math.max(0, i - 1));
                  return;
                }
                if (e.key === 'Tab' || e.key === 'Enter') {
                  if (!e.ctrlKey && !e.metaKey) {
                    e.preventDefault();
                    applyAutocomplete(acItems[acIndex]);
                    return;
                  }
                }
                if (e.key === 'Escape') {
                  setAcItems([]);
                  return;
                }
              }
              if (e.ctrlKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
                const ta = e.currentTarget;
                const adjusted = adjustSelectionWeight(
                  ta.value,
                  ta.selectionStart,
                  ta.selectionEnd,
                  e.key === 'ArrowUp' ? 0.1 : -0.1
                );
                if (adjusted) {
                  e.preventDefault();
                  onChange(adjusted.nextText);
                  requestAnimationFrame(() => {
                    ta.setSelectionRange(adjusted.nextStart, adjusted.nextEnd);
                  });
                }
              }
            }}
            placeholder={
              isNegative
                ? '输入负向排除词（支持中英文 Tag 自动补全）...'
                : '输入提示词，输入中英文关键词自动触发 Tag 补全，选中文本按 Ctrl+↑/↓ 调权重...'
            }
            className="w-full resize-y rounded-md border border-zinc-300 dark:border-obsidian-700 bg-zinc-50 dark:bg-obsidian-850 px-3 py-2 text-[13px] leading-relaxed text-zinc-900 dark:text-[#ECEFF5] placeholder:text-zinc-400 dark:placeholder:text-[#808799] focus:border-blue-500 focus:outline-none"
          />

          {/* Live Bilingual Tag Autocomplete Popover */}
          <AnimatePresence>
            {acItems.length > 0 && (
              <motion.div
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                className="absolute left-0 right-0 mt-1 z-50 rounded-lg border border-zinc-300 dark:border-obsidian-700 bg-white dark:bg-obsidian-900 shadow-2xl overflow-hidden py-1"
              >
                {acItems.map((entry, idx) => (
                  <button
                    key={entry.en}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      applyAutocomplete(entry);
                    }}
                    className={`w-full px-3 py-1.5 text-left text-xs flex items-center justify-between gap-2 ${
                      idx === acIndex
                        ? 'bg-blue-500/15 text-blue-700 dark:text-blue-300'
                        : 'text-zinc-800 dark:text-[#ECEFF5]'
                    }`}
                  >
                    <span className="font-mono truncate">{entry.en}</span>
                    <span className="text-[11px] text-zinc-500 dark:text-[#9AA1B2] shrink-0">
                      {entry.zh}
                    </span>
                  </button>
                ))}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}

      <div className="flex justify-between text-[11px] font-mono text-zinc-500 dark:text-[#9AA1B2]">
        <span>{chunks.length} 个词块 · 支持中英 Tag 补全</span>
        <span>{value.length} 字符</span>
      </div>
    </div>
  );
};
