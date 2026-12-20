import type { Range } from '@fitness/shared';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { directionOf } from '../i18n.ts';
import { useApp } from '../ui.tsx';
import { dayNumber, niceTicks, spreadDates } from './scale.ts';

const HEIGHT = 220;
const MARGIN = { top: 12, right: 14, bottom: 26, left: 46 };
/** Room for the longest date label, with a gap. */
const LABEL_WIDTH = 86;

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry!.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

/** The same numbers as text, for screen readers and anyone who prefers a table. */
function DataTable({ head, rows }: { head: string[]; rows: string[][] }) {
  const { t } = useApp();
  return (
    <details>
      <summary>{t.showTable}</summary>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              {head.map((cell) => (
                <th key={cell} scope="col">
                  {cell}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={index}>
                {row.map((cell, column) => (
                  <td key={column}>
                    <bdi>{cell}</bdi>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

/** The frame both charts share: axis, grid, tooltip, and choosing a mark by pointer or arrow keys. */
function Frame({
  label,
  ticks,
  marks,
  xLabels,
  tooltip,
  children,
}: {
  label: string;
  ticks: number[];
  /** Horizontal position of each mark that can be chosen, as a fraction of the plot. */
  marks: number[];
  /** Dates along the bottom, given how many fit side by side. */
  xLabels: (most: number) => { at: number; text: string }[];
  tooltip: (index: number) => ReactNode;
  children: (plot: {
    x: (fraction: number) => number;
    y: (value: number) => number;
    width: number;
    active: number | null;
  }) => ReactNode;
}) {
  const { number, language } = useApp();
  const [ref, width] = useWidth();
  const [active, setActive] = useState<number | null>(null);
  const tipId = useId();
  const plotWidth = Math.max(0, width - MARGIN.left - MARGIN.right);
  const plotHeight = HEIGHT - MARGIN.top - MARGIN.bottom;
  const low = ticks[0]!;
  const high = ticks.at(-1)!;
  const x = (fraction: number) => MARGIN.left + fraction * plotWidth;
  const y = (value: number) => MARGIN.top + plotHeight * (1 - (value - low) / (high - low));

  function choose(event: PointerEvent<SVGSVGElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const at = (event.clientX - box.left - MARGIN.left) / plotWidth;
    let nearest = 0;
    marks.forEach((mark, i) => {
      if (Math.abs(mark - at) < Math.abs(marks[nearest]! - at)) nearest = i;
    });
    setActive(nearest);
  }
  function step(event: KeyboardEvent) {
    const by = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (event.key === 'Escape') setActive(null);
    if (!by) return;
    event.preventDefault();
    setActive((shown) =>
      shown === null ? (by > 0 ? 0 : marks.length - 1) : Math.min(marks.length - 1, Math.max(0, shown + by)),
    );
  }
  const shown = active !== null && active < marks.length ? active : null;
  return (
    // Time runs left to right in both languages, as on most Arabic charts.
    <div className="chart" ref={ref} dir="ltr">
      {width > 0 && (
        <svg
          width={width}
          height={HEIGHT}
          tabIndex={0}
          role="img"
          aria-label={label}
          aria-describedby={shown === null ? undefined : tipId}
          onPointerMove={choose}
          onPointerDown={choose}
          onPointerLeave={(event) => event.pointerType === 'mouse' && setActive(null)}
          onBlur={() => setActive(null)}
          onKeyDown={step}
        >
          {ticks.map((tick) => (
            <g key={tick}>
              <line className="grid" x1={MARGIN.left} x2={width - MARGIN.right} y1={y(tick)} y2={y(tick)} />
              <text className="axis" x={MARGIN.left - 8} y={y(tick)} dy="0.32em" textAnchor="end">
                {number(tick, 2)}
              </text>
            </g>
          ))}
          {xLabels(Math.max(2, Math.floor(plotWidth / LABEL_WIDTH))).map(({ at, text }, i) => (
            <text
              key={i}
              className="axis"
              x={x(at)}
              y={HEIGHT - 6}
              textAnchor={at < 0.06 ? 'start' : at > 0.94 ? 'end' : 'middle'}
            >
              {text}
            </text>
          ))}
          {children({ x, y, width: plotWidth, active: shown })}
        </svg>
      )}
      {shown !== null && (
        <div
          id={tipId}
          className="tooltip"
          role="status"
          dir={directionOf(language)}
          style={{
            left: Math.min(Math.max(x(marks[shown]!), 80), Math.max(80, width - 80)),
          }}
        >
          {tooltip(shown)}
        </div>
      )}
    </div>
  );
}

export interface Point {
  date: string;
  value: number;
}

/** A line over time, optionally with the single readings behind it as dots. */
export function TimeChart({
  label,
  lineLabel,
  line,
  dotsLabel,
  dots = [],
  range,
  unit,
  decimals = 1,
  whole = false,
  lineDate,
}: {
  label: string;
  lineLabel: string;
  line: Point[];
  dotsLabel?: string;
  dots?: Point[];
  range: Range;
  unit: string;
  decimals?: number;
  /** For counts, where an axis value such as 6.5 would make no sense. */
  whole?: boolean;
  /** How to write the date of a point on the line, such as "Week of 14 Dec". */
  lineDate?: (date: string) => string;
}) {
  const { number, date, shortDate } = useApp();
  // A little earlier than the range, if the first average belongs to a week already under way.
  const from = line[0] && line[0].date < range.from ? line[0].date : range.from;
  const start = dayNumber(from);
  const days = Math.max(1, dayNumber(range.to) - start);
  const at = (day: string) => Math.min(1, Math.max(0, (dayNumber(day) - start) / days));
  const values = [...line, ...dots].map((point) => point.value);
  const ticks = niceTicks(Math.min(...values), Math.max(...values), 4, whole ? 1 : 0);
  const points = [
    ...line.map((point) => ({ ...point, kind: 'line' as const })),
    ...dots.map((point) => ({ ...point, kind: 'dot' as const })),
  ].sort((a, b) => a.date.localeCompare(b.date) || (a.kind === 'line' ? -1 : 1));
  const text = (value: number) => `${number(value, decimals)} ${unit}`;
  const when = (point: (typeof points)[number]) =>
    point.kind === 'line' && lineDate ? lineDate(point.date) : date(point.date);

  return (
    <>
      {dotsLabel && (
        <p className="legend small">
          <span className="key-line" aria-hidden="true" /> {lineLabel}
          <span className="key-dot" aria-hidden="true" /> {dotsLabel}
        </p>
      )}
      <Frame
        label={label}
        ticks={ticks}
        marks={points.map((point) => at(point.date))}
        xLabels={(most) =>
          spreadDates(from, range.to, Math.min(5, most)).map((day) => ({
            at: at(day),
            text: shortDate(day, days > 300),
          }))
        }
        tooltip={(index) => {
          const point = points[index]!;
          return (
            <>
              <strong>{text(point.value)}</strong>
              <span className="muted">
                {dotsLabel ? `${point.kind === 'line' ? lineLabel : dotsLabel} · ` : ''}
                {when(point)}
              </span>
            </>
          );
        }}
      >
        {({ x, y, active }) => (
          <>
            {active !== null && (
              <line
                className="crosshair"
                x1={x(at(points[active]!.date))}
                x2={x(at(points[active]!.date))}
                y1={MARGIN.top}
                y2={HEIGHT - MARGIN.bottom}
              />
            )}
            {dots.map((point, i) => (
              <circle key={`d${i}`} className="dot" cx={x(at(point.date))} cy={y(point.value)} r={4} />
            ))}
            <polyline
              className="line"
              points={line.map((point) => `${x(at(point.date))},${y(point.value)}`).join(' ')}
            />
            {line.map((point, i) => (
              <circle key={`l${i}`} className="marker" cx={x(at(point.date))} cy={y(point.value)} r={4} />
            ))}
            {active !== null && (
              <circle
                className="marker active"
                cx={x(at(points[active]!.date))}
                cy={y(points[active]!.value)}
                r={6}
              />
            )}
          </>
        )}
      </Frame>
      <DataTable
        head={[label, unit]}
        rows={[...points].reverse().map((point) => [
          `${when(point)}${dotsLabel ? ` · ${point.kind === 'line' ? lineLabel : dotsLabel}` : ''}`,
          number(point.value, decimals),
        ])}
      />
    </>
  );
}

export interface Bar {
  key: string;
  /** The short name under the bar, and the full one in the tooltip and table. */
  axis: string;
  title: string;
  value: number;
  target?: number | null;
  note?: string;
}

/** Columns from zero, each with an optional mark at its target. */
export function Bars({
  label,
  items,
  unit,
  valueLabel,
  targetLabel,
  noteLabel,
}: {
  label: string;
  items: Bar[];
  unit: string;
  valueLabel?: string;
  targetLabel?: string;
  noteLabel?: string;
}) {
  const { number } = useApp();
  const count = items.length;
  const centre = (index: number) => (index + 0.5) / count;
  const targets = items.some((item) => item.target);
  return (
    <>
      {targets && (
        <p className="legend small">
          <span className="key-bar" aria-hidden="true" /> {valueLabel}
          <span className="key-target" aria-hidden="true" /> {targetLabel}
        </p>
      )}
      <Frame
        label={label}
        ticks={niceTicks(0, Math.max(1, ...items.map((item) => Math.max(item.value, item.target ?? 0))))}
        marks={items.map((_, index) => centre(index))}
        xLabels={(most) =>
          items.flatMap((item, index) =>
            index % Math.ceil(count / Math.min(5, most)) === 0 ? [{ at: centre(index), text: item.axis }] : [],
          )
        }
        tooltip={(index) => {
          const item = items[index]!;
          return (
            <>
              <strong>
                {number(item.value)} {unit}
              </strong>
              {item.target ? (
                <span>
                  {targetLabel}: {number(item.target)} {unit}
                </span>
              ) : null}
              <span className="muted">
                {item.title}
                {item.note && ` · ${noteLabel}: ${item.note}`}
              </span>
            </>
          );
        }}
      >
        {({ x, y, width, active }) => {
          const barWidth = Math.min(28, Math.max(2, width / count - 3));
          return items.map((item, index) => {
            const height = y(0) - y(item.value);
            const radius = Math.min(4, height, barWidth / 2);
            const left = x(centre(index)) - barWidth / 2;
            return (
              <g key={item.key}>
                <path
                  className={active === index ? 'bar active' : 'bar'}
                  d={`M${left},${y(0)}v${-(height - radius)}q0,${-radius} ${radius},${-radius}h${barWidth - 2 * radius}q${radius},0 ${radius},${radius}v${height - radius}z`}
                />
                {item.target ? (
                  <line
                    className="target"
                    x1={left - 1}
                    x2={left + barWidth + 1}
                    y1={y(item.target)}
                    y2={y(item.target)}
                  />
                ) : null}
              </g>
            );
          });
        }}
      </Frame>
      <DataTable
        head={[label, unit, ...(targets ? [targetLabel ?? ''] : []), ...(noteLabel ? [noteLabel] : [])]}
        rows={[...items]
          .reverse()
          .map((item) => [
            item.title,
            number(item.value),
            ...(targets ? [item.target ? number(item.target) : '–'] : []),
            ...(noteLabel ? [item.note ?? ''] : []),
          ])}
      />
    </>
  );
}

/** Named rows with a bar and a figure. The figures are text already, so it needs no table. */
export function RankedBars({ rows }: { rows: { label: string; value: number }[] }) {
  const { number } = useApp();
  const most = Math.max(1, ...rows.map((row) => row.value));
  return (
    <ul className="ranked">
      {rows.map((row) => (
        <li key={row.label}>
          <span>{row.label}</span>
          <span className="ranked-bar" aria-hidden="true">
            <span style={{ inlineSize: `${(row.value / most) * 100}%` }} />
          </span>
          <span className="figure">{number(row.value)}</span>
        </li>
      ))}
    </ul>
  );
}
