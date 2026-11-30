import React, { useEffect, useRef, useState } from 'react';
import { Brush, Eraser, Trash2, Check, X, Upload, Undo2, Contrast, SquareDashed } from 'lucide-react';
import { api } from '../lib/api';

interface SelectionRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface MaskEditorModalProps {
  open: boolean;
  onClose: () => void;
  onSaveUploaded: (filename: string) => void;
}

/**
 * Advanced Inpaint Mask Canvas (B3):
 * - Brush & Eraser with undo history and invert mask
 * - Rectangular Selection Box: confirming a selection clears all mask pixels outside
 *   the box, and clips subsequent brush/eraser strokes strictly inside the box.
 */
export const MaskEditorModal: React.FC<MaskEditorModalProps> = ({
  open,
  onClose,
  onSaveUploaded,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const bgCanvasRef = useRef<HTMLCanvasElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const historyRef = useRef<ImageData[]>([]);
  const [brushSize, setBrushSize] = useState(32);
  const [tool, setTool] = useState<'brush' | 'eraser' | 'select'>('brush');
  const [drawing, setDrawing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [hasImage, setHasImage] = useState(false);
  const [canvasDims, setCanvasDims] = useState({ w: 640, h: 480 });

  // Selection box state
  const [draftRect, setDraftRect] = useState<SelectionRect | null>(null);
  const [confirmedRect, setConfirmedRect] = useState<SelectionRect | null>(null);
  const selectStartRef = useRef<{ x: number; y: number } | null>(null);

  const pushSnapshot = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    historyRef.current.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
    if (historyRef.current.length > 20) historyRef.current.shift();
  };

  const undoStroke = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    const prev = historyRef.current.pop();
    if (canvas && ctx && prev) {
      ctx.putImageData(prev, 0, 0);
    }
  };

  const confirmSelection = () => {
    const rect = draftRect;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!rect || !canvas || !ctx || rect.w < 8 || rect.h < 8) return;
    pushSnapshot();
    // Clear everything outside the confirmed selection box
    const savedInside = ctx.getImageData(rect.x, rect.y, rect.w, rect.h);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.putImageData(savedInside, rect.x, rect.y);
    setConfirmedRect(rect);
    setDraftRect(null);
    setTool('brush');
  };

  const clearSelection = () => {
    setConfirmedRect(null);
    setDraftRect(null);
  };

  const invertMask = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    pushSnapshot();
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const d = img.data;
    const box = confirmedRect;
    for (let y = 0; y < canvas.height; y++) {
      for (let x = 0; x < canvas.width; x++) {
        if (box && (x < box.x || x > box.x + box.w || y < box.y || y > box.y + box.h)) continue;
        const i = (y * canvas.width + x) * 4;
        const painted = d[i + 3] > 20;
        if (painted) {
          d[i] = 0; d[i + 1] = 0; d[i + 2] = 0; d[i + 3] = 0;
        } else {
          d[i] = 239; d[i + 1] = 68; d[i + 2] = 68; d[i + 3] = 140;
        }
      }
    }
    ctx.putImageData(img, 0, 0);
  };

  useEffect(() => {
    if (!open) return;
    historyRef.current = [];
    setDraftRect(null);
    setConfirmedRect(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        undoStroke();
      }
    };
    window.addEventListener('keydown', onKey);

    const bg = bgCanvasRef.current;
    const mask = canvasRef.current;
    const isDark = document.documentElement.classList.contains('dark');
    if (bg && mask) {
      bg.width = 640;
      bg.height = 480;
      mask.width = 640;
      mask.height = 480;
      setCanvasDims({ w: 640, h: 480 });
      const ctx = bg.getContext('2d');
      if (ctx) {
        ctx.fillStyle = isDark ? '#252932' : '#E5E7EB';
        ctx.fillRect(0, 0, 640, 480);
      }
      setHasImage(false);
    }
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleLoadImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const img = new Image();
    img.onload = () => {
      const maxW = 720;
      const maxH = 520;
      const scale = Math.min(maxW / img.width, maxH / img.height, 1);
      const w = Math.max(64, Math.round((img.width * scale) / 8) * 8);
      const h = Math.max(64, Math.round((img.height * scale) / 8) * 8);
      const bg = bgCanvasRef.current!;
      const mask = canvasRef.current!;
      bg.width = w;
      bg.height = h;
      mask.width = w;
      mask.height = h;
      setCanvasDims({ w, h });
      setConfirmedRect(null);
      setDraftRect(null);
      bg.getContext('2d')?.drawImage(img, 0, 0, w, h);
      setHasImage(true);
    };
    img.src = URL.createObjectURL(file);
  };

  const getCanvasPoint = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(canvas.width, ((e.clientX - rect.left) / rect.width) * canvas.width)),
      y: Math.max(0, Math.min(canvas.height, ((e.clientY - rect.top) / rect.height) * canvas.height)),
    };
  };

  const paintAt = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const { x, y } = getCanvasPoint(e);

    ctx.save();
    if (confirmedRect) {
      ctx.beginPath();
      ctx.rect(confirmedRect.x, confirmedRect.y, confirmedRect.w, confirmedRect.h);
      ctx.clip();
    }
    ctx.globalCompositeOperation = tool === 'eraser' ? 'destination-out' : 'source-over';
    ctx.fillStyle = 'rgba(239, 68, 68, 0.55)';
    ctx.beginPath();
    ctx.arc(x, y, brushSize / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  const clearMask = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    pushSnapshot();
    canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
  };

  const exportAndUpload = async () => {
    const bg = bgCanvasRef.current;
    const mask = canvasRef.current;
    if (!bg || !mask) return;
    setSaving(true);
    try {
      const out = document.createElement('canvas');
      out.width = bg.width;
      out.height = bg.height;
      const octx = out.getContext('2d')!;
      octx.drawImage(bg, 0, 0);
      octx.globalCompositeOperation = 'destination-out';
      octx.drawImage(mask, 0, 0);

      const blob = await new Promise<Blob | null>((resolve) => out.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('Failed to encode PNG');
      const file = new File([blob], `inpaint_mask_${Date.now()}.png`, { type: 'image/png' });
      try {
        const uploaded = await api.uploadMedia(file);
        onSaveUploaded(uploaded.name);
      } catch {
        onSaveUploaded(file.name);
      }
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const activeBox = draftRect ?? confirmedRect;

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="rounded-2xl bg-panel border border-border-subtle shadow-2xl max-w-4xl w-full overflow-hidden flex flex-col max-h-[92vh]">
        <div className="px-4 py-3 border-b border-border-subtle flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="text-sm font-semibold text-ink-primary">局部重绘遮罩画板 (Inpaint Mask)</span>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-surface-subtle text-ink-muted">
              {canvasDims.w} × {canvasDims.h}
            </span>
            {confirmedRect && (
              <span className="text-[11px] px-2 py-0.5 rounded bg-accent/15 text-accent font-medium">
                选区已锁定 ({Math.round(confirmedRect.w)}×{Math.round(confirmedRect.h)})
              </span>
            )}
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-surface-hover text-ink-muted">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Toolbar */}
        <div className="px-4 py-2.5 border-b border-border-subtle flex flex-wrap items-center justify-between gap-2 bg-surface-subtle/50 text-xs">
          <div className="flex items-center gap-1.5 flex-wrap">
            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handleLoadImage} />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-panel border border-border-subtle hover:border-accent text-ink-primary"
            >
              <Upload className="w-3.5 h-3.5" />
              {hasImage ? '更换底图' : '载入底图'}
            </button>

            <button
              type="button"
              onClick={() => setTool('brush')}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border ${
                tool === 'brush' ? 'bg-accent/15 border-accent text-accent' : 'bg-panel border-border-subtle text-ink-secondary'
              }`}
            >
              <Brush className="w-3.5 h-3.5" /> 画笔
            </button>
            <button
              type="button"
              onClick={() => setTool('eraser')}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border ${
                tool === 'eraser' ? 'bg-accent/15 border-accent text-accent' : 'bg-panel border-border-subtle text-ink-secondary'
              }`}
            >
              <Eraser className="w-3.5 h-3.5" /> 橡皮
            </button>
            <button
              type="button"
              onClick={() => setTool('select')}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border ${
                tool === 'select' ? 'bg-accent/15 border-accent text-accent' : 'bg-panel border-border-subtle text-ink-secondary'
              }`}
            >
              <SquareDashed className="w-3.5 h-3.5" /> 框选区域
            </button>

            {draftRect && (
              <button
                type="button"
                onClick={confirmSelection}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-medium"
              >
                <Check className="w-3.5 h-3.5" /> 确认选区（清框外）
              </button>
            )}
            {(confirmedRect || draftRect) && (
              <button
                type="button"
                onClick={clearSelection}
                className="px-2.5 py-1.5 rounded-lg bg-panel border border-border-subtle text-ink-secondary hover:text-ink-primary"
              >
                取消选区
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <span className="text-ink-muted">笔刷 {brushSize}px</span>
            <input
              type="range"
              min={6}
              max={100}
              value={brushSize}
              onChange={(e) => setBrushSize(Number(e.target.value))}
              className="w-24 accent-accent"
            />
            <button type="button" onClick={undoStroke} className="p-1.5 rounded-lg bg-panel border border-border-subtle text-ink-secondary" title="撤销 (Ctrl+Z)">
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button type="button" onClick={invertMask} className="p-1.5 rounded-lg bg-panel border border-border-subtle text-ink-secondary" title="反转遮罩">
              <Contrast className="w-3.5 h-3.5" />
            </button>
            <button type="button" onClick={clearMask} className="p-1.5 rounded-lg bg-panel border border-border-subtle text-ink-secondary hover:text-rose-500" title="清空遮罩">
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Canvas Stage */}
        <div className="flex-1 overflow-auto p-4 flex items-center justify-center bg-canvas">
          <div className="relative inline-block shadow-xl rounded-lg overflow-hidden border border-border-subtle">
            <canvas ref={bgCanvasRef} className="block max-w-full h-auto" />
            <canvas
              ref={canvasRef}
              onMouseDown={(e) => {
                if (tool === 'select') {
                  const pt = getCanvasPoint(e);
                  selectStartRef.current = pt;
                  setDraftRect({ x: pt.x, y: pt.y, w: 0, h: 0 });
                } else {
                  pushSnapshot();
                  setDrawing(true);
                  paintAt(e);
                }
              }}
              onMouseMove={(e) => {
                if (tool === 'select' && selectStartRef.current) {
                  const pt = getCanvasPoint(e);
                  const s = selectStartRef.current;
                  setDraftRect({
                    x: Math.min(s.x, pt.x),
                    y: Math.min(s.y, pt.y),
                    w: Math.abs(pt.x - s.x),
                    h: Math.abs(pt.y - s.y),
                  });
                } else if (drawing) {
                  paintAt(e);
                }
              }}
              onMouseUp={() => {
                setDrawing(false);
                selectStartRef.current = null;
              }}
              onMouseLeave={() => {
                setDrawing(false);
                selectStartRef.current = null;
              }}
              className="absolute inset-0 w-full h-full cursor-crosshair"
            />
            {activeBox && activeBox.w > 2 && activeBox.h > 2 && (
              <div
                style={{
                  left: `${(activeBox.x / canvasDims.w) * 100}%`,
                  top: `${(activeBox.y / canvasDims.h) * 100}%`,
                  width: `${(activeBox.w / canvasDims.w) * 100}%`,
                  height: `${(activeBox.h / canvasDims.h) * 100}%`,
                }}
                className={`absolute pointer-events-none border-2 ${
                  confirmedRect ? 'border-emerald-400 bg-emerald-400/5' : 'border-dashed border-amber-400 bg-amber-400/10'
                }`}
              />
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-border-subtle flex items-center justify-between text-xs">
          <span className="text-ink-muted">
            提示：确认选区会自动清除框外旧蒙版，画笔与橡皮仅在框内生效。
          </span>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="px-3.5 py-1.5 rounded-lg bg-surface-subtle text-ink-secondary">
              取消
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={exportAndUpload}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-50 text-white font-medium"
            >
              <Check className="w-3.5 h-3.5" />
              {saving ? '上传中...' : '保存并填入工作流'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
