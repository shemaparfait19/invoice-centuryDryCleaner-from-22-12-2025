// Pure month/year aggregation for the Clients page insights.
// Everything is computed in the shop's local time from raw invoice rows, so
// the numbers match what staff see on invoices. Cancelled invoices never count.

export type InvoiceRow = {
  client_id: string;
  total: number | string | null;
  status: string | null;
  created_at: string;
};

export type ClientLite = { id: string; name: string; phone: string; createdAt: string };

export type MonthStats = {
  key: string; // "2026-12"
  year: number;
  month: number; // 0-11
  label: string; // "Dec"
  longLabel: string; // "Dec 2026"
  revenue: number;
  invoices: number;
  newClients: number;
  returningClients: number;
  activeClients: number;
  avgInvoice: number;
};

export type Metric = "revenue" | "invoices" | "newClients" | "activeClients";

export const METRIC_LABEL: Record<Metric, string> = {
  revenue: "Invoiced amount",
  invoices: "Invoices",
  newClients: "New clients",
  activeClients: "Active clients",
};

const SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const monthKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

export const keyToDate = (key: string) => {
  const [y, m] = key.split("-").map(Number);
  return new Date(y, m - 1, 1);
};

export const shiftMonth = (key: string, delta: number) => {
  const d = keyToDate(key);
  return monthKey(new Date(d.getFullYear(), d.getMonth() + delta, 1));
};

export const monthLong = (key: string) => {
  const d = keyToDate(key);
  return `${SHORT[d.getMonth()]} ${d.getFullYear()}`;
};

const emptyMonth = (key: string): MonthStats => {
  const d = keyToDate(key);
  return {
    key,
    year: d.getFullYear(),
    month: d.getMonth(),
    label: SHORT[d.getMonth()],
    longLabel: `${SHORT[d.getMonth()]} ${d.getFullYear()}`,
    revenue: 0,
    invoices: 0,
    newClients: 0,
    returningClients: 0,
    activeClients: 0,
    avgInvoice: 0,
  };
};

export type ClientAnalytics = {
  byMonth: Map<string, MonthStats>;
  /** first visit month per client (first invoice, else registration) */
  firstMonth: Map<string, string>;
  /** spend per client per month */
  spendByClientMonth: Map<string, Map<string, { spent: number; invoices: number }>>;
  lastVisit: Map<string, Date>;
  /** distinct visit days per client, oldest first (ms timestamps) */
  visits: Map<string, number[]>;
  /** lifetime amount invoiced per client */
  lifetime: Map<string, number>;
};

export function buildClientAnalytics(rows: InvoiceRow[], clients: ClientLite[]): ClientAnalytics {
  const byMonth = new Map<string, MonthStats>();
  const firstMonth = new Map<string, string>();
  const lastVisit = new Map<string, Date>();
  const spendByClientMonth = new Map<string, Map<string, { spent: number; invoices: number }>>();
  const activeSets = new Map<string, Set<string>>();
  const visitDays = new Map<string, Set<number>>();
  const lifetime = new Map<string, number>();

  const get = (key: string) => {
    let m = byMonth.get(key);
    if (!m) {
      m = emptyMonth(key);
      byMonth.set(key, m);
    }
    return m;
  };

  for (const row of rows) {
    if (row.status === "cancelled") continue;
    const date = new Date(row.created_at);
    if (Number.isNaN(date.getTime())) continue;
    const key = monthKey(date);
    const amount = typeof row.total === "number" ? row.total : parseFloat(row.total ?? "") || 0;
    const m = get(key);
    m.revenue += amount;
    m.invoices += 1;

    const id = row.client_id;
    if (!id) continue;
    const prevFirst = firstMonth.get(id);
    if (!prevFirst || key < prevFirst) firstMonth.set(id, key);
    const day = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
    let vd = visitDays.get(id);
    if (!vd) visitDays.set(id, (vd = new Set()));
    vd.add(day);
    lifetime.set(id, (lifetime.get(id) ?? 0) + amount);
    const lv = lastVisit.get(id);
    if (!lv || date > lv) lastVisit.set(id, date);

    let set = activeSets.get(key);
    if (!set) activeSets.set(key, (set = new Set()));
    set.add(id);

    let perClient = spendByClientMonth.get(id);
    if (!perClient) spendByClientMonth.set(id, (perClient = new Map()));
    const cell = perClient.get(key) ?? { spent: 0, invoices: 0 };
    cell.spent += amount;
    cell.invoices += 1;
    perClient.set(key, cell);
  }

  // Clients with no invoices yet count as "new" in the month they registered.
  for (const c of clients) {
    if (firstMonth.has(c.id)) continue;
    const d = new Date(c.createdAt);
    if (!Number.isNaN(d.getTime())) firstMonth.set(c.id, monthKey(d));
  }

  for (const key of firstMonth.values()) get(key).newClients += 1;

  for (const [key, set] of activeSets) {
    const m = get(key);
    m.activeClients = set.size;
    let returning = 0;
    for (const id of set) if (firstMonth.get(id) !== key) returning++;
    m.returningClients = returning;
  }

  for (const m of byMonth.values()) m.avgInvoice = m.invoices ? m.revenue / m.invoices : 0;

  const visits = new Map<string, number[]>();
  for (const [id, set] of visitDays) visits.set(id, [...set].sort((x, y) => x - y));

  return { byMonth, firstMonth, spendByClientMonth, lastVisit, visits, lifetime };
}

export function monthOf(a: ClientAnalytics, key: string): MonthStats {
  return a.byMonth.get(key) ?? emptyMonth(key);
}

