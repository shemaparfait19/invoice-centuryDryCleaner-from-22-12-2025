"use client";

import { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  ArrowDownRight,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Minus,
  Table2,
  BarChart3,
  Sparkles,
  UserPlus,
  Users,
  FileText,
  Wallet,
  Receipt,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { formatCurrency } from "@/lib/utils";
import {
  type ClientAnalytics,
  type ClientLite,
  type Metric,
  METRIC_LABEL,
  monthKey,
  monthLong,
  monthOf,
  monthSeries,
  pctChange,
  shiftMonth,
  slippingClients,
  topClientsForMonth,
  yearOverYear,
} from "@/lib/client-analytics";

// Palette: reference data-viz instance (validated). Slot 1 blue = focus /
// current period, slot 2 orange = comparison period. Muted blue (sequential
// step 200) marks the non-selected months so the selected one stands out.
const VIZ_STYLE = `
.viz-root{--surface:#ffffff;--ink:#191919;--ink-2:#666666;--grid:#ececec;--s1:#257de0;--s2:#f47230;--s1-muted:#b6d5f8;--up:#006c10;--down:#c22f30;}
.dark .viz-root{--surface:#191919;--ink:#efefef;--ink-2:#9c9c9c;--grid:#2c2c2c;--s1:#338ced;--s2:#e76624;--s1-muted:#1b3f66;--up:#3cc455;--down:#eb6263;}
`;

// Recharts writes colours into SVG presentation attributes, where CSS
// variables don't resolve - so chart marks take literal values.
const C = {
  surface: "#ffffff",
  ink2: "#666666",
  grid: "#ececec",
  s1: "#257de0",
  s2: "#f47230",
  s1Muted: "#b6d5f8",
};

const compact = (n: number) =>
  Math.abs(n) >= 1_000_000
    ? `${(n / 1_000_000).toFixed(n % 1_000_000 === 0 ? 0 : 1)}M`
    : Math.abs(n) >= 1_000
    ? `${(n / 1_000).toFixed(n % 1_000 === 0 ? 0 : 1)}k`
    : `${Math.round(n)}`;

const fmtMetric = (metric: Metric, v: number) =>
  metric === "revenue" ? formatCurrency(v) : Math.round(v).toLocaleString();

function Delta({ current, previous, money }: { current: number; previous: number; money?: boolean }) {
  const pct = pctChange(current, previous);
  const diff = current - previous;
  if (pct === null) {
    return (
      <span className="text-xs text-muted-foreground">
        {current > 0 ? "new activity" : "no data before"}
      </span>
    );
  }
  const flat = Math.abs(pct) < 0.5;
  const up = diff > 0;
  const Icon = flat ? Minus : up ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className="inline-flex items-center gap-0.5 text-xs font-semibold"
      style={{ color: flat ? "var(--ink-2)" : up ? "var(--up)" : "var(--down)" }}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden />
      {flat ? "same" : `${up ? "+" : ""}${pct.toFixed(0)}%`}
      <span className="sr-only">{up ? "increase" : "decrease"}</span>
      <span className="font-normal text-muted-foreground ml-1">
        ({up ? "+" : ""}
        {money ? formatCurrency(diff) : diff.toLocaleString()})
      </span>
    </span>
  );
}

