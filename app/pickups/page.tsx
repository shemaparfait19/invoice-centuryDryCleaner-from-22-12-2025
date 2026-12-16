"use client";

import { useEffect, useMemo, useState } from "react";
import { useSupabaseStore } from "@/lib/supabase-store";
import { formatCurrency, formatTime } from "@/lib/utils";
import type { Invoice } from "@/lib/types";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LoadingSpinner } from "@/components/loading-spinner";
import {
  Phone,
  CheckCircle2,
  RefreshCw,
  Printer,
  Search,
  MessageCircle,
  CalendarDays,
} from "lucide-react";
import { TopNav } from "@/components/top-nav";
import { ExpressCountdown } from "@/components/express-countdown";

type Urgency = "overdue" | "due-soon" | "today" | "upcoming" | "completed";
type RangeFilter = "today" | "tomorrow" | "week" | "all" | "overdue" | "date";

const RANGE_LABELS: Record<RangeFilter, string> = {
  today: "Today",
  tomorrow: "Tomorrow",
  week: "Next 7 days",
  all: "All upcoming",
  overdue: "Overdue",
  date: "Pick a date",
};

function getUrgency(invoice: Invoice, now: Date, pickupAt: Date): Urgency {
  if (invoice.status === "completed") return "completed";
  const diffMs = pickupAt.getTime() - now.getTime();
  if (diffMs < 0) return "overdue";
  if (diffMs <= 2 * 60 * 60 * 1000) return "due-soon";
  if (pickupAt.toDateString() === now.toDateString()) return "today";
  return "upcoming";
}

const URGENCY_META: Record<Urgency, { dot: string; badge: string; label: string }> = {
  overdue: { dot: "bg-red-500", badge: "bg-red-600 text-white border-transparent", label: "Overdue" },
  "due-soon": { dot: "bg-orange-500", badge: "bg-orange-600 text-white border-transparent", label: "Due soon" },
  today: { dot: "bg-amber-400", badge: "bg-amber-500 text-white border-transparent", label: "Today" },
  upcoming: { dot: "bg-blue-400", badge: "bg-blue-600 text-white border-transparent", label: "Upcoming" },
  completed: { dot: "bg-green-500", badge: "bg-green-600 text-white border-transparent", label: "Picked up" },
};

