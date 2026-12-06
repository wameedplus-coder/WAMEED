import { useState } from "react";
import { useLanguage } from "../../contexts/LanguageContext";
import { dateLocale, tr } from "../../i18n/runtime";
import { platform, initialRange } from "../../services/platform";
import {
  realEstateService,
  type RentPaymentRecord,
  type PropertyExpenseRecord,
} from "../../services/realEstateService";
import { Loading, Notice, money, useData } from "./UI";

type Point = { label: string; detailLabel: string; collections: number; expenses: number };
type AnalyticsMonth = {
  month: string;
  collections: number;
  expenses: number;
};
type ChartPayload = { points: Point[] };

const dateKey = (value: Date) => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Riyadh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);
  const get = (type: string) =>
    parts.find((part) => part.type === type)?.value || "";
  return `${get("year")}-${get("month")}-${get("day")}`;
};

const monthLabel = (value: string) =>
  new Intl.DateTimeFormat(dateLocale(), {
    month: "short",
    timeZone: "Asia/Riyadh",
  }).format(new Date(`${value}-01T12:00:00+03:00`));

function dailyPoints(
  payments: RentPaymentRecord[],
  expenses: PropertyExpenseRecord[],
  today: string,
): ChartPayload {
  const [year, month] = today.split("-").map(Number);
  const monthKey = `${year}-${String(month).padStart(2, "0")}`;
  const totals = new Map<string, { collections: number; expenses: number }>();

  for (let day = 1; day <= Number(today.slice(8, 10)); day += 1) {
    const key = `${monthKey}-${String(day).padStart(2, "0")}`;
    totals.set(key, { collections: 0, expenses: 0 });
  }

  for (const payment of payments) {
    const key = dateKey(new Date(payment.paid_at));
    const row = totals.get(key);
    if (row) row.collections += Number(payment.amount || 0);
  }

  for (const expense of expenses) {
    const key = dateKey(new Date(expense.spent_at));
    const row = totals.get(key);
    if (row) row.expenses += Number(expense.amount || 0);
  }

  return {
    points: Array.from(totals.entries()).map(([key, value]) => ({
      label: String(Number(key.slice(8, 10))),
      detailLabel: new Intl.DateTimeFormat(dateLocale(), {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "Asia/Riyadh",
      }).format(new Date(`${key}T12:00:00+03:00`)),
      ...value,
    })),
  };
}

function monthlyPoints(months: AnalyticsMonth[]): ChartPayload {
  return {
    points: months.map((row) => ({
      label: monthLabel(row.month),
      detailLabel: new Intl.DateTimeFormat(dateLocale(), {
        month: "long",
        year: "numeric",
        timeZone: "Asia/Riyadh",
      }).format(new Date(`${row.month}-01T12:00:00+03:00`)),
      collections: Number(row.collections || 0),
      expenses: Number(row.expenses || 0),
    })),
  };
}

