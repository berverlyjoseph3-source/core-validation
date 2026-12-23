// Beverly Technologies — shared, dependency-free chart primitives used across
// every dashboard (Dashboard, Agents, Analytics, Billing, Admin) so the whole
// app shares one consistent, on-brand visual language.
import React from 'react';

/** Smooth area/line chart. No external chart library — pure SVG. */
export const AreaChart: React.FC<{
  points: number[];
  height?: number;
  colorFrom?: string;
  colorTo?: string;
  strokeColor?: string;
}> = ({ points, height = 200, colorFrom = '#7c3aed', colorTo = '#7c3aed', strokeColor = '#a855f7' }) => {
  const w = 640;
  const h = height;
  const safePoints = points.length > 1 ? points : [0, 0];
  const max = Math.max(...safePoints) * 1.15 || 1;
  const min = Math.min(0, Math.min(...safePoints) * 0.9);
  const range = max - min || 1;
  const stepX = w / (safePoints.length - 1);
  const coords = safePoints.map((p, i) => [i * stepX, h - ((p - min) / range) * h]);
  const linePath = coords.map(([x, y], i) => `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L ${w} ${h} L 0 ${h} Z`;
  const gradId = React.useId().replace(/:/g, '');

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full" style={{ height }} preserveAspectRatio="none">
      <defs>
        <linearGradient id={`fill-${gradId}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={colorFrom} stopOpacity="0.35" />
          <stop offset="100%" stopColor={colorTo} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#fill-${gradId})`} />
      <path d={linePath} fill="none" stroke={strokeColor} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
      {coords.map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={3} fill={strokeColor} />
      ))}
    </svg>
  );
};

/** Simple vertical bar chart. */
export const BarChartMini: React.FC<{
  values: number[];
  labels?: string[];
  height?: number;
  color?: string;
}> = ({ values, labels, height = 160, color = '#7c3aed' }) => {
  const max = Math.max(...values, 1) * 1.1;
  return (
    <div className="flex items-end gap-2" style={{ height }}>
      {values.map((v, i) => (
        <div key={i} className="flex-1 flex flex-col items-center justify-end gap-1 h-full">
          <div
            className="w-full rounded-t-md transition-all duration-300 hover:brightness-125"
            style={{
              height: `${Math.max((v / max) * 100, 3)}%`,
              background: `linear-gradient(180deg, ${color} 0%, ${color}66 100%)`,
            }}
          />
          {labels?.[i] && <span className="text-[10px] text-secondary-500 dark:text-secondary-400">{labels[i]}</span>}
        </div>
      ))}
    </div>
  );
};

/** Radial donut / progress ring. */
export const Donut: React.FC<{
  percent: number;
  size?: number;
  strokeWidth?: number;
  label?: string;
  sublabel?: string;
  gradientFrom?: string;
  gradientTo?: string;
}> = ({ percent, size = 112, strokeWidth = 10, label, sublabel, gradientFrom = '#7c3aed', gradientTo = '#ec4899' }) => {
  const r = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * r;
  const offset = circumference - (Math.min(Math.max(percent, 0), 100) / 100) * circumference;
  const gradId = React.useId().replace(/:/g, '');
  return (
    <div className="relative mx-auto" style={{ width: size, height: size }}>
      <svg viewBox={`0 0 ${size} ${size}`} className="w-full h-full -rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" className="text-secondary-200 dark:text-secondary-700" strokeWidth={strokeWidth} />
        <circle
          cx={size / 2} cy={size / 2} r={r} fill="none" stroke={`url(#donut-${gradId})`} strokeWidth={strokeWidth}
          strokeDasharray={circumference} strokeDashoffset={offset} strokeLinecap="round"
        />
        <defs>
          <linearGradient id={`donut-${gradId}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={gradientFrom} />
            <stop offset="100%" stopColor={gradientTo} />
          </linearGradient>
        </defs>
      </svg>
      {(label || sublabel) && (
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          {label && <span className="text-xl font-bold text-secondary-900 dark:text-white">{label}</span>}
          {sublabel && <span className="text-[10px] text-secondary-500 dark:text-secondary-400">{sublabel}</span>}
        </div>
      )}
    </div>
  );
};

/** Bento-style glass surface — the shared card shell for every dashboard. */
export const GlassPanel: React.FC<{
  children: React.ReactNode;
  className?: string;
  glow?: boolean;
  as?: 'div' | 'section';
}> = ({ children, className = '', glow = false }) => (
  <div
    className={`relative bg-white dark:bg-surface-card/80 dark:backdrop-blur-xl rounded-2xl border border-secondary-200 dark:border-surface-border p-5 transition-all duration-300 ${
      glow ? 'hover:border-primary-500/50 hover:shadow-glow' : ''
    } ${className}`}
  >
    {children}
  </div>
);

/** Small trend pill used in KPI tiles, e.g. "+23.5%". */
export const TrendPill: React.FC<{ value: number; suffix?: string }> = ({ value, suffix = '%' }) => {
  const positive = value >= 0;
  return (
    <span
      className={`inline-flex items-center gap-0.5 text-xs font-semibold px-1.5 py-0.5 rounded-md ${
        positive ? 'text-emerald-500 bg-emerald-500/10' : 'text-red-500 bg-red-500/10'
      }`}
    >
      {positive ? '↑' : '↓'} {Math.abs(value)}{suffix}
    </span>
  );
};