/** Local YYYY-MM-DD (pickupDate is stored in this format). */
function dayKey(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

function addDays(d: Date, n: number): Date {
  const c = new Date(d);
  c.setDate(c.getDate() + n);
  return c;
}

function dayHeading(key: string, todayKey: string, tomorrowKey: string): string {
  const label = new Date(`${key}T00:00`).toLocaleDateString(undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  if (key === todayKey) return `Today · ${label}`;
  if (key === tomorrowKey) return `Tomorrow · ${label}`;
  return label;
}

function balanceOf(inv: Invoice): number {
  if (typeof inv.balanceDue === "number") return Math.max(0, inv.balanceDue);
  return inv.paid ? 0 : inv.total;
}

function itemCount(inv: Invoice): number {
  return inv.items.reduce((sum, it) => sum + (it.quantity || 0), 0);
}

function itemSummary(inv: Invoice): string {
  return inv.items
    .map((it) => (it.quantity > 1 ? `${it.quantity}× ${it.description}` : it.description))
    .join(", ");
}

/** wa.me needs the international number without "+" (Rwanda: 250…). */
function whatsappNumber(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.startsWith("250")) return digits;
  if (digits.startsWith("0")) return `250${digits.slice(1)}`;
  if (digits.length === 9) return `250${digits}`;
  return digits;
}

type Row = { invoice: Invoice; pickupAt: Date; urgency: Urgency; key: string };

export default function PickupSchedulePage() {
  const { invoices, isInitialized, loading, initializeDatabase, updateInvoiceStatus } =
    useSupabaseStore();
  const [now, setNow] = useState(new Date());
  const [range, setRange] = useState<RangeFilter>("today");
  const [pickedDate, setPickedDate] = useState(() => dayKey(new Date()));
  const [query, setQuery] = useState("");
  const [showCompleted, setShowCompleted] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  useEffect(() => {
    // Avoid re-running the full connectivity check (and risking a false
    // "offline" state) if the store was already initialized from another
    // page — just refresh data instead.
    if (useSupabaseStore.getState().isInitialized) {
      useSupabaseStore.getState().loadData();
    } else {
      initializeDatabase();
    }
  }, [initializeDatabase]);

  // Keep urgency colors current without a full page reload.
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(timer);
  }, []);

  const todayKey = dayKey(now);
  const tomorrowKey = dayKey(addDays(now, 1));
  const weekEndKey = dayKey(addDays(now, 6));

  // Every scheduled, non-cancelled invoice, soonest first.
  const allRows = useMemo<Row[]>(() => {
    return invoices
      .filter((inv) => inv.pickupDate && inv.pickupTime && inv.status !== "cancelled")
      .map((inv) => {
        const pickupAt = new Date(`${inv.pickupDate}T${inv.pickupTime}`);
        return { invoice: inv, pickupAt, urgency: getUrgency(inv, now, pickupAt), key: inv.pickupDate! };
      })
      .sort((a, b) => a.pickupAt.getTime() - b.pickupAt.getTime());
  }, [invoices, now]);

  // Uncollected orders from before today — always worth chasing.
  const isLeftover = (r: Row) => r.urgency !== "completed" && r.key < todayKey;

  const counts = useMemo(() => {
    const open = allRows.filter((r) => r.urgency !== "completed");
    return {
      today: open.filter((r) => r.key === todayKey).length,
      tomorrow: open.filter((r) => r.key === tomorrowKey).length,
      overdue: open.filter((r) => r.urgency === "overdue").length,
    };
  }, [allRows, todayKey, tomorrowKey]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allRows.filter((r) => {
      if (!showCompleted && r.urgency === "completed") return false;
      if (q) {
        const hay = `${r.invoice.client.name} ${r.invoice.client.phone} ${r.invoice.id}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      switch (range) {
        case "today":
          return r.key === todayKey || isLeftover(r);
        case "tomorrow":
          return r.key === tomorrowKey;
        case "week":
          return (r.key >= todayKey && r.key <= weekEndKey) || isLeftover(r);
        case "all":
          return r.key >= todayKey || isLeftover(r);
        case "overdue":
          return r.urgency === "overdue";
        case "date":
          return r.key === pickedDate;
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allRows, range, pickedDate, query, showCompleted, todayKey, tomorrowKey, weekEndKey]);

  // Group by day; uncollected orders from earlier days go into one "Overdue" group on top.
  const groups = useMemo(() => {
    const map = new Map<string, Row[]>();
    for (const r of rows) {
      const g = r.key < todayKey && r.urgency !== "completed" && range !== "date" ? "overdue" : r.key;
      if (!map.has(g)) map.set(g, []);
      map.get(g)!.push(r);
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => (a === "overdue" ? -1 : b === "overdue" ? 1 : a.localeCompare(b)))
      .map(([key, list]) => ({
        key,
        title: key === "overdue" ? "Overdue · not collected yet" : dayHeading(key, todayKey, tomorrowKey),
        rows: list,
        toCollect: list.filter((r) => r.urgency !== "completed").reduce((s, r) => s + balanceOf(r.invoice), 0),
      }));
  }, [rows, todayKey, tomorrowKey, range]);

  const totals = useMemo(() => {
    const open = rows.filter((r) => r.urgency !== "completed");
    return {
      clients: new Set(rows.map((r) => r.invoice.client.id ?? r.invoice.client.phone)).size,
      orders: rows.length,
      items: rows.reduce((s, r) => s + itemCount(r.invoice), 0),
      toCollect: open.reduce((s, r) => s + balanceOf(r.invoice), 0),
    };
  }, [rows]);

  const rangeTitle =
    range === "date"
      ? new Date(`${pickedDate}T00:00`).toLocaleDateString(undefined, {
          weekday: "long",
          day: "numeric",
          month: "long",
          year: "numeric",
        })
      : RANGE_LABELS[range];

  const handleMarkPickedUp = async (id: string) => {
    setUpdatingId(id);
    try {
      await updateInvoiceStatus(id, "completed");
    } catch {
      // Store already surfaced a toast (e.g. payment not confirmed yet).
    } finally {
      setUpdatingId(null);
    }
  };

  if (loading && !isInitialized) {
    return (
      <div className="min-h-screen bg-background">
        <main className="container mx-auto px-4 py-8">
          <LoadingSpinner />
        </main>
      </div>
    );
  }

  const chips: { id: RangeFilter; badge?: number }[] = [
    { id: "today", badge: counts.today },
    { id: "tomorrow", badge: counts.tomorrow },
    { id: "week" },
    { id: "all" },
    { id: "overdue", badge: counts.overdue },
  ];

  return (
    <div className="min-h-screen bg-background">
      <TopNav activePath="/pickups" />

      <main className="no-print container mx-auto px-4 py-6 space-y-4">
        {/* Header */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-xl font-bold">Pickup schedule</h1>
            <p className="text-sm text-muted-foreground">
              Who is coming, and when. Choose a day, then print the list for the counter.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => useSupabaseStore.getState().loadData()}
              aria-label="Refresh"
            >
              <RefreshCw className="h-4 w-4" />
            </Button>
            <Button size="sm" onClick={() => window.print()} disabled={rows.length === 0}>
              <Printer className="h-4 w-4 mr-1.5" />
              Print list
            </Button>
          </div>
        </div>

        {/* Filters */}
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            {chips.map(({ id, badge }) => (
              <Button
                key={id}
                size="sm"
                variant={range === id ? "default" : "outline"}
                onClick={() => setRange(id)}
                className="rounded-full"
              >
                {RANGE_LABELS[id]}
                {!!badge && (
                  <span
                    className={`ml-1.5 rounded-full px-1.5 text-xs tabular-nums ${
                      id === "overdue" ? "bg-red-600 text-white" : range === id ? "bg-background/20" : "bg-muted"
                    }`}
                  >
                    {badge}
                  </span>
                )}
              </Button>
            ))}
            <label
              className={`flex items-center gap-1.5 rounded-full border px-3 h-9 text-sm cursor-pointer ${
                range === "date" ? "border-primary ring-1 ring-primary" : ""
              }`}
            >
              <CalendarDays className="h-4 w-4 text-muted-foreground" />
              <input
                type="date"
                value={pickedDate}
                onChange={(e) => {
                  setPickedDate(e.target.value);
                  setRange("date");
                }}
                onFocus={() => setRange("date")}
                className="bg-transparent outline-none text-sm"
                aria-label="Pick a pickup date"
              />
            </label>
          </div>
          <div className="flex items-center gap-2">
            <div className="relative w-full lg:w-64">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search name, phone, invoice"
                className="pl-8 h-9"
              />
            </div>
            <Button
              variant="outline"
              size="sm"
              className="h-9 whitespace-nowrap"
              onClick={() => setShowCompleted((v) => !v)}
            >
              {showCompleted ? "Hide" : "Show"} picked up
            </Button>
          </div>
        </div>

        {/* Summary */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { label: "Clients", value: totals.clients },
            { label: "Orders", value: totals.orders },
            { label: "Garments", value: totals.items },
            { label: "Balance to collect", value: formatCurrency(totals.toCollect) },
          ].map((s) => (
            <Card key={s.label}>
              <CardContent className="p-3">
                <div className="text-xs text-muted-foreground">{s.label}</div>
                <div className="text-lg font-bold tabular-nums">{s.value}</div>
              </CardContent>
            </Card>
          ))}
        </div>

        {/* Grouped list */}
        {groups.length === 0 ? (
          <Card>
            <CardContent className="py-16 text-center text-muted-foreground">
              No pickups for {rangeTitle.toLowerCase()}
              {query ? ` matching "${query}"` : ""}.
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-6">
            {groups.map((g) => (
              <section key={g.key} className="space-y-2">
                <div className="flex items-baseline justify-between gap-2 border-b pb-1.5">
                  <h2 className={`font-semibold ${g.key === "overdue" ? "text-red-600" : ""}`}>{g.title}</h2>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {g.rows.length} pickup{g.rows.length === 1 ? "" : "s"}
                    {g.toCollect > 0 && ` · ${formatCurrency(g.toCollect)} to collect`}
                  </span>
                </div>

                <Card className="overflow-hidden">
                  <ul className="divide-y">
                    {g.rows.map(({ invoice, urgency, pickupAt }) => {
                      const meta = URGENCY_META[urgency];
                      const balance = balanceOf(invoice);
                      const done = urgency === "completed";
                      return (
                        <li
                          key={invoice.id}
                          className={`grid grid-cols-[4.5rem_1fr] sm:grid-cols-[5.5rem_1fr_auto] gap-x-4 gap-y-2 p-3 sm:p-4 ${
                            done ? "opacity-60" : ""
                          }`}
                        >
                          {/* Time */}
                          <div className="flex flex-col items-start">
                            <span className="text-lg font-bold tabular-nums leading-tight">
                              {formatTime(invoice.pickupTime)}
                            </span>
                            {g.key === "overdue" && (
                              <span className="text-xs text-muted-foreground">
                                {pickupAt.toLocaleDateString(undefined, { day: "numeric", month: "short" })}
                              </span>
                            )}
                            {invoice.isExpress && (
                              <div className="mt-1">
                                <ExpressCountdown start={invoice.createdAt} end={pickupAt} size={44} done={done} />
                              </div>
                            )}
                          </div>

                          {/* Who & what */}
                          <div className="min-w-0 space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className={`h-2 w-2 rounded-full ${meta.dot}`} aria-hidden />
                              <span className="font-semibold">{invoice.client.name}</span>
                              {urgency !== "upcoming" && urgency !== "today" && (
                                <Badge className={meta.badge}>{meta.label}</Badge>
                              )}
                              {invoice.isExpress && (
                                <Badge className="bg-amber-500 hover:bg-amber-500 text-white border-transparent">
                                  EXPRESS
                                </Badge>
                              )}
                            </div>
                            <div className="text-sm text-muted-foreground flex flex-wrap gap-x-3">
                              <a href={`tel:${invoice.client.phone}`} className="hover:underline tabular-nums">
                                {invoice.client.phone}
                              </a>
                              <span className="font-mono text-xs self-center">{invoice.id}</span>
                            </div>
                            <p className="text-sm line-clamp-2">
                              <span className="font-medium">{itemCount(invoice)} pcs</span>
                              {" · "}
                              <span className="text-muted-foreground">{itemSummary(invoice)}</span>
                            </p>
                          </div>

                          {/* Money & actions */}
                          <div className="col-span-2 sm:col-span-1 flex sm:flex-col items-center sm:items-end justify-between gap-2">
                            <div className="sm:text-right">
                              {balance > 0 ? (
                                <>
                                  <div className="font-bold tabular-nums text-red-600">{formatCurrency(balance)}</div>
                                  <div className="text-xs text-muted-foreground">to pay of {formatCurrency(invoice.total)}</div>
                                </>
                              ) : (
                                <>
                                  <div className="font-bold tabular-nums">{formatCurrency(invoice.total)}</div>
                                  <div className="text-xs text-green-600 font-medium">Paid</div>
                                </>
                              )}
                            </div>
                            <div className="flex gap-1.5">
                              <Button size="sm" variant="outline" asChild aria-label="Call client">
                                <a href={`tel:${invoice.client.phone}`}>
                                  <Phone className="h-3.5 w-3.5" />
                                </a>
                              </Button>
                              <Button size="sm" variant="outline" asChild aria-label="WhatsApp client">
                                <a
                                  href={`https://wa.me/${whatsappNumber(invoice.client.phone)}`}
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  <MessageCircle className="h-3.5 w-3.5" />
                                </a>
                              </Button>
                              {!done && (
                                <Button
                                  size="sm"
                                  onClick={() => handleMarkPickedUp(invoice.id)}
                                  disabled={updatingId === invoice.id}
                                  className="bg-green-600 hover:bg-green-700"
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
                                  Picked up
                                </Button>
                              )}
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </Card>
              </section>
            ))}
          </div>
        )}
      </main>

      {/* Printable sheet — only visible when printing */}
      <div className="print-content print-flow hidden print:block bg-white text-black">
        <div className="flex items-end justify-between border-b-2 border-black pb-2 mb-3">
          <div>
            <h2 style={{ fontSize: 16, fontWeight: 800, margin: 0 }}>Century Dry Cleaner</h2>
            <div style={{ fontSize: 13, fontWeight: 700 }}>Pickup list · {rangeTitle}</div>
          </div>
          <div style={{ textAlign: "right", fontSize: 10 }}>
            Printed {now.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
            <br />
            {totals.orders} orders · {totals.items} garments · {formatCurrency(totals.toCollect)} to collect
          </div>
        </div>

        {groups.map((g) => (
          <div key={g.key} style={{ breakInside: "avoid-page", marginBottom: 10 }}>
            <h3 style={{ fontWeight: 700 }}>
              {g.title} — {g.rows.length} pickup{g.rows.length === 1 ? "" : "s"}
              {g.toCollect > 0 ? ` · ${formatCurrency(g.toCollect)} to collect` : ""}
            </h3>
            <table className="w-full border-collapse" style={{ borderTop: "1px solid #000" }}>
              <thead>
                <tr style={{ borderBottom: "1px solid #000", textAlign: "left" }}>
                  <th style={{ width: 20 }}>#</th>
                  <th style={{ width: 48 }}>Time</th>
                  <th>Client</th>
                  <th>Phone</th>
                  <th>Invoice</th>
                  <th>Items</th>
                  <th style={{ textAlign: "right" }}>Balance</th>
                  <th style={{ width: 40, textAlign: "center" }}>Given</th>
                  <th style={{ width: 80 }}>Signature</th>
                </tr>
              </thead>
              <tbody>
                {g.rows.map(({ invoice, urgency, pickupAt }, i) => {
                  const balance = balanceOf(invoice);
                  return (
                    <tr key={invoice.id} style={{ borderBottom: "1px solid #bbb", verticalAlign: "top" }}>
                      <td>{i + 1}</td>
                      <td style={{ fontWeight: 700, whiteSpace: "nowrap" }}>
                        {formatTime(invoice.pickupTime)}
                        {g.key === "overdue" && (
                          <div style={{ fontWeight: 400 }}>
                            {pickupAt.toLocaleDateString(undefined, { day: "numeric", month: "short" })}
                          </div>
                        )}
                      </td>
                      <td style={{ fontWeight: 600 }}>
                        {invoice.client.name}
                        {invoice.isExpress ? " (EXPRESS)" : ""}
                      </td>
                      <td style={{ whiteSpace: "nowrap" }}>{invoice.client.phone}</td>
                      <td style={{ whiteSpace: "nowrap" }}>{invoice.id}</td>
                      <td>
                        <b>{itemCount(invoice)} pcs</b> {itemSummary(invoice)}
                      </td>
                      <td style={{ textAlign: "right", whiteSpace: "nowrap", fontWeight: balance > 0 ? 700 : 400 }}>
                        {balance > 0 ? formatCurrency(balance) : "Paid"}
                      </td>
                      <td style={{ textAlign: "center", fontSize: 13 }}>{urgency === "completed" ? "✔" : "☐"}</td>
                      <td />
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ))}
      </div>
    </div>
  );
}
