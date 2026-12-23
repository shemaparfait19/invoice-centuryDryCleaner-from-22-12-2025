"use client";

// Products route: the shop's own products (detergents, bleach, dish wash...)
// sold at the counter, plus hangers / covers and other extras. Everything is
// recorded here — cash, MoMo, split, or on credit — and stored in Supabase.
// The daily report only reads it, the same way it reads invoices.
//
// The page is laid out for selling: search a product, pick its size (Box,
// Ijerekani, Akabido 5L, 1L...), and the price fills in. Below it: the last
// few days grouped by day, who owes the shop (grouped by client name), and a
// search over every past sale.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ChevronDown,
  ChevronRight,
  Download,
  FileSpreadsheet,
  FilePlus,
  RefreshCw,
  Search,
  Tag,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CurrencyInput } from "@/components/ui/currency-input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ProductReport } from "@/components/product-sales/product-report";
import {
  ProductSaleReceipt,
  type ProductSaleReceiptData,
} from "@/components/product-sale-receipt";
import { generateProductSalePDF } from "@/lib/product-receipt-pdf";
import { formatCurrency, getLocalDateString } from "@/lib/utils";
import {
  PRODUCT_ITEM_NAMES,
} from "@/lib/item-catalog";
import { loadItemCatalog, sizesFor } from "@/lib/item-catalog-db";
import { toast } from "@/hooks/use-toast";
import { supabase } from "@/lib/supabase";
import {
  addDaysYmd,
  addExtraSalePayment,
  deleteExtraSale,
  extraSaleClientFieldsReady,
  fetchExtraSaleHistory,
  fetchUnpaidExtraSales,
  getDayRangeIso,
  parseLocalYmd,
  updateExtraSale,
  type UnpaidExtraSale,
} from "@/lib/daily-cash-report";
import {
  ProductInvoiceForm,
  type ClientOption,
} from "@/components/product-sales/product-invoice-form";
import {
  ProductInvoiceList,
  receiptOf,
} from "@/components/product-sales/product-invoice-list";
import { categoryFor, soldAtFor } from "@/lib/product-invoices";
import { ProductStock } from "@/components/product-stock";

type PageTab = "new" | "invoices" | "daily" | "report" | "stock";
const PAGE_TABS: PageTab[] = ["new", "invoices", "daily", "report", "stock"];
import {
  PRODUCT_OPTIONS_ID,
  SaleTable,
  owingOf,
  totalsOf,
  type EditValues,
  type SaleEditor,
  type SaleRowData,
} from "@/components/product-sales/sale-table";



const toNumber = (value: string) => Number(value.replace(/[^0-9.]/g, "")) || 0;

const ymdOf = (iso: string) => {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

function dayLabel(ymd: string): string {
  const today = getLocalDateString();
  const pretty = parseLocalYmd(ymd).toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "short",
  });
  if (ymd === today) return `Today · ${pretty}`;
  if (ymd === addDaysYmd(today, -1)) return `Yesterday · ${pretty}`;
  if (ymd === addDaysYmd(today, -2)) return `The day before · ${pretty}`;
  return pretty;
}

const daysAgo = (iso: string) =>
  Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000));

// Same person whatever the spelling of spaces or capitals.
const nameKey = (name?: string | null) =>
  (name || "").trim().replace(/\s+/g, " ").toLowerCase();

type Debtor = {
  key: string;
  name: string;
  phone: string | null;
  owed: number;
  sales: UnpaidExtraSale[];
  oldest: string;
};

function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "red" | "muted";
}) {
  return (
    <div className="rounded-lg border bg-card p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p
        className={`text-lg font-bold tabular-nums ${
          tone === "red" ? "text-red-600" : ""
        }`}
      >
        {value}
      </p>
    </div>
  );
}

// One numbered block of the "New sale" form.
function FormStep({
  n,
  title,
  hint,
  children,
}: {
  n: number;
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="px-4 py-3.5">
      <div className="mb-2 flex items-center gap-2">
        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary text-[11px] font-bold text-primary-foreground">
          {n}
        </span>
        <span className="text-sm font-semibold">{title}</span>
        {hint && <span className="text-xs text-muted-foreground">({hint})</span>}
      </div>
      {children}
    </section>
  );
}

