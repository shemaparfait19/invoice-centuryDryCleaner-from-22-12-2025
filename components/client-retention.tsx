"use client";

import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  AlertTriangle,
  CheckCircle2,
  MessageCircle,
  Phone,
  RotateCcw,
  UserX,
  UserMinus,
  Sparkles,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { formatCurrency, normalizePhoneForMatch } from "@/lib/utils";
import {
  type ClientAnalytics,
  type ClientHealth,
  type ClientLite,
  type Health,
  HEALTH_META,
  clientHealth,
  lostByLastMonth,
  monthKey,
  returnRate,
} from "@/lib/client-analytics";

// Status palette (fixed, never reused for series). Each colour always ships
// with an icon and a label, never alone.
const STATUS = {
  active: "#0aac23",
  new: "#257de0",
  "at-risk": "#f2a600",
  lost: "#dc3c3d",
  "one-time": "#f18a59",
} as const;

const ICON: Record<Health, typeof CheckCircle2> = {
  active: CheckCircle2,
  new: Sparkles,
  "at-risk": AlertTriangle,
  lost: UserX,
  "one-time": UserMinus,
};

const ago = (d: number) => (d === 0 ? "today" : d === 1 ? "yesterday" : d < 60 ? `${d} days ago` : `${Math.round(d / 30)} months ago`);
const every = (g: number | null) =>
  g === null ? "came once" : g < 1.5 ? "usually daily" : g < 14 ? `usually every ${Math.round(g)} days` : g < 60 ? `usually every ${Math.round(g / 7)} weeks` : `usually every ${Math.round(g / 30)} months`;

type Props = {
  analytics: ClientAnalytics;
  clients: ClientLite[];
  loading: boolean;
  onOpenClient: (id: string) => void;
};

