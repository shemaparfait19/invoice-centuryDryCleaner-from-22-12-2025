// Product report engine: loads product/extra sales for a period, then filters,
// groups (two levels) and totals them however the report screen asks.
// Read-only: it never writes to the database.

import { supabase } from "@/lib/supabase";
import { getDayRangeIso } from "@/lib/daily-cash-report-model";

const db = supabase as any;

export type PayStatus = "paid" | "partly" | "credit";
export type PayType = "cash" | "momo" | "credit";

export type SaleLine = {
  id: string;
  soldAt: string;
  day: string; // YYYY-MM-DD local
  product: string;
  size: string | null;
  description: string;
  category: "product" | "extra";
  clientId: string | null;
  client: string; // "No client" when empty
  quantity: number;
  sales: number;
  cash: number;
  momo: number;
  collected: number;
  owed: number;
  status: PayStatus;
  invoiceKey: string;
  createdBy: string | null;
  notes: string | null;
};

const r2 = (n: number) => Math.round(n * 100) / 100;
const pad = (n: number) => String(n).padStart(2, "0");
export const ymdLocal = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

function split(description: string) {
  const m = description.trim().match(/^(.*?)\s*\(([^)]*)\)\s*$/);
  return m ? { product: m[1].trim(), size: m[2].trim() } : { product: description.trim(), size: null };
}

export async function loadSaleLines(fromYmd: string, toYmd: string): Promise<SaleLine[]> {
  const fromIso = getDayRangeIso(fromYmd).fromIso;
  const toIso = getDayRangeIso(toYmd).toIso;
  const rows: any[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db
      .from("extra_sales")
      .select("*")
      .gte("sold_at", fromIso)
      .lte("sold_at", toIso)
      .order("sold_at", { ascending: true })
      .range(from, from + 999);
    if (error) throw new Error(error.message);
    rows.push(...(data || []));
    if (!data || data.length < 1000) break;
  }

  const collected = new Map<string, number>();
  const ids = rows.map((r) => r.id);
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await db
      .from("extra_sale_payments")
      .select("extra_sale_id, amount")
      .in("extra_sale_id", ids.slice(i, i + 200));
    if (error) break; // table not created yet: nothing collected later
    for (const p of data || []) {
      collected.set(p.extra_sale_id, (collected.get(p.extra_sale_id) || 0) + Number(p.amount || 0));
    }
  }

  return rows.map((r) => {
    const { product, size } = split(r.description || "");
    const sales = Number(r.total_price || 0);
    const cash = Number(r.amount_paid_cash || 0);
    const momo = Number(r.amount_paid_momo || 0);
    const coll = collected.get(r.id) || 0;
    const owed = Math.max(0, r2(sales - cash - momo - coll));
    const paid = cash + momo + coll;
    return {
      id: r.id,
      soldAt: r.sold_at,
      day: ymdLocal(r.sold_at),
      product: product || "(no name)",
      size,
      description: r.description || "",
      category: r.category === "extra" ? "extra" : "product",
      clientId: r.client_id ?? null,
      client: (r.client_name || "").trim() || "No client",
      quantity: Number(r.quantity || 0),
      sales,
      cash,
      momo,
      collected: r2(coll),
      owed,
      status: owed <= 0.5 ? "paid" : paid > 0 ? "partly" : "credit",
      invoiceKey: `${new Date(r.sold_at).getTime()}|${r.client_id || (r.client_name || "").toLowerCase()}`,
      createdBy: r.created_by ?? null,
      notes: r.notes ?? null,
    } as SaleLine;
  });
}

// --- filters -----------------------------------------------------------------
export type Filters = {
  clients: string[];
  products: string[];
  sizes: string[]; // "(none)" = no size
  statuses: PayStatus[];
  payTypes: PayType[];
  categories: ("product" | "extra")[];
  search: string;
};

export const emptyFilters = (): Filters => ({
  clients: [],
  products: [],
  sizes: [],
  statuses: [],
  payTypes: [],
  categories: [],
  search: "",
});

export function applyFilters(lines: SaleLine[], f: Filters): SaleLine[] {
  const q = f.search.trim().toLowerCase();
  return lines.filter((l) => {
    if (f.clients.length && !f.clients.includes(l.client)) return false;
    if (f.products.length && !f.products.includes(l.product)) return false;
    if (f.sizes.length && !f.sizes.includes(l.size || "(none)")) return false;
    if (f.statuses.length && !f.statuses.includes(l.status)) return false;
    if (f.categories.length && !f.categories.includes(l.category)) return false;
    if (f.payTypes.length) {
      const has = {
        cash: l.cash > 0,
        momo: l.momo > 0,
        credit: l.sales - l.cash - l.momo > 0.5,
      };
      if (!f.payTypes.some((t) => has[t])) return false;
    }
    if (q && !`${l.description} ${l.client} ${l.notes || ""}`.toLowerCase().includes(q)) return false;
    return true;
  });
}

