"use client";

// Fully customisable product report: any period, any filters, group by one or
// two levels, choose columns, sort, open any row to see its sales, export to
// Excel / CSV / print, and save favourite setups. The setup lives in the
// address bar (?rep=…), so a reload or a shared link opens the same report.

import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import * as XLSX from "xlsx";
import {
  BookmarkPlus,
  ChevronDown,
  ChevronRight,
  Columns3,
  FileSpreadsheet,
  FileText,
  Filter,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent } from "@/components/ui/card";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "@/hooks/use-toast";
import { cn, formatCurrency, getLocalDateString } from "@/lib/utils";
import { SizeIcon, sizeKind } from "@/components/size-icon";
import {
  GROUP_LABELS,
  applyFilters,
  emptyFilters,
  groupLines,
  loadSaleLines,
  totalsOf,
  type Filters,
  type Group,
  type GroupBy,
  type Metric,
  type PayStatus,
  type PayType,
  type SaleLine,
  type Totals,
} from "@/lib/product-report";

// ---------------------------------------------------------------- config ----
type Period =
  | "today"
  | "yesterday"
  | "week"
  | "lastweek"
  | "month"
  | "lastmonth"
  | "last30"
  | "last90"
  | "year"
  | "custom";

const PERIOD_LABELS: Record<Period, string> = {
  today: "Today",
  yesterday: "Yesterday",
  week: "This week",
  lastweek: "Last week",
  month: "This month",
  lastmonth: "Last month",
  last30: "Last 30 days",
  last90: "Last 90 days",
  year: "This year",
  custom: "Custom dates",
};

type ColKey = Exclude<keyof Totals, never>;
const COLUMNS: { key: ColKey; label: string; money?: boolean; pct?: boolean }[] = [
  { key: "quantity", label: "Qty sold" },
  { key: "invoices", label: "Invoices" },
  { key: "sales", label: "Sales", money: true },
  { key: "cash", label: "Cash", money: true },
  { key: "momo", label: "MoMo", money: true },
  { key: "collected", label: "Collected later", money: true },
  { key: "owed", label: "Still owed", money: true },
  { key: "avgPrice", label: "Avg unit price", money: true },
  { key: "share", label: "% of sales", pct: true },
  { key: "lines", label: "Sale lines" },
];
const DEFAULT_COLS: ColKey[] = ["quantity", "invoices", "sales", "cash", "momo", "owed", "share"];

type Config = {
  period: Period;
  from: string;
  to: string;
  filters: Filters;
  groupBy: GroupBy;
  thenBy: GroupBy;
  sortBy: Metric;
  desc: boolean;
  cols: ColKey[];
};

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function rangeFor(c: Config): [string, string] {
  const now = new Date();
  const today = ymd(now);
  const shift = (days: number) => {
    const d = new Date(now);
    d.setDate(d.getDate() + days);
    return ymd(d);
  };
  const monday = (() => {
    const d = new Date(now);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return d;
  })();
  switch (c.period) {
    case "today":
      return [today, today];
    case "yesterday":
      return [shift(-1), shift(-1)];
    case "week":
      return [ymd(monday), today];
    case "lastweek": {
      const s = new Date(monday);
      s.setDate(s.getDate() - 7);
      const e = new Date(monday);
      e.setDate(e.getDate() - 1);
      return [ymd(s), ymd(e)];
    }
    case "month":
      return [ymd(new Date(now.getFullYear(), now.getMonth(), 1)), today];
    case "lastmonth":
      return [
        ymd(new Date(now.getFullYear(), now.getMonth() - 1, 1)),
        ymd(new Date(now.getFullYear(), now.getMonth(), 0)),
      ];
    case "last30":
      return [shift(-29), today];
    case "last90":
      return [shift(-89), today];
    case "year":
      return [ymd(new Date(now.getFullYear(), 0, 1)), today];
    default: {
      const from = c.from || today;
      const to = c.to || today;
      return from <= to ? [from, to] : [to, from];
    }
  }
}

const defaultConfig = (): Config => ({
  period: "month",
  from: getLocalDateString(),
  to: getLocalDateString(),
  filters: emptyFilters(),
  groupBy: "productSize",
  thenBy: "none",
  sortBy: "sales",
  desc: true,
  cols: DEFAULT_COLS,
});

function readUrlConfig(): Config {
  try {
    const raw = new URLSearchParams(window.location.search).get("rep");
    if (!raw) return defaultConfig();
    const parsed = JSON.parse(decodeURIComponent(escape(atob(raw))));
    const d = defaultConfig();
    return { ...d, ...parsed, filters: { ...d.filters, ...(parsed.filters || {}) } };
  } catch {
    return defaultConfig();
  }
}

