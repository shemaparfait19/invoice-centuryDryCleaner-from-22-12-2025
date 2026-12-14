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
  name: string;
  opening: number;
  made: number;
  sold: number;
  closing: number;
}

const keyOf = (name: string) => name.trim().toLowerCase();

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

export async function deleteProduction(id: string): Promise<void> {
  const { error } = await db.from("product_production").delete().eq("id", id);
  if (error) throw new Error(error.message);
}

// Stock for every product that has production. `day` (YYYY-MM-DD) gives the
// position at the end of that day, with opening / made / sold for that day
// only; leave it out for the position right now.
export async function fetchStock(
  day?: string
): Promise<{ rows: StockRow[]; ready: boolean }> {
  const production = await fetchProduction();
  if (production === null) return { rows: [], ready: false };
  if (production.length === 0) return { rows: [], ready: true };

  const sales = await fetchAll(
    "extra_sales",
    "description, quantity, sold_at",
    "sold_at"
  );

  const range = day ? getDayRangeIso(day) : null;
  const startMs = range ? new Date(range.fromIso).getTime() : -Infinity;
  const endMs = range ? new Date(range.toIso).getTime() : Infinity;

  // First production time and display name per product.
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
      row = { name: first.get(k)!.name, opening: 0, made: 0, sold: 0, closing: 0 };
      table.set(k, row);
    }
    return row;
  };

  // signed: + made, - sold, split into "before the day" and "during the day".
  const apply = (k: string, qty: number, ms: number, sign: 1 | -1) => {
    if (ms > endMs) return; // after the report day
    const row = rowFor(k);
    if (ms < startMs) row.opening += sign * qty;
    else if (sign === 1) row.made += qty;
    else row.sold += qty;
  };

  for (const p of production) {
    apply(keyOf(p.productName), p.quantity, new Date(p.madeAt).getTime(), 1);
  }
  for (const s of sales) {
    // "Omo (1L)" is a size of Omo: it comes out of Omo's stock.
    const k = keyOf(String(s.description || "").replace(/\s*\([^)]*\)\s*$/, ""));
    const start = first.get(k);
    if (!start) continue; // not a tracked product
    const ms = new Date(s.sold_at).getTime();
    if (ms < start.ms) continue; // sold before stock tracking began
    apply(k, Number(s.quantity || 0), ms, -1);
  }

  const rows = [...table.values()]
    .map((row) => ({ ...row, closing: row.opening + row.made - row.sold }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return { rows, ready: true };
}
