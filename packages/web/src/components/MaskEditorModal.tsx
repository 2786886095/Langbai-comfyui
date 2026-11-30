import React, { useEffect, useRef, useState } from 'react';
import { Brush, Eraser, Trash2, Check, X, Upload, Undo2, Contrast } from 'lucide-react';
import { api } from '../lib/api';

interface MaskEditorModalProps {
  open: boolean;
  onClose: () => void;
  onSaveUploaded: (filename: string) => void;
}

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
  const [tool, setTool] = useState<'brush' | 'eraser'>('brush');
  const [drawing, setDrawing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [hasImage, setHasImage] = useState(false);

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

  const invertMask = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    pushSnapshot();
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const painted = d[i + 3] > 20;
      if (painted) {
        d[i] = 0;
        d[i + 1] = 0;
        d[i + 2] = 0;
        d[i + 3] = 0;
      } else {
        d[i] = 239;
        d[i + 1] = 68;
        d[i + 2] = 68;
        d[i + 3] = 140;
      }
    }
    ctx.putImageData(img, 0, 0);
  };

  useEffect(() => {
    if (!open) return;
    historyRef.current = [];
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
      const w = Math.round(img.width * scale);
      const h = Math.round(img.height * scale);
      const bg = bgCanvasRef.current!;
      const mask = canvasRef.current!;
      bg.width = w;
      bg.height = h;
      mask.width = w;
      mask.height = h;
      bg.getContext('2d')?.drawImage(img, 0, 0, w, h);
      setHasImage(true);
    };
    img.src = URL.createObjectURL(file);
  };

  const paintAt = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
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
    canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
  };

  const exportAndUpload = async () => {
    const bg = bgCanvasRef.current;
    const mask = canvasRef.current;
    if (!bg || !mask) return;
    setSaving(true);
    try {
      // Compose RGBA PNG where painted mask becomes alpha=0 (ComfyUI standard alpha-mask format)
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

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="studio-card max-w-4xl w-full overflow-hidden flex flex-col max-h-[90vh]">
        <div className="px-4 py-3 border-b flex items-center justify-between">
          <div className="text-sm font-semibold">局部重绘遮罩画板 (Inpaint Mask)</div>
          <button
            type="button"
            aria-label="关闭"
            title="关闭 (Esc)"
            onClick={onClose}
            className="p-1 text-zinc-500 hover:text-zinc-900 dark:hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Toolbar */}
        <div className="px-4 py-2.5 border-b bg-zinc-50 dark:bg-obsidian-850 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2">
            <input ref={fileRef} type="file" accept="image/*" onChange={handleLoadImage} className="hidden" />
            <button onClick={() => fileRef.current?.click()} className="btn-secondary rounded px-2.5 py-1 inline-flex items-center gap-1.5">
              <Upload className="w-3.5 h-3.5" /> 载入底图
            </button>
            <button
              onClick={() => setTool('brush')}
              className={`rounded border px-2.5 py-1 inline-flex items-center gap-1.5 ${
                tool === 'brush' ? 'border-blue-500 bg-blue-500/15 text-blue-600 dark:text-blue-300' : 'btn-secondary'
              }`}
            >
              <Brush className="w-3.5 h-3.5" /> 涂抹遮罩
            </button>
            <button
              onClick={() => setTool('eraser')}
              className={`rounded border px-2.5 py-1 inline-flex items-center gap-1.5 ${
                tool === 'eraser' ? 'border-blue-500 bg-blue-500/15 text-blue-600 dark:text-blue-300' : 'btn-secondary'
              }`}
            >
              <Eraser className="w-3.5 h-3.5" /> 橡皮擦
            </button>
            <button onClick={undoStroke} className="btn-secondary rounded px-2.5 py-1 inline-flex items-center gap-1.5" title="撤销上一笔 (Ctrl+Z)">
              <Undo2 className="w-3.5 h-3.5" /> 撤销
            </button>
            <button onClick={invertMask} className="btn-secondary rounded px-2.5 py-1 inline-flex items-center gap-1.5" title="反转遮罩区域">
              <Contrast className="w-3.5 h-3.5" /> 反选
            </button>
            <button onClick={() => { pushSnapshot(); clearMask(); }} className="btn-secondary rounded px-2.5 py-1 inline-flex items-center gap-1.5">
              <Trash2 className="w-3.5 h-3.5" /> 清空
            </button>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-zinc-600 dark:text-[#C2C7D4]">画笔大小</span>
            <input
              type="range"
              min={8}
              max={120}
              value={brushSize}
              onChange={(e) => setBrushSize(Number(e.target.value))}
              className="w-28"
            />
            <span className="font-mono w-8">{brushSize}</span>
          </div>
        </div>

        {/* Dual Layered Canvas */}
        <div className="flex-1 overflow-auto p-6 bg-[#ECEEF2] dark:bg-obsidian-950 flex items-center justify-center">
          <div className="relative inline-block border border-zinc-400 dark:border-obsidian-700 rounded overflow-hidden shadow-lg">
            <canvas ref={bgCanvasRef} className="block" />
            <canvas
              ref={canvasRef}
              onMouseDown={(e) => {
                pushSnapshot();
                setDrawing(true);
                paintAt(e);
              }}
              onMouseMove={(e) => {
                if (drawing) paintAt(e);
              }}
              onMouseUp={() => setDrawing(false)}
              onMouseLeave={() => setDrawing(false)}
              className="absolute inset-0 cursor-crosshair"
            />
            {!hasImage && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-zinc-400">
                请先点击左上角「载入底图」，再用红色画笔涂抹需要重绘的区域
              </div>
            )}
          </div>
        </div>

        <div className="px-4 py-3 border-t flex items-center justify-between text-xs">
          <span className="text-zinc-500 dark:text-[#9AA1B2]">
            导出为 ComfyUI 标准 Alpha 遮罩 PNG 并自动绑定到当前图像节点
          </span>
          <div className="flex gap-2">
            <button onClick={onClose} className="btn-secondary rounded-md px-3.5 py-1.5">
              取消
            </button>
            <button
              disabled={saving}
              onClick={exportAndUpload}
              className="btn-primary rounded-md px-4 py-1.5 font-medium inline-flex items-center gap-1.5"
            >
              <Check className="w-3.5 h-3.5" />
              {saving ? '上传中...' : '应用遮罩'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