function writeUrlConfig(c: Config) {
  const url = new URL(window.location.href);
  url.searchParams.set("rep", btoa(unescape(encodeURIComponent(JSON.stringify(c)))));
  window.history.replaceState(null, "", url.toString());
}

const SAVED_KEY = "product-report-saved-v1";
type Saved = { name: string; config: Config };
const loadSaved = (): Saved[] => {
  try {
    return JSON.parse(localStorage.getItem(SAVED_KEY) || "[]");
  } catch {
    return [];
  }
};

const STATUS_OPTIONS: { value: PayStatus; label: string }[] = [
  { value: "paid", label: "Paid" },
  { value: "partly", label: "Partly paid" },
  { value: "credit", label: "On credit" },
];
const PAYTYPE_OPTIONS: { value: PayType; label: string }[] = [
  { value: "cash", label: "Cash" },
  { value: "momo", label: "MoMo" },
  { value: "credit", label: "Credit (unpaid part)" },
];
const CATEGORY_OPTIONS = [
  { value: "product", label: "Products" },
  { value: "extra", label: "Extras" },
];

const fmtCell = (col: (typeof COLUMNS)[number], t: Totals) => {
  const v = t[col.key];
  if (col.pct) return `${(v * 100).toFixed(1)}%`;
  if (col.money) return formatCurrency(v);
  return v.toLocaleString("en-US");
};

// Payment health of a group: green paid, orange partly owed, red mostly owed.
type Health = "paid" | "partly" | "owing";
const healthOf = (t: Totals): Health =>
  t.owed <= 0.5 ? "paid" : t.owed / (t.sales || 1) > 0.5 ? "owing" : "partly";
const HEALTH_EDGE: Record<Health, string> = {
  paid: "border-l-emerald-500",
  partly: "border-l-orange-400",
  owing: "border-l-red-500",
};
const HEALTH_BAR: Record<Health, string> = {
  paid: "bg-emerald-500",
  partly: "bg-orange-400",
  owing: "bg-red-500",
};
const COL_TONE: Partial<Record<ColKey, string>> = {
  cash: "text-emerald-700",
  momo: "text-emerald-700",
  collected: "text-orange-600",
  owed: "font-semibold text-red-600",
  sales: "font-semibold text-slate-900",
  quantity: "font-medium text-amber-700",
};

// ------------------------------------------------------- multi-select ----
function MultiSelect({
  label,
  options,
  value,
  onChange,
  icon,
}: {
  label: string;
  options: { value: string; label: string; hint?: string }[];
  value: string[];
  onChange: (v: string[]) => void;
  icon?: (v: string) => React.ReactNode;
}) {
  const [q, setQ] = useState("");
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? options.filter((o) => o.label.toLowerCase().includes(s)) : options;
  }, [options, q]);
  const toggle = (v: string) =>
    onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className={cn("h-9 justify-between gap-2", value.length ? "border-orange-500 bg-orange-500 text-white hover:bg-orange-600 hover:text-white" : "bg-white")}
        >
          <span className="truncate">
            {label}
            {value.length ? `: ${value.length === 1 ? options.find((o) => o.value === value[0])?.label ?? value[0] : value.length}` : ""}
          </span>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-0">
        {options.length > 6 && (
          <div className="border-b p-2">
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={`Find ${label.toLowerCase()}…`}
              className="h-8"
            />
          </div>
        )}
        <div className="max-h-72 overflow-y-auto p-1">
          {shown.length === 0 && <p className="p-3 text-sm text-muted-foreground">Nothing found</p>}
          {shown.map((o) => (
            <label
              key={o.value}
              className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-muted"
            >
              <Checkbox checked={value.includes(o.value)} onCheckedChange={() => toggle(o.value)} />
              {icon?.(o.value)}
              <span className="flex-1 truncate">{o.label}</span>
              {o.hint && <span className="text-xs text-muted-foreground">{o.hint}</span>}
            </label>
          ))}
        </div>
        <div className="flex justify-between border-t p-2">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => onChange(Array.from(new Set([...value, ...shown.map((o) => o.value)])))}
          >
            Select all
          </Button>
          <Button size="sm" variant="ghost" onClick={() => onChange([])} disabled={!value.length}>
            Clear
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

