import React from 'react';

interface SparklineProps {
  values: number[];
  max?: number;
  color?: string;
  height?: number;
}

export const Sparkline: React.FC<SparklineProps> = ({
  values,
  max = 100,
  color = '#3B82F6',
  height = 24,
}) => {
  const safe = values.length > 1 ? values : [0, values[0] ?? 0];
  const width = 120;
  const stepX = width / Math.max(1, safe.length - 1);

  const points = safe
    .map((v, idx) => {
      const clamped = Math.max(0, Math.min(max, v));
      const x = Number((idx * stepX).toFixed(1));
      const y = Number((height - (clamped / Math.max(1, max)) * (height - 4) - 2).toFixed(1));
      return `${x},${y}`;
    })
    .join(' ');

  const areaPoints = `0,${height} ${points} ${width},${height}`;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="w-full overflow-visible"
      style={{ height }}
      aria-hidden="true"
    >
      <polygon points={areaPoints} fill={color} fillOpacity="0.14" />
      <polyline
        fill="none"
        stroke={color}
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points}
      />
    </svg>
  );
};