/** `count` consecutive months ending at `endKey` (oldest first). */
export function monthSeries(a: ClientAnalytics, endKey: string, count: number): MonthStats[] {
  const out: MonthStats[] = [];
  for (let i = count - 1; i >= 0; i--) out.push(monthOf(a, shiftMonth(endKey, -i)));
  return out;
}

/** Jan-Dec rows of one metric for two years side by side. */
export function yearOverYear(a: ClientAnalytics, year: number, metric: Metric) {
  return SHORT.map((label, i) => {
    const key = (y: number) => `${y}-${String(i + 1).padStart(2, "0")}`;
    return {
      label,
      current: monthOf(a, key(year))[metric],
      previous: monthOf(a, key(year - 1))[metric],
    };
  });
}

export function yearTotals(a: ClientAnalytics, year: number) {
  const t = { revenue: 0, invoices: 0, newClients: 0 };
  for (const m of a.byMonth.values()) {
    if (m.year !== year) continue;
    t.revenue += m.revenue;
    t.invoices += m.invoices;
    t.newClients += m.newClients;
  }
  return t;
}

/** Percentage change, or null when there is no base to compare to. */
export function pctChange(current: number, previous: number): number | null {
  if (!previous) return null;
  return ((current - previous) / previous) * 100;
}

export function topClientsForMonth(
  a: ClientAnalytics,
  clients: ClientLite[],
  key: string,
  limit = 5
) {
  const byId = new Map(clients.map((c) => [c.id, c]));
  const list: { client: ClientLite; spent: number; invoices: number; isNew: boolean }[] = [];
  for (const [id, months] of a.spendByClientMonth) {
    const cell = months.get(key);
    const client = byId.get(id);
    if (!cell || !client) continue;
    list.push({ client, spent: cell.spent, invoices: cell.invoices, isNew: a.firstMonth.get(id) === key });
  }
  return list.sort((x, y) => y.spent - x.spent).slice(0, limit);
}

/** Clients who were active in the previous 3 months before `key` but not in `key`. */
export function slippingClients(a: ClientAnalytics, key: string) {
  let count = 0;
  for (const months of a.spendByClientMonth.values()) {
    if (months.has(key)) continue;
    if ([1, 2, 3].some((d) => months.has(shiftMonth(key, -d)))) count++;
  }
  return count;
}


// ---------------------------------------------------------------------------
// Retention: is a client still coming, slipping away, or gone?
// Judged against each client's own rhythm: someone who comes every week is
// "at risk" much sooner than someone who comes every two months.

export type Health = "active" | "new" | "at-risk" | "lost" | "one-time";

export const HEALTH_META: Record<Health, { label: string; hint: string }> = {
  active: { label: "Active", hint: "Coming back on their usual rhythm" },
  new: { label: "New", hint: "First visit in the last 60 days" },
  "at-risk": { label: "At risk", hint: "Later than usual: worth a call" },
  lost: { label: "Lost", hint: "Long overdue: probably gone" },
  "one-time": { label: "Never returned", hint: "Came once, over 60 days ago" },
};

export type ClientHealth = {
  id: string;
  health: Health;
  visits: number;
  daysSince: number;
  avgGap: number | null; // days between visits
  lastVisit: Date;
  lifetime: number;
  overdueBy: number; // days past their usual return
};

const DAY = 86_400_000;

export function clientHealth(a: ClientAnalytics, now = Date.now()): Map<string, ClientHealth> {
  const out = new Map<string, ClientHealth>();
  for (const [id, days] of a.visits) {
    const last = days[days.length - 1];
    const daysSince = Math.floor((now - last) / DAY);
    const avgGap = days.length > 1 ? (last - days[0]) / DAY / (days.length - 1) : null;
    let health: Health;
    let expected: number;
    if (avgGap === null) {
      expected = 60;
      health = daysSince <= 60 ? "new" : "one-time";
    } else {
      expected = Math.max(avgGap * 1.5, 30);
      health = daysSince <= expected ? "active" : daysSince <= Math.max(avgGap * 3, 90) ? "at-risk" : "lost";
    }
    out.set(id, {
      id,
      health,
      visits: days.length,
      daysSince,
      avgGap,
      lastVisit: new Date(last),
      lifetime: a.lifetime.get(id) ?? 0,
      overdueBy: Math.max(0, Math.round(daysSince - (avgGap ?? 60))),
    });
  }
  return out;
}

/** For each month: how many clients made their LAST visit then and have not returned (now lost / never returned). */
export function lostByLastMonth(healthMap: Map<string, ClientHealth>, endKey: string, count: number) {
  const counts = new Map<string, { lost: number; oneTime: number }>();
  for (const h of healthMap.values()) {
    if (h.health !== "lost" && h.health !== "one-time") continue;
    const key = monthKey(h.lastVisit);
    const c = counts.get(key) ?? { lost: 0, oneTime: 0 };
    if (h.health === "lost") c.lost++;
    else c.oneTime++;
    counts.set(key, c);
  }
  const rows = [];
  for (let i = count - 1; i >= 0; i--) {
    const key = shiftMonth(endKey, -i);
    const d = keyToDate(key);
    const c = counts.get(key) ?? { lost: 0, oneTime: 0 };
    rows.push({ key, label: SHORT[d.getMonth()], longLabel: monthLong(key), ...c });
  }
  return rows;
}

/** Of clients served in the 3 months before `key`, the share who came back in `key` or later. */
export function returnRate(a: ClientAnalytics, key: string) {
  let base = 0;
  let back = 0;
  for (const months of a.spendByClientMonth.values()) {
    if (![1, 2, 3].some((d) => months.has(shiftMonth(key, -d)))) continue;
    base++;
    for (const k of months.keys()) {
      if (k >= key) {
        back++;
        break;
      }
    }
  }
  return { base, back, pct: base ? (back / base) * 100 : null };
}