// --- grouping ----------------------------------------------------------------
export type GroupBy =
  | "none"
  | "product"
  | "productSize"
  | "size"
  | "client"
  | "day"
  | "week"
  | "month"
  | "status"
  | "category"
  | "weekday";

export const GROUP_LABELS: Record<GroupBy, string> = {
  none: "Nothing (one line per sale)",
  product: "Product",
  productSize: "Product + size",
  size: "Size",
  client: "Client",
  day: "Day",
  week: "Week",
  month: "Month",
  status: "Payment status",
  category: "Product / extra",
  weekday: "Day of the week",
};

const STATUS_LABEL: Record<PayStatus, string> = { paid: "Paid", partly: "Partly paid", credit: "On credit" };
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function mondayOf(ymd: string) {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() - ((dt.getDay() + 6) % 7));
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
}

// [sort key, label]
export function keyOf(l: SaleLine, g: GroupBy): [string, string] {
  switch (g) {
    case "product":
      return [l.product.toLowerCase(), l.product];
    case "productSize": {
      const label = l.size ? `${l.product} (${l.size})` : l.product;
      return [label.toLowerCase(), label];
    }
    case "size":
      return [(l.size || "~").toLowerCase(), l.size || "No size"];
    case "client":
      return [l.client.toLowerCase(), l.client];
    case "day": {
      const label = new Date(`${l.day}T12:00:00`).toLocaleDateString("en-GB", {
        weekday: "short",
        day: "numeric",
        month: "short",
        year: "numeric",
      });
      return [l.day, label];
    }
    case "week": {
      const mon = mondayOf(l.day);
      return [mon, `Week of ${new Date(`${mon}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}`];
    }
    case "month": {
      const k = l.day.slice(0, 7);
      return [k, new Date(`${k}-01T12:00:00`).toLocaleDateString("en-GB", { month: "long", year: "numeric" })];
    }
    case "status":
      return [l.status, STATUS_LABEL[l.status]];
    case "category":
      return [l.category, l.category === "extra" ? "Extras (hangers, covers…)" : "Products"];
    case "weekday": {
      const wd = new Date(`${l.day}T12:00:00`).getDay();
      return [String((wd + 6) % 7), WEEKDAYS[wd]];
    }
    default:
      return [l.id, l.description];
  }
}

export type Totals = {
  quantity: number;
  invoices: number;
  lines: number;
  sales: number;
  cash: number;
  momo: number;
  collected: number;
  owed: number;
  avgPrice: number;
  share: number; // of all sales in the report, 0..1
};

export type Group = {
  key: string;
  label: string;
  totals: Totals;
  lines: SaleLine[];
  children?: Group[];
};

export function totalsOf(lines: SaleLine[], grandSales: number): Totals {
  const t = { quantity: 0, sales: 0, cash: 0, momo: 0, collected: 0, owed: 0 };
  const inv = new Set<string>();
  for (const l of lines) {
    t.quantity += l.quantity;
    t.sales += l.sales;
    t.cash += l.cash;
    t.momo += l.momo;
    t.collected += l.collected;
    t.owed += l.owed;
    inv.add(l.invoiceKey);
  }
  return {
    quantity: t.quantity,
    invoices: inv.size,
    lines: lines.length,
    sales: r2(t.sales),
    cash: r2(t.cash),
    momo: r2(t.momo),
    collected: r2(t.collected),
    owed: r2(t.owed),
    avgPrice: t.quantity ? r2(t.sales / t.quantity) : 0,
    share: grandSales ? t.sales / grandSales : 0,
  };
}

export type Metric = keyof Totals | "label";

export function groupLines(
  lines: SaleLine[],
  by: GroupBy,
  thenBy: GroupBy,
  sortBy: Metric,
  desc: boolean,
  grandSales: number
): Group[] {
  const make = (list: SaleLine[], g: GroupBy, next?: GroupBy): Group[] => {
    const map = new Map<string, { label: string; lines: SaleLine[] }>();
    for (const l of list) {
      const [k, label] = keyOf(l, g);
      const e = map.get(k);
      if (e) e.lines.push(l);
      else map.set(k, { label, lines: [l] });
    }
    const groups: Group[] = [...map.entries()].map(([key, e]) => ({
      key,
      label: e.label,
      lines: e.lines,
      totals: totalsOf(e.lines, grandSales),
      children: next && next !== "none" && next !== g ? make(e.lines, next) : undefined,
    }));

    groups.sort((a, b) => {
      if (sortBy === "label") {
        return desc ? b.key.localeCompare(a.key) : a.key.localeCompare(b.key);
      }
      const d = (a.totals[sortBy] as number) - (b.totals[sortBy] as number);
      return desc ? -d : d;
    });
    return groups;
  };
  return make(lines, by, thenBy);
}
