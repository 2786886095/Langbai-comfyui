import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Check, Search } from 'lucide-react';

interface SearchableSelectProps {
  value: string;
  options: string[];
  onChange: (value: string) => void;
  placeholder?: string;
  mono?: boolean;
  allowCustom?: boolean;
}

export const SearchableSelect: React.FC<SearchableSelectProps> = ({
  value,
  options,
  onChange,
  placeholder = '选择一项...',
  mono = true,
  allowCustom = true,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlight, setHighlight] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const mergedOptions = useMemo(() => {
    const set = new Set(options);
    if (value && !set.has(value)) {
      return [value, ...options];
    }
    return options;
  }, [options, value]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return mergedOptions;
    return mergedOptions.filter((o) => o.toLowerCase().includes(q));
  }, [mergedOptions, query]);

  useEffect(() => {
    if (!open) return;
    setHighlight(0);
    setTimeout(() => inputRef.current?.focus(), 10);

    const onClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setQuery('');
      }
    };
    window.addEventListener('mousedown', onClickOutside);
    return () => window.removeEventListener('mousedown', onClickOutside);
  }, [open]);

  const selectValue = (next: string) => {
    onChange(next);
    setOpen(false);
    setQuery('');
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      setOpen(false);
      setQuery('');
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlight((h) => Math.min(filtered.length - 1, h + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlight((h) => Math.max(0, h - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filtered[highlight]) {
        selectValue(filtered[highlight]);
      } else if (allowCustom && query.trim()) {
        selectValue(query.trim());
      }
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`w-full flex items-center justify-between gap-2 rounded-md border border-zinc-300 dark:border-obsidian-700 bg-zinc-50 dark:bg-obsidian-850 px-2.5 py-1.5 text-left text-xs text-zinc-900 dark:text-[#F3F4F6] hover:border-zinc-400 dark:hover:border-[#525A6B] focus:border-blue-500 focus:outline-none transition-colors ${
          mono ? 'font-mono' : ''
        }`}
      >
        <span className="truncate">{value || placeholder}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-zinc-500 dark:text-[#9AA1B2] shrink-0 transition-transform ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <div className="absolute left-0 right-0 mt-1 z-50 rounded-lg border border-zinc-300 dark:border-obsidian-700 bg-white dark:bg-obsidian-900 shadow-2xl overflow-hidden">
          <div className="flex items-center gap-2 px-2.5 py-2 border-b border-zinc-200 dark:border-obsidian-700 bg-zinc-50 dark:bg-obsidian-850">
            <Search className="w-3.5 h-3.5 text-zinc-500 dark:text-[#9AA1B2] shrink-0" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setHighlight(0);
              }}
              onKeyDown={handleKeyDown}
              placeholder="输入关键词快速筛选..."
              className="flex-1 bg-transparent text-xs text-zinc-900 dark:text-[#F3F4F6] placeholder:text-zinc-400 dark:placeholder:text-[#808799] focus:outline-none"
            />
          </div>

          <div className="max-h-56 overflow-y-auto py-1">
            {filtered.length === 0 ? (
              <div className="px-3 py-2 text-xs text-zinc-500 dark:text-[#9AA1B2]">
                {allowCustom && query.trim() ? (
                  <button
                    type="button"
                    onClick={() => selectValue(query.trim())}
                    className="w-full text-left text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    使用自定义值：“{query.trim()}”
                  </button>
                ) : (
                  '无匹配项'
                )}
              </div>
            ) : (
              filtered.map((opt, idx) => {
                const isSelected = opt === value;
                const isHighlighted = idx === highlight;
                return (
                  <button
                    key={opt}
                    type="button"
                    onMouseEnter={() => setHighlight(idx)}
                    onClick={() => selectValue(opt)}
                    className={`w-full px-3 py-1.5 text-left text-xs flex items-center justify-between gap-2 transition-colors ${
                      mono ? 'font-mono' : ''
                    } ${
                      isHighlighted
                        ? 'bg-blue-500/15 text-blue-700 dark:text-blue-300'
                        : 'text-zinc-800 dark:text-[#E5E8F0]'
                    }`}
                  >
                    <span className="truncate">{opt}</span>
                    {isSelected && <Check className="w-3.5 h-3.5 text-blue-500 shrink-0" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