function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-lg border bg-muted/40 p-0.5">
      {options.map((o) => (
        <button
          key={String(o.value)}
          role="radio"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
          className={`px-2.5 py-1 text-xs sm:text-sm rounded-md transition-colors ${
            o.value === value
              ? "bg-background shadow-sm font-semibold text-foreground"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function ChartTooltip({ active, payload, label, metric, extra }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border bg-background px-3 py-2 shadow-md text-xs space-y-1 min-w-[150px]">
      <p className="font-semibold text-foreground">{payload[0]?.payload?.longLabel ?? label}</p>
      {payload.map((p: any) => (
        <div key={p.dataKey} className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <span className="h-2 w-2 rounded-full" style={{ background: p.color || p.fill }} />
            {p.name}
          </span>
          <span className="font-semibold tabular-nums text-foreground">
            {fmtMetric(metric, p.value ?? 0)}
          </span>
        </div>
      ))}
      {extra?.(payload[0]?.payload)}
    </div>
  );
}

type Props = {
  analytics: ClientAnalytics;
  clients: ClientLite[];
  loading: boolean;
  onShowClients: (filter: "new" | "active", month: string) => void;
  onOpenClient: (id: string) => void;
};

export function ClientInsights({ analytics, clients, loading, onShowClients, onOpenClient }: Props) {
  const thisMonth = monthKey(new Date());
  const [selected, setSelected] = useState(thisMonth);
  const [metric, setMetric] = useState<Metric>("revenue");
  const [range, setRange] = useState(12);
  const [year, setYear] = useState(new Date().getFullYear());
  const [showTable, setShowTable] = useState(false);

  const cur = monthOf(analytics, selected);
  const prev = monthOf(analytics, shiftMonth(selected, -1));
  const lastYearSame = monthOf(analytics, shiftMonth(selected, -12));
  const prevLabel = monthLong(prev.key);

  // The trend always ends at the current month, or later if the user moved past it.
  const endKey = selected > thisMonth ? selected : thisMonth;
  const series = useMemo(() => monthSeries(analytics, endKey, range), [analytics, endKey, range]);
  const yoy = useMemo(() => yearOverYear(analytics, year, metric), [analytics, year, metric]);
  const top = useMemo(() => topClientsForMonth(analytics, clients, selected, 5), [analytics, clients, selected]);
  const slipping = useMemo(() => slippingClients(analytics, selected), [analytics, selected]);

  // Year-to-date, same period both years (Jan..current month), so a half-finished
  // year is never compared with a full one.
  const nowYear = new Date().getFullYear();
  const ytdMonths = year === nowYear ? new Date().getMonth() + 1 : 12;
  const ytdCur = yoy.slice(0, ytdMonths).reduce((s, r) => s + r.current, 0);
  const ytdPrev = yoy.slice(0, ytdMonths).reduce((s, r) => s + r.previous, 0);

  const isCurrentMonth = selected === thisMonth;
  const dayOfMonth = new Date().getDate();

  // Plain-language summary of the selected month.
  const insights: string[] = [];
  {
    const dn = cur.newClients - prev.newClients;
    insights.push(
      dn === 0
        ? `${cur.newClients} new client${cur.newClients === 1 ? "" : "s"} in ${cur.longLabel}, the same as ${prevLabel}.`
        : `${cur.newClients} new client${cur.newClients === 1 ? "" : "s"} in ${cur.longLabel}: ${Math.abs(dn)} ${
            dn > 0 ? "more" : "fewer"
          } than ${prevLabel}.`
    );
    const rp = pctChange(cur.revenue, prev.revenue);
    if (rp !== null)
      insights.push(
        `Invoiced ${formatCurrency(cur.revenue)}, ${rp >= 0 ? "up" : "down"} ${Math.abs(rp).toFixed(0)}% on ${prevLabel}.`
      );
    if (cur.activeClients > 0)
      insights.push(
        `${cur.returningClients} of ${cur.activeClients} clients served were returning customers (${Math.round(
          (cur.returningClients / cur.activeClients) * 100
        )}%).`
      );
    if (lastYearSame.invoices > 0) {
      const yp = pctChange(cur.revenue, lastYearSame.revenue);
      if (yp !== null)
        insights.push(
          `Compared with ${lastYearSame.longLabel}, revenue is ${yp >= 0 ? "up" : "down"} ${Math.abs(yp).toFixed(0)}%.`
        );
    }
    if (slipping > 0)
      insights.push(
        `${slipping} client${slipping === 1 ? "" : "s"} who came in the 3 months before have not come back in ${cur.longLabel}.`
      );
    if (isCurrentMonth)
      insights.push(`The month is still running (day ${dayOfMonth}), so comparisons with full months will keep moving.`);
  }

  const kpis = [
    {
      label: "New clients",
      icon: UserPlus,
      value: cur.newClients.toLocaleString(),
      c: cur.newClients,
      p: prev.newClients,
      onClick: () => onShowClients("new", selected),
      hint: "View them",
    },
    {
      label: "Active clients",
      icon: Users,
      value: cur.activeClients.toLocaleString(),
      c: cur.activeClients,
      p: prev.activeClients,
      onClick: () => onShowClients("active", selected),
      hint: "View them",
    },
    { label: "Invoices", icon: FileText, value: cur.invoices.toLocaleString(), c: cur.invoices, p: prev.invoices },
    { label: "Invoiced", icon: Wallet, value: formatCurrency(cur.revenue), c: cur.revenue, p: prev.revenue, money: true },
    { label: "Avg invoice", icon: Receipt, value: formatCurrency(cur.avgInvoice), c: cur.avgInvoice, p: prev.avgInvoice, money: true },
  ];

  const maxTop = top[0]?.spent || 1;
  const axisTick = { fill: C.ink2, fontSize: 11 };

  return (
    <div className="viz-root space-y-4">
      <style>{VIZ_STYLE}</style>

      {/* Controls: one row, above everything they drive */}
      <div className="flex flex-wrap items-center gap-2 justify-between">
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon" className="h-9 w-9" aria-label="Previous month" onClick={() => setSelected(shiftMonth(selected, -1))}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <div className="min-w-[110px] text-center">
            <p className="text-base font-semibold leading-tight">{cur.longLabel}</p>
            <p className="text-[11px] text-muted-foreground leading-tight">compared with {prevLabel}</p>
          </div>
          <Button variant="outline" size="icon" className="h-9 w-9" aria-label="Next month" onClick={() => setSelected(shiftMonth(selected, 1))} disabled={selected >= thisMonth}>
            <ChevronRight className="h-4 w-4" />
          </Button>
          {!isCurrentMonth && (
            <Button variant="ghost" size="sm" onClick={() => setSelected(thisMonth)}>
              This month
            </Button>
          )}
        </div>
        <Segmented
          label="Metric"
          value={metric}
          onChange={setMetric}
          options={[
            { value: "revenue", label: "Amount" },
            { value: "invoices", label: "Invoices" },
            { value: "newClients", label: "New clients" },
            { value: "activeClients", label: "Active" },
          ]}
        />
      </div>

      {/* KPI tiles */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3">
        {kpis.map((k) => {
          const Inner = (
            <>
              <div className="flex items-center justify-between text-muted-foreground">
                <span className="text-xs font-medium uppercase tracking-wide">{k.label}</span>
                <k.icon className="h-4 w-4" aria-hidden />
              </div>
              <p className={`mt-1 font-bold tabular-nums ${k.money ? "text-lg sm:text-xl" : "text-2xl sm:text-3xl"} ${loading ? "opacity-40" : ""}`}>
                {k.value}
              </p>
              <div className="mt-1 flex flex-wrap items-center gap-x-1">
                <Delta current={k.c} previous={k.p} money={k.money} />
              </div>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                {prev.label}: {k.money ? formatCurrency(k.p) : k.p.toLocaleString()}
                {k.onClick && <span className="ml-1 text-primary font-medium">· {k.hint} →</span>}
              </p>
            </>
          );
          return k.onClick ? (
            <button
              key={k.label}
              onClick={k.onClick}
              className="text-left rounded-xl border bg-card p-3 sm:p-4 transition hover:shadow-md hover:-translate-y-0.5 hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {Inner}
            </button>
          ) : (
            <div key={k.label} className="rounded-xl border bg-card p-3 sm:p-4">
              {Inner}
            </div>
          );
        })}
      </div>

      {/* Plain-language summary */}
      <Card className="border-dashed">
        <CardContent className="py-3 px-4">
          <p className="flex items-center gap-1.5 text-sm font-semibold mb-1.5">
            <Sparkles className="h-4 w-4 text-primary" aria-hidden /> What this means
          </p>
          <ul className="space-y-1 text-sm text-muted-foreground list-disc pl-5">
            {loading ? <li>Loading invoice history…</li> : insights.map((t) => <li key={t}>{t}</li>)}
          </ul>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 xl:grid-cols-5 gap-4">
        {/* Month-by-month trend */}
        <Card className="xl:col-span-3">
          <CardHeader className="pb-2 flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
            <div>
              <CardTitle className="text-base">{METRIC_LABEL[metric]} by month</CardTitle>
              <p className="text-xs text-muted-foreground">Tap a bar to open that month</p>
            </div>
            <div className="flex items-center gap-2">
              <Segmented
                label="Range"
                value={range}
                onChange={setRange}
                options={[
                  { value: 6, label: "6M" },
                  { value: 12, label: "12M" },
                  { value: 24, label: "24M" },
                ]}
              />
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                aria-label={showTable ? "Show chart" : "Show table"}
                title={showTable ? "Show chart" : "Show table"}
                onClick={() => setShowTable((s) => !s)}
              >
                {showTable ? <BarChart3 className="h-4 w-4" /> : <Table2 className="h-4 w-4" />}
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {showTable ? (
              <div className="max-h-[260px] overflow-auto text-sm">
                <table className="w-full">
                  <thead className="sticky top-0 bg-card text-xs text-muted-foreground">
                    <tr className="text-right">
                      <th className="text-left py-1.5">Month</th>
                      <th>New</th>
                      <th>Active</th>
                      <th>Invoices</th>
                      <th>Amount</th>
                    </tr>
                  </thead>
                  <tbody className="tabular-nums">
                    {[...series].reverse().map((m) => (
                      <tr
                        key={m.key}
                        onClick={() => setSelected(m.key)}
                        className={`text-right border-t cursor-pointer hover:bg-muted/50 ${m.key === selected ? "bg-primary/5 font-semibold" : ""}`}
                      >
                        <td className="text-left py-1.5">{m.longLabel}</td>
                        <td>{m.newClients}</td>
                        <td>{m.activeClients}</td>
                        <td>{m.invoices}</td>
                        <td>{formatCurrency(m.revenue)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="h-[260px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={series}
                    margin={{ top: 8, right: 4, left: -8, bottom: 0 }}
                    onClick={(e: any) => e?.activePayload?.[0] && setSelected(e.activePayload[0].payload.key)}
                  >
                    <CartesianGrid vertical={false} stroke={C.grid} />
                    <XAxis
                      dataKey="label"
                      tick={axisTick}
                      tickLine={false}
                      axisLine={{ stroke: C.grid }}
                      interval={range > 12 ? 1 : 0}
                    />
                    <YAxis tick={axisTick} tickLine={false} axisLine={false} tickFormatter={compact} width={44} allowDecimals={false} />
                    <Tooltip
                      cursor={{ fill: C.grid, opacity: 0.6 }}
                      content={
                        <ChartTooltip
                          metric={metric}
                          extra={(row: any) => {
                            if (!row) return null;
                            const before = monthOf(analytics, shiftMonth(row.key, -1));
                            return (
                              <div className="pt-1 border-t mt-1">
                                <Delta current={row[metric]} previous={before[metric]} money={metric === "revenue"} />
                                <span className="text-muted-foreground"> vs {before.label}</span>
                              </div>
                            );
                          }}
                        />
                      }
                    />
                    <Bar dataKey={metric} name={METRIC_LABEL[metric]} radius={[4, 4, 0, 0]} maxBarSize={32} className="cursor-pointer">
                      {series.map((m) => (
                        <Cell key={m.key} fill={m.key === selected ? C.s1 : C.s1Muted} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Top clients of the selected month */}
        <Card className="xl:col-span-2">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Top clients · {cur.longLabel}</CardTitle>
            <p className="text-xs text-muted-foreground">By amount invoiced this month</p>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {top.length === 0 && <p className="text-sm text-muted-foreground py-6 text-center">No invoices this month yet.</p>}
            {top.map((t, i) => (
              <button
                key={t.client.id}
                onClick={() => onOpenClient(t.client.id)}
                className="w-full text-left group rounded-md -mx-1 px-1 py-0.5 hover:bg-muted/50"
              >
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="flex items-center gap-2 min-w-0">
                    <span className="text-xs text-muted-foreground w-4 tabular-nums">{i + 1}</span>
                    <span className="truncate font-medium group-hover:underline">{t.client.name}</span>
                    {t.isNew && (
                      <span className="shrink-0 rounded bg-primary/10 text-primary text-[10px] font-semibold px-1.5 py-0.5">NEW</span>
                    )}
                  </span>
                  <span className="tabular-nums font-semibold shrink-0">{formatCurrency(t.spent)}</span>
                </div>
                <div className="ml-6 mt-1 flex items-center gap-2">
                  <div className="h-1.5 flex-1 rounded-full bg-muted overflow-hidden">
                    <div
                      className="h-full rounded-full transition-[width] duration-500"
                      style={{ width: `${(t.spent / maxTop) * 100}%`, background: "var(--s1)" }}
                    />
                  </div>
                  <span className="text-[11px] text-muted-foreground tabular-nums w-16 text-right">
                    {t.invoices} invoice{t.invoices === 1 ? "" : "s"}
                  </span>
                </div>
              </button>
            ))}
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {/* Year vs year */}
        <Card>
          <CardHeader className="pb-2 flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
            <div>
              <CardTitle className="text-base">{METRIC_LABEL[metric]}: {year} vs {year - 1}</CardTitle>
              <p className="text-xs text-muted-foreground">
                {year === nowYear ? `Jan–${monthLong(thisMonth).slice(0, 3)}` : "Full year"}:{" "}
                <span className="font-semibold text-foreground">{fmtMetric(metric, ytdCur)}</span> vs{" "}
                {fmtMetric(metric, ytdPrev)}{" "}
                <Delta current={ytdCur} previous={ytdPrev} money={metric === "revenue"} />
              </p>
            </div>
            <div className="flex items-center gap-1">
              <Button variant="outline" size="icon" className="h-8 w-8" aria-label="Previous year" onClick={() => setYear((y) => y - 1)}>
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <span className="text-sm font-semibold w-12 text-center tabular-nums">{year}</span>
              <Button variant="outline" size="icon" className="h-8 w-8" aria-label="Next year" disabled={year >= nowYear} onClick={() => setYear((y) => y + 1)}>
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            <div className="flex items-center gap-4 text-xs mb-2" aria-label="Legend">
              <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 rounded" style={{ background: "var(--s1)" }} />{year}</span>
              <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 rounded border-t-2 border-dashed" style={{ borderColor: "var(--s2)" }} />{year - 1}</span>
            </div>
            <div className="h-[240px]">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={yoy.map((r, i) => ({ ...r, current: year === nowYear && i >= ytdMonths ? null : r.current, longLabel: r.label }))}
                  margin={{ top: 8, right: 8, left: -8, bottom: 0 }}
                >
                  <CartesianGrid vertical={false} stroke={C.grid} />
                  <XAxis dataKey="label" tick={axisTick} tickLine={false} axisLine={{ stroke: C.grid }} />
                  <YAxis tick={axisTick} tickLine={false} axisLine={false} tickFormatter={compact} width={44} allowDecimals={false} />
                  <Tooltip cursor={{ stroke: C.ink2, strokeDasharray: "3 3" }} content={<ChartTooltip metric={metric} />} />
                  <Line type="monotone" dataKey="previous" name={String(year - 1)} stroke={C.s2} strokeWidth={2} strokeDasharray="5 4" dot={false} activeDot={{ r: 4, stroke: C.surface, strokeWidth: 2 }} />
                  <Line type="monotone" dataKey="current" name={String(year)} stroke={C.s1} strokeWidth={2} dot={{ r: 3, fill: C.s1, stroke: C.surface, strokeWidth: 2 }} activeDot={{ r: 5, stroke: C.surface, strokeWidth: 2 }} connectNulls={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>

        {/* New vs returning */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">New vs returning clients</CardTitle>
            <p className="text-xs text-muted-foreground">Clients served each month, split by first visit</p>
          </CardHeader>
          <CardContent>
            <div className="flex items-center gap-4 text-xs mb-2" aria-label="Legend">
              <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: "var(--s1)" }} />New</span>
              <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: "var(--s2)" }} />Returning</span>
            </div>
            <div className="h-[240px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={series.map((m) => ({ ...m, newActive: m.activeClients - m.returningClients }))}
                  margin={{ top: 8, right: 4, left: -8, bottom: 0 }}
                  onClick={(e: any) => e?.activePayload?.[0] && setSelected(e.activePayload[0].payload.key)}
                >
                  <CartesianGrid vertical={false} stroke={C.grid} />
                  <XAxis dataKey="label" tick={axisTick} tickLine={false} axisLine={{ stroke: C.grid }} interval={range > 12 ? 1 : 0} />
                  <YAxis tick={axisTick} tickLine={false} axisLine={false} width={44} allowDecimals={false} />
                  <Tooltip cursor={{ fill: C.grid, opacity: 0.6 }} content={<ChartTooltip metric="invoices" />} />
                  <Bar dataKey="newActive" name="New" stackId="a" fill={C.s1} stroke={C.surface} strokeWidth={2} maxBarSize={32} className="cursor-pointer" />
                  <Bar dataKey="returningClients" name="Returning" stackId="a" fill={C.s2} stroke={C.surface} strokeWidth={2} radius={[4, 4, 0, 0]} maxBarSize={32} className="cursor-pointer" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