// ------------------------------------------------------------- report ----
export function ProductReport() {
  const [config, setConfig] = useState<Config>(defaultConfig);
  const [ready, setReady] = useState(false);
  const [lines, setLines] = useState<SaleLine[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [saved, setSaved] = useState<Saved[]>([]);
  const [saveName, setSaveName] = useState("");

  useEffect(() => {
    setConfig(readUrlConfig());
    setSaved(loadSaved());
    setReady(true);
  }, []);

  useEffect(() => {
    if (ready) writeUrlConfig(config);
  }, [config, ready]);

  const set = useCallback(<K extends keyof Config>(k: K, v: Config[K]) => {
    setConfig((c) => ({ ...c, [k]: v }));
  }, []);
  const setFilter = useCallback(<K extends keyof Filters>(k: K, v: Filters[K]) => {
    setConfig((c) => ({ ...c, filters: { ...c.filters, [k]: v } }));
  }, []);

  const [from, to] = rangeFor(config);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setLines(await loadSaleLines(from, to));
      setOpen(new Set());
    } catch (e: any) {
      setError(e?.message || "Could not load sales");
    } finally {
      setLoading(false);
    }
  }, [from, to]);

  useEffect(() => {
    if (ready) load();
  }, [ready, load]);

  // Filter options come from the loaded period.
  const options = useMemo(() => {
    const count = (f: (l: SaleLine) => string) => {
      const m = new Map<string, number>();
      for (const l of lines) m.set(f(l), (m.get(f(l)) || 0) + 1);
      return [...m.entries()]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([value, n]) => ({ value, label: value, hint: String(n) }));
    };
    return {
      clients: count((l) => l.client),
      products: count((l) => l.product),
      sizes: count((l) => l.size || "(none)").map((o) =>
        o.value === "(none)" ? { ...o, label: "No size" } : o
      ),
    };
  }, [lines]);

  const filtered = useMemo(() => applyFilters(lines, config.filters), [lines, config.filters]);
  const grand = useMemo(() => totalsOf(filtered, 0), [filtered]);
  const groups = useMemo(
    () =>
      config.groupBy === "none"
        ? []
        : groupLines(filtered, config.groupBy, config.thenBy, config.sortBy, config.desc, grand.sales),
    [filtered, config.groupBy, config.thenBy, config.sortBy, config.desc, grand.sales]
  );
  const grandWithShare = { ...grand, share: grand.sales ? 1 : 0 };
  const cols = COLUMNS.filter((c) => config.cols.includes(c.key));

  const activeFilters =
    config.filters.clients.length +
    config.filters.products.length +
    config.filters.sizes.length +
    config.filters.statuses.length +
    config.filters.payTypes.length +
    config.filters.categories.length +
    (config.filters.search.trim() ? 1 : 0);

  const sortedLines = useMemo(() => {
    if (config.groupBy !== "none") return filtered;
    const key = config.sortBy;
    const val = (l: SaleLine) =>
      key === "label" ? l.soldAt : key === "quantity" ? l.quantity : key in l ? (l as any)[key] : l.sales;
    return [...filtered].sort((a, b) => {
      const x = val(a);
      const y = val(b);
      const d = typeof x === "string" ? x.localeCompare(y) : x - y;
      return config.desc ? -d : d;
    });
  }, [filtered, config.groupBy, config.sortBy, config.desc]);

  const toggleOpen = (k: string) =>
    setOpen((s) => {
      const n = new Set(s);
      n.has(k) ? n.delete(k) : n.add(k);
      return n;
    });

  const clickSort = (k: Metric) =>
    setConfig((c) => (c.sortBy === k ? { ...c, desc: !c.desc } : { ...c, sortBy: k, desc: k !== "label" }));

  // ----------------------------------------------------------- export ----
  const periodText = `${new Date(`${from}T12:00:00`).toLocaleDateString("en-GB")} – ${new Date(
    `${to}T12:00:00`
  ).toLocaleDateString("en-GB")}`;

  const tableRows = (): (string | number)[][] => {
    const head = [
      config.groupBy === "none" ? "Sale" : GROUP_LABELS[config.groupBy],
      ...(config.thenBy !== "none" && config.groupBy !== "none" ? [GROUP_LABELS[config.thenBy]] : []),
      ...cols.map((c) => c.label),
    ];
    const val = (c: (typeof COLUMNS)[number], t: Totals) => (c.pct ? Math.round(t[c.key] * 1000) / 10 : t[c.key]);
    const out: (string | number)[][] = [head];
    const sub = config.thenBy !== "none" && config.groupBy !== "none";
    if (config.groupBy === "none") {
      for (const l of sortedLines) {
        const t = totalsOf([l], grand.sales);
        out.push([`${new Date(l.soldAt).toLocaleString("en-GB")} · ${l.client} · ${l.description}`, ...cols.map((c) => val(c, t))]);
      }
    } else {
      for (const g of groups) {
        out.push([g.label, ...(sub ? ["(all)"] : []), ...cols.map((c) => val(c, g.totals))]);
        if (sub) for (const ch of g.children || []) out.push([g.label, ch.label, ...cols.map((c) => val(c, ch.totals))]);
      }
    }
    out.push(["TOTAL", ...(sub ? [""] : []), ...cols.map((c) => val(c, grandWithShare))]);
    return out;
  };

  const detailRows = () =>
    filtered.map((l) => ({
      Date: new Date(l.soldAt).toLocaleString("en-GB"),
      Client: l.client,
      Product: l.product,
      Size: l.size || "",
      Type: l.category,
      Quantity: l.quantity,
      Sales: l.sales,
      Cash: l.cash,
      MoMo: l.momo,
      "Collected later": l.collected,
      "Still owed": l.owed,
      Status: l.status,
      Notes: l.notes || "",
    }));

  const fileBase = `product-report_${from}_${to}`;

  const exportExcel = () => {
    const wb = XLSX.utils.book_new();
    const info = [
      ["Century Dry Cleaner — Product report"],
      ["Period", periodText],
      ["Grouped by", config.groupBy === "none" ? "—" : GROUP_LABELS[config.groupBy]],
      ["Filters", activeFilters ? describeFilters(config.filters) : "None"],
      [],
    ];
    const s1 = XLSX.utils.aoa_to_sheet([...info, ...tableRows()]);
    s1["!cols"] = [{ wch: 40 }, ...cols.map(() => ({ wch: 16 }))];
    XLSX.utils.book_append_sheet(wb, s1, "Report");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(detailRows()), "All sales");
    XLSX.writeFile(wb, `${fileBase}.xlsx`);
  };

  const exportCsv = () => {
    const csv = tableRows()
      .map((r) => r.map((v) => (typeof v === "string" && /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)).join(","))
      .join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
    a.download = `${fileBase}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const print = () => {
    const rows = tableRows();
    const w = window.open("", "_blank");
    if (!w) return toast({ title: "Allow pop-ups to print", variant: "destructive" });
    const esc = (s: unknown) => String(s).replace(/[&<>]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[ch]!);
    const fmt = (v: string | number, i: number) => {
      const c = cols[i - (rows[0].length - cols.length)];
      if (typeof v !== "number" || !c) return esc(v);
      return c.pct ? `${v}%` : c.money ? esc(formatCurrency(v)) : v.toLocaleString("en-US");
    };
    w.document.write(`<!doctype html><html><head><title>${fileBase}</title><style>
      body{font-family:system-ui,sans-serif;margin:24px;color:#0f172a}
      header{display:flex;gap:14px;align-items:center;margin-bottom:12px}
      img{height:56px}h1{font-size:20px;margin:0}p{margin:2px 0;color:#475569;font-size:12px}
      table{width:100%;border-collapse:collapse;font-size:12px}
      th,td{padding:6px 8px;border-bottom:1px solid #e2e8f0;text-align:right}
      th:first-child,td:first-child,th:nth-child(2),td:nth-child(2){text-align:left}
      th{background:#f1f5f9}tr:last-child td{font-weight:700;border-top:2px solid #0f172a}
    </style></head><body>
      <header><img src="${location.origin}/logo.png"/><div><h1>Product report</h1>
      <p>${esc(periodText)} · grouped by ${esc(config.groupBy === "none" ? "sale" : GROUP_LABELS[config.groupBy])}</p>
      <p>Filters: ${esc(activeFilters ? describeFilters(config.filters) : "none")}</p></div></header>
      <table><thead><tr>${rows[0].map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>
      ${rows
        .slice(1)
        .map((r) => `<tr>${r.map((v, i) => `<td>${fmt(v, i)}</td>`).join("")}</tr>`)
        .join("")}
      </tbody></table><script>window.onload=()=>setTimeout(()=>print(),300)</script></body></html>`);
    w.document.close();
  };

  // ------------------------------------------------------------ saved ----
  const saveCurrent = () => {
    const name = saveName.trim();
    if (!name) return;
    const next = [...saved.filter((s) => s.name !== name), { name, config }];
    localStorage.setItem(SAVED_KEY, JSON.stringify(next));
    setSaved(next);
    setSaveName("");
    toast({ title: `Saved “${name}”` });
  };
  const removeSaved = (name: string) => {
    const next = saved.filter((s) => s.name !== name);
    localStorage.setItem(SAVED_KEY, JSON.stringify(next));
    setSaved(next);
  };

  // ------------------------------------------------------------ render ----
  const sortIcon = (k: Metric) => (config.sortBy === k ? (config.desc ? " ↓" : " ↑") : "");
  const subOn = config.thenBy !== "none" && config.groupBy !== "none" && config.thenBy !== config.groupBy;

  const renderLinesTable = (list: SaleLine[]) => (
    <div className="overflow-x-auto rounded-md border bg-background">
      <table className="w-full text-xs">
        <thead className="bg-muted/60 text-muted-foreground">
          <tr>
            <th className="px-2 py-1.5 text-left font-medium">Date</th>
            <th className="px-2 py-1.5 text-left font-medium">Client</th>
            <th className="px-2 py-1.5 text-left font-medium">Item</th>
            <th className="px-2 py-1.5 text-right font-medium">Qty</th>
            <th className="px-2 py-1.5 text-right font-medium">Sales</th>
            <th className="px-2 py-1.5 text-right font-medium">Paid</th>
            <th className="px-2 py-1.5 text-right font-medium">Owed</th>
          </tr>
        </thead>
        <tbody>
          {list.slice(0, 200).map((l) => (
            <tr key={l.id} className={cn("border-l-4 border-t", HEALTH_EDGE[l.status === "paid" ? "paid" : l.status === "partly" ? "partly" : "owing"])}>
              <td className="whitespace-nowrap px-2 py-1.5">
                {new Date(l.soldAt).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
              </td>
              <td className="px-2 py-1.5">{l.client}</td>
              <td className="px-2 py-1.5">{l.description}</td>
              <td className="px-2 py-1.5 text-right tabular-nums">{l.quantity}</td>
              <td className="px-2 py-1.5 text-right tabular-nums">{formatCurrency(l.sales)}</td>
              <td className="px-2 py-1.5 text-right tabular-nums text-emerald-700">{formatCurrency(l.cash + l.momo + l.collected)}</td>
              <td className={cn("px-2 py-1.5 text-right tabular-nums", l.owed > 0 ? "font-semibold text-red-600" : "text-slate-300")}>
                {l.owed > 0 ? formatCurrency(l.owed) : "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {list.length > 200 && (
        <p className="border-t px-2 py-1.5 text-xs text-muted-foreground">
          Showing 200 of {list.length}. Export to Excel for every sale.
        </p>
      )}
    </div>
  );

  const groupRow = (g: Group, depth: number, path: string): React.ReactNode => {
    const key = `${path}/${g.key}`;
    const isOpen = open.has(key);
    const hasKids = !!g.children?.length;
    const label = (
      <span className="inline-flex items-center gap-2">
        {(config.groupBy === "size" || config.groupBy === "productSize") && depth === 0 && sizeKind(g.label) !== "other" && (
          <SizeIcon label={g.label} className="h-4 w-4 shrink-0 text-muted-foreground" />
        )}
        {g.label}
      </span>
    );
    return (
      <Fragment key={key}>
        <tr
          className={cn(
            "cursor-pointer border-l-4 border-t transition-colors hover:bg-accent/60",
            HEALTH_EDGE[healthOf(g.totals)],
            depth === 0 ? "border-t-slate-300" : "bg-muted/30",
            isOpen && "bg-accent/40"
          )}
          onClick={() => toggleOpen(key)}
        >
          <td className="px-3 py-2.5" style={{ paddingLeft: 12 + depth * 22 }}>
            <span className="flex items-center gap-1.5">
              {isOpen ? (
                <ChevronDown className="h-4 w-4 shrink-0 text-primary" />
              ) : (
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
              )}
              <span className={depth === 0 ? "font-medium" : ""}>{label}</span>
            </span>
          </td>
          {cols.map((c) => (
            <td
              key={c.key}
              className={cn(
                "px-3 py-2.5 text-right tabular-nums",
                g.totals[c.key] === 0 && c.key !== "share" ? "text-slate-300" : COL_TONE[c.key]
              )}
            >
              {c.key === "share" ? (
                <span className="flex items-center justify-end gap-2">
                  <span className="hidden h-2 w-20 overflow-hidden rounded-full bg-slate-100 sm:block">
                    <span
                      className={cn("block h-full rounded-full", HEALTH_BAR[healthOf(g.totals)])}
                      style={{ width: `${Math.max(3, Math.min(100, g.totals.share * 100))}%` }}
                    />
                  </span>
                  {fmtCell(c, g.totals)}
                </span>
              ) : g.totals[c.key] === 0 && c.money ? (
                "—"
              ) : (
                fmtCell(c, g.totals)
              )}
            </td>
          ))}
        </tr>
        {isOpen && hasKids && g.children!.map((ch) => groupRow(ch, depth + 1, key))}
        {isOpen && !hasKids && (
          <tr>
            <td colSpan={cols.length + 1} className="bg-muted/20 px-3 py-3" style={{ paddingLeft: 12 + (depth + 1) * 22 }}>
              {renderLinesTable(g.lines)}
            </td>
          </tr>
        )}
      </Fragment>
    );
  };

  const groupOptions = (Object.keys(GROUP_LABELS) as GroupBy[]).filter((g) => g !== "none");

  return (
    <div className="space-y-4">
      {/* --- setup ----------------------------------------------------- */}
      <Card>
        <CardContent className="space-y-4 p-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5 rounded-lg border border-teal-200 bg-teal-50 p-2.5">
              <Label className="font-semibold text-teal-800">Period</Label>
              <Select value={config.period} onValueChange={(v) => set("period", v as Period)}>
                <SelectTrigger className="bg-white">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(PERIOD_LABELS) as Period[]).map((p) => (
                    <SelectItem key={p} value={p}>
                      {PERIOD_LABELS[p]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {config.period === "custom" ? (
              <div className="grid grid-cols-2 gap-2 rounded-lg border border-teal-200 bg-teal-50 p-2.5">
                <div className="space-y-1.5">
                  <Label htmlFor="rep-from" className="font-semibold text-teal-800">From</Label>
                  <Input id="rep-from" className="bg-white" type="date" value={config.from} onChange={(e) => set("from", e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="rep-to" className="font-semibold text-teal-800">To</Label>
                  <Input id="rep-to" className="bg-white" type="date" value={config.to} onChange={(e) => set("to", e.target.value)} />
                </div>
              </div>
            ) : (
              <div className="space-y-1.5 rounded-lg border border-teal-200 bg-teal-50 p-2.5">
                <Label className="font-semibold text-teal-800">Dates</Label>
                <p className="flex h-10 items-center rounded-md border border-teal-200 bg-white px-3 text-sm font-medium text-teal-900">{periodText}</p>
              </div>
            )}
            <div className="space-y-1.5 rounded-lg border border-amber-200 bg-amber-50 p-2.5">
              <Label className="font-semibold text-amber-800">Group by</Label>
              <Select value={config.groupBy} onValueChange={(v) => set("groupBy", v as GroupBy)}>
                <SelectTrigger className="bg-white">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(GROUP_LABELS) as GroupBy[]).map((g) => (
                    <SelectItem key={g} value={g}>
                      {GROUP_LABELS[g]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5 rounded-lg border border-orange-200 bg-orange-50 p-2.5">
              <Label className="font-semibold text-orange-800">Then by</Label>
              <Select
                value={config.thenBy}
                onValueChange={(v) => set("thenBy", v as GroupBy)}
                disabled={config.groupBy === "none"}
              >
                <SelectTrigger className="bg-white">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">— Nothing —</SelectItem>
                  {groupOptions
                    .filter((g) => g !== config.groupBy)
                    .map((g) => (
                      <SelectItem key={g} value={g}>
                        {GROUP_LABELS[g]}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-orange-200 bg-orange-50/70 p-2.5">
            <span className="flex items-center gap-1.5 text-sm font-semibold text-orange-800">
              <Filter className="h-4 w-4" /> Filters
            </span>
            <MultiSelect label="Clients" options={options.clients} value={config.filters.clients} onChange={(v) => setFilter("clients", v)} />
            <MultiSelect label="Products" options={options.products} value={config.filters.products} onChange={(v) => setFilter("products", v)} />
            <MultiSelect
              label="Sizes"
              options={options.sizes}
              value={config.filters.sizes}
              onChange={(v) => setFilter("sizes", v)}
              icon={(v) => (sizeKind(v) === "other" ? null : <SizeIcon label={v} className="h-4 w-4 text-muted-foreground" />)}
            />
            <MultiSelect
              label="Status"
              options={STATUS_OPTIONS}
              value={config.filters.statuses}
              onChange={(v) => setFilter("statuses", v as PayStatus[])}
            />
            <MultiSelect
              label="Paid with"
              options={PAYTYPE_OPTIONS}
              value={config.filters.payTypes}
              onChange={(v) => setFilter("payTypes", v as PayType[])}
            />
            <MultiSelect
              label="Type"
              options={CATEGORY_OPTIONS}
              value={config.filters.categories}
              onChange={(v) => setFilter("categories", v as ("product" | "extra")[])}
            />
            <div className="relative min-w-[180px] flex-1">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={config.filters.search}
                onChange={(e) => setFilter("search", e.target.value)}
                placeholder="Search item, client or note"
                className="h-9 bg-white pl-8"
              />
            </div>
            {activeFilters > 0 && (
              <Button size="sm" variant="destructive-ghost" onClick={() => set("filters", emptyFilters())}>
                <RotateCcw className="mr-1.5 h-3.5 w-3.5" /> Clear filters ({activeFilters})
              </Button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t pt-3">
            <Popover>
              <PopoverTrigger asChild>
                <Button size="sm" variant="outline" className="h-9 border-teal-300 bg-teal-50 text-teal-800 hover:bg-teal-100">
                  <Columns3 className="mr-1.5 h-4 w-4" /> Columns ({cols.length})
                </Button>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-56 p-1">
                {COLUMNS.map((c) => (
                  <label key={c.key} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-muted">
                    <Checkbox
                      checked={config.cols.includes(c.key)}
                      onCheckedChange={() =>
                        set(
                          "cols",
                          config.cols.includes(c.key)
                            ? config.cols.filter((x) => x !== c.key)
                            : COLUMNS.map((x) => x.key).filter((k) => k === c.key || config.cols.includes(k))
                        )
                      }
                    />
                    {c.label}
                  </label>
                ))}
                <div className="border-t p-1">
                  <Button size="sm" variant="ghost" className="w-full" onClick={() => set("cols", DEFAULT_COLS)}>
                    Reset columns
                  </Button>
                </div>
              </PopoverContent>
            </Popover>

            <Popover>
              <PopoverTrigger asChild>
                <Button size="sm" variant="outline" className="h-9 border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100">
                  <BookmarkPlus className="mr-1.5 h-4 w-4" /> Saved reports{saved.length ? ` (${saved.length})` : ""}
                </Button>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-72 space-y-2 p-3">
                <div className="flex gap-2">
                  <Input
                    value={saveName}
                    onChange={(e) => setSaveName(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && saveCurrent()}
                    placeholder="Name this report"
                    className="h-8"
                  />
                  <Button size="sm" onClick={saveCurrent} disabled={!saveName.trim()}>
                    Save
                  </Button>
                </div>
                {saved.length === 0 ? (
                  <p className="text-xs text-muted-foreground">Set up a report, name it and save it to open it again in one click.</p>
                ) : (
                  <div className="max-h-60 space-y-1 overflow-y-auto">
                    {saved.map((s) => (
                      <div key={s.name} className="flex items-center gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          className="flex-1 justify-start truncate"
                          onClick={() => setConfig({ ...defaultConfig(), ...s.config })}
                        >
                          {s.name}
                        </Button>
                        <Button size="icon" variant="destructive-ghost" className="h-8 w-8" onClick={() => removeSaved(s.name)} aria-label={`Delete ${s.name}`}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </PopoverContent>
            </Popover>

            <Button size="sm" variant="destructive-ghost" className="h-9" onClick={() => setConfig(defaultConfig())}>
              <RotateCcw className="mr-1.5 h-4 w-4" /> Reset report
            </Button>

            <div className="ml-auto flex flex-wrap gap-2">
              <Button size="sm" variant="outline" className="h-9 border-teal-300 text-teal-800 hover:bg-teal-50" onClick={load} disabled={loading}>
                <RefreshCw className={cn("mr-1.5 h-4 w-4", loading && "animate-spin")} /> Refresh
              </Button>
              <Button size="sm" variant="success" className="h-9" onClick={exportExcel} disabled={!filtered.length}>
                <FileSpreadsheet className="mr-1.5 h-4 w-4" /> Excel
              </Button>
              <Button size="sm" variant="action" className="h-9" onClick={exportCsv} disabled={!filtered.length}>
                <FileText className="mr-1.5 h-4 w-4" /> CSV
              </Button>
              <Button size="sm" className="h-9 bg-red-600 text-white hover:bg-red-700" onClick={print} disabled={!filtered.length}>
                <Printer className="mr-1.5 h-4 w-4" /> Print / PDF
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* --- summary --------------------------------------------------- */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {[
          { label: "Sales", value: formatCurrency(grand.sales), tone: "text-foreground" },
          { label: "Qty sold", value: grand.quantity.toLocaleString("en-US"), tone: "text-foreground" },
          { label: "Invoices", value: grand.invoices.toLocaleString("en-US"), tone: "text-foreground" },
          { label: "Cash + MoMo", value: formatCurrency(grand.cash + grand.momo), tone: "text-success" },
          { label: "Collected later", value: formatCurrency(grand.collected), tone: "text-info" },
          { label: "Still owed", value: formatCurrency(grand.owed), tone: grand.owed > 0 ? "text-destructive" : "text-foreground" },
        ].map((s) => (
          <Card key={s.label}>
            <CardContent className="p-3">
              <p className="text-xs font-medium text-muted-foreground">{s.label}</p>
              <p className={cn("mt-1 text-lg font-semibold tabular-nums", s.tone)}>{s.value}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      {grand.sales > 0 && (
        <div className="space-y-1.5">
          <div className="flex h-3 overflow-hidden rounded-full bg-slate-100">
            <div className="bg-emerald-500" style={{ width: `${((grand.cash + grand.momo) / grand.sales) * 100}%` }} title="Paid at sale" />
            <div className="bg-orange-400" style={{ width: `${(grand.collected / grand.sales) * 100}%` }} title="Collected later" />
            <div className="bg-red-500" style={{ width: `${(grand.owed / grand.sales) * 100}%` }} title="Still owed" />
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />Paid at sale {Math.round(((grand.cash + grand.momo) / grand.sales) * 100)}%</span>
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-orange-400" />Collected later {Math.round((grand.collected / grand.sales) * 100)}%</span>
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-red-500" />Still owed {Math.round((grand.owed / grand.sales) * 100)}%</span>
            <span className="ml-auto hidden sm:inline">Row edge: green paid · orange partly owed · red mostly owed</span>
          </div>
        </div>
      )}

      {/* --- table ----------------------------------------------------- */}
      <Card>
        <CardContent className="p-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
            <p className="text-sm font-semibold">
              {config.groupBy === "none"
                ? `${filtered.length} sale lines`
                : `${groups.length} ${GROUP_LABELS[config.groupBy].toLowerCase()} group${groups.length === 1 ? "" : "s"}`}
              {subOn && <span className="font-normal text-muted-foreground"> · then by {GROUP_LABELS[config.thenBy].toLowerCase()}</span>}
            </p>
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              {activeFilters > 0 && <Badge variant="info">{activeFilters} filter{activeFilters === 1 ? "" : "s"} on</Badge>}
              Click a row to open it · click a heading to sort
            </div>
          </div>

          {error ? (
            <p className="p-6 text-sm text-destructive">{error}</p>
          ) : loading && !lines.length ? (
            <p className="p-6 text-sm text-muted-foreground">Loading sales…</p>
          ) : !filtered.length ? (
            <p className="p-6 text-sm text-muted-foreground">No sales match this period and these filters.</p>
          ) : config.groupBy === "none" ? (
            <div className="p-3">{renderLinesTable(sortedLines)}</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-primary text-xs uppercase tracking-wide text-primary-foreground">
                  <tr>
                    <th className="cursor-pointer select-none px-3 py-2.5 text-left font-semibold hover:bg-white/10" onClick={() => clickSort("label")}>
                      {GROUP_LABELS[config.groupBy]}
                      {sortIcon("label")}
                    </th>
                    {cols.map((c) => (
                      <th
                        key={c.key}
                        className="cursor-pointer select-none whitespace-nowrap px-3 py-2.5 text-right font-semibold hover:bg-white/10"
                        onClick={() => clickSort(c.key)}
                      >
                        {c.label}
                        {sortIcon(c.key)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {groups.map((g) => groupRow(g, 0, ""))}
                  <tr className="border-t-2 border-slate-800/80 bg-amber-50 font-bold">
                    <td className="px-3 py-2.5">Total</td>
                    {cols.map((c) => (
                      <td key={c.key} className={cn("px-3 py-2.5 text-right tabular-nums", COL_TONE[c.key])}>
                        {fmtCell(c, grandWithShare)}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function describeFilters(f: Filters) {
  const parts: string[] = [];
  if (f.clients.length) parts.push(`clients: ${f.clients.join(", ")}`);
  if (f.products.length) parts.push(`products: ${f.products.join(", ")}`);
  if (f.sizes.length) parts.push(`sizes: ${f.sizes.join(", ")}`);
  if (f.statuses.length) parts.push(`status: ${f.statuses.join(", ")}`);
  if (f.payTypes.length) parts.push(`paid with: ${f.payTypes.join(", ")}`);
  if (f.categories.length) parts.push(`type: ${f.categories.join(", ")}`);
  if (f.search.trim()) parts.push(`search: “${f.search.trim()}”`);
  return parts.join("; ");
}