export function ProductSales() {
  const [selectedDate, setSelectedDate] = useState(getLocalDateString());
  const [catalogReady, setCatalogReady] = useState(false);
  const [loading, setLoading] = useState(false);

  // --- clients ----------------------------------------------------------
  // Until scripts/add-extra-sale-client.sql has been run the client columns
  // don't exist, so sales are recorded without a client rather than failing.
  const [clients, setClients] = useState<ClientOption[]>([]);
  const [clientFieldsReady, setClientFieldsReady] = useState(true);
  // The open tab lives in the address (?tab=stock), so a reload or a shared
  // link opens the same tab.
  const [pageTab, setPageTabState] = useState<PageTab>("new");
  useEffect(() => {
    const read = () => {
      const t = new URLSearchParams(window.location.search).get("tab") as PageTab | null;
      setPageTabState(t && PAGE_TABS.includes(t) ? t : "new");
    };
    read();
    window.addEventListener("popstate", read);
    return () => window.removeEventListener("popstate", read);
  }, []);
  const setPageTab = useCallback((t: PageTab) => {
    setPageTabState(t);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", t);
    window.history.replaceState(null, "", url.toString());
  }, []);
  const [reloadToken, setReloadToken] = useState(0);
  const saveClientLocally = useCallback(
    (client: ClientOption) =>
      setClients((all) =>
        all.some((c) => c.id === client.id)
          ? all.map((c) => (c.id === client.id ? client : c))
          : [...all, client].sort((a, b) => a.name.localeCompare(b.name))
      ),
    []
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      await loadItemCatalog();
      if (!cancelled) setCatalogReady(true);
      const ready = await extraSaleClientFieldsReady();
      if (!cancelled) setClientFieldsReady(ready);
      // Supabase returns at most 1000 rows a request: read every page.
      const all: ClientOption[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase
          .from("clients")
          .select("id, name, phone")
          .order("name")
          .range(from, from + 999);
        if (error || !data) break;
        for (const c of data as any[]) all.push({ ...c, phone: c.phone || "" });
        if (data.length < 1000) break;
      }
      if (!cancelled) setClients(all);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // --- the last few days, grouped by day ---------------------------------
  const [daysShown, setDaysShown] = useState(3);
  const [recent, setRecent] = useState<SaleRowData[]>([]);
  const [openDays, setOpenDays] = useState<Record<string, boolean>>({});

  // --- everything still owed --------------------------------------------
  const [unpaid, setUnpaid] = useState<UnpaidExtraSale[]>([]);

  const load = useCallback(async (ymd: string, days: number) => {
    setLoading(true);
    try {
      const { fromIso } = getDayRangeIso(addDaysYmd(ymd, -(days - 1)));
      const { toIso } = getDayRangeIso(ymd);
      const [rows, owed] = await Promise.all([
        fetchExtraSaleHistory({ limit: 3000, fromIso, toIso }),
        fetchUnpaidExtraSales(),
      ]);
      setRecent(rows);
      setUnpaid(owed);
    } catch (error: any) {
      toast({
        title: "Could not load product sales",
        description: error?.message || "Please try again.",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(selectedDate, daysShown);
  }, [load, selectedDate, daysShown]);

  const dayGroups = useMemo(() => {
    const byDay = new Map<string, SaleRowData[]>();
    for (let i = 0; i < daysShown; i += 1) {
      byDay.set(addDaysYmd(selectedDate, -i), []);
    }
    for (const sale of recent) {
      byDay.get(ymdOf(sale.soldAt))?.push(sale);
    }
    return [...byDay.entries()].map(([ymd, sales]) => ({
      ymd,
      // Oldest first inside a day, like the till roll.
      sales: [...sales].sort((a, b) => a.soldAt.localeCompare(b.soldAt)),
    }));
  }, [recent, selectedDate, daysShown]);

  const daySales = dayGroups[0]?.sales || [];
  const dayTotals = totalsOf(daySales);

  const debtors = useMemo<Debtor[]>(() => {
    const groups = new Map<string, Debtor>();
    for (const sale of unpaid) {
      const key = nameKey(sale.clientName) || "__walkin";
      let group = groups.get(key);
      if (!group) {
        const client =
          clients.find((c) => sale.clientId && c.id === sale.clientId) ||
          clients.find((c) => nameKey(c.name) === key);
        group = {
          key,
          name: sale.clientName?.trim() || "Walk-in (no name)",
          phone: client?.phone || null,
          owed: 0,
          sales: [],
          oldest: sale.soldAt,
        };
        groups.set(key, group);
      }
      group.owed += sale.balance;
      group.sales.push(sale);
      if (sale.soldAt < group.oldest) group.oldest = sale.soldAt;
    }
    // Named clients first, biggest debt first; walk-ins at the end.
    return [...groups.values()].sort((a, b) =>
      a.key === "__walkin" ? 1 : b.key === "__walkin" ? -1 : b.owed - a.owed
    );
  }, [unpaid, clients]);
  const debtFor = useCallback(
    (name: string) => {
      const d = debtors.find((x) => x.key === nameKey(name));
      return d ? { owed: d.owed, count: d.sales.length } : undefined;
    },
    [debtors]
  );

  const totalOwed = debtors.reduce((sum, d) => sum + d.owed, 0);
  const [debtorQuery, setDebtorQuery] = useState("");
  const [openDebtor, setOpenDebtor] = useState<string | null>(null);
  const visibleDebtors = debtors.filter(
    (d) =>
      !debtorQuery.trim() ||
      d.name.toLowerCase().includes(debtorQuery.trim().toLowerCase()) ||
      (d.phone || "").includes(debtorQuery.trim())
  );

  // --- search every past sale -------------------------------------------
  const [searchQuery, setSearchQuery] = useState("");
  const [searchFrom, setSearchFrom] = useState("");
  const [searchTo, setSearchTo] = useState("");
  const [searchLimit, setSearchLimit] = useState(100);
  const [results, setResults] = useState<SaleRowData[]>([]);
  const [searching, setSearching] = useState(false);

  const runSearch = useCallback(async () => {
    setSearching(true);
    try {
      setResults(
        await fetchExtraSaleHistory({
          limit: searchLimit,
          query: searchQuery,
          searchClients: clientFieldsReady,
          fromIso: searchFrom ? getDayRangeIso(searchFrom).fromIso : undefined,
          toIso: searchTo ? getDayRangeIso(searchTo).toIso : undefined,
        })
      );
    } catch (error: any) {
      toast({
        title: "Search failed",
        description: error?.message || "Please try again.",
        variant: "destructive",
      });
    } finally {
      setSearching(false);
    }
  }, [searchQuery, searchFrom, searchTo, searchLimit, clientFieldsReady]);

  // Results follow the typing, a moment after the last key.
  useEffect(() => {
    const timer = setTimeout(runSearch, 300);
    return () => clearTimeout(timer);
  }, [runSearch]);

  const setRange = (from: string, to: string) => {
    setSearchFrom(from);
    setSearchTo(to);
  };

  const exportResults = async () => {
    const XLSX = await import("xlsx");
    const rows = results.map((sale) => ({
      Date: new Date(sale.soldAt).toLocaleString(),
      Product: sale.description,
      Client: sale.clientName || "Walk-in",
      Quantity: sale.quantity,
      Amount: sale.totalPrice,
      Cash: sale.amountPaidCash,
      MoMo: sale.amountPaidMomo,
      "Collected later": sale.collected || 0,
      Owing: owingOf(sale),
    }));
    const sheet = XLSX.utils.json_to_sheet(rows);
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, "Product sales");
    XLSX.writeFile(
      book,
      `product-sales-${searchFrom || "start"}-to-${searchTo || "now"}.xlsx`
    );
  };

  // Save / delete / collect refresh the days, the debts and the search.
  const refresh = useCallback(async () => {
    await load(selectedDate, daysShown);
    await runSearch();
  }, [load, selectedDate, daysShown, runSearch]);

  // --- edit a recorded sale, right in its row -----------------------------
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValues, setEditValues] = useState<EditValues>({
    name: "",
    client: "",
    quantity: "1",
    amount: "",
    cash: "",
    momo: "",
  });
  const [savingEdit, setSavingEdit] = useState(false);

  const saveEdit = async (sale: SaleRowData) => {
    const v = editValues;
    const newAmount = toNumber(v.amount);
    const newCash = toNumber(v.cash);
    const newMomo = toNumber(v.momo);
    if (!v.name.trim()) {
      toast({ title: "Choose the product", variant: "destructive" });
      return;
    }
    if (newAmount <= 0) {
      toast({ title: "Enter the amount", variant: "destructive" });
      return;
    }
    if (newCash + newMomo > newAmount + 0.5) {
      toast({
        title: "Paid more than the amount",
        description: "Check the cash and MoMo parts.",
        variant: "destructive",
      });
      return;
    }
    setSavingEdit(true);
    try {
      const editBuyer = v.client.trim();
      const match = editBuyer
        ? clients.find((c) => nameKey(c.name) === nameKey(editBuyer))
        : undefined;
      await updateExtraSale(sale.id, {
        description: v.name.trim(),
        category: categoryFor(v.name),
        quantity: Math.max(1, Math.round(Number(v.quantity) || 1)),
        totalPrice: newAmount,
        amountPaidCash: newCash,
        amountPaidMomo: newMomo,
        ...(clientFieldsReady
          ? {
              clientId: match?.id ?? null,
              clientName: match?.name ?? (editBuyer || null),
            }
          : {}),
      });
      setEditingId(null);
      await refresh();
      toast({ title: "Sale updated" });
    } catch (error: any) {
      toast({
        title: "Could not update the sale",
        description: error?.message || "Please try again.",
        variant: "destructive",
      });
    } finally {
      setSavingEdit(false);
    }
  };

  const editor: SaleEditor = {
    editingId,
    values: editValues,
    set: (patch) => setEditValues((v) => ({ ...v, ...patch })),
    start: (sale) => {
      setEditingId(sale.id);
      setEditValues({
        name: sale.description,
        client: sale.clientName || "",
        quantity: String(sale.quantity),
        amount: String(Math.round(sale.totalPrice)),
        cash: sale.amountPaidCash ? String(Math.round(sale.amountPaidCash)) : "",
        momo: sale.amountPaidMomo ? String(Math.round(sale.amountPaidMomo)) : "",
      });
    },
    cancel: () => setEditingId(null),
    save: saveEdit,
    saving: savingEdit,
  };

  // Every product and product-with-size, for the edit row's suggestions.
  const productOptions = useMemo(() => {
    if (!catalogReady) return PRODUCT_ITEM_NAMES;
    return PRODUCT_ITEM_NAMES.flatMap((name) => [
      name,
      ...sizesFor(name).map((s) => `${name} (${s.label})`),
    ]);
  }, [catalogReady]);

  // --- delete, after a confirmation ----------------------------------------
  const [pendingDelete, setPendingDelete] = useState<SaleRowData | null>(null);

  const confirmDelete = async () => {
    const sale = pendingDelete;
    setPendingDelete(null);
    if (!sale) return;
    try {
      await deleteExtraSale(sale.id);
      await refresh();
      toast({ title: "Sale deleted" });
    } catch (error: any) {
      toast({
        title: "Could not delete the sale",
        description: error?.message || "Please try again.",
        variant: "destructive",
      });
    }
  };

  // --- receipt -------------------------------------------------------------
  const [receiptSale, setReceiptSale] = useState<ProductSaleReceiptData | null>(
    null
  );
  const [downloadingReceipt, setDownloadingReceipt] = useState(false);

  const downloadReceipt = async (sale: ProductSaleReceiptData) => {
    setDownloadingReceipt(true);
    try {
      await generateProductSalePDF(sale);
      toast({ title: "Receipt downloaded" });
    } catch (error: any) {
      toast({
        title: "Could not create the receipt",
        description: error?.message || "Please try again.",
        variant: "destructive",
      });
    } finally {
      setDownloadingReceipt(false);
    }
  };

  // --- collecting money still owed -----------------------------------------
  // One sale, or all of a client's sales: the money pays the oldest first.
  const [collectTarget, setCollectTarget] = useState<{
    title: string;
    sales: UnpaidExtraSale[];
  } | null>(null);
  const [collectAmount, setCollectAmount] = useState("");
  const [collectMethod, setCollectMethod] = useState<"CASH" | "MOMO">("CASH");
  const [savingCollect, setSavingCollect] = useState(false);
  const collectOwed =
    collectTarget?.sales.reduce((sum, s) => sum + s.balance, 0) || 0;

  const openCollect = (title: string, sales: UnpaidExtraSale[]) => {
    const ordered = [...sales].sort((a, b) => a.soldAt.localeCompare(b.soldAt));
    setCollectTarget({ title, sales: ordered });
    setCollectAmount(
      String(Math.round(ordered.reduce((sum, s) => sum + s.balance, 0)))
    );
    setCollectMethod("CASH");
  };

  const collectSale = (sale: SaleRowData) => {
    const owed = unpaid.find((u) => u.id === sale.id);
    if (owed) openCollect(`${owed.description} × ${owed.quantity}`, [owed]);
  };

  const submitCollect = async () => {
    if (!collectTarget) return;
    const value = toNumber(collectAmount);
    if (value <= 0) {
      toast({ title: "Enter the amount received", variant: "destructive" });
      return;
    }
    if (value > collectOwed + 0.5) {
      toast({
        title: "That is more than they owe",
        description: `Only ${formatCurrency(collectOwed)} is still owed.`,
        variant: "destructive",
      });
      return;
    }
    setSavingCollect(true);
    try {
      let left = value;
      for (const sale of collectTarget.sales) {
        if (left <= 0.5) break;
        const pay = Math.min(left, sale.balance);
        await addExtraSalePayment({
          extraSaleId: sale.id,
          amount: pay,
          method: collectMethod,
          paidAt: soldAtFor(selectedDate),
        });
        left -= pay;
      }
      setCollectTarget(null);
      await refresh();
      toast({ title: `${formatCurrency(value)} collected` });
    } catch (error: any) {
      toast({
        title: "Could not save the payment",
        description: error?.message || "Please try again.",
        variant: "destructive",
      });
    } finally {
      setSavingCollect(false);
    }
  };

  const today = getLocalDateString();
  const isToday = selectedDate === today;

  return (
    <div className="min-h-screen bg-background">
      <datalist id={PRODUCT_OPTIONS_ID}>
        {productOptions.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>

      {/* --- header --------------------------------------------------------- */}
      <div className="container mx-auto flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold">Products</h1>
          <p className="text-sm text-muted-foreground">
            Product invoices for known clients — cash, MoMo, or on credit.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/items">
            <Button variant="ghost" size="sm">
              <Tag className="mr-2 h-4 w-4" /> Item list &amp; sizes
            </Button>
          </Link>
          <Button size="sm" variant="action" onClick={() => setPageTab("new")}>
            <FilePlus className="mr-2 h-4 w-4" /> New product invoice
          </Button>
        </div>
      </div>

      <div className="container mx-auto px-4 pb-10">
        <Tabs value={pageTab} onValueChange={(v) => setPageTab(v as PageTab)}>
          <TabsList className="mb-4 h-auto flex-wrap">
            <TabsTrigger id="tab-new" value="new">New invoice</TabsTrigger>
            <TabsTrigger id="tab-invoices" value="invoices">Invoices</TabsTrigger>
            <TabsTrigger id="tab-daily" value="daily">Daily sales &amp; debts</TabsTrigger>
            <TabsTrigger id="tab-report" value="report">Report</TabsTrigger>
            <TabsTrigger id="tab-stock" value="stock">Stock</TabsTrigger>
          </TabsList>

          <TabsContent id="new" value="new" forceMount className="data-[state=inactive]:hidden">
            <div className="mx-auto max-w-4xl">
              <ProductInvoiceForm
                clients={clients}
                catalogReady={catalogReady}
                debtFor={debtFor}
                onClientSaved={saveClientLocally}
                onSaved={async (invoice, phone) => {
                  setReceiptSale(receiptOf(invoice, phone));
                  setPageTab("invoices");
                  setReloadToken((n) => n + 1);
                  await refresh();
                }}
              />
            </div>
          </TabsContent>

          <TabsContent id="invoices" value="invoices">
            <ProductInvoiceList
              clients={clients}
              catalogReady={catalogReady}
              reloadToken={reloadToken}
              debtFor={debtFor}
              onClientSaved={saveClientLocally}
              onChanged={() => {
                setReloadToken((n) => n + 1);
                refresh();
              }}
            />
          </TabsContent>

          <TabsContent id="report" value="report">
            <ProductReport />
          </TabsContent>

          <TabsContent id="daily" value="daily">
            <div className="mb-4 flex flex-wrap items-center justify-end gap-2">
          <Button
            variant={isToday ? "default" : "outline"}
            size="sm"
            onClick={() => setSelectedDate(today)}
          >
            Today
          </Button>
          <Input
            type="date"
            value={selectedDate}
            max={today}
            onChange={(event) =>
              event.target.value && setSelectedDate(event.target.value)
            }
            className="w-40"
            title="The day sales are recorded on"
          />
          <Button
            variant="outline"
            size="icon"
            onClick={refresh}
            disabled={loading}
            title="Refresh"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </Button>
        </div>
            {!isToday && (
              <p className="mb-3 rounded border border-amber-300 bg-amber-50 p-2 text-sm text-amber-800">
                Showing <strong>{dayLabel(selectedDate)}</strong>, not today.
              </p>
            )}
          {/* --- records ------------------------------------------------------ */}
          <div className="min-w-0">
            <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
              <Stat
                label={isToday ? "Sold today" : "Sold that day"}
                value={formatCurrency(dayTotals.total)}
              />
              <Stat label="Cash" value={formatCurrency(dayTotals.cash)} />
              <Stat label="MoMo" value={formatCurrency(dayTotals.momo)} />
              <Stat
                label="Owed by everyone"
                value={formatCurrency(totalOwed)}
                tone="red"
              />
            </div>

            <Tabs defaultValue="days">
              <TabsList className="mb-3">
                <TabsTrigger value="days">By day</TabsTrigger>
                <TabsTrigger value="owing">
                  Who owes us
                  {debtors.length > 0 && (
                    <span className="ml-2 rounded-full bg-red-600 px-1.5 text-xs text-white">
                      {debtors.length}
                    </span>
                  )}
                </TabsTrigger>
                <TabsTrigger value="search">Search</TabsTrigger>
              </TabsList>

              {/* by day */}
              <TabsContent value="days" className="space-y-3">
                {dayGroups.map(({ ymd, sales }, index) => {
                  const open = openDays[ymd] ?? index < 2;
                  const t = totalsOf(sales);
                  return (
                    <div key={ymd} className="rounded-lg border">
                      <button
                        type="button"
                        onClick={() =>
                          setOpenDays((d) => ({ ...d, [ymd]: !open }))
                        }
                        className="flex w-full flex-wrap items-center justify-between gap-2 px-3 py-2 text-left hover:bg-muted/40"
                      >
                        <span className="flex items-center gap-2 font-semibold">
                          {open ? (
                            <ChevronDown className="h-4 w-4" />
                          ) : (
                            <ChevronRight className="h-4 w-4" />
                          )}
                          {dayLabel(ymd)}
                        </span>
                        <span className="text-sm text-muted-foreground">
                          {sales.length} sale(s) ·{" "}
                          <span className="font-semibold text-foreground">
                            {formatCurrency(t.total)}
                          </span>
                          {t.owing > 0 && (
                            <span className="text-red-600">
                              {" "}
                              · owing {formatCurrency(t.owing)}
                            </span>
                          )}
                        </span>
                      </button>
                      {open && (
                        <div className="border-t p-2">
                          <SaleTable
                            sales={sales}
                            editor={editor}
                            emptyText="Nothing sold on this day."
                            showTime
                            showCollected={sales.some((s) => s.collected)}
                            onOpen={setReceiptSale}
                            onDelete={setPendingDelete}
                            onCollect={collectSale}
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
                <div className="text-center">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setDaysShown((n) => n + 3)}
                    disabled={loading}
                  >
                    Show 3 earlier days
                  </Button>
                </div>
              </TabsContent>

              {/* who owes us */}
              <TabsContent value="owing">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm text-muted-foreground">
                    {debtors.length} client(s) owe{" "}
                    <span className="font-semibold text-red-600">
                      {formatCurrency(totalOwed)}
                    </span>
                    . Sales under the same name are added together.
                  </p>
                  <div className="relative w-full sm:w-60">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      value={debtorQuery}
                      onChange={(event) => setDebtorQuery(event.target.value)}
                      placeholder="Find a client"
                      className="pl-8"
                    />
                  </div>
                </div>
                {visibleDebtors.length === 0 ? (
                  <p className="rounded-lg border p-4 text-sm text-muted-foreground">
                    {debtors.length === 0
                      ? "Nobody owes the shop for products. 🎉"
                      : "No client matches this search."}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {visibleDebtors.map((debtor) => {
                      const open = openDebtor === debtor.key;
                      const age = daysAgo(debtor.oldest);
                      return (
                        <div key={debtor.key} className="rounded-lg border">
                          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                            <button
                              type="button"
                              onClick={() =>
                                setOpenDebtor(open ? null : debtor.key)
                              }
                              className="flex min-w-0 flex-1 items-center gap-2 text-left"
                            >
                              {open ? (
                                <ChevronDown className="h-4 w-4 shrink-0" />
                              ) : (
                                <ChevronRight className="h-4 w-4 shrink-0" />
                              )}
                              <span className="min-w-0">
                                <span className="block truncate font-semibold">
                                  {debtor.name}
                                </span>
                                <span className="block text-xs text-muted-foreground">
                                  {debtor.phone ? `${debtor.phone} · ` : ""}
                                  {debtor.sales.length} sale(s) · oldest{" "}
                                  <span
                                    className={
                                      age > 30
                                        ? "font-semibold text-red-600"
                                        : age > 7
                                          ? "font-semibold text-amber-700"
                                          : ""
                                    }
                                  >
                                    {age === 0 ? "today" : `${age} day(s) ago`}
                                  </span>
                                </span>
                              </span>
                            </button>
                            <span className="text-lg font-bold tabular-nums text-red-600">
                              {formatCurrency(debtor.owed)}
                            </span>
                            <Button
                              size="sm"
                              onClick={() => openCollect(debtor.name, debtor.sales)}
                            >
                              Collect
                            </Button>
                          </div>
                          {open && (
                            <div className="border-t p-2">
                              <SaleTable
                                sales={debtor.sales}
                                editor={editor}
                                emptyText=""
                                showDate
                                showCollected
                                onOpen={setReceiptSale}
                                onDelete={setPendingDelete}
                                onCollect={collectSale}
                              />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </TabsContent>

              {/* search */}
              <TabsContent value="search">
                <div className="mb-3 grid gap-2 sm:grid-cols-[1fr_auto_auto]">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      value={searchQuery}
                      onChange={(event) => setSearchQuery(event.target.value)}
                      placeholder={
                        clientFieldsReady
                          ? "Product or client name"
                          : "Product name"
                      }
                      className="pl-8"
                    />
                  </div>
                  <Input
                    type="date"
                    value={searchFrom}
                    onChange={(event) => setSearchFrom(event.target.value)}
                    title="From"
                    className="sm:w-40"
                  />
                  <Input
                    type="date"
                    value={searchTo}
                    onChange={(event) => setSearchTo(event.target.value)}
                    title="To"
                    className="sm:w-40"
                  />
                </div>
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  <Button size="sm" variant="outline" onClick={() => setRange(today, today)}>
                    Today
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setRange(addDaysYmd(today, -1), addDaysYmd(today, -1))
                    }
                  >
                    Yesterday
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setRange(addDaysYmd(today, -6), today)}
                  >
                    Last 7 days
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setRange(`${today.slice(0, 8)}01`, today)}
                  >
                    This month
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setRange("", "")}>
                    Any date
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="ml-auto"
                    onClick={exportResults}
                    disabled={results.length === 0}
                  >
                    <FileSpreadsheet className="mr-2 h-4 w-4" /> Excel
                  </Button>
                </div>
                <p className="mb-2 text-xs text-muted-foreground">
                  {searching
                    ? "Searching..."
                    : `${results.length} sale(s)${
                        results.length >= searchLimit ? " (newest shown)" : ""
                      }`}
                </p>
                <SaleTable
                  sales={results}
                  editor={editor}
                  emptyText="No sales match."
                  showDate
                  showCollected
                  onOpen={setReceiptSale}
                  onDelete={setPendingDelete}
                  onCollect={collectSale}
                />
                {results.length >= searchLimit && (
                  <div className="mt-2 text-center">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setSearchLimit((n) => n + 100)}
                      disabled={searching}
                    >
                      Show older sales
                    </Button>
                  </div>
                )}
              </TabsContent>
            </Tabs>
          </div>
          </TabsContent>

          <TabsContent id="stock" value="stock">
            <ProductStock embedded />
          </TabsContent>
        </Tabs>
      </div>

      {/* --- collect dialog -------------------------------------------------- */}
      <Dialog
        open={Boolean(collectTarget)}
        onOpenChange={(open) => !open && setCollectTarget(null)}
      >
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Collect from {collectTarget?.title}</DialogTitle>
            <DialogDescription>
              Owing {formatCurrency(collectOwed)}
              {(collectTarget?.sales.length || 0) > 1
                ? ` on ${collectTarget?.sales.length} sales — the oldest is paid first.`
                : "."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label htmlFor="collect-amount">Amount received</Label>
              <CurrencyInput
                id="collect-amount"
                value={collectAmount}
                onChange={setCollectAmount}
              />
            </div>
            <div>
              <Label>Received on</Label>
              <div className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={collectMethod === "CASH" ? "default" : "outline"}
                  onClick={() => setCollectMethod("CASH")}
                >
                  Cash
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={collectMethod === "MOMO" ? "default" : "outline"}
                  onClick={() => setCollectMethod("MOMO")}
                >
                  MoMo
                </Button>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              Shows on the daily report page 2 for {dayLabel(selectedDate)}.
            </p>
          </div>
          <DialogFooter>
            <Button onClick={submitCollect} disabled={savingCollect}>
              {savingCollect ? "Saving..." : "Save payment"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* --- delete confirmation ---------------------------------------------- */}
      <AlertDialog
        open={Boolean(pendingDelete)}
        onOpenChange={(open) => !open && setPendingDelete(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this sale?</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDelete
                ? `${pendingDelete.description} × ${pendingDelete.quantity} — ${formatCurrency(
                    pendingDelete.totalPrice
                  )} (${pendingDelete.clientName || "Walk-in"}). This can't be undone.`
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmDelete}
              className="bg-red-600 hover:bg-red-700"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* --- receipt -------------------------------------------------------- */}
      <Dialog
        open={Boolean(receiptSale)}
        onOpenChange={(open) => !open && setReceiptSale(null)}
      >
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Receipt</DialogTitle>
            <DialogDescription>
              {receiptSale
                ? `${receiptSale.description} × ${receiptSale.quantity} · ${
                    receiptSale.clientName || "Walk-in customer"
                  }`
                : ""}
            </DialogDescription>
          </DialogHeader>
          {receiptSale && (
            <div className="max-h-[60vh] overflow-auto rounded-md border bg-white p-2">
              <div style={{ zoom: 0.62 }}>
                <ProductSaleReceipt sale={receiptSale} />
              </div>
            </div>
          )}
          <DialogFooter className="gap-2 sm:justify-between">
            <p className="text-xs text-muted-foreground">
              A4 PDF named receipt-{receiptSale?.id.slice(0, 8)} …
            </p>
            <Button
              onClick={() => receiptSale && downloadReceipt(receiptSale)}
              disabled={downloadingReceipt || !receiptSale}
            >
              <Download className="mr-2 h-4 w-4" />
              {downloadingReceipt ? "Preparing..." : "Download PDF"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
