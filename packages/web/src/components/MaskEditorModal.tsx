import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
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
 * - Smooth continuous vector-interpolated brush & eraser (solid alpha on mask layer + CSS 55% overlay,
 *   so strokes have zero scalloped dots and export a true 100% ComfyUI alpha mask).
 * - Pointer capture prevents stuck strokes when dragging outside canvas.
 * - Rectangular Selection Box: confirming clears outside mask and clips subsequent strokes inside.
 * - Immune to parent WebSocket telemetry re-renders (never wipes canvas while open).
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
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const [brushSize, setBrushSize] = useState(32);
  const [tool, setTool] = useState<'brush' | 'eraser' | 'select'>('brush');
  const [drawing, setDrawing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [hasImage, setHasImage] = useState(false);
  const [canvasDims, setCanvasDims] = useState({ w: 640, h: 480 });
  const [cursorPos, setCursorPos] = useState<{ xPct: number; yPct: number; scale: number } | null>(null);

  // Selection box state
  const [draftRect, setDraftRect] = useState<SelectionRect | null>(null);
  const [confirmedRect, setConfirmedRect] = useState<SelectionRect | null>(null);
  const selectStartRef = useRef<{ x: number; y: number } | null>(null);

  const pushSnapshot = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    historyRef.current.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
    if (historyRef.current.length > 25) historyRef.current.shift();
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
    const rx = Math.max(0, Math.round(rect.x));
    const ry = Math.max(0, Math.round(rect.y));
    const rw = Math.min(canvas.width - rx, Math.round(rect.w));
    const rh = Math.min(canvas.height - ry, Math.round(rect.h));
    if (rw < 4 || rh < 4) return;
    const savedInside = ctx.getImageData(rx, ry, rw, rh);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.putImageData(savedInside, rx, ry);
    setConfirmedRect({ x: rx, y: ry, w: rw, h: rh });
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
          d[i] = 239; d[i + 1] = 68; d[i + 2] = 68; d[i + 3] = 255;
        }
      }
    }
    ctx.putImageData(img, 0, 0);
  };

  // Only reset canvas when `open` transitions to true (NOT on parent re-renders!)
  useEffect(() => {
    if (!open) return;
    historyRef.current = [];
    lastPointRef.current = null;
    setDraftRect(null);
    setConfirmedRect(null);
    setDrawing(false);

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        undoStroke();
      }
    };
    window.addEventListener('keydown', onKey);

    // Wait a frame for AnimatePresence mount
    const raf = requestAnimationFrame(() => {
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
        mask.getContext('2d')?.clearRect(0, 0, 640, 480);
        setHasImage(false);
      }
    });

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const [uploadError, setUploadError] = useState<string | null>(null);

  const handleLoadImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError(null);
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      setUploadError('无法读取该图片文件，请更换有效的 PNG/JPG/WebP 图像。');
    };
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      // Preserve natural resolution (capped at 4096px) for export; CSS scales preview without quality loss!
      const maxDim = 4096;
      const scale = Math.min(maxDim / img.width, maxDim / img.height, 1);
      const w = Math.max(64, Math.round(img.width * scale));
      const h = Math.max(64, Math.round(img.height * scale));
      const bg = bgCanvasRef.current;
      const mask = canvasRef.current;
      if (!bg || !mask) return;
      bg.width = w;
      bg.height = h;
      mask.width = w;
      mask.height = h;
      setCanvasDims({ w, h });
      setConfirmedRect(null);
      setDraftRect(null);
      historyRef.current = [];
      bg.getContext('2d')?.drawImage(img, 0, 0, w, h);
      mask.getContext('2d')?.clearRect(0, 0, w, h);
      setHasImage(true);
    };
    img.src = objectUrl;
    e.target.value = '';
  };

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const x = Math.max(0, Math.min(canvas.width, ((e.clientX - rect.left) / rect.width) * canvas.width));
    const y = Math.max(0, Math.min(canvas.height, ((e.clientY - rect.top) / rect.height) * canvas.height));
    return { x, y, scale: rect.width / canvas.width };
  };

  const paintSegment = (from: { x: number; y: number }, to: { x: number; y: number }) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    ctx.save();
    if (confirmedRect) {
      ctx.beginPath();
      ctx.rect(confirmedRect.x, confirmedRect.y, confirmedRect.w, confirmedRect.h);
      ctx.clip();
    }
    ctx.globalCompositeOperation = tool === 'eraser' ? 'destination-out' : 'source-over';
    ctx.strokeStyle = '#ef4444';
    ctx.fillStyle = '#ef4444';
    ctx.lineWidth = brushSize;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (Math.hypot(to.x - from.x, to.y - from.y) < 0.5) {
      ctx.beginPath();
      ctx.arc(to.x, to.y, brushSize / 2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.stroke();
    }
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
      setUploadError(null);
      try {
        const uploaded = await api.uploadMedia(file);
        onSaveUploaded(uploaded.name);
        onClose();
      } catch (err) {
        setUploadError(
          `上传蒙版到 ComfyUI 失败（${err instanceof Error ? err.message : '请确认实例在线'}），已保留当前绘制，请重试。`,
        );
      }
    } finally {
      setSaving(false);
    }
  };

  const activeBox = draftRect ?? confirmedRect;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ type: 'spring', stiffness: 360, damping: 30 }}
            className="rounded-2xl bg-panel border border-border-subtle shadow-2xl max-w-4xl w-full overflow-hidden flex flex-col max-h-[92vh]"
          >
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
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-panel border border-border-subtle hover:border-accent text-ink-primary transition-colors"
                >
                  <Upload className="w-3.5 h-3.5" />
                  {hasImage ? '更换底图' : '载入底图'}
                </button>

                <button
                  type="button"
                  onClick={() => setTool('brush')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border transition-colors ${
                    tool === 'brush' ? 'bg-accent/15 border-accent text-accent' : 'bg-panel border-border-subtle text-ink-secondary'
                  }`}
                >
                  <Brush className="w-3.5 h-3.5" /> 画笔
                </button>
                <button
                  type="button"
                  onClick={() => setTool('eraser')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border transition-colors ${
                    tool === 'eraser' ? 'bg-accent/15 border-accent text-accent' : 'bg-panel border-border-subtle text-ink-secondary'
                  }`}
                >
                  <Eraser className="w-3.5 h-3.5" /> 橡皮
                </button>
                <button
                  type="button"
                  onClick={() => setTool('select')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border transition-colors ${
                    tool === 'select' ? 'bg-accent/15 border-accent text-accent' : 'bg-panel border-border-subtle text-ink-secondary'
                  }`}
                >
                  <SquareDashed className="w-3.5 h-3.5" /> 框选区域
                </button>

                {draftRect && draftRect.w >= 8 && draftRect.h >= 8 && (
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
                <span className="text-ink-muted tabular-nums">笔刷 {brushSize}px</span>
                <input
                  type="range"
                  min={6}
                  max={100}
                  value={brushSize}
                  onChange={(e) => setBrushSize(Number(e.target.value))}
                  className="w-24 accent-accent"
                />
                <button type="button" onClick={undoStroke} className="p-1.5 rounded-lg bg-panel border border-border-subtle text-ink-secondary hover:text-ink-primary" title="撤销 (Ctrl+Z)">
                  <Undo2 className="w-3.5 h-3.5" />
                </button>
                <button type="button" onClick={invertMask} className="p-1.5 rounded-lg bg-panel border border-border-subtle text-ink-secondary hover:text-ink-primary" title="反转遮罩">
                  <Contrast className="w-3.5 h-3.5" />
                </button>
                <button type="button" onClick={clearMask} className="p-1.5 rounded-lg bg-panel border border-border-subtle text-ink-secondary hover:text-rose-500" title="清空遮罩">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {uploadError && (
              <div className="px-4 py-2 bg-rose-500/10 border-b border-rose-500/30 text-xs text-rose-500">
                {uploadError}
              </div>
            )}

            {/* Canvas Stage */}
            <div className="flex-1 overflow-auto p-4 flex bg-canvas select-none">
              <div className="relative m-auto inline-block shadow-xl rounded-lg overflow-hidden border border-border-subtle">
                <canvas ref={bgCanvasRef} className="block max-w-[720px] max-h-[520px] w-auto h-auto" />
                <canvas
                  ref={canvasRef}
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId);
                    const pt = getCanvasPoint(e);
                    if (tool === 'select') {
                      selectStartRef.current = pt;
                      setDraftRect({ x: pt.x, y: pt.y, w: 0, h: 0 });
                    } else {
                      pushSnapshot();
                      setDrawing(true);
                      lastPointRef.current = pt;
                      paintSegment(pt, pt);
                    }
                  }}
                  onPointerMove={(e) => {
                    const pt = getCanvasPoint(e);
                    setCursorPos({
                      xPct: (pt.x / canvasDims.w) * 100,
                      yPct: (pt.y / canvasDims.h) * 100,
                      scale: pt.scale,
                    });
                    if (tool === 'select' && selectStartRef.current) {
                      const s = selectStartRef.current;
                      setDraftRect({
                        x: Math.min(s.x, pt.x),
                        y: Math.min(s.y, pt.y),
                        w: Math.abs(pt.x - s.x),
                        h: Math.abs(pt.y - s.y),
                      });
                    } else if (drawing) {
                      paintSegment(lastPointRef.current ?? pt, pt);
                      lastPointRef.current = pt;
                    }
                  }}
                  onPointerUp={(e) => {
                    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    }
                    setDrawing(false);
                    lastPointRef.current = null;
                    selectStartRef.current = null;
                  }}
                  onPointerCancel={() => {
                    setDrawing(false);
                    lastPointRef.current = null;
                    selectStartRef.current = null;
                  }}
                  onPointerLeave={() => {
                    setCursorPos(null);
                  }}
                  style={{ opacity: 0.55 }}
                  className={`absolute inset-0 w-full h-full touch-none ${tool === 'select' ? 'cursor-crosshair' : 'cursor-none'}`}
                />

                {/* Live circular brush/eraser preview cursor */}
                {cursorPos && tool !== 'select' && (
                  <div
                    style={{
                      left: `${cursorPos.xPct}%`,
                      top: `${cursorPos.yPct}%`,
                      width: `${Math.max(6, brushSize * cursorPos.scale)}px`,
                      height: `${Math.max(6, brushSize * cursorPos.scale)}px`,
                    }}
                    className={`pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 shadow-xs ${
                      tool === 'eraser' ? 'border-white bg-white/20 ring-1 ring-black/40' : 'border-rose-500 bg-rose-500/20'
                    }`}
                  />
                )}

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
                提示：确认选区会自动清除框外旧蒙版，画笔与橡皮仅在框内生效（支持 Ctrl+Z 撤销）。
              </span>
              <div className="flex items-center gap-2">
                <button type="button" onClick={onClose} className="px-3.5 py-1.5 rounded-lg bg-surface-subtle hover:bg-surface-hover text-ink-secondary transition-colors">
                  取消
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={exportAndUpload}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-50 text-white font-medium transition-colors"
                >
                  <Check className="w-3.5 h-3.5" />
                  {saving ? '上传中...' : '保存并填入工作流'}
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
