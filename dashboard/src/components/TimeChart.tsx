import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Point } from '../api';
import { formatDateTime, formatTime, niceTicks, splitOnGaps } from '../format';

export interface Threshold {
  value: number;
  label: string;
  tone: 'up' | 'down';
}

interface Props {
  points: Point[];
  /** Domaine horizontal, en secondes Unix. */
  start: number;
  end: number;
  yMax: number;
  yTicks?: number[];
  color: string;
  /** Escalier (valeurs entières comme les réplicas) au lieu d'une ligne. */
  step?: boolean;
  area?: boolean;
  thresholds?: Threshold[];
  /** Au-delà de cet écart (s) entre deux points, la ligne est interrompue. */
  maxGapSeconds: number;
  formatValue: (v: number) => string;
  ariaLabel: string;
  emptyMessage: string;
}

const HEIGHT = 232;
const M = { top: 14, right: 16, bottom: 28, left: 46 };

export function TimeChart(props: Props) {
  const {
    points, start, end, yMax, color, step, area, thresholds = [],
    maxGapSeconds, formatValue, ariaLabel, emptyMessage,
  } = props;

  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const [hover, setHover] = useState<Point | null>(null);

  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.max(280, entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const innerW = width - M.left - M.right;
  const innerH = HEIGHT - M.top - M.bottom;
  const span = Math.max(1, end - start);
  const x = (t: number) => M.left + ((t - start) / span) * innerW;
  const y = (v: number) => M.top + innerH - (Math.min(v, yMax) / yMax) * innerH;

  const yTicks = props.yTicks ?? niceTicks(yMax);
  const xTicks = useMemo(() => {
    const n = width < 520 ? 3 : 5;
    return Array.from({ length: n + 1 }, (_, i) => start + (span * i) / n);
  }, [start, span, width]);

  const segments = useMemo(() => splitOnGaps(points, maxGapSeconds), [points, maxGapSeconds]);

  const linePath = (seg: Point[]) =>
    seg.map((p, i) => {
      if (i === 0) return `M${x(p.time)},${y(p.value)}`;
      return step
        ? `H${x(p.time)}V${y(p.value)}`
        : `L${x(p.time)},${y(p.value)}`;
    }).join('');

  const areaPath = (seg: Point[]) =>
    `${linePath(seg)}V${y(0)}H${x(seg[0].time)}Z`;

  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    if (!points.length) return;
    const rect = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
    const t = start + ((e.clientX - rect.left - M.left) / innerW) * span;
    let lo = 0;
    let hi = points.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (points[mid].time < t) lo = mid + 1; else hi = mid;
    }
    const cand = [points[lo - 1], points[lo]].filter(Boolean) as Point[];
    const nearest = cand.reduce((a, b) => (Math.abs(a.time - t) <= Math.abs(b.time - t) ? a : b));
    setHover(Math.abs(nearest.time - t) <= maxGapSeconds ? nearest : null);
  };

  const tipLeft = hover ? Math.min(Math.max(x(hover.time), 90), width - 90) : 0;

  return (
    <div className="chart" ref={wrapRef}>
      <svg width={width} height={HEIGHT} role="img" aria-label={ariaLabel}>
        {/* grille et axe vertical */}
        {yTicks.map((v) => (
          <g key={`y${v}`}>
            <line className="grid" x1={M.left} x2={width - M.right} y1={y(v)} y2={y(v)} />
            <text className="tick" x={M.left - 8} y={y(v)} dy="0.32em" textAnchor="end">
              {formatValue(v)}
            </text>
          </g>
        ))}
        <line className="baseline" x1={M.left} x2={width - M.right} y1={y(0)} y2={y(0)} />
        {xTicks.map((t, i) => (
          <text key={`x${i}`} className="tick" x={x(t)} y={HEIGHT - 8}
            textAnchor={i === 0 ? 'start' : i === xTicks.length - 1 ? 'end' : 'middle'}>
            {formatTime(t * 1000).slice(0, 5)}
          </text>
        ))}

        {/* seuils */}
        {thresholds.map((th) => (
          <g key={th.label} className={`threshold threshold-${th.tone}`}>
            <line x1={M.left} x2={width - M.right} y1={y(th.value)} y2={y(th.value)} />
            <text x={width - M.right - 4} y={y(th.value) - 6} textAnchor="end">{th.label}</text>
          </g>
        ))}

        {/* données */}
        {area && segments.map((seg, i) => (
          <path key={`a${i}`} d={areaPath(seg)} fill={color} opacity={0.14} />
        ))}
        {segments.map((seg, i) => (
          <path key={`l${i}`} d={linePath(seg)} fill="none" stroke={color} strokeWidth={2}
            strokeLinejoin="round" strokeLinecap="round" />
        ))}
        {segments.filter((s) => s.length === 1).map((s, i) => (
          <circle key={`s${i}`} cx={x(s[0].time)} cy={y(s[0].value)} r={3} fill={color} />
        ))}

        {/* survol */}
        {hover && (
          <g pointerEvents="none">
            <line className="crosshair" x1={x(hover.time)} x2={x(hover.time)} y1={M.top} y2={y(0)} />
            <circle cx={x(hover.time)} cy={y(hover.value)} r={5} fill={color}
              stroke="var(--surface)" strokeWidth={2} />
          </g>
        )}
        <rect x={M.left} y={M.top} width={innerW} height={innerH} fill="transparent"
          onPointerMove={onMove} onPointerLeave={() => setHover(null)} />
      </svg>

      {hover && (
        <div className="tooltip" style={{ left: tipLeft, top: 4 }}>
          <span className="tooltip-time">{formatDateTime(hover.time * 1000)}</span>
          <span className="tooltip-value">
            <i style={{ background: color }} />{formatValue(hover.value)}
          </span>
        </div>
      )}

      {!points.length && <div className="chart-empty">{emptyMessage}</div>}
    </div>
  );
}
