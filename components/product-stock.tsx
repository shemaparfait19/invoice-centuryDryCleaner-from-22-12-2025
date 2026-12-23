"use client";

// Product stock: what was made or received, what was sold, and what should
// be on the shelf — per product AND size (a Box and a 1L are different stock).
// Used on /stock and as the "Stock" tab of the products page.

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Edit, PackagePlus, RefreshCw, Search, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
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
import { toast } from "@/hooks/use-toast";
import { formatCurrency, getLocalDateString } from "@/lib/utils";
import { loadItemCatalog, sizesFor } from "@/lib/item-catalog-db";
import { ProductPicker } from "@/components/product-sales/product-picker";
import { SizeIcon } from "@/components/size-icon";
import {
  PRODUCT_STOCK_SQL,
  addProduction,
  deleteProduction,
  fetchProduction,
  fetchStock,
  splitStockName,
  stockName,
  updateProduction,
  type ProductionRecord,
  type StockRow,
  type UntrackedSale,
} from "@/lib/product-stock";

const LOW = 5;
type Filter = "all" | "low" | "out";

const shortDate = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
    : "—";

const noonOf = (ymd: string) => new Date(`${ymd}T12:00:00`).toISOString();
const ymdOf = (iso: string) => {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

const priceOf = (row: { product: string; size: string | null }) =>
  row.size ? sizesFor(row.product).find((s) => s.label === row.size)?.price ?? null : null;

function statusOf(closing: number) {
  if (closing < 0) return { label: "Check count", tone: "danger" as const };
  if (closing === 0) return { label: "Out of stock", tone: "danger" as const };
  if (closing <= LOW) return { label: "Low", tone: "warning" as const };
  return { label: "OK", tone: "success" as const };
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-lg border bg-card p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`text-lg font-bold tabular-nums ${tone || ""}`}>{value}</p>
    </div>
  );
}

// Product picker + size chips, shared by "add stock" and the edit dialog.
function ProductSizeField({
  product,
  size,
  onProduct,
  onSize,
}: {
  product: string;
  size: string | null;
  onProduct: (name: string) => void;
  onSize: (size: string | null) => void;
}) {
  const sizes = product ? sizesFor(product) : [];
  return (
    <div>
      <ProductPicker value={product} onPick={onProduct} />
      {product && sizes.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {sizes.map((s) => (
            <Button
              key={s.label}
              type="button"
              size="sm"
              variant={size === s.label ? "default" : "outline"}
              onClick={() => onSize(s.label)}
              className="h-9 gap-1.5 px-3"
            >
              <SizeIcon label={s.label} className="h-4 w-4 shrink-0" />
              {s.label}
            </Button>
          ))}
          <Button
            type="button"
            size="sm"
            variant={size === null ? "secondary" : "ghost"}
            onClick={() => onSize(null)}
          >
            No size
          </Button>
        </div>
      )}
    </div>
  );
}

