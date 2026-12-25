import { useState } from 'react';
import type { OverviewChartsResponse } from '../../types';
import { EmptyState } from './EmptyState';

export interface OverviewChartsProps {
  data: OverviewChartsResponse | null;
  loading: boolean;
  onNavigateTab?: (tab: 'sales' | 'purchases' | 'products' | 'accounting' | 'reports') => void;
}

function formatShortInr(val: number): string {
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  if (abs >= 100000) return `${sign}₹${(abs / 100000).toFixed(1)}L`;
  if (abs >= 1000) return `${sign}₹${(abs / 1000).toFixed(1)}k`;
  return `${sign}₹${abs.toFixed(0)}`;
}

function ChartCard({
  title,
  subtitle,
  actionLabel,
  onAction,
  children,
}: {
  title: string;
  subtitle: string;
  actionLabel?: string;
  onAction?: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-4 sm:p-5 shadow-xs space-y-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-sm font-extrabold text-[#1E293B] dark:text-white truncate">
            {title}
          </h3>
          <p className="text-[11px] text-slate-500 dark:text-zinc-400 truncate mt-0.5">
            {subtitle}
          </p>
        </div>
        {actionLabel && onAction && (
          <button
            type="button"
            onClick={onAction}
            className="text-[11px] font-bold text-[#2563EB] dark:text-blue-400 hover:underline shrink-0 cursor-pointer"
          >
            {actionLabel} →
          </button>
        )}
      </div>
      {children}
    </div>
  );
}

const DONUT_COLORS = ['#2563EB', '#12345A', '#059669', '#D97706', '#0891B2', '#4F46E5', '#64748B', '#DC2626'];

export function OverviewCharts({ data, loading, onNavigateTab }: OverviewChartsProps) {
  const [hoveredDailyIdx, setHoveredDailyIdx] = useState<number | null>(null);
  const [hoveredMonthlyIdx, setHoveredMonthlyIdx] = useState<number | null>(null);
  const [hoveredCompareIdx, setHoveredCompareIdx] = useState<number | null>(null);
  const [hoveredProfitIdx, setHoveredProfitIdx] = useState<number | null>(null);

  if (loading && !data) {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div
            key={i}
            className="h-64 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 animate-pulse"
          />
        ))}
      </div>
    );
  }

  if (!data) {
    return null;
  }

  const daily = data.charts.dailySales;
  const monthly = data.charts.monthlySales;
  const categorySales = data.charts.categorySales;
  const stockDist = data.charts.stockDistribution;

  // 1. Daily Sales (14 days)
  const maxDailySales = Math.max(1, ...daily.map((d) => d.sales));
  const hasDailySales = daily.some((d) => d.sales > 0);
  const activeDaily = hoveredDailyIdx !== null ? daily[hoveredDailyIdx] : daily[daily.length - 1];

  // 2. Monthly Sales (6 months)
  const maxMonthlySales = Math.max(1, ...monthly.map((m) => m.sales));
  const hasMonthlySales = monthly.some((m) => m.sales > 0);
  const activeMonthly =
    hoveredMonthlyIdx !== null ? monthly[hoveredMonthlyIdx] : monthly[monthly.length - 1];

  // 3. Purchase vs Sales (6 months)
  const maxCompare = Math.max(1, ...monthly.map((m) => Math.max(m.sales, m.purchases)));
  const hasCompare = monthly.some((m) => m.sales > 0 || m.purchases > 0);
  const activeCompare =
    hoveredCompareIdx !== null ? monthly[hoveredCompareIdx] : monthly[monthly.length - 1];

  // 4. Profit Trend (14 days Gross vs Net)
  const profitVals = daily.flatMap((d) => [d.grossProfit, d.netProfit, 0]);
  const minProfit = Math.min(0, ...profitVals);
  const maxProfit = Math.max(1, ...profitVals);
  const profitSpan = Math.max(1, maxProfit - minProfit);
  const hasProfitActivity = daily.some((d) => d.grossProfit !== 0 || d.netProfit !== 0);
  const activeProfit = hoveredProfitIdx !== null ? daily[hoveredProfitIdx] : daily[daily.length - 1];

  const svgW = 420;
  const svgH = 150;
  const padX = 16;
  const padY = 14;
  const plotW = svgW - padX * 2;
  const plotH = svgH - padY * 2;
  const getProfitY = (val: number) => padY + plotH - ((val - minProfit) / profitSpan) * plotH;
  const getProfitX = (idx: number) =>
    padX + (daily.length <= 1 ? plotW / 2 : (idx / (daily.length - 1)) * plotW);

  const grossLinePoints = daily.map((d, i) => `${getProfitX(i)},${getProfitY(d.grossProfit)}`).join(' ');
  const netLinePoints = daily.map((d, i) => `${getProfitX(i)},${getProfitY(d.netProfit)}`).join(' ');

  // 5. Category-wise Sales
  const maxCatRevenue = Math.max(1, ...categorySales.map((c) => c.revenue));

  // 6. Stock Distribution Donut
  const totalDistValue = stockDist.reduce((sum, s) => sum + Math.max(0, s.stockCostValue), 0);
  const totalDistUnits = stockDist.reduce((sum, s) => sum + Math.max(0, s.units), 0);
  const useUnitsForDonut = totalDistValue <= 0 && totalDistUnits > 0;
  const donutDenom = useUnitsForDonut ? totalDistUnits : totalDistValue;

  let cumulativeFraction = 0;
  const donutSegments = stockDist.map((seg, idx) => {
    const raw = useUnitsForDonut ? seg.units : seg.stockCostValue;
    const fraction = donutDenom > 0 ? Math.max(0, raw) / donutDenom : 0;
    const start = cumulativeFraction;
    cumulativeFraction += fraction;
    return {
      ...seg,
      color: DONUT_COLORS[idx % DONUT_COLORS.length],
      fraction,
      start,
      raw,
    };
  });

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {/* 1. Daily Sales */}
      <ChartCard
        title="Daily Sales (Last 14 Days)"
        subtitle={
          activeDaily
            ? `${activeDaily.label}: ₹${activeDaily.sales.toFixed(2)}`
            : 'Finalized daily revenue'
        }
        actionLabel={onNavigateTab ? 'Open Sales' : undefined}
        onAction={onNavigateTab ? () => onNavigateTab('sales') : undefined}
      >
        {!hasDailySales ? (
          <EmptyState
            title="No daily sales recorded in the last 14 days"
            description="Finalized invoices will appear here automatically."
          />
        ) : (
          <div className="space-y-2">
            <svg viewBox="0 0 420 150" className="w-full h-40 overflow-visible" role="img" aria-label="Daily sales bar chart">
              <line x1="0" y1="128" x2="420" y2="128" className="stroke-slate-200 dark:stroke-zinc-800" strokeWidth="1" />
              {daily.map((d, idx) => {
                const slotW = 420 / daily.length;
                const barW = Math.max(10, slotW - 8);
                const x = idx * slotW + (slotW - barW) / 2;
                const h = Math.max(d.sales > 0 ? 4 : 0, (d.sales / maxDailySales) * 112);
                const y = 128 - h;
                const isHover = hoveredDailyIdx === idx;
                return (
                  <g
                    key={d.date}
                    onMouseEnter={() => setHoveredDailyIdx(idx)}
                    onMouseLeave={() => setHoveredDailyIdx(null)}
                    className="cursor-pointer"
                  >
                    <rect x={idx * slotW} y={0} width={slotW} height={150} fill="transparent" />
                    <rect
                      x={x}
                      y={y}
                      width={barW}
                      height={h}
                      rx={4}
                      fill={isHover ? '#12345A' : '#2563EB'}
                    />
                    {(idx % 3 === 0 || idx === daily.length - 1) && (
                      <text
                        x={x + barW / 2}
                        y={144}
                        textAnchor="middle"
                        className="fill-slate-500 dark:fill-zinc-400 text-[9px] font-mono"
                      >
                        {d.label}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
            <div className="flex items-center justify-between text-[11px] font-mono text-slate-500 dark:text-zinc-400">
              <span>Peak: {formatShortInr(maxDailySales)}</span>
              <span>
                14-Day Total: ₹{daily.reduce((s, d) => s + d.sales, 0).toFixed(0)}
              </span>
            </div>
          </div>
        )}
      </ChartCard>

      {/* 2. Monthly Sales */}
      <ChartCard
        title="Monthly Sales (Last 6 Months)"
        subtitle={
          activeMonthly
            ? `${activeMonthly.label}: ₹${activeMonthly.sales.toFixed(2)}`
            : 'Monthly revenue performance'
        }
        actionLabel={onNavigateTab ? 'Reports' : undefined}
        onAction={onNavigateTab ? () => onNavigateTab('reports') : undefined}
      >
        {!hasMonthlySales ? (
          <EmptyState
            title="No monthly sales data yet"
            description="Monthly billing totals appear here as finalized sales accumulate."
          />
        ) : (
          <div className="space-y-2">
            <svg viewBox="0 0 420 150" className="w-full h-40 overflow-visible" role="img" aria-label="Monthly sales bar chart">
              <line x1="0" y1="128" x2="420" y2="128" className="stroke-slate-200 dark:stroke-zinc-800" strokeWidth="1" />
              {monthly.map((m, idx) => {
                const slotW = 420 / monthly.length;
                const barW = Math.min(34, slotW - 16);
                const x = idx * slotW + (slotW - barW) / 2;
                const h = Math.max(m.sales > 0 ? 4 : 0, (m.sales / maxMonthlySales) * 106);
                const y = 128 - h;
                const isHover = hoveredMonthlyIdx === idx;
                return (
                  <g
                    key={m.monthKey}
                    onMouseEnter={() => setHoveredMonthlyIdx(idx)}
                    onMouseLeave={() => setHoveredMonthlyIdx(null)}
                    className="cursor-pointer"
                  >
                    <rect x={idx * slotW} y={0} width={slotW} height={150} fill="transparent" />
                    <rect
                      x={x}
                      y={y}
                      width={barW}
                      height={h}
                      rx={5}
                      fill={isHover ? '#2563EB' : '#12345A'}
                    />
                    {m.sales > 0 && (
                      <text
                        x={x + barW / 2}
                        y={Math.max(12, y - 5)}
                        textAnchor="middle"
                        className="fill-slate-600 dark:fill-zinc-300 text-[9px] font-mono font-bold"
                      >
                        {formatShortInr(m.sales)}
                      </text>
                    )}
                    <text
                      x={x + barW / 2}
                      y={144}
                      textAnchor="middle"
                      className="fill-slate-500 dark:fill-zinc-400 text-[10px] font-mono"
                    >
                      {m.label}
                    </text>
                  </g>
                );
              })}
            </svg>
            <div className="flex items-center justify-between text-[11px] font-mono text-slate-500 dark:text-zinc-400">
              <span>6-Month Peak: {formatShortInr(maxMonthlySales)}</span>
              <span>6-Month Total: ₹{monthly.reduce((s, m) => s + m.sales, 0).toFixed(0)}</span>
            </div>
          </div>
        )}
      </ChartCard>

      {/* 3. Purchase vs Sales */}
      <ChartCard
        title="Purchase vs Sales (6 Months)"
        subtitle={
          activeCompare
            ? `${activeCompare.label} · Sales ₹${activeCompare.sales.toFixed(0)} vs Purchases ₹${activeCompare.purchases.toFixed(0)}`
            : 'Monthly stock inflow vs billing'
        }
        actionLabel={onNavigateTab ? 'Purchases' : undefined}
        onAction={onNavigateTab ? () => onNavigateTab('purchases') : undefined}
      >
        {!hasCompare ? (
          <EmptyState
            title="No purchase or sales comparison data"
            description="Record purchases and sales invoices to compare monthly inflows and billing."
          />
        ) : (
          <div className="space-y-2">
            <svg viewBox="0 0 420 150" className="w-full h-40 overflow-visible" role="img" aria-label="Purchase vs Sales comparison chart">
              <line x1="0" y1="128" x2="420" y2="128" className="stroke-slate-200 dark:stroke-zinc-800" strokeWidth="1" />
              {monthly.map((m, idx) => {
                const slotW = 420 / monthly.length;
                const pairW = Math.min(40, slotW - 14);
                const barW = Math.max(8, pairW / 2 - 2);
                const startX = idx * slotW + (slotW - pairW) / 2;
                const purH = Math.max(m.purchases > 0 ? 4 : 0, (m.purchases / maxCompare) * 110);
                const salH = Math.max(m.sales > 0 ? 4 : 0, (m.sales / maxCompare) * 110);
                const isHover = hoveredCompareIdx === idx;
                return (
                  <g
                    key={m.monthKey}
                    onMouseEnter={() => setHoveredCompareIdx(idx)}
                    onMouseLeave={() => setHoveredCompareIdx(null)}
                    className="cursor-pointer"
                  >
                    <rect x={idx * slotW} y={0} width={slotW} height={150} fill="transparent" />
                    <rect
                      x={startX}
                      y={128 - purH}
                      width={barW}
                      height={purH}
                      rx={3}
                      fill={isHover ? '#B45309' : '#D97706'}
                    />
                    <rect
                      x={startX + barW + 4}
                      y={128 - salH}
                      width={barW}
                      height={salH}
                      rx={3}
                      fill={isHover ? '#1D4ED8' : '#2563EB'}
                    />
                    <text
                      x={idx * slotW + slotW / 2}
                      y={144}
                      textAnchor="middle"
                      className="fill-slate-500 dark:fill-zinc-400 text-[10px] font-mono"
                    >
                      {m.label}
                    </text>
                  </g>
                );
              })}
            </svg>
            <div className="flex items-center gap-4 text-[11px] font-semibold text-slate-600 dark:text-zinc-300">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#D97706]" />
                Purchases
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#2563EB]" />
                Sales
              </span>
            </div>
          </div>
        )}
      </ChartCard>

      {/* 4. Profit Trend */}
      <ChartCard
        title="Profit Trend (Last 14 Days)"
        subtitle={
          activeProfit
            ? `${activeProfit.label} · Gross ₹${activeProfit.grossProfit.toFixed(0)} · Net ₹${activeProfit.netProfit.toFixed(0)}`
            : 'Daily Gross & Net Profit'
        }
        actionLabel={onNavigateTab ? 'P&L Statement' : undefined}
        onAction={onNavigateTab ? () => onNavigateTab('accounting') : undefined}
      >
        {!hasProfitActivity ? (
          <EmptyState
            title="No profit trend data yet"
            description="Gross and net profit margins appear once finalized sales exist."
          />
        ) : (
          <div className="space-y-2">
            <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full h-40 overflow-visible" role="img" aria-label="Gross and net profit trend line chart">
              <line
                x1={padX}
                y1={getProfitY(0)}
                x2={svgW - padX}
                y2={getProfitY(0)}
                className="stroke-slate-200 dark:stroke-zinc-800"
                strokeDasharray="3 3"
                strokeWidth="1"
              />
              <polyline
                fill="none"
                stroke="#059669"
                strokeWidth="2.2"
                strokeLinejoin="round"
                strokeLinecap="round"
                points={grossLinePoints}
              />
              <polyline
                fill="none"
                stroke="#2563EB"
                strokeWidth="2.2"
                strokeLinejoin="round"
                strokeLinecap="round"
                points={netLinePoints}
              />
              {daily.map((d, idx) => {
                const cx = getProfitX(idx);
                const gy = getProfitY(d.grossProfit);
                const ny = getProfitY(d.netProfit);
                const isHover = hoveredProfitIdx === idx;
                return (
                  <g
                    key={d.date}
                    onMouseEnter={() => setHoveredProfitIdx(idx)}
                    onMouseLeave={() => setHoveredProfitIdx(null)}
                    className="cursor-pointer"
                  >
                    <rect
                      x={cx - plotW / daily.length / 2}
                      y={0}
                      width={plotW / daily.length}
                      height={svgH}
                      fill="transparent"
                    />
                    <circle cx={cx} cy={gy} r={isHover ? 4.5 : 2.5} fill="#059669" />
                    <circle cx={cx} cy={ny} r={isHover ? 4.5 : 2.5} fill="#2563EB" />
                  </g>
                );
              })}
            </svg>
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600 dark:text-zinc-300">
              <div className="flex items-center gap-4">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-[#059669]" />
                  Gross Profit
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-[#2563EB]" />
                  Net Profit
                </span>
              </div>
              <span className="font-mono text-slate-500 dark:text-zinc-400">
                Net 14d: ₹{daily.reduce((s, d) => s + d.netProfit, 0).toFixed(0)}
              </span>
            </div>
          </div>
        )}
      </ChartCard>

      {/* 5. Category-wise Sales */}
      <ChartCard
        title="Category-wise Sales"
        subtitle="Revenue and units sold across top product categories"
        actionLabel={onNavigateTab ? 'Categories' : undefined}
        onAction={onNavigateTab ? () => onNavigateTab('products') : undefined}
      >
        {categorySales.length === 0 ? (
          <EmptyState
            title="No category sales recorded yet"
            description="Top selling spare part categories appear automatically after finalized invoices."
          />
        ) : (
          <div className="space-y-3">
            {categorySales.map((cat) => {
              const pct = Math.max(4, Math.round((cat.revenue / maxCatRevenue) * 100));
              return (
                <div key={cat.category} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-[#1E293B] dark:text-zinc-100 truncate">
                      {cat.category}
                    </span>
                    <span className="font-mono tabular-nums text-slate-600 dark:text-zinc-300 shrink-0">
                      ₹{cat.revenue.toFixed(0)} · {cat.units}u
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#2563EB]"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </ChartCard>

      {/* 6. Stock Distribution */}
      <ChartCard
        title="Stock Distribution by Category"
        subtitle="Current inventory concentration across active categories"
        actionLabel={onNavigateTab ? 'Catalog' : undefined}
        onAction={onNavigateTab ? () => onNavigateTab('products') : undefined}
      >
        {stockDist.length === 0 || donutDenom <= 0 ? (
          <EmptyState
            title="No stock distribution available"
            description="Categories with positive inventory valuation or units will appear here."
          />
        ) : (
          <div className="flex flex-col sm:flex-row items-center gap-5">
            <svg viewBox="0 0 120 120" className="w-32 h-32 shrink-0" role="img" aria-label="Stock distribution donut chart">
              <circle
                cx="60"
                cy="60"
                r="42"
                fill="none"
                className="stroke-slate-100 dark:stroke-zinc-800"
                strokeWidth="16"
              />
              {donutSegments.map((seg) => {
                const circumference = 2 * Math.PI * 42;
                const dash = seg.fraction * circumference;
                const offset = -seg.start * circumference;
                return (
                  <circle
                    key={seg.category}
                    cx="60"
                    cy="60"
                    r="42"
                    fill="none"
                    stroke={seg.color}
                    strokeWidth="16"
                    strokeDasharray={`${dash} ${circumference}`}
                    strokeDashoffset={offset}
                    transform="rotate(-90 60 60)"
                  />
                );
              })}
              <text
                x="60"
                y="57"
                textAnchor="middle"
                className="fill-[#1E293B] dark:fill-white text-[10px] font-extrabold font-mono"
              >
                {data.kpis.totalUnits}
              </text>
              <text
                x="60"
                y="69"
                textAnchor="middle"
                className="fill-slate-500 dark:fill-zinc-400 text-[8px] font-semibold uppercase"
              >
                Units
              </text>
            </svg>

            <div className="flex-1 w-full space-y-2 min-w-0">
              {donutSegments.map((seg) => (
                <div key={seg.category} className="flex items-center justify-between gap-2 text-xs">
                  <span className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-xs shrink-0"
                      style={{ backgroundColor: seg.color }}
                    />
                    <span className="font-semibold text-[#1E293B] dark:text-zinc-200 truncate">
                      {seg.category}
                    </span>
                  </span>
                  <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-zinc-400 shrink-0">
                    {seg.units}u · {formatShortInr(seg.stockCostValue)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </ChartCard>
    </div>
  );
}
