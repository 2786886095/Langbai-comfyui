import React, { useEffect, useState } from 'react';
import { X, ChevronLeft, ChevronRight, ZoomIn, ZoomOut, Download, RotateCcw } from 'lucide-react';
import type { ExecutionJob } from '@langbai/core';

interface LightboxModalProps {
  jobs: ExecutionJob[];
  activeJobId: string | null;
  onSelectJobId: (id: string) => void;
  onClose: () => void;
  onReuseJob: (id: string) => Promise<void>;
}

/**
 * Independent full-screen Lightbox inspired by novelai-image-desktop:
 * Lets users inspect, zoom, and page through historical images while new
 * generations run in the background without ever interrupting browsing.
 */
export const LightboxModal: React.FC<LightboxModalProps> = ({
  jobs,
  activeJobId,
  onSelectJobId,
  onClose,
  onReuseJob,
}) => {
  const [zoom, setZoom] = useState(100);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
  const withOutputs = jobs.filter((j) => j.outputs.length > 0);
  const idx = withOutputs.findIndex((j) => j.id === activeJobId);
  const current = idx >= 0 ? withOutputs[idx] : null;
  const hasRunningJob = jobs.some((j) => j.status === 'running' || j.status === 'queued');

  useEffect(() => {
    setZoom(100);
    setPan({ x: 0, y: 0 });
  }, [activeJobId]);

  useEffect(() => {
    if (!current) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft' && idx > 0) onSelectJobId(withOutputs[idx - 1].id);
      else if (e.key === 'ArrowRight' && idx < withOutputs.length - 1) onSelectJobId(withOutputs[idx + 1].id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [current, idx, withOutputs, onClose, onSelectJobId]);

  if (!current) return null;
  const img = current.outputs[0];

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex flex-col select-none"
    >
      {/* Top Bar */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="h-12 px-4 flex items-center justify-between border-b border-white/10 text-zinc-200 text-xs"
      >
        <div className="flex items-center gap-3 min-w-0">
          <span className="font-mono text-zinc-400">
            {idx + 1} / {withOutputs.length}
          </span>
          <span className="font-medium truncate">{current.workflowName}</span>
          <span className="font-mono text-zinc-400 truncate hidden sm:inline">{img.filename}</span>
          {hasRunningJob && (
            <span className="px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-300 text-[11px] shrink-0">
              后台生图中 · 不打断浏览
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(50, z - 25))}
            className="rounded border border-white/15 px-2 py-1 hover:bg-white/10"
            title="缩小"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="w-11 text-center font-mono">{zoom}%</span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(250, z + 25))}
            className="rounded border border-white/15 px-2 py-1 hover:bg-white/10"
            title="放大"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          {current.promptSnapshot && (
            <button
              type="button"
              onClick={async () => {
                await onReuseJob(current.id);
                onClose();
              }}
              className="rounded bg-blue-600 px-2.5 py-1 text-white hover:bg-blue-700 inline-flex items-center gap-1 ml-1"
            >
              <RotateCcw className="w-3 h-3" /> 复用参数
            </button>
          )}
          <a
            href={img.url}
            download={img.filename}
            className="rounded border border-white/15 px-2.5 py-1 hover:bg-white/10 inline-flex items-center gap-1"
          >
            <Download className="w-3.5 h-3.5" /> 保存
          </a>
          <button
            type="button"
            aria-label="关闭大图预览"
            onClick={onClose}
            className="rounded border border-white/15 p-1 hover:bg-white/10 ml-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Stage with Prev / Next Arrows (clicking surrounding empty backdrop closes) */}
      <div
        onClick={onClose}
        onWheel={(e) => {
          setZoom((z) => {
            const next = Math.max(50, Math.min(300, z + (e.deltaY < 0 ? 15 : -15)));
            if (next <= 100) setPan({ x: 0, y: 0 });
            return next;
          });
        }}
        onMouseMove={(e) => {
          if (!dragging) return;
          setPan({ x: dragging.origX + (e.clientX - dragging.startX), y: dragging.origY + (e.clientY - dragging.startY) });
        }}
        onMouseUp={() => setDragging(null)}
        onMouseLeave={() => setDragging(null)}
        className="flex-1 relative flex items-center justify-center overflow-hidden p-6"
      >
        {idx > 0 && (
          <button
            type="button"
            aria-label="上一张"
            onClick={(e) => { e.stopPropagation(); onSelectJobId(withOutputs[idx - 1].id); }}
            className="fixed left-4 top-1/2 -translate-y-1/2 z-10 h-10 w-10 rounded-full bg-black/60 border border-white/15 text-white flex items-center justify-center hover:bg-white/15"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        )}

        <img
          src={img.url}
          alt={img.filename}
          draggable={false}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => {
            e.stopPropagation();
            if (zoom > 100) { setZoom(100); setPan({ x: 0, y: 0 }); }
            else setZoom(175);
          }}
          onMouseDown={(e) => {
            if (zoom <= 100) return;
            e.stopPropagation();
            setDragging({ startX: e.clientX, startY: e.clientY, origX: pan.x, origY: pan.y });
          }}
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom / 100})`,
            cursor: zoom > 100 ? (dragging ? 'grabbing' : 'grab') : 'zoom-in',
          }}
          className="max-h-[calc(100vh-110px)] max-w-[90vw] object-contain rounded shadow-2xl transition-transform duration-100"
        />

        {idx < withOutputs.length - 1 && (
          <button
            type="button"
            aria-label="下一张"
            onClick={(e) => { e.stopPropagation(); onSelectJobId(withOutputs[idx + 1].id); }}
            className="fixed right-4 top-1/2 -translate-y-1/2 z-10 h-10 w-10 rounded-full bg-black/60 border border-white/15 text-white flex items-center justify-center hover:bg-white/15"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        )}
      </div>
    </div>
  );
};
