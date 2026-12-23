"use client";

// Product stock = made (public.product_production) - sold (public.extra_sales).
//
// Sold is matched by product name, case-insensitive. Sales made before a
// product's first production row are ignored, so adding stock later never
// shows a false shortage. Sales to an internal client (e.g. "Dry cleaning")
// are ordinary sales, so they leave stock like any other.

import { supabase } from "./supabase";
import { getDayRangeIso } from "./daily-cash-report-model";

export const PRODUCT_STOCK_SQL = "scripts/add-product-stock.sql";

const db = supabase as any;
const PAGE = 1000;

export interface ProductionRecord {
  id: string;
  madeAt: string;
  productName: string;
  quantity: number;
  note: string | null;
  createdBy: string | null;
}

export interface StockRow {
  name: string; // "Product (Size)" or "Product"
  product: string;
  size: string | null;
  opening: number;
  made: number;
  sold: number;
  closing: number;
  // Everything ever, up to the end of the day asked for.
  totalMade: number;
  totalSold: number;
  lastMadeAt: string | null;
  lastSoldAt: string | null;
}

// A product that was sold but has no stock entries, so isn't counted.
export interface UntrackedSale {
  name: string;
  quantity: number;
  lastSoldAt: string;
}

// Each size is its own stock line: "Omo (1L)" and "Omo (Box)" never mix.
export const stockKey = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();
const keyOf = stockKey;

export function splitStockName(name: string): { product: string; size: string | null } {
  const m = name.trim().match(/^(.*?)\s*\(([^)]*)\)\s*$/);
  return m ? { product: m[1], size: m[2] } : { product: name.trim(), size: null };
}

export const stockName = (product: string, size: string | null) =>
  size ? `${product.trim()} (${size.trim()})` : product.trim();

async function backup(action: string, entityId: string, changes: unknown) {
  const { error } = await db.from("audit_logs").insert({
    action,
    entity_type: "product_production",
    entity_id: entityId,
    changes,
  });
  if (error) {
    throw new Error(
      "Could not write the backup copy to the activity log, so nothing was changed."
    );
  }
}

function isMissingTable(error: any): boolean {
  const text = `${error?.code || ""} ${error?.message || ""}`.toLowerCase();
  return (
    text.includes("42p01") ||
    text.includes("pgrst205") ||
    text.includes("does not exist") ||
    text.includes("schema cache")
  );
}

