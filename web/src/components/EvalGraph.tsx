import React from 'react';

export interface EvalPoint {
  ply: number;
  white_pct: number;
  label: string;
  cp: number;
}

interface Props {
  series: EvalPoint[];
  activePly: number;
  onSelectPly: (ply: number) => void;
  isDark: boolean;
}

export const EvalGraph: React.FC<Props> = ({ series, activePly, onSelectPly, isDark }) => {
  if (!series || series.length < 2) return null;

  const width = 320;
  const height = 64;
  const padX = 6;
  const padY = 6;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const coords = series.map((pt, idx) => {
    const x = padX + (idx / Math.max(1, series.length - 1)) * innerW;
    const y = padY + ((100 - pt.white_pct) / 100) * innerH;
    return { x, y, ...pt };
  });

  const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ');
  const midY = padY + innerH * 0.5;
  const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${midY.toFixed(1)} L ${coords[0].x.toFixed(1)} ${midY.toFixed(1)} Z`;
  const activeCoord = coords[Math.min(activePly, coords.length - 1)] || coords[0];

  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * width;
    let best = 0;
    let bestDist = Infinity;
    coords.forEach((c, idx) => {
      const d = Math.abs(c.x - relX);
      if (d < bestDist) {
        bestDist = d;
        best = idx;
      }
    });
    onSelectPly(best);
  };

  return (
    <div dir="rtl" className="p-2.5 rounded-2xl border space-y-1.5" style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}>
      <div className="flex items-center justify-between text-[11px] font-semibold px-1">
        <span style={{ color: 'var(--ink-secondary)' }}>גרף מומנטום ויתרון במשחק (לחץ לקפיצה למסע)</span>
        <span className="font-mono-num font-bold" style={{ color: 'var(--accent-primary)' }}>
          {activeCoord.label}
        </span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        onClick={handleSvgClick}
        className="w-full h-[58px] cursor-pointer overflow-visible"
      >
        <line x1={padX} y1={midY} x2={width - padX} y2={midY} stroke="currentColor" strokeOpacity="0.16" strokeDasharray="3 3" strokeWidth="1" />
        <path d={areaPath} fill={isDark ? 'rgba(52, 211, 153, 0.16)' : 'rgba(14, 107, 94, 0.14)'} />
        <path d={linePath} fill="none" stroke="var(--accent-primary)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        <line x1={activeCoord.x} y1={padY} x2={activeCoord.x} y2={height - padY} stroke="var(--accent-gold)" strokeWidth="1.2" strokeOpacity="0.7" />
        <circle cx={activeCoord.x} cy={activeCoord.y} r="4" fill="var(--accent-gold)" stroke={isDark ? '#090C10' : '#FFFFFF'} strokeWidth="1.6" />
      </svg>
    </div>
  );
};
