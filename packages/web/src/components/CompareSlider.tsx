import React, { useRef, useState } from 'react';
import { MoveHorizontal } from 'lucide-react';

interface CompareSliderProps {
  imageAUrl: string;
  labelA: string;
  imageBUrl: string;
  labelB: string;
}

export const CompareSlider: React.FC<CompareSliderProps> = ({
  imageAUrl,
  labelA,
  imageBUrl,
  labelB,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState(50);

  const updatePos = (clientX: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const pct = Math.max(2, Math.min(98, ((clientX - rect.left) / rect.width) * 100));
    setPos(pct);
  };

  return (
    <div
      ref={containerRef}
      onMouseDown={(e) => {
        updatePos(e.clientX);
        const onMove = (ev: MouseEvent) => updatePos(ev.clientX);
        const onUp = () => {
          window.removeEventListener('mousemove', onMove);
          window.removeEventListener('mouseup', onUp);
        };
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
      }}
      className="relative max-h-[calc(100vh-200px)] max-w-full select-none overflow-hidden rounded-lg border border-zinc-300 dark:border-obsidian-700 shadow-2xl cursor-ew-resize"
    >
      {/* Base Layer: Image B (Right) */}
      <img
        src={imageBUrl}
        alt={labelB}
        draggable={false}
        className="block max-h-[calc(100vh-200px)] max-w-full object-contain"
      />

      {/* Clipped Top Layer: Image A (Left) */}
      <div
        className="absolute inset-0 overflow-hidden"
        style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }}
      >
        <img
          src={imageAUrl}
          alt={labelA}
          draggable={false}
          className="block w-full h-full object-contain"
        />
      </div>

      {/* Divider Line & Handle */}
      <div
        className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-white shadow-[0_0_8px_rgba(0,0,0,0.8)]"
        style={{ left: `${pos}%` }}
      >
        <div className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 h-8 w-8 rounded-full bg-white text-zinc-900 shadow-lg flex items-center justify-center">
          <MoveHorizontal className="w-4 h-4" />
        </div>
      </div>

      {/* Corner Badges */}
      <div className="pointer-events-none absolute top-3 left-3 rounded bg-black/70 text-white px-2 py-0.5 text-[11px] font-mono backdrop-blur-sm">
        A · {labelA}
      </div>
      <div className="pointer-events-none absolute top-3 right-3 rounded bg-black/70 text-white px-2 py-0.5 text-[11px] font-mono backdrop-blur-sm">
        B · {labelB}
      </div>
    </div>
  );
};
