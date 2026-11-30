import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Sparkles,
  Wand2,
  Trash2,
  Languages,
  Undo2,
  BookOpen,
  MoreHorizontal,
  Settings2,
  Bookmark,
  ArrowLeftRight,
  Loader2,
} from 'lucide-react';
import { searchTagDictionary, type TagEntry } from '../lib/tag-dictionary';
import { api } from '../lib/api';
import { CapsuleTagBrowser } from './CapsuleTagBrowser';

type ToolbarToolId = 'capsule' | 'translate' | 'preset' | 'format' | 'codex' | 'clear';

interface ToolMeta {
  id: ToolbarToolId;
  label: string;
}

const ALL_TOOLS: ToolMeta[] = [
  { id: 'capsule', label: '灵感胶囊' },
  { id: 'translate', label: '中译英' },
  { id: 'preset', label: '预设/画风' },
  { id: 'format', label: '去重整理' },
  { id: 'codex', label: '法典' },
  { id: 'clear', label: '清空' },
];

const TOOLBAR_STORAGE_KEY = 'langbai.promptToolbar.pinned.v2';
const DEFAULT_PINNED: ToolbarToolId[] = ['capsule', 'translate', 'preset'];

function loadPinnedTools(): ToolbarToolId[] {
  try {
    const raw = localStorage.getItem(TOOLBAR_STORAGE_KEY);
    if (!raw) return DEFAULT_PINNED;
    const parsed = JSON.parse(raw) as ToolbarToolId[];
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed.slice(0, 3);
    }
  } catch {
    // ignore
  }
  return DEFAULT_PINNED;
}

interface Props {
  label: string;
  value: string;
  isNegative?: boolean;
  onChange: (next: string) => void;
  onOpenCodex?: () => void;
  onGoSettings?: () => void;
  onNotify?: (msg: string) => void;
}

/**
 * ComfyUI Prompt Editor (A1 + A2 + A4 + A5 + A6):
 * - Dual-track 510k offline Danbooru SQLite + custom CSV/JSON autocomplete
 * - Two-level Capsule Tag Browser modal
 * - Customizable toolbar (max 5 pinned tools + "More" overflow + swap positions)
 * - CN->EN translation with 1-click "翻译还原"
 * - Quick Positive/Negative Preset picker
 * - Ctrl+Up / Ctrl+Down weight tuning: (tag:1.1)
 */
