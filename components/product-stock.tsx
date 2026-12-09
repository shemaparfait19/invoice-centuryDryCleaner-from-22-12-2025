"use client";

// Stock route: record what the shop MAKES, and see what is left.
// Stock = made - sold. Sales (including to an internal client such as
// "Dry cleaning") are recorded on /products and leave stock automatically.

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RefreshCw, Trash2 } from "lucide-react";
import { toast } from "@/hooks/use-toast";
import { getLocalDateString } from "@/lib/utils";
import { PRODUCT_ITEM_NAMES } from "@/lib/item-catalog";
import { loadItemCatalog } from "@/lib/item-catalog-db";
import {
  PRODUCT_STOCK_SQL,
  addProduction,
  deleteProduction,
  fetchProduction,
  fetchStock,
  type ProductionRecord,
  type StockRow,
} from "@/lib/product-stock";

export function ProductStock() {
  const [names, setNames] = useState<string[]>([]);
  const [product, setProduct] = useState("");
  const [quantity, setQuantity] = useState("");
  const [madeDate, setMadeDate] = useState(getLocalDateString());
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(true);
  const [stock, setStock] = useState<StockRow[]>([]);
  const [production, setProduction] = useState<ProductionRecord[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      await loadItemCatalog();
      const list = [...PRODUCT_ITEM_NAMES];
      setNames(list);
      setProduct((current) => current || list[0] || "");
      const [stockResult, made] = await Promise.all([
        fetchStock(),
        fetchProduction(),
      ]);
      setReady(stockResult.ready);
      setStock(stockResult.rows);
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
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const save = async () => {
    const qty = Number(quantity);
    if (!product) {
      toast({ title: "Pick a product", variant: "destructive" });
      return;
    }
    if (!Number.isInteger(qty) || qty <= 0) {
      toast({ title: "Enter how many were made", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      // Noon local time keeps the day correct whatever the time zone.
      await addProduction({
        madeAt: new Date(`${madeDate}T12:00:00`).toISOString(),
        productName: product,
        quantity: qty,
        note,
      });
      toast({ title: `${qty} × ${product} added to stock` });
      setQuantity("");
      setNote("");
      await load();
    } catch (error: any) {
      toast({
        title: "Could not save",
        description: error?.message || "Please try again.",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const remove = async (record: ProductionRecord) => {
    if (!window.confirm(`Delete ${record.quantity} × ${record.productName}?`)) {
      return;
    }
    try {
      await deleteProduction(record.id);
      await load();
    } catch (error: any) {
      toast({
        title: "Could not delete",
        description: error?.message || "Please try again.",
        variant: "destructive",
      });
    }
  };

  const totals = useMemo(
    () =>
      stock.reduce(
        (sum, row) => ({
          made: sum.made + row.made,
          sold: sum.sold + row.sold,
          closing: sum.closing + row.closing,
        }),
        { made: 0, sold: 0, closing: 0 }
      ),
    [stock]
  );

  const cell = "border border-border px-2 py-1";

  return (
    <div className="min-h-screen bg-background">
      <div className="container mx-auto flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold">Product stock</h1>
          <p className="text-sm text-muted-foreground">
            What was made, what was sold, and what should be on the shelf.
          </p>
        </div>
        <Button
          variant="outline"
          onClick={load}
          disabled={loading}
          className="flex items-center gap-2"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          {loading ? "Loading..." : "Refresh"}
        </Button>
      </div>

      <div className="container mx-auto px-4 pb-10">
        {!ready && (
          <div className="mb-6 rounded-lg border border-amber-500 bg-amber-50 p-4 text-sm text-amber-900">
            Stock is not set up yet. Run <code>{PRODUCT_STOCK_SQL}</code> once
            in the Supabase SQL editor, then press Refresh.
          </div>
        )}

        <div className="mb-6 rounded-lg border p-4">
          <p className="mb-3 text-base font-semibold">Record production</p>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="lg:col-span-2">
              <Label htmlFor="stock-product">Product and size</Label>
              <select
                id="stock-product"
                value={product}
                onChange={(event) => setProduct(event.target.value)}
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                {names.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs text-muted-foreground">
                Each size is its own product — add missing ones on{" "}
                <Link href="/items" className="text-primary underline">
                  Items &amp; categories
                </Link>
                .
              </p>
            </div>
            <div>
              <Label htmlFor="stock-qty">How many made</Label>
              <Input
                id="stock-qty"
                value={quantity}
                inputMode="numeric"
                placeholder="0"
                onChange={(event) =>
                  setQuantity(event.target.value.replace(/[^0-9]/g, ""))
                }
              />
            </div>
            <div>
              <Label htmlFor="stock-date">Date made</Label>
              <Input
                id="stock-date"
                type="date"
                value={madeDate}
                onChange={(event) => setMadeDate(event.target.value)}
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-4">
              <Label htmlFor="stock-note">Note (optional)</Label>
              <Input
                id="stock-note"
                value={note}
                placeholder='First entry for a product? Write "Opening stock"'
                onChange={(event) => setNote(event.target.value)}
              />
            </div>
          </div>
          <Button className="mt-4" onClick={save} disabled={saving || !ready}>
            {saving ? "Saving..." : "Add to stock"}
          </Button>
        </div>

        <h2 className="mb-2 text-base font-semibold">In stock now</h2>
        <div className="mb-8 overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="bg-muted">
                <th className={`${cell} text-left`}>Product</th>
                <th className={`${cell} text-right`}>Made</th>
                <th className={`${cell} text-right`}>Sold / used</th>
                <th className={`${cell} text-right`}>In stock</th>
              </tr>
            </thead>
            <tbody>
              {stock.length === 0 ? (
                <tr>
                  <td className={`${cell} text-muted-foreground`} colSpan={4}>
                    No production recorded yet. Start with each product&apos;s
                    opening count.
                  </td>
                </tr>
              ) : (
                stock.map((row) => (
                  <tr key={row.name}>
                    <td className={cell}>{row.name}</td>
                    <td className={`${cell} text-right`}>{row.made}</td>
                    <td className={`${cell} text-right`}>{row.sold}</td>
                    <td
                      className={`${cell} text-right font-bold ${
                        row.closing < 0 ? "text-red-600" : ""
                      }`}
                    >
                      {row.closing}
                      {row.closing < 0 ? " ⚠" : ""}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            {stock.length > 0 && (
              <tfoot>
                <tr className="bg-muted font-bold">
                  <td className={cell}>TOTAL</td>
                  <td className={`${cell} text-right`}>{totals.made}</td>
                  <td className={`${cell} text-right`}>{totals.sold}</td>
                  <td className={`${cell} text-right`}>{totals.closing}</td>
                </tr>
              </tfoot>
            )}
          </table>
          <p className="mt-2 text-xs text-muted-foreground">
            A red negative number means more was sold than recorded as made —
            a production entry is missing, or a sale name does not match.
          </p>
        </div>

        <h2 className="mb-2 text-base font-semibold">Production history</h2>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="bg-muted">
                <th className={`${cell} text-left`}>Date</th>
                <th className={`${cell} text-left`}>Product</th>
                <th className={`${cell} text-right`}>Quantity</th>
                <th className={`${cell} text-left`}>Note</th>
                <th className={cell} />
              </tr>
            </thead>
            <tbody>
              {production.map((record) => (
                <tr key={record.id}>
                  <td className={cell}>
                    {new Date(record.madeAt).toLocaleDateString()}
                  </td>
                  <td className={cell}>{record.productName}</td>
                  <td className={`${cell} text-right`}>{record.quantity}</td>
                  <td className={cell}>{record.note || "—"}</td>
                  <td className={`${cell} text-center`}>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => remove(record)}
                      title="Delete"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
