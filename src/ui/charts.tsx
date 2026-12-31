// Two small charts, one hue each: columns for amounts per day or month, a line
// for a value over time. Pointing at a mark (or moving with the arrow keys)
// writes it out in words above the chart.

import { useEffect, useRef, useState, type ReactNode } from 'react';

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(600);
  useEffect(() => {
    if (!ref.current) return;
    const o = new ResizeObserver(([e]) => setW(Math.max(240, e.contentRect.width)));
    o.observe(ref.current);
    return () => o.disconnect();
  }, []);
  return [ref, w] as const;
}

/** A round number at or above the highest value, that splits into 2 to 4 whole steps. */
function scale(max: number): { top: number; step: number } {
  const raw = Math.max(max, 1) / 3;
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, [1, 2, 2.5, 5, 10].map((k) => k * p).find((s) => s >= raw && (p >= 10 || Number.isInteger(s))) ?? 10 * p);
  return { top: Math.ceil(Math.max(max, 1) / step) * step, step };
}

export type Point = { label: string; tick?: string; value: number; dim?: boolean };

export function Columns({ data, read, idle, format = String, height = 170 }: { data: Point[]; read: (p: Point) => ReactNode; idle: ReactNode; format?: (n: number) => string; height?: number }) {
  const [ref, w] = useWidth();
  const [at, setAt] = useState<number | null>(null);
  const { top, step } = scale(Math.max(...data.map((d) => d.value), 0));
  const lines = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  const left = Math.max(...lines.map((l) => format(l).length)) * 7 + 10;
  const bottom = 22;
  const h = height - bottom;
  const slot = (w - left) / data.length;
  const bar = Math.min(26, Math.max(3, slot - Math.max(2, slot * 0.25)));
  // On a narrow screen every label can't fit, so only every second or third is written.
  const ticks = data.flatMap((d, i) => (d.tick ? [i] : []));
  const widest = Math.max(0, ...ticks.map((i) => data[i].tick!.length)) * 7 + 8;
  const every = ticks.length > 1 ? Math.max(1, Math.ceil(widest / ((ticks[1] - ticks[0]) * slot))) : 1;
  const shown = new Set(ticks.filter((_, k) => (ticks.length - 1 - k) % every === 0));
  const y = (v: number) => 8 + (h - 8) * (1 - v / top);
  const pick = (e: React.PointerEvent) => {
    const box = e.currentTarget.getBoundingClientRect();
    const i = Math.floor((e.clientX - box.left - left) / slot);
    setAt(i >= 0 && i < data.length ? i : null);
  };
  return (
    <div className="chart" ref={ref}>
      <div className="chart-read">{at != null && data[at] ? read(data[at]) : idle}</div>
      <svg
        viewBox={`0 0 ${w} ${height}`} height={height} role="img" tabIndex={0}
        aria-label={data.map((d) => `${d.label}: ${format(d.value)}`).join(', ')}
        onPointerMove={pick} onPointerDown={pick} onPointerLeave={() => setAt(null)} onBlur={() => setAt(null)}
        onKeyDown={(e) => {
          const move = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
          if (move) (e.preventDefault(), setAt((i) => Math.min(data.length - 1, Math.max(0, (i ?? data.length - 1) + (i == null ? 0 : move)))));
        }}
      >
        {lines.map((l) => (
          <g key={l}>
            <line className="grid" x1={left} x2={w} y1={y(l)} y2={y(l)} />
            <text x={left - 8} y={y(l) + 4} textAnchor="end">{format(l)}</text>
          </g>
        ))}
        {data.map((d, i) => {
          const x = left + slot * i + (slot - bar) / 2;
          const t = y(d.value);
          const r = Math.min(4, bar / 2, h - t);
          return (
            <g key={i}>
              {d.value > 0 && <path className={`mark${(at != null && at !== i) || d.dim ? ' dim' : ''}`} d={`M${x} ${h}V${t + r}q0 ${-r} ${r} ${-r}h${bar - 2 * r}q${r} 0 ${r} ${r}V${h}z`} />}
              {shown.has(i) && <text x={Math.min(w - d.tick!.length * 3.4, x + bar / 2)} y={height - 5} textAnchor="middle">{d.tick}</text>}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function Line({ data, read, idle, height = 150 }: { data: { at: number; value: number }[]; read: (p: { at: number; value: number }) => ReactNode; idle: ReactNode; height?: number }) {
  const [ref, w] = useWidth();
  const [on, setOn] = useState<number | null>(null);
  const values = data.map((d) => d.value);
  const lo = Math.floor(Math.min(...values) - 0.5);
  const hi = Math.ceil(Math.max(...values) + 0.5);
  const left = 34;
  const t0 = data[0].at;
  const span = Math.max(1, data[data.length - 1].at - t0);
  const x = (t: number) => left + ((w - left - 8) * (t - t0)) / span;
  const y = (v: number) => 8 + (height - 16) * (1 - (v - lo) / (hi - lo));
  const pick = (e: React.PointerEvent) => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    let best = 0;
    data.forEach((d, i) => Math.abs(x(d.at) - px) < Math.abs(x(data[best].at) - px) && (best = i));
    setOn(best);
  };
  const p = data[on ?? data.length - 1];
  return (
    <div className="chart" ref={ref}>
      <div className="chart-read">{on != null ? read(p) : idle}</div>
      <svg viewBox={`0 0 ${w} ${height}`} height={height} role="img" aria-label={`From ${values[0]} to ${values[values.length - 1]}`} onPointerMove={pick} onPointerDown={pick} onPointerLeave={() => setOn(null)}>
        {[lo, (lo + hi) / 2, hi].map((l) => (
          <g key={l}>
            <line className="grid" x1={left} x2={w} y1={y(l)} y2={y(l)} />
            <text x={left - 8} y={y(l) + 4} textAnchor="end">{l % 1 ? l.toFixed(1) : l}</text>
          </g>
        ))}
        <path className="line" d={data.map((d, i) => `${i ? 'L' : 'M'}${x(d.at).toFixed(1)} ${y(d.value).toFixed(1)}`).join('')} />
        <circle className="dot" cx={x(p.at)} cy={y(p.value)} r={4.5} />
      </svg>
    </div>
  );
}