export const PromptEditor: React.FC<Props> = ({
  label,
  value,
  isNegative,
  onChange,
  onOpenCodex,
  onGoSettings,
  onNotify,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [cursorToken, setCursorToken] = useState<{ token: string; start: number; end: number } | null>(null);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [remoteSuggestions, setRemoteSuggestions] = useState<TagEntry[]>([]);

  // A2 Capsule modal
  const [capsuleOpen, setCapsuleOpen] = useState(false);

  // A4 Customizable toolbar
  const [pinnedTools, setPinnedTools] = useState<ToolbarToolId[]>(loadPinnedTools);
  const [moreOpen, setMoreOpen] = useState(false);
  const [arranging, setArranging] = useState(false);

  // A5 Quick preset popover
  const [presetOpen, setPresetOpen] = useState(false);
  const [presets, setPresets] = useState<Array<{ id: string; name: string; prompt: string }>>([]);

  // A6 Translation + Restore
  const [translating, setTranslating] = useState(false);
  const [preTranslateBackup, setPreTranslateBackup] = useState<string | null>(null);

  // Query server-side 510k SQLite tag pack when typing
  useEffect(() => {
    if (!cursorToken || cursorToken.token.length < 1) {
      setRemoteSuggestions([]);
      return;
    }
    let alive = true;
    const timer = setTimeout(() => {
      void api
        .searchTagPack(cursorToken.token, 10)
        .then((res) => {
          if (!alive) return;
          setRemoteSuggestions(
            res.rows.map((r) => ({
              en: r.tag,
              zh: r.translated || '',
            })),
          );
        })
        .catch(() => {
          if (alive) setRemoteSuggestions([]);
        });
    }, 90);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [cursorToken?.token]);

  const suggestions = useMemo<TagEntry[]>(() => {
    if (!cursorToken || cursorToken.token.length < 1) return [];
    const local = searchTagDictionary(cursorToken.token, 6);
    const seen = new Set<string>();
    const merged: TagEntry[] = [];
    for (const item of [...remoteSuggestions, ...local]) {
      if (!seen.has(item.en)) {
        seen.add(item.en);
        merged.push(item);
      }
      if (merged.length >= 10) break;
    }
    return merged;
  }, [cursorToken, remoteSuggestions]);

  const tagCount = useMemo(
    () => value.split(/[,，\n]/).map((s) => s.trim()).filter(Boolean).length,
    [value],
  );
  const estimatedTokens = useMemo(
    () => Math.max(0, Math.ceil(value.trim().split(/\s+|,|，/).filter(Boolean).length * 1.15)),
    [value],
  );

  const updateCursorToken = (text: string, caret: number) => {
    const before = text.slice(0, caret);
    const lastSep = Math.max(before.lastIndexOf(','), before.lastIndexOf('，'), before.lastIndexOf('\n'));
    const start = lastSep + 1;
    const raw = text.slice(start, caret);
    const trimmedStart = start + (raw.length - raw.trimStart().length);
    const token = raw.trim().replace(/^\(+/, '').replace(/:[\d.]+\)*$/, '');
    if (token.length >= 1) {
      setCursorToken({ token, start: trimmedStart, end: caret });
      setSelectedIdx(0);
    } else {
      setCursorToken(null);
    }
  };

  const applySuggestion = (entry: TagEntry) => {
    if (!cursorToken) return;
    const before = value.slice(0, cursorToken.start);
    const after = value.slice(cursorToken.end);
    const suffix = after.trimStart().startsWith(',') ? '' : ', ';
    const next = `${before}${entry.en}${suffix}${after.trimStart()}`;
    onChange(next);
    setCursorToken(null);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        const pos = before.length + entry.en.length + suffix.length;
        el.focus();
        el.setSelectionRange(pos, pos);
      }
    });
  };

  const appendTag = (tag: string) => {
    const clean = value.trim();
    const sep = clean && !clean.endsWith(',') && !clean.endsWith('，') ? ', ' : '';
    onChange(`${clean}${sep}${tag}`);
    onNotify?.(`已插入标签：${tag}`);
  };

  const adjustWeight = (delta: number) => {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    if (start === end) return;
    const selected = value.slice(start, end).trim();
    if (!selected) return;

    const match = selected.match(/^\((.+):(\d+(?:\.\d+)?)\)$/);
    let nextToken: string;
    if (match) {
      const inner = match[1];
      const nextW = Math.max(0.1, Math.min(2.0, Number((parseFloat(match[2]) + delta).toFixed(2))));
      nextToken = Math.abs(nextW - 1.0) < 0.01 ? inner : `(${inner}:${nextW.toFixed(1)})`;
    } else {
      const nextW = Math.max(0.1, Math.min(2.0, Number((1.0 + delta).toFixed(2))));
      nextToken = `(${selected}:${nextW.toFixed(1)})`;
    }

    const next = value.slice(0, start) + nextToken + value.slice(end);
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start, start + nextToken.length);
    });
  };

  const formatAndDedupe = () => {
    const seen = new Set<string>();
    const parts = value
      .split(/[,，\n]+/)
      .map((s) => s.trim())
      .filter((s) => {
        if (!s) return false;
        const k = s.toLowerCase();
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
    onChange(parts.join(', '));
    onNotify?.(`已整理去重，保留 ${parts.length} 个词条`);
  };

  const handleTranslate = async () => {
    if (!value.trim() || translating) return;
    setTranslating(true);
    try {
      const provider = (localStorage.getItem('langbai.translate.provider') as 'google' | 'openai') || 'google';
      const res = await api.translatePrompt({
        text: value,
        provider,
        openaiBaseUrl: localStorage.getItem('langbai.translate.baseUrl') || undefined,
        openaiApiKey: localStorage.getItem('langbai.translate.apiKey') || undefined,
        openaiModel: localStorage.getItem('langbai.translate.model') || undefined,
      });
      if (res.translated) {
        setPreTranslateBackup(value);
        onChange(res.translated);
        onNotify?.('已翻译为英文，点击「翻译还原」可恢复原文');
      }
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : '翻译失败');
    } finally {
      setTranslating(false);
    }
  };

  const openPresetMenu = async () => {
    setPresetOpen((v) => !v);
    try {
      const lib = await api.getLibrary();
      setPresets(isNegative ? lib.negativePresets : lib.positivePresets);
    } catch {
      setPresets([]);
    }
  };

  const swapTool = (toolId: ToolbarToolId) => {
    let next: ToolbarToolId[];
    if (pinnedTools.includes(toolId)) {
      next = pinnedTools.filter((t) => t !== toolId);
    } else if (pinnedTools.length < 3) {
      next = [...pinnedTools, toolId];
    } else {
      next = [...pinnedTools.slice(0, 2), toolId];
    }
    setPinnedTools(next);
    localStorage.setItem(TOOLBAR_STORAGE_KEY, JSON.stringify(next));
  };

  const runTool = (id: ToolbarToolId) => {
    setMoreOpen(false);
    if (id === 'capsule') setCapsuleOpen(true);
    else if (id === 'translate') void handleTranslate();
    else if (id === 'preset') void openPresetMenu();
    else if (id === 'format') formatAndDedupe();
    else if (id === 'codex') onOpenCodex?.();
    else if (id === 'clear') onChange('');
  };

  const renderToolIcon = (id: ToolbarToolId) => {
    if (id === 'capsule') return <Sparkles className="w-3 h-3" />;
    if (id === 'translate') return translating ? <Loader2 className="w-3 h-3 animate-spin" /> : <Languages className="w-3 h-3" />;
    if (id === 'preset') return <Bookmark className="w-3 h-3" />;
    if (id === 'format') return <Wand2 className="w-3 h-3" />;
    if (id === 'codex') return <BookOpen className="w-3 h-3" />;
    return <Trash2 className="w-3 h-3" />;
  };

  const overflowTools = ALL_TOOLS.filter((t) => !pinnedTools.includes(t.id));

  return (
    <div className="space-y-1.5 relative">
      <div className="flex items-center justify-between gap-2">
        <label className="text-xs font-medium text-ink-secondary flex items-center gap-1.5">
          <span>{label}</span>
          {isNegative && (
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-400">Negative</span>
          )}
        </label>
        <div className="flex items-center gap-1.5 text-[11px] text-ink-muted font-mono">
          <span>{tagCount} 标签</span>
          <span>·</span>
          <span>~{estimatedTokens} tok</span>
        </div>
      </div>

      {/* A4 Crisp Single-Row Prompt Toolbar (3 primary buttons + More popover — never wraps jaggedly) */}
      <div className="flex items-center justify-between gap-1 flex-nowrap relative">
        <div className="flex items-center gap-1 min-w-0">
          {pinnedTools.map((id) => {
            const meta = ALL_TOOLS.find((t) => t.id === id);
            if (!meta) return null;
            return (
              <motion.button
                key={id}
                whileTap={{ scale: 0.95 }}
                type="button"
                onClick={() => runTool(id)}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium whitespace-nowrap transition-colors border ${
                  id === 'capsule'
                    ? 'bg-accent/10 border-accent/25 text-accent hover:bg-accent/20'
                    : 'bg-surface-subtle border-border-subtle text-ink-secondary hover:text-ink-primary hover:bg-surface-hover'
                }`}
              >
                {renderToolIcon(id)}
                <span>{meta.label}</span>
              </motion.button>
            );
          })}

          {preTranslateBackup !== null && (
            <motion.button
              initial={{ opacity: 0, scale: 0.92 }}
              animate={{ opacity: 1, scale: 1 }}
              whileTap={{ scale: 0.95 }}
              type="button"
              onClick={() => {
                onChange(preTranslateBackup);
                setPreTranslateBackup(null);
                onNotify?.('已还原翻译前提示词');
              }}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium whitespace-nowrap bg-amber-500/15 border border-amber-500/30 text-amber-500 hover:bg-amber-500/25"
            >
              <Undo2 className="w-3 h-3" />
              还原
            </motion.button>
          )}
        </div>

        <motion.button
          whileTap={{ scale: 0.94 }}
          type="button"
          onClick={() => { setMoreOpen((v) => !v); setArranging(false); }}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-surface-subtle hover:bg-surface-hover border border-border-subtle text-[11px] text-ink-secondary shrink-0"
          title="更多工具与布局自定义"
        >
          <MoreHorizontal className="w-3.5 h-3.5" />
          <span>更多</span>
        </motion.button>

        <AnimatePresence>
          {moreOpen && (
            <motion.div
              initial={{ opacity: 0, y: -4, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -4, scale: 0.96 }}
              transition={{ type: 'spring', stiffness: 420, damping: 30 }}
              className="absolute right-0 top-full mt-1.5 z-30 w-56 rounded-xl bg-panel border border-border-subtle shadow-2xl p-1.5 space-y-1"
            >
              {!arranging ? (
                <>
                  {overflowTools.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => runTool(t.id)}
                      className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-ink-secondary hover:bg-surface-hover hover:text-ink-primary transition-colors"
                    >
                      {renderToolIcon(t.id)}
                      <span>{t.label}</span>
                    </button>
                  ))}
                  <div className="border-t border-border-subtle my-1" />
                  <button
                    type="button"
                    onClick={() => setArranging(true)}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-accent hover:bg-accent/10 transition-colors"
                  >
                    <Settings2 className="w-3.5 h-3.5" />
                    <span>自定义主栏工具 (最多3个)</span>
                  </button>
                </>
              ) : (
                <div className="p-1.5 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-ink-primary">
                    <span>点击切换主栏 / 更多</span>
                    <button type="button" onClick={() => setArranging(false)} className="text-accent">完成</button>
                  </div>
                  {ALL_TOOLS.map((t) => {
                    const isPinned = pinnedTools.includes(t.id);
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => swapTool(t.id)}
                        className={`w-full flex items-center justify-between px-2 py-1 rounded-md text-xs transition-colors ${
                          isPinned ? 'bg-accent/15 text-accent' : 'bg-surface-subtle text-ink-secondary'
                        }`}
                      >
                        <span>{t.label}</span>
                        <span className="inline-flex items-center gap-1 text-[10px]">
                          <ArrowLeftRight className="w-3 h-3" />
                          {isPinned ? '主栏' : '更多'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* A5 Quick Preset Dropdown */}
      <AnimatePresence>
        {presetOpen && (
          <motion.div
            initial={{ opacity: 0, y: -4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 400, damping: 30 }}
            className="rounded-xl bg-panel border border-border-subtle shadow-lg p-2.5 space-y-1.5"
          >
            <div className="flex items-center justify-between text-[11px] text-ink-muted px-1">
              <span>快速应用{isNegative ? '负面词' : '正面'}预设</span>
              <button type="button" onClick={() => setPresetOpen(false)} className="text-accent">关闭</button>
            </div>
            {presets.length === 0 ? (
              <div className="text-xs text-ink-muted px-1 py-2">暂无已保存预设</div>
            ) : (
              <div className="max-h-40 overflow-y-auto space-y-1">
                {presets.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      appendTag(p.prompt);
                      setPresetOpen(false);
                    }}
                    className="w-full text-left px-2.5 py-1.5 rounded-lg bg-surface-subtle hover:bg-surface-hover text-xs transition-colors"
                  >
                    <div className="font-medium text-ink-primary">{p.name}</div>
                    <div className="text-[11px] font-mono text-ink-muted truncate">{p.prompt}</div>
                  </button>
                ))}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Textarea */}
      <div className="relative">
        <textarea
          ref={textareaRef}
          rows={isNegative ? 3 : 4}
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            updateCursorToken(e.target.value, e.target.selectionStart);
          }}
          onClick={(e) => updateCursorToken(value, (e.target as HTMLTextAreaElement).selectionStart)}
          onBlur={() => setTimeout(() => setCursorToken(null), 180)}
          onKeyDown={(e) => {
            if (suggestions.length > 0) {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSelectedIdx((i) => (i + 1) % suggestions.length);
                return;
              }
              if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSelectedIdx((i) => (i - 1 + suggestions.length) % suggestions.length);
                return;
              }
              if (e.key === 'Enter' || e.key === 'Tab') {
                e.preventDefault();
                applySuggestion(suggestions[selectedIdx] ?? suggestions[0]);
                return;
              }
              if (e.key === 'Escape') {
                setCursorToken(null);
                return;
              }
            }
            if ((e.ctrlKey || e.metaKey) && e.key === 'ArrowUp') {
              e.preventDefault();
              adjustWeight(0.1);
            } else if ((e.ctrlKey || e.metaKey) && e.key === 'ArrowDown') {
              e.preventDefault();
              adjustWeight(-0.1);
            }
          }}
          placeholder={
            isNegative
              ? '输入负面提示词（Ctrl+↑/↓ 调权，支持 51 万条中英离线补全）...'
              : '输入提示词，支持中文/英文自动联想 51 万条词库，Ctrl+↑/↓ 调权...'
          }
          className="w-full px-3 py-2.5 rounded-lg bg-surface-subtle border border-border-subtle text-xs text-ink-primary font-mono leading-relaxed focus:outline-none focus:border-accent resize-y"
        />

        {/* Dual-track Autocomplete Dropdown */}
        {suggestions.length > 0 && (
          <div className="absolute left-0 right-0 top-full mt-1 z-30 rounded-xl bg-panel border border-border-subtle shadow-2xl py-1 max-h-56 overflow-y-auto">
            {suggestions.map((item, idx) => (
              <button
                key={item.en}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  applySuggestion(item);
                }}
                className={`w-full px-3 py-1.5 flex items-center justify-between gap-2 text-left text-xs ${
                  idx === selectedIdx ? 'bg-accent/15 text-accent' : 'text-ink-primary hover:bg-surface-hover'
                }`}
              >
                <span className="font-mono truncate">{item.en}</span>
                <span className="text-[11px] text-ink-muted truncate shrink-0 max-w-[45%]">{item.zh}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* A2 Capsule Browser Modal */}
      <CapsuleTagBrowser
        open={capsuleOpen}
        onClose={() => setCapsuleOpen(false)}
        onInsertTag={appendTag}
        onGoSettings={onGoSettings}
      />
    </div>
  );
};