export function ProductStock({ embedded = false }: { embedded?: boolean }) {
  const today = getLocalDateString();
  const [day, setDay] = useState(today);
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(true);
  const [stock, setStock] = useState<StockRow[]>([]);
  const [untracked, setUntracked] = useState<UntrackedSale[]>([]);
  const [production, setProduction] = useState<ProductionRecord[]>([]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [historyQuery, setHistoryQuery] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      await loadItemCatalog();
      const [stockResult, made] = await Promise.all([fetchStock(day), fetchProduction()]);
      setReady(stockResult.ready);
      setStock(stockResult.rows);
      setUntracked(stockResult.untracked);
      setProduction((made || []).slice().reverse());
    } catch (error: any) {
      toast({
        title: "Failed to load stock",
        description: error?.message || "Please try again.",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  }, [day]);

  useEffect(() => {
    load();
  }, [load]);

  // --- add stock ------------------------------------------------------------
  const [product, setProduct] = useState("");
  const [size, setSize] = useState<string | null>(null);
  const [quantity, setQuantity] = useState("");
  const [madeDate, setMadeDate] = useState(today);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const isFirst =
    product !== "" &&
    !stock.some((r) => r.name.toLowerCase() === stockName(product, size).toLowerCase());

  const save = async () => {
    const qty = Number(quantity);
    if (!product) {
      toast({ title: "Pick a product", variant: "destructive" });
      return;
    }
    if (!Number.isInteger(qty) || qty <= 0) {
      toast({ title: "Enter how many", variant: "destructive" });
      return;
    }
    if (sizesFor(product).length > 0 && size === null && isFirst) {
      // Allowed, but make sure it's on purpose: sales with a size won't count.
      if (!window.confirm(`Add ${product} with no size? Sales of ${product} (Box, 5L…) are counted per size.`)) return;
    }
    setSaving(true);
    try {
      const name = stockName(product, size);
      await addProduction({
        madeAt: noonOf(madeDate),
        productName: name,
        quantity: qty,
        note: note || (isFirst ? "Opening stock" : ""),
      });
      toast({ title: `${qty} × ${name} added to stock` });
      setQuantity("");
      setNote("");
      await load();
    } catch (error: any) {
      toast({
        title: "Not saved — your entries are kept",
        description: error?.message || "Please try again.",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  // --- edit / delete a stock entry -------------------------------------------
  const [editing, setEditing] = useState<ProductionRecord | null>(null);
  const [edit, setEdit] = useState({ product: "", size: null as string | null, qty: "", date: today, note: "" });
  const [savingEdit, setSavingEdit] = useState(false);
  const openEdit = (r: ProductionRecord) => {
    const { product: p, size: s } = splitStockName(r.productName);
    setEdit({ product: p, size: s, qty: String(r.quantity), date: ymdOf(r.madeAt), note: r.note || "" });
    setEditing(r);
  };
  const saveEdit = async () => {
    if (!editing) return;
    const qty = Number(edit.qty);
    if (!edit.product || !Number.isInteger(qty) || qty <= 0) {
      toast({ title: "Pick the product and enter how many", variant: "destructive" });
      return;
    }
    setSavingEdit(true);
    try {
      await updateProduction(editing, {
        madeAt: ymdOf(editing.madeAt) === edit.date ? editing.madeAt : noonOf(edit.date),
        productName: stockName(edit.product, edit.size),
        quantity: qty,
        note: edit.note || null,
      });
      toast({ title: "Stock entry updated", description: "The old version is in the activity log." });
      setEditing(null);
      await load();
    } catch (error: any) {
      toast({ title: "Not saved", description: error?.message, variant: "destructive" });
    } finally {
      setSavingEdit(false);
    }
  };

  const [deleting, setDeleting] = useState<ProductionRecord | null>(null);
  const confirmDelete = async () => {
    if (!deleting) return;
    try {
      await deleteProduction(deleting);
      toast({ title: "Stock entry deleted", description: "A copy is kept in the activity log." });
      setDeleting(null);
      await load();
    } catch (error: any) {
      toast({ title: "Not deleted", description: error?.message, variant: "destructive" });
    }
  };

  // --- figures ----------------------------------------------------------------
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return stock.filter(
      (r) =>
        (!q || r.name.toLowerCase().includes(q)) &&
        (filter === "all" ||
          (filter === "out" && r.closing <= 0) ||
          (filter === "low" && r.closing > 0 && r.closing <= LOW))
    );
  }, [stock, query, filter]);

  const summary = useMemo(() => {
    let units = 0;
    let value = 0;
    let unpriced = 0;
    for (const r of stock) {
      units += Math.max(0, r.closing);
      const price = priceOf(r);
      if (price) value += Math.max(0, r.closing) * price;
      else if (r.closing > 0) unpriced++;
    }
    return {
      units,
      value,
      unpriced,
      low: stock.filter((r) => r.closing > 0 && r.closing <= LOW).length,
      out: stock.filter((r) => r.closing <= 0).length,
      madeToday: stock.reduce((s, r) => s + r.made, 0),
      soldToday: stock.reduce((s, r) => s + r.sold, 0),
    };
  }, [stock]);

  const history = useMemo(() => {
    const q = historyQuery.trim().toLowerCase();
    return production.filter((r) => !q || r.productName.toLowerCase().includes(q) || (r.note || "").toLowerCase().includes(q));
  }, [production, historyQuery]);

  const isToday = day === today;
  const cell = "border-b px-3 py-2";

  return (
    <div className={embedded ? "" : "min-h-screen bg-background"}>
      <div
        className={`flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between ${
          embedded ? "mb-4" : "container mx-auto px-4 py-4"
        }`}
      >
        <div>
          <h1 className={embedded ? "text-lg font-semibold" : "text-xl font-bold"}>Product stock</h1>
          <p className="text-sm text-muted-foreground">
            Made or received, sold, and what should be on the shelf — per product and size.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant={isToday ? "default" : "outline"} size="sm" onClick={() => setDay(today)}>
            Today
          </Button>
          <Input
            type="date"
            value={day}
            max={today}
            onChange={(e) => e.target.value && setDay(e.target.value)}
            className="w-40"
            title="Stock at the end of this day"
          />
          <Button variant="outline" size="icon" onClick={load} disabled={loading} title="Refresh">
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </Button>
        </div>
      </div>

      <div className={embedded ? "" : "container mx-auto px-4 pb-10"}>
        {!ready && (
          <div className="mb-6 rounded-lg border border-amber-500 bg-amber-50 p-4 text-sm text-amber-900">
            Stock is not set up yet. Run <code>{PRODUCT_STOCK_SQL}</code> once in the Supabase SQL
            editor, then press Refresh.
          </div>
        )}

        {/* summary */}
        <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
          <Stat label="Products tracked" value={String(stock.length)} />
          <Stat label="Units in stock" value={String(summary.units)} />
          <Stat
            label={summary.unpriced ? `Stock value (${summary.unpriced} without price)` : "Stock value"}
            value={formatCurrency(summary.value)}
          />
          <Stat label={isToday ? "Added today" : "Added that day"} value={String(summary.madeToday)} />
          <Stat label={isToday ? "Sold today" : "Sold that day"} value={String(summary.soldToday)} />
          <Stat
            label="Low / out of stock"
            value={`${summary.low} / ${summary.out}`}
            tone={summary.low + summary.out > 0 ? "text-red-600" : ""}
          />
        </div>

        {/* add stock */}
        <div className="mb-6 rounded-xl border bg-card p-4">
          <p className="mb-3 flex items-center gap-2 font-semibold">
            <PackagePlus className="h-4 w-4" /> Add stock (made or received)
          </p>
          <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_8rem_11rem]">
            <div>
              <Label>Product and size</Label>
              <ProductSizeField
                product={product}
                size={size}
                onProduct={(p) => {
                  setProduct(p);
                  setSize(null);
                }}
                onSize={setSize}
              />
              <p className="mt-1 text-xs text-muted-foreground">
                Missing a product or size? Add it on{" "}
                <Link href="/items" className="text-primary underline">
                  Item list &amp; sizes
                </Link>
                .
              </p>
            </div>
            <div>
              <Label htmlFor="stock-qty">How many</Label>
              <Input
                id="stock-qty"
                value={quantity}
                inputMode="numeric"
                placeholder="0"
                onChange={(e) => setQuantity(e.target.value.replace(/[^0-9]/g, ""))}
              />
            </div>
            <div>
              <Label htmlFor="stock-date">Date</Label>
              <Input
                id="stock-date"
                type="date"
                value={madeDate}
                max={today}
                onChange={(e) => e.target.value && setMadeDate(e.target.value)}
              />
            </div>
          </div>
          <div className="mt-3">
            <Label htmlFor="stock-note">Note (optional)</Label>
            <Input
              id="stock-note"
              value={note}
              placeholder={isFirst ? "Opening stock" : "e.g. batch from the factory"}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          {product && (
            <p className="mt-2 text-sm text-muted-foreground">
              {isFirst
                ? `First entry for ${stockName(product, size)} — it becomes its opening stock.`
                : `Adds to ${stockName(product, size)}.`}
            </p>
          )}
          <Button variant="action" className="mt-3" onClick={save} disabled={saving || !ready}>
            {saving ? "Saving..." : "Add to stock"}
          </Button>
        </div>

        {/* stock table */}
        <div className="mb-6 rounded-xl border bg-card">
          <div className="flex flex-col gap-3 border-b px-4 py-3 md:flex-row md:items-center md:justify-between">
            <p className="font-semibold">
              {isToday ? "In stock now" : `In stock at the end of ${shortDate(noonOf(day))}`}
            </p>
            <div className="flex flex-wrap gap-2">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Find a product"
                  className="w-52 pl-9"
                />
              </div>
              {(["all", "low", "out"] as Filter[]).map((f) => (
                <Button
                  key={f}
                  size="sm"
                  variant={filter === f ? "default" : "outline"}
                  onClick={() => setFilter(f)}
                >
                  {f === "all" ? "All" : f === "low" ? "Low" : "Out"}
                </Button>
              ))}
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr>
                  <th className={cell}>Product</th>
                  <th className={cell}>Size</th>
                  <th className={`${cell} text-right`}>Opening</th>
                  <th className={`${cell} text-right`}>Added</th>
                  <th className={`${cell} text-right`}>Sold</th>
                  <th className={`${cell} text-right`}>In stock</th>
                  <th className={`${cell} text-right`}>Unit price</th>
                  <th className={`${cell} text-right`}>Value</th>
                  <th className={cell}>Last added</th>
                  <th className={cell}>Last sold</th>
                  <th className={cell}>Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr>
                    <td className={`${cell} py-8 text-center text-muted-foreground`} colSpan={11}>
                      {loading
                        ? "Loading…"
                        : stock.length === 0
                          ? "No stock recorded yet. Add each product's opening count above."
                          : "No product matches."}
                    </td>
                  </tr>
                ) : (
                  rows.map((r) => {
                    const price = priceOf(r);
                    const st = statusOf(r.closing);
                    return (
                      <tr key={r.name} className="hover:bg-muted/30">
                        <td className={`${cell} font-medium`}>{r.product}</td>
                        <td className={cell}>
                          {r.size ? (
                            <span className="inline-flex items-center gap-1.5">
                              <SizeIcon label={r.size} className="h-4 w-4 text-muted-foreground" />
                              {r.size}
                            </span>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className={`${cell} text-right tabular-nums`}>{r.opening}</td>
                        <td className={`${cell} text-right tabular-nums text-success`}>
                          {r.made ? `+${r.made}` : 0}
                        </td>
                        <td className={`${cell} text-right tabular-nums text-destructive`}>
                          {r.sold ? `−${r.sold}` : 0}
                        </td>
                        <td
                          className={`${cell} text-right text-base font-bold tabular-nums ${
                            r.closing < 0 ? "text-red-600" : ""
                          }`}
                        >
                          {r.closing}
                        </td>
                        <td className={`${cell} text-right tabular-nums`}>
                          {price ? formatCurrency(price) : "—"}
                        </td>
                        <td className={`${cell} text-right tabular-nums`}>
                          {price ? formatCurrency(Math.max(0, r.closing) * price) : "—"}
                        </td>
                        <td className={`${cell} whitespace-nowrap`}>{shortDate(r.lastMadeAt)}</td>
                        <td className={`${cell} whitespace-nowrap`}>{shortDate(r.lastSoldAt)}</td>
                        <td className={cell}>
                          <Badge variant={st.tone}>{st.label}</Badge>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          <p className="px-4 py-2 text-xs text-muted-foreground">
            Opening = stock before {isToday ? "today" : "that day"}; Added and Sold are for{" "}
            {isToday ? "today" : "that day"}. Low means {LOW} or fewer. “Check count” means more was
            sold than recorded — a stock entry is missing or a sale used another name.
          </p>
        </div>

        {/* sold but not tracked */}
        {untracked.length > 0 && (
          <div className="mb-6 rounded-xl border border-amber-300 bg-amber-50/60 p-4">
            <p className="font-semibold text-amber-900">
              Sold but not in stock ({untracked.length})
            </p>
            <p className="mb-2 text-xs text-amber-900/80">
              These products were sold but have no stock entry, so they are not counted above. Add
              their opening stock to track them.
            </p>
            <div className="flex flex-wrap gap-2">
              {untracked.map((u) => (
                <button
                  key={u.name}
                  type="button"
                  onClick={() => {
                    const { product: p, size: s } = splitStockName(u.name);
                    setProduct(p);
                    setSize(s);
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                  className="rounded-full border border-amber-300 bg-white px-3 py-1 text-xs hover:bg-amber-100"
                  title={`Last sold ${shortDate(u.lastSoldAt)} — click to add stock`}
                >
                  {u.name} · {u.quantity} sold
                </button>
              ))}
            </div>
          </div>
        )}

        {/* history */}
        <div className="rounded-xl border bg-card">
          <div className="flex flex-col gap-3 border-b px-4 py-3 md:flex-row md:items-center md:justify-between">
            <p className="font-semibold">Stock entries ({history.length})</p>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={historyQuery}
                onChange={(e) => setHistoryQuery(e.target.value)}
                placeholder="Search entries"
                className="w-52 pl-9"
              />
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr>
                  <th className={cell}>Date</th>
                  <th className={cell}>Product</th>
                  <th className={`${cell} text-right`}>Quantity</th>
                  <th className={cell}>Note</th>
                  <th className={cell}>By</th>
                  <th className={cell} />
                </tr>
              </thead>
              <tbody>
                {history.length === 0 ? (
                  <tr>
                    <td className={`${cell} py-6 text-center text-muted-foreground`} colSpan={6}>
                      No stock entries yet.
                    </td>
                  </tr>
                ) : (
                  history.map((r) => (
                    <tr key={r.id} className="hover:bg-muted/30">
                      <td className={`${cell} whitespace-nowrap`}>{shortDate(r.madeAt)}</td>
                      <td className={cell}>{r.productName}</td>
                      <td className={`${cell} text-right font-semibold tabular-nums`}>+{r.quantity}</td>
                      <td className={cell}>{r.note || "—"}</td>
                      <td className={cell}>{r.createdBy || "—"}</td>
                      <td className={`${cell} whitespace-nowrap text-right`}>
                        <Button variant="ghost" size="icon" onClick={() => openEdit(r)} title="Edit">
                          <Edit className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="text-destructive hover:bg-destructive-soft"
                          onClick={() => setDeleting(r)}
                          title="Delete"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* edit dialog */}
      <Dialog open={Boolean(editing)} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Edit stock entry</DialogTitle>
            <DialogDescription>The old version is kept in the activity log.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label>Product and size</Label>
              <ProductSizeField
                product={edit.product}
                size={edit.size}
                onProduct={(p) => setEdit((e) => ({ ...e, product: p, size: null }))}
                onSize={(s) => setEdit((e) => ({ ...e, size: s }))}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>How many</Label>
                <Input
                  value={edit.qty}
                  inputMode="numeric"
                  onChange={(ev) => setEdit((e) => ({ ...e, qty: ev.target.value.replace(/[^0-9]/g, "") }))}
                />
              </div>
              <div>
                <Label>Date</Label>
                <Input
                  type="date"
                  value={edit.date}
                  max={today}
                  onChange={(ev) => ev.target.value && setEdit((e) => ({ ...e, date: ev.target.value }))}
                />
              </div>
            </div>
            <div>
              <Label>Note</Label>
              <Input value={edit.note} onChange={(ev) => setEdit((e) => ({ ...e, note: ev.target.value }))} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button onClick={saveEdit} disabled={savingEdit}>
              {savingEdit ? "Saving..." : "Save changes"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={Boolean(deleting)} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this stock entry?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleting
                ? `${deleting.quantity} × ${deleting.productName} on ${shortDate(deleting.madeAt)}. The stock count drops by ${deleting.quantity}. A copy is kept in the activity log.`
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