async function fetchAll(table: string, columns: string, order: string) {
  const rows: any[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db
      .from(table)
      .select(columns)
      .order(order, { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < PAGE) break;
  }
  return rows;
}

export async function fetchProduction(): Promise<ProductionRecord[] | null> {
  try {
    const rows = await fetchAll(
      "product_production",
      "id, made_at, product_name, quantity, note, created_by",
      "made_at"
    );
    return rows.map((row) => ({
      id: String(row.id),
      madeAt: row.made_at,
      productName: row.product_name || "",
      quantity: Number(row.quantity || 0),
      note: row.note ?? null,
      createdBy: row.created_by ?? null,
    }));
  } catch (error: any) {
    // null = the table has not been created yet (run the SQL script).
    if (isMissingTable(error)) return null;
    throw new Error(error?.message || "Could not load production.");
  }
}

export async function addProduction(input: {
  madeAt: string;
  productName: string;
  quantity: number;
  note?: string;
  createdBy?: string;
}): Promise<void> {
  const { error } = await db.from("product_production").insert({
    made_at: input.madeAt,
    product_name: input.productName.trim(),
    quantity: input.quantity,
    note: input.note?.trim() || null,
    created_by: input.createdBy || null,
  });
  if (error) throw new Error(error.message);
}

export async function updateProduction(
  record: ProductionRecord,
  patch: { madeAt: string; productName: string; quantity: number; note: string | null }
): Promise<void> {
  await backup("update", record.id, { before: record, after: patch });
  const { error } = await db
    .from("product_production")
    .update({
      made_at: patch.madeAt,
      product_name: patch.productName.trim(),
      quantity: patch.quantity,
      note: patch.note?.trim() || null,
    })
    .eq("id", record.id);
  if (error) throw new Error(error.message);
}

export async function deleteProduction(record: ProductionRecord | string): Promise<void> {
  const id = typeof record === "string" ? record : record.id;
  await backup("delete", id, { before: record });
  const { error } = await db.from("product_production").delete().eq("id", id);
  if (error) throw new Error(error.message);
}

// Stock for every product (and size) that has production. `day`
// (YYYY-MM-DD) gives the position at the end of that day, with opening /
// made / sold for that day only; leave it out for the position right now.
export async function fetchStock(
  day?: string
): Promise<{ rows: StockRow[]; ready: boolean; untracked: UntrackedSale[] }> {
  const production = await fetchProduction();
  if (production === null) return { rows: [], ready: false, untracked: [] };

  const sales = await fetchAll(
    "extra_sales",
    "description, quantity, sold_at, category",
    "sold_at"
  );

  const range = day ? getDayRangeIso(day) : null;
  const startMs = range ? new Date(range.fromIso).getTime() : -Infinity;
  const endMs = range ? new Date(range.toIso).getTime() : Infinity;

  // First production time and display name per product line.
  const first = new Map<string, { name: string; ms: number }>();
  for (const p of production) {
    const k = keyOf(p.productName);
    const ms = new Date(p.madeAt).getTime();
    const seen = first.get(k);
    if (!seen || ms < seen.ms) first.set(k, { name: p.productName.trim(), ms });
  }

  const table = new Map<string, StockRow>();
  const rowFor = (k: string): StockRow => {
    let row = table.get(k);
    if (!row) {
      const name = first.get(k)!.name;
      const { product, size } = splitStockName(name);
      row = {
        name,
        product,
        size,
        opening: 0,
        made: 0,
        sold: 0,
        closing: 0,
        totalMade: 0,
        totalSold: 0,
        lastMadeAt: null,
        lastSoldAt: null,
      };
      table.set(k, row);
    }
    return row;
  };

  const apply = (k: string, qty: number, iso: string, sign: 1 | -1) => {
    const ms = new Date(iso).getTime();
    if (ms > endMs) return; // after the day asked for
    const row = rowFor(k);
    if (sign === 1) {
      row.totalMade += qty;
      if (!row.lastMadeAt || ms > new Date(row.lastMadeAt).getTime()) row.lastMadeAt = iso;
    } else {
      row.totalSold += qty;
      if (!row.lastSoldAt || ms > new Date(row.lastSoldAt).getTime()) row.lastSoldAt = iso;
    }
    if (ms < startMs) row.opening += sign * qty;
    else if (sign === 1) row.made += qty;
    else row.sold += qty;
  };

  for (const p of production) apply(keyOf(p.productName), p.quantity, p.madeAt, 1);

  const untracked = new Map<string, UntrackedSale>();
  for (const s of sales) {
    const name = String(s.description || "").trim();
    const k = keyOf(name);
    const start = first.get(k);
    if (!start) {
      if (s.category === "product" && name && new Date(s.sold_at).getTime() <= endMs) {
        const u = untracked.get(k) || { name, quantity: 0, lastSoldAt: s.sold_at };
        u.quantity += Number(s.quantity || 0);
        if (s.sold_at > u.lastSoldAt) u.lastSoldAt = s.sold_at;
        untracked.set(k, u);
      }
      continue;
    }
    if (new Date(s.sold_at).getTime() < start.ms) continue; // before tracking began
    apply(k, Number(s.quantity || 0), s.sold_at, -1);
  }

  const rows = [...table.values()]
    .map((row) => ({ ...row, closing: row.opening + row.made - row.sold }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return {
    rows,
    ready: true,
    untracked: [...untracked.values()].sort((a, b) => b.quantity - a.quantity),
  };
}