export function ClientRetention({ analytics, clients, loading, onOpenClient }: Props) {
  const [view, setView] = useState<Health>("at-risk");
  const [showAll, setShowAll] = useState(false);
  const [range, setRange] = useState(12);

  const health = useMemo(() => clientHealth(analytics), [analytics]);
  const byId = useMemo(() => new Map(clients.map((c) => [c.id, c])), [clients]);
  const thisMonth = monthKey(new Date());
  const lostTrend = useMemo(() => lostByLastMonth(health, thisMonth, range), [health, thisMonth, range]);
  const rr = useMemo(() => returnRate(analytics, thisMonth), [analytics, thisMonth]);

  const groups = useMemo(() => {
    const g: Record<Health, ClientHealth[]> = { active: [], new: [], "at-risk": [], lost: [], "one-time": [] };
    for (const h of health.values()) if (byId.has(h.id)) g[h.health].push(h);
    // Most valuable first: these are the calls worth making.
    for (const k of Object.keys(g) as Health[]) g[k].sort((a, b) => b.lifetime - a.lifetime);
    return g;
  }, [health, byId]);

  const total = health.size || 1;
  const order: Health[] = ["active", "new", "at-risk", "lost", "one-time"];
  const atRiskValue = groups["at-risk"].reduce((s, h) => s + h.lifetime, 0);
  const lostValue = groups.lost.reduce((s, h) => s + h.lifetime, 0);
  const list = groups[view];
  const shown = showAll ? list : list.slice(0, 12);

  const axisTick = { fill: "#666666", fontSize: 11 };

  return (
    <div className="space-y-4">
      {/* Health tiles */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {order.map((h) => {
          const Icon = ICON[h];
          const n = groups[h].length;
          const selectable = h !== "active" && h !== "new";
          const Tag = selectable ? "button" : "div";
          return (
            <Tag
              key={h}
              {...(selectable ? { onClick: () => { setView(h); setShowAll(false); } } : {})}
              className={`text-left rounded-xl border bg-card p-3 sm:p-4 transition ${
                selectable ? "hover:shadow-md hover:-translate-y-0.5 cursor-pointer" : ""
              } ${view === h ? "ring-2 ring-offset-1" : ""}`}
              style={view === h ? ({ "--tw-ring-color": STATUS[h] } as any) : undefined}
            >
              <div className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                <Icon className="h-4 w-4" style={{ color: STATUS[h] }} aria-hidden />
                {HEALTH_META[h].label}
              </div>
              <p className={`mt-1 text-2xl sm:text-3xl font-bold tabular-nums ${loading ? "opacity-40" : ""}`}>{n}</p>
              <p className="text-[11px] text-muted-foreground">
                {Math.round((n / total) * 100)}% · {HEALTH_META[h].hint}
              </p>
            </Tag>
          );
        })}
      </div>

      {/* Share bar: the whole client base at a glance */}
      <div>
        <div className="flex h-3 w-full overflow-hidden rounded-full bg-muted" role="img" aria-label="Client base by status">
          {order.map((h) =>
            groups[h].length ? (
              <div
                key={h}
                style={{ width: `${(groups[h].length / total) * 100}%`, background: STATUS[h] }}
                className="h-full border-r-2 border-background last:border-r-0"
                title={`${HEALTH_META[h].label}: ${groups[h].length}`}
              />
            ) : null
          )}
        </div>
        <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {order.map((h) => (
            <span key={h} className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full" style={{ background: STATUS[h] }} />
              {HEALTH_META[h].label} {groups[h].length}
            </span>
          ))}
        </div>
      </div>

      {/* Plain-language summary */}
      <Card className="border-dashed">
        <CardContent className="py-3 px-4">
          <p className="flex items-center gap-1.5 text-sm font-semibold mb-1.5">
            <RotateCcw className="h-4 w-4 text-primary" aria-hidden /> Are clients coming back?
          </p>
          <ul className="space-y-1 text-sm text-muted-foreground list-disc pl-5">
            {rr.pct !== null && (
              <li>
                Of the {rr.base} clients served in the last 3 months, <strong className="text-foreground">{rr.back}</strong> have come
                back this month ({rr.pct.toFixed(0)}%).
              </li>
            )}
            <li>
              <strong className="text-foreground">{groups["at-risk"].length}</strong> clients are later than usual. Together they
              have spent {formatCurrency(atRiskValue)} with us, so a call now can win them back.
            </li>
            <li>
              {groups.lost.length} regular clients look lost ({formatCurrency(lostValue)} lifetime), and{" "}
              {groups["one-time"].length} came once and never returned.
            </li>
          </ul>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 xl:grid-cols-5 gap-4">
        {/* Who to call */}
        <Card className="xl:col-span-3">
          <CardHeader className="pb-2 flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
            <div>
              <CardTitle className="text-base">
                {HEALTH_META[view].label} clients · {list.length}
              </CardTitle>
              <p className="text-xs text-muted-foreground">Most valuable first: call these before they forget you</p>
            </div>
            <div role="radiogroup" aria-label="Status" className="inline-flex rounded-lg border bg-muted/40 p-0.5">
              {(["at-risk", "lost", "one-time"] as Health[]).map((h) => (
                <button
                  key={h}
                  role="radio"
                  aria-checked={view === h}
                  onClick={() => { setView(h); setShowAll(false); }}
                  className={`px-2.5 py-1 text-xs sm:text-sm rounded-md ${view === h ? "bg-background shadow-sm font-semibold" : "text-muted-foreground"}`}
                >
                  {HEALTH_META[h].label}
                </button>
              ))}
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {list.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-10">Nobody here. Good news.</p>
            ) : (
              <ul className="divide-y">
                {shown.map((h) => {
                  const c = byId.get(h.id)!;
                  const digits = normalizePhoneForMatch(c.phone);
                  return (
                    <li key={h.id} className="flex items-center gap-3 px-4 sm:px-6 py-2.5 hover:bg-muted/40">
                      <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ background: STATUS[h.health] }} aria-hidden />
                      <button onClick={() => onOpenClient(h.id)} className="min-w-0 flex-1 text-left">
                        <p className="font-medium truncate hover:underline">{c.name}</p>
                        <p className="text-xs text-muted-foreground">
                          Last seen <span className="font-medium text-foreground">{ago(h.daysSince)}</span> · {every(h.avgGap)} ·{" "}
                          {h.visits} visit{h.visits === 1 ? "" : "s"}
                        </p>
                      </button>
                      <div className="text-right shrink-0 hidden sm:block">
                        <p className="text-sm font-semibold tabular-nums">{formatCurrency(h.lifetime)}</p>
                        {h.overdueBy > 0 && <p className="text-[11px] text-muted-foreground">{h.overdueBy} days overdue</p>}
                      </div>
                      <div className="flex gap-1 shrink-0">
                        <Button asChild size="icon" variant="outline" className="h-8 w-8" title={`Call ${c.name}`}>
                          <a href={`tel:${c.phone}`} aria-label={`Call ${c.name}`}>
                            <Phone className="h-3.5 w-3.5" />
                          </a>
                        </Button>
                        {digits && (
                          <Button asChild size="icon" variant="outline" className="h-8 w-8" title={`WhatsApp ${c.name}`}>
                            <a
                              href={`https://wa.me/${digits.length === 9 ? `250${digits}` : digits}?text=${encodeURIComponent(
                                `Hello ${c.name}, we miss you at Century Dry Cleaner! Bring your clothes this week and we will take great care of them.`
                              )}`}
                              target="_blank"
                              rel="noreferrer"
                              aria-label={`WhatsApp ${c.name}`}
                            >
                              <MessageCircle className="h-3.5 w-3.5" />
                            </a>
                          </Button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
            {list.length > 12 && (
              <div className="px-4 sm:px-6 py-2 border-t">
                <Button variant="ghost" size="sm" onClick={() => setShowAll((s) => !s)}>
                  {showAll ? "Show fewer" : `Show all ${list.length}`}
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        {/* When we lost them */}
        <Card className="xl:col-span-2">
          <CardHeader className="pb-2 flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
            <div>
              <CardTitle className="text-base">When we lost them</CardTitle>
              <p className="text-xs text-muted-foreground">Month of their last visit, for clients who never came back</p>
            </div>
            <div role="radiogroup" aria-label="Range" className="inline-flex rounded-lg border bg-muted/40 p-0.5">
              {[6, 12, 24].map((r) => (
                <button
                  key={r}
                  role="radio"
                  aria-checked={range === r}
                  onClick={() => setRange(r)}
                  className={`px-2 py-1 text-xs rounded-md ${range === r ? "bg-background shadow-sm font-semibold" : "text-muted-foreground"}`}
                >
                  {r}M
                </button>
              ))}
            </div>
          </CardHeader>
          <CardContent>
            <div className="flex items-center gap-4 text-xs mb-2" aria-label="Legend">
              <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: STATUS.lost }} />Lost regulars</span>
              <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: STATUS["one-time"] }} />Never returned</span>
            </div>
            <div className="h-[260px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={lostTrend} margin={{ top: 8, right: 4, left: -16, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke="#ececec" />
                  <XAxis dataKey="label" tick={axisTick} tickLine={false} axisLine={{ stroke: "#ececec" }} interval={range > 12 ? 2 : 0} />
                  <YAxis tick={axisTick} tickLine={false} axisLine={false} allowDecimals={false} width={40} />
                  <Tooltip
                    cursor={{ fill: "#ececec", opacity: 0.6 }}
                    content={({ active, payload }: any) =>
                      active && payload?.length ? (
                        <div className="rounded-lg border bg-background px-3 py-2 shadow-md text-xs space-y-1">
                          <p className="font-semibold">Last visit in {payload[0].payload.longLabel}</p>
                          <p>Lost regulars: <strong>{payload[0].payload.lost}</strong></p>
                          <p>Never returned: <strong>{payload[0].payload.oneTime}</strong></p>
                        </div>
                      ) : null
                    }
                  />
                  <Bar dataKey="lost" name="Lost regulars" stackId="a" fill={STATUS.lost} stroke="#ffffff" strokeWidth={2} maxBarSize={28} />
                  <Bar dataKey="oneTime" name="Never returned" stackId="a" fill={STATUS["one-time"]} stroke="#ffffff" strokeWidth={2} radius={[4, 4, 0, 0]} maxBarSize={28} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <p className="text-[11px] text-muted-foreground mt-2">
              A regular counts as lost when they are 3× later than their usual gap (at least 90 days). At risk means 1.5× later (at
              least 30 days).
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