export default function CashTrend({ revision }: { revision: number }) {
  useLanguage();
  const [selected, setSelected] = useState("month");
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const { data, error, loading, refresh } = useData<ChartPayload>(
    async () => {
      if (selected === "month") {
        const today = dateKey(new Date());
        const [payments, expenses] = await Promise.all([
          realEstateService.getPayments(),
          realEstateService.getExpenses(),
        ]);
        return dailyPoints(payments, expenses, today);
      }

      const result = await platform.analytics({
        ...initialRange,
        preset: selected,
      });
      return monthlyPoints((result?.months || []) as AnalyticsMonth[]);
    },
    [revision, selected],
  );

  const points = data?.points || [];
  const max = Math.max(
    1,
    ...points.flatMap((point) => [point.collections, point.expenses]),
  );
  const collections = points.reduce((sum, point) => sum + point.collections, 0);
  const expenses = points.reduce((sum, point) => sum + point.expenses, 0);
  const net = collections - expenses;
  const empty = points.every(
    (point) => point.collections === 0 && point.expenses === 0,
  );

  const width = 640;
  const height = 210;
  const left = 12;
  const right = width - 12;
  const top = 12;
  const bottom = height - 28;
  const x = (index: number) =>
    points.length <= 1
      ? (left + right) / 2
      : left + (index / (points.length - 1)) * (right - left);
  const y = (value: number) =>
    bottom - (value / max) * (bottom - top);
  const smoothPath = (key: "collections" | "expenses") => {
    const coords = points.map((point, index) => ({
      x: x(index),
      y: y(point[key]),
    }));

    if (coords.length === 0) return "";
    if (coords.length === 1) {
      return `M${coords[0].x},${coords[0].y}`;
    }

    return coords.reduce((path, current, index) => {
      if (index === 0) {
        return `M${current.x.toFixed(2)},${current.y.toFixed(2)}`;
      }

      const previous = coords[index - 1];
      const beforePrevious = coords[Math.max(0, index - 2)];
      const next = coords[Math.min(coords.length - 1, index + 1)];

      const cp1x = previous.x + (current.x - beforePrevious.x) / 6;
      const cp1y = previous.y + (current.y - beforePrevious.y) / 6;
      const cp2x = current.x - (next.x - previous.x) / 6;
      const cp2y = current.y - (next.y - previous.y) / 6;

      return `${path} C${cp1x.toFixed(2)},${cp1y.toFixed(2)} ${cp2x.toFixed(2)},${cp2y.toFixed(2)} ${current.x.toFixed(2)},${current.y.toFixed(2)}`;
    }, "");
  };

  const areaPath = (key: "collections" | "expenses") => {
    if (!points.length) return "";
    return `${smoothPath(key)} L${x(points.length - 1)},${bottom} L${x(0)},${bottom} Z`;
  };


  return (
    <section
      className="dashboard-panel min-w-0 w-full space-y-4 rounded-2xl border p-4 sm:p-5"
      aria-labelledby="cash-trend-title"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="cash-trend-title" className="font-black">
            {tr("Financial movement")}
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex flex-wrap gap-3 text-xs">
            <span className="inline-flex items-center gap-1.5">
              <i className="h-2 w-2 rounded-full bg-[var(--wameed-collections)]" />
              {tr("Collections")}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <i className="h-2 w-2 rounded-full bg-[var(--wameed-expenses)]" />
              {tr("Expenses")}
            </span>
          </div>
          <div className="relative">
            <select
              value={selected}
              onChange={(event) => setSelected(event.target.value)}
              aria-label={tr("Select period")}
              className="w-full min-w-[138px] max-w-full cursor-pointer appearance-none rounded-xl border border-[var(--wameed-border)] bg-[var(--wameed-surface)] py-2.5 ps-3 pe-9 text-xs font-bold text-[var(--wameed-text)] shadow-sm outline-none transition-all hover:border-[var(--brand-primary)] focus:border-[var(--brand-primary)] focus:ring-2 focus:ring-[var(--brand-primary)]/15 sm:w-auto"
            >
              <option value="month">{tr("This month")}</option>
              <option value="3">{tr("Last 3 months")}</option>
              <option value="6">{tr("Last 6 months")}</option>
              <option value="12">{tr("Last 12 months")}</option>
            </select>
            <svg
              className="pointer-events-none absolute end-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--brand-primary)]"
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              aria-hidden="true"
            >
              <path d="m5 7.5 5 5 5-5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 sm:gap-4">
        <div className="min-w-0">
          <span className="muted block text-[11px]">{tr("Collections")}</span>
          <strong className="mt-1 block break-words text-sm font-black text-[var(--wameed-collections)] sm:text-base">
            {money(collections)}
          </strong>
        </div>
        <div className="min-w-0">
          <span className="muted block text-[11px]">{tr("Expenses")}</span>
          <strong className="mt-1 block break-words text-sm font-black text-[var(--wameed-expenses)] sm:text-base">
            {money(expenses)}
          </strong>
        </div>
        <div className="min-w-0">
          <span className="muted block text-[11px]">{tr("Net cash flow")}</span>
          <strong className={`mt-1 block break-words text-sm font-black sm:text-base ${net >= 0 ? "text-emerald-600" : "text-rose-600"}`}>
            {money(net)}
          </strong>
        </div>
      </div>

      {loading ? (
        <Loading />
      ) : error ? (
        <div className="space-y-3">
          <Notice message={tr(error)} error />
          <button className="btn" type="button" onClick={refresh}>
            {tr("Retry")}
          </button>
        </div>
      ) : empty ? (
        <p className="muted py-8 text-center text-sm">
          {tr("No recorded cash activity during this period.")}
        </p>
      ) : (
        <div className="w-full" dir="ltr">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            role="img"
            aria-label={`${tr("Collections")} ${money(collections)}; ${tr("Expenses")} ${money(expenses)}`}
            className="h-auto w-full overflow-visible"
            onMouseLeave={() => setHoveredIndex(null)}
          >
            <defs>
              <linearGradient id="cash-collections-gradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--wameed-collections)" stopOpacity="0.22" />
                <stop offset="100%" stopColor="var(--wameed-collections)" stopOpacity="0.01" />
              </linearGradient>
              <linearGradient id="cash-expenses-gradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--wameed-expenses)" stopOpacity="0.13" />
                <stop offset="100%" stopColor="var(--wameed-expenses)" stopOpacity="0.005" />
              </linearGradient>
            </defs>

            {[0, 1, 2, 3].map((step) => {
              const gy = top + (step / 3) * (bottom - top);
              return (
                <line
                  key={step}
                  x1={left}
                  x2={right}
                  y1={gy}
                  y2={gy}
                  stroke="currentColor"
                  opacity="0.075"
                  strokeDasharray="3 7"
                />
              );
            })}

            <path d={areaPath("collections")} fill="url(#cash-collections-gradient)" />
            <path d={areaPath("expenses")} fill="url(#cash-expenses-gradient)" />

            <path
              d={smoothPath("collections")}
              fill="none"
              stroke="var(--wameed-collections)"
              strokeWidth="3.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
            <path
              d={smoothPath("expenses")}
              fill="none"
              stroke="var(--wameed-expenses)"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />

            {hoveredIndex !== null && points[hoveredIndex] && (
              <line
                x1={x(hoveredIndex)}
                x2={x(hoveredIndex)}
                y1={top}
                y2={bottom}
                stroke="currentColor"
                opacity="0.2"
                strokeDasharray="3 5"
              />
            )}

            {points.map((point, index) => {
              const active = hoveredIndex === index;
              return (
                <g key={`${point.label}-${index}`}>
                  {active && (
                    <>
                      <circle
                        cx={x(index)}
                        cy={y(point.collections)}
                        r="7"
                        fill="var(--wameed-surface)"
                        stroke="var(--wameed-collections)"
                        strokeWidth="2.5"
                      />
                      <circle
                        cx={x(index)}
                        cy={y(point.expenses)}
                        r="7"
                        fill="var(--wameed-surface)"
                        stroke="var(--wameed-expenses)"
                        strokeWidth="2.5"
                      />
                    </>
                  )}

                  <circle
                    cx={x(index)}
                    cy={y(point.collections)}
                    r={active ? 3 : 1.8}
                    fill="var(--wameed-collections)"
                    opacity={active ? 1 : 0.65}
                  />
                  <circle
                    cx={x(index)}
                    cy={y(point.expenses)}
                    r={active ? 3 : 1.8}
                    fill="var(--wameed-expenses)"
                    opacity={active ? 1 : 0.65}
                  />

                  <rect
                    x={x(index) - Math.max(12, (right - left) / Math.max(points.length, 1) / 2)}
                    y={top}
                    width={Math.max(24, (right - left) / Math.max(points.length, 1))}
                    height={bottom - top}
                    fill="transparent"
                    className="cursor-crosshair"
                    onMouseEnter={() => setHoveredIndex(index)}
                    onFocus={() => setHoveredIndex(index)}
                    onBlur={() => setHoveredIndex(null)}
                    onClick={() => setHoveredIndex(index)}
                    tabIndex={0}
                    role="button"
                    aria-label={`${point.detailLabel}: ${tr("Collections")} ${money(point.collections)}, ${tr("Expenses")} ${money(point.expenses)}`}
                  />
                </g>
              );
            })}

            {hoveredIndex !== null && points[hoveredIndex] && (() => {
              const point = points[hoveredIndex];
              const tooltipWidth = 280;
              const tooltipHeight = 124;
              const pointY = Math.min(y(point.collections), y(point.expenses));
              const tooltipX = Math.max(
                5,
                Math.min(x(hoveredIndex) - tooltipWidth / 2, width - tooltipWidth - 5)
              );
              const tooltipY = Math.max(
                4,
                Math.min(pointY - tooltipHeight - 12, height - tooltipHeight - 30)
              );

              return (
                <foreignObject
                  x={tooltipX}
                  y={tooltipY}
                  width={tooltipWidth}
                  height={tooltipHeight}
                  pointerEvents="none"
                >
                  <div
                    style={{
                      background: "var(--wameed-surface)",
                      color: "var(--wameed-text)",
                      border: "1px solid var(--wameed-border)",
                      borderRadius: "16px",
                      padding: "13px 16px",
                      fontSize: "13px",
                      lineHeight: 1.8,
                      direction: "rtl",
                      boxShadow: "0 12px 32px rgba(15, 35, 60, 0.20), 0 2px 8px rgba(15, 35, 60, 0.08)",
                      width: "100%",
                      height: "100%",
                      boxSizing: "border-box",
                    }}
                  >
                    <div style={{
                      fontWeight: 800,
                      fontSize: "14px",
                      marginBottom: "9px",
                      paddingBottom: "7px",
                      borderBottom: "1px solid var(--wameed-border)",
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}>
                      {point.detailLabel}
                    </div>
                    <div style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "10px",
                      marginBottom: "5px",
                    }}>
                      <span style={{ display: "flex", alignItems: "center", gap: "7px", color: "var(--wameed-collections)", fontWeight: 600 }}>
                        <span style={{ width: "8px", height: "8px", borderRadius: "50%", background: "var(--wameed-collections)", flexShrink: 0 }} />
                        {tr("Collections")}
                      </span>
                      <strong style={{ fontSize: "14px", fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>{money(point.collections)}</strong>
                    </div>
                    <div style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "10px",
                    }}>
                      <span style={{ display: "flex", alignItems: "center", gap: "7px", color: "var(--wameed-expenses)", fontWeight: 600 }}>
                        <span style={{ width: "8px", height: "8px", borderRadius: "50%", background: "var(--wameed-expenses)", flexShrink: 0 }} />
                        {tr("Expenses")}
                      </span>
                      <strong style={{ fontSize: "14px", fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>{money(point.expenses)}</strong>
                    </div>
                  </div>
                </foreignObject>
              );
            })()}
            {points.map((point, index) => {
              if (
                index !== 0 &&
                index !== points.length - 1 &&
                index !== Math.floor((points.length - 1) / 2)
              ) return null;
              return (
                <text
                  key={`label-${index}`}
                  x={x(index)}
                  y={height - 5}
                  textAnchor="middle"
                  fill="currentColor"
                  opacity="0.65"
                  fontSize="11"
                >
                  {point.label}
                </text>
              );
            })}
          </svg>
        </div>
      )}

    </section>
  );
}
