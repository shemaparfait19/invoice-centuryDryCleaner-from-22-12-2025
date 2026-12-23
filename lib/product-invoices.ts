// Product invoices: several products sold to one known client at once.
//
// Each product line is still its own extra_sales row, so the daily report,
// debts and "collected later" payments keep working unchanged. The lines of
// one invoice share the exact same sold_at and client, and that is how they
// are grouped back together — no database change needed.
//
// Nothing here may lose data:
//  - every edit and delete first writes the old rows to audit_logs and to
//    this device's local backup, so anything can be put back;
//  - a line that already has money collected later can't be removed, and
//    its price can't drop below what was collected;
//  - an invoice with money collected later can't be deleted (deleting would
//    also wipe those payments from the daily report);
//  - a new invoice is written in one request: all of its lines or none.

import { supabase } from "@/lib/supabase";
import { categoryKind, lookupItemCategory } from "@/lib/item-catalog";
import { getLocalDateString } from "@/lib/utils";
import { useSupabaseStore } from "@/lib/supabase-store";

export type ProductInvoiceLine = {
  id: string;
  description: string;
  quantity: number;
  totalPrice: number;
  category: "product" | "extra";
  amountPaidCash: number;
  amountPaidMomo: number;
  // Money handed over later for this line (extra_sale_payments).
  collected: number;
};

export type ProductInvoice = {
  key: string;
  number: string;
  soldAt: string;
  clientId: string | null;
  clientName: string | null;
  notes: string | null;
  lines: ProductInvoiceLine[];
  total: number;
  paidCash: number;
  paidMomo: number;
  collected: number;
  balance: number;
};

export type DraftLine = {
  id?: string; // set when the line already exists
  description: string;
  quantity: number;
  totalPrice: number;
};

const round2 = (n: number) => Math.round(n * 100) / 100;

export const invoiceNumber = (firstId: string) =>
  "P-" + firstId.replace(/-/g, "").slice(0, 6).toUpperCase();

// Hangers, covers and other extras are "extra"; the shop's products are
// "product". The daily report splits them the same way. A size in brackets
// ("Omo (1L)") belongs to the product.
export function categoryFor(description: string): "product" | "extra" {
  const name = description.replace(/\s*\([^)]*\)\s*$/, "");
  const known = lookupItemCategory(name) ?? lookupItemCategory(description);
  if (known) {
    const kind = categoryKind(known);
    return kind === "dry_cleaning" ? "product" : kind;
  }
  return /hanger|cover|bag|bouquet|container|jerry ?can|bucket/i.test(description)
    ? "extra"
    : "product";
}

// A sale typed for a past day is stamped at midday of that day; a sale typed
// today is stamped now, so the time on the report is the real one.
export function soldAtFor(ymd: string): string {
  if (ymd === getLocalDateString()) return new Date().toISOString();
  const [y, m, d] = ymd.split("-").map((n) => Number(n));
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0).toISOString();
}

// Same instant whatever the format Postgres sends it back in.
const instant = (iso: string) => new Date(iso).getTime();
const groupKey = (row: any) =>
  `${instant(row.sold_at)}|${row.client_id || (row.client_name || "").trim().toLowerCase()}`;

function toInvoices(rows: any[], collected: Map<string, number>): ProductInvoice[] {
  const groups = new Map<string, any[]>();
  for (const row of rows) {
    const k = groupKey(row);
    const g = groups.get(k);
    if (g) g.push(row);
    else groups.set(k, [row]);
  }
  const out: ProductInvoice[] = [];
  for (const g of groups.values()) {
    g.sort((a, b) =>
      String(a.created_at || a.id).localeCompare(String(b.created_at || b.id))
    );
    const lines: ProductInvoiceLine[] = g.map((r) => ({
      id: r.id,
      description: r.description || "",
      quantity: Number(r.quantity || 0),
      totalPrice: Number(r.total_price || 0),
      category: r.category === "extra" ? "extra" : "product",
      amountPaidCash: Number(r.amount_paid_cash || 0),
      amountPaidMomo: Number(r.amount_paid_momo || 0),
      collected: round2(collected.get(r.id) || 0),
    }));
    const total = round2(lines.reduce((s, l) => s + l.totalPrice, 0));
    const paidCash = round2(lines.reduce((s, l) => s + l.amountPaidCash, 0));
    const paidMomo = round2(lines.reduce((s, l) => s + l.amountPaidMomo, 0));
    const coll = round2(lines.reduce((s, l) => s + l.collected, 0));
    out.push({
      key: lines[0].id,
      number: invoiceNumber(lines[0].id),
      soldAt: g[0].sold_at,
      clientId: g[0].client_id ?? null,
      clientName: g[0].client_name ?? null,
      notes: g.find((r) => r.notes)?.notes ?? null,
      lines,
      total,
      paidCash,
      paidMomo,
      collected: coll,
      balance: round2(Math.max(0, total - paidCash - paidMomo - coll)),
    });
  }
  return out.sort((a, b) => instant(b.soldAt) - instant(a.soldAt));
}

async function collectedFor(ids: string[]): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await supabase
      .from("extra_sale_payments")
      .select("extra_sale_id, amount")
      .in("extra_sale_id", ids.slice(i, i + 200));
    if (error) {
      // Table missing (migration not run): nothing was collected later.
      if (/extra_sale_payments/i.test(error.message)) return map;
      throw new Error(error.message);
    }
    for (const p of (data || []) as any[]) {
      map.set(p.extra_sale_id, (map.get(p.extra_sale_id) || 0) + Number(p.amount || 0));
    }
  }
  return map;
}

export async function fetchProductInvoices(filter: {
  limit?: number;
  fromIso?: string;
  toIso?: string;
  query?: string;
}): Promise<ProductInvoice[]> {
  const limit = filter.limit ?? 400;
  let request = supabase
    .from("extra_sales")
    .select("*")
    .order("sold_at", { ascending: false })
    .limit(limit);
  if (filter.fromIso) request = request.gte("sold_at", filter.fromIso);
  if (filter.toIso) request = request.lte("sold_at", filter.toIso);
  const q = (filter.query || "").replace(/[,()*%]/g, " ").trim();
  if (q) {
    request = request.or(`description.ilike.%${q}%,client_name.ilike.%${q}%`);
  }
  const { data, error } = await request;
  if (error) throw new Error(error.message);
  const rows = (data || []) as any[];
  const invoices = toInvoices(rows, await collectedFor(rows.map((r) => r.id)));
  // The oldest group may be cut by the limit: leave it out rather than show
  // it half.
  if (rows.length === limit && invoices.length > 1) invoices.pop();
  return invoices;
}

// Re-reads one invoice from the database, so edits work on what is stored now.
async function reloadInvoice(inv: ProductInvoice): Promise<ProductInvoice | null> {
  const { data, error } = await supabase
    .from("extra_sales")
    .select("*")
    .eq("sold_at", inv.soldAt);
  if (error) throw new Error(error.message);
  const rows = ((data || []) as any[]).filter(
    (r) => groupKey(r) === groupKey({ sold_at: inv.soldAt, client_id: inv.clientId, client_name: inv.clientName })
  );
  if (rows.length === 0) return null;
  return toInvoices(rows, await collectedFor(rows.map((r) => r.id)))[0];
}

// --- backups -------------------------------------------------------------
const LOCAL_BACKUP = "product-invoice-backups";

function keepLocal(entry: unknown) {
  if (typeof window === "undefined") return;
  try {
    const list = JSON.parse(localStorage.getItem(LOCAL_BACKUP) || "[]");
    list.unshift(entry);
    localStorage.setItem(LOCAL_BACKUP, JSON.stringify(list.slice(0, 200)));
  } catch {
    /* storage full: the audit log still has it */
  }
}

async function backup(action: string, entityId: string, changes: unknown) {
  const { currentUserPhone, currentUserName } = useSupabaseStore.getState();
  keepLocal({ at: new Date().toISOString(), action, entityId, changes });
  const { error } = await supabase.from("audit_logs").insert({
    action,
    entity_type: "product_invoice",
    entity_id: entityId,
    actor_phone: currentUserPhone,
    actor_name: currentUserName,
    changes: changes as any,
  });
  return !error;
}

// --- writing -------------------------------------------------------------

// Spreads the money paid at the counter over the lines, in order, cash first,
// never giving a line more than it still needs after its later collections.
function allocate(
  lines: { totalPrice: number; collected: number }[],
  cash: number,
  momo: number
) {
  let c = cash;
  let m = momo;
  return lines.map((l) => {
    const room = Math.max(0, l.totalPrice - l.collected);
    const cashPart = round2(Math.min(c, room));
    c -= cashPart;
    const momoPart = round2(Math.min(m, room - cashPart));
    m -= momoPart;
    return { cash: cashPart, momo: momoPart };
  });
}

export type SaveInput = {
  soldAt: string;
  client: { id: string; name: string };
  lines: DraftLine[];
  paidCash: number;
  paidMomo: number;
  notes: string | null;
};

export function checkInvoice(input: SaveInput, existing?: ProductInvoice | null): string | null {
  if (input.lines.length === 0) return "Add at least one product.";
  for (const [i, l] of input.lines.entries()) {
    if (!l.description.trim()) return `Item ${i + 1}: pick the product.`;
    if (!(l.quantity >= 1)) return `Item ${i + 1}: quantity must be at least 1.`;
    if (!(l.totalPrice > 0)) return `Item ${i + 1}: enter the unit price.`;
  }
  const total = input.lines.reduce((s, l) => s + l.totalPrice, 0);
  if (existing) {
    for (const old of existing.lines) {
      const now = input.lines.find((l) => l.id === old.id);
      if (!now && old.collected > 0) {
        return `"${old.description}" already has money collected later — it can't be removed.`;
      }
      if (now && now.totalPrice + 0.5 < old.collected) {
        return `"${old.description}" already has ${old.collected} collected later — its amount can't go below that.`;
      }
    }
  }
  const collected = existing
    ? input.lines.reduce(
        (s, l) => s + (existing.lines.find((o) => o.id === l.id)?.collected || 0),
        0
      )
    : 0;
  if (input.paidCash + input.paidMomo + collected > total + 0.5) {
    return "Paid more than the total. Check the cash and MoMo amounts.";
  }
  return null;
}

export async function createProductInvoice(input: SaveInput): Promise<ProductInvoice> {
  const problem = checkInvoice(input);
  if (problem) throw new Error(problem);
  const shares = allocate(
    input.lines.map((l) => ({ totalPrice: l.totalPrice, collected: 0 })),
    input.paidCash,
    input.paidMomo
  );
  const { currentUserName, currentUserPhone } = useSupabaseStore.getState();
  const rows = input.lines.map((l, i) => {
    const row: Record<string, unknown> = {
      sold_at: input.soldAt,
      category: categoryFor(l.description),
      description: l.description,
      quantity: l.quantity,
      total_price: l.totalPrice,
      amount_paid_cash: shares[i].cash,
      amount_paid_momo: shares[i].momo,
      client_id: input.client.id,
      client_name: input.client.name,
      created_by: currentUserName || currentUserPhone || null,
    };
    if (input.notes) row.notes = input.notes;
    return row;
  });
  // One request: Postgres writes every line or none.
  const { data, error } = await supabase.from("extra_sales").insert(rows).select("*");
  if (error) {
    if (input.notes && /notes/i.test(error.message)) {
      throw new Error(
        "Notes can't be saved yet. Run scripts/add-extra-sale-notes.sql in Supabase, or clear the note."
      );
    }
    throw new Error(error.message);
  }
  return toInvoices((data || []) as any[], new Map())[0];
}

export async function updateProductInvoice(
  original: ProductInvoice,
  input: SaveInput
): Promise<ProductInvoice> {
  // Work from what is stored right now, not what was on screen.
  const current = await reloadInvoice(original);
  if (!current) throw new Error("This invoice was deleted by someone else. Nothing was changed.");
  const problem = checkInvoice(input, current);
  if (problem) throw new Error(problem);

  const ok = await backup("update", current.key, { before: current, after: input });
  if (!ok) {
    throw new Error(
      "Could not write the backup copy to the activity log, so nothing was changed. Check the internet and try again."
    );
  }

  const shares = allocate(
    input.lines.map((l) => ({
      totalPrice: l.totalPrice,
      collected: current.lines.find((o) => o.id === l.id)?.collected || 0,
    })),
    input.paidCash,
    input.paidMomo
  );

  const base = {
    sold_at: input.soldAt,
    client_id: input.client.id,
    client_name: input.client.name,
    ...(input.notes !== (current.notes ?? null) ? { notes: input.notes } : {}),
  };

  // 1. new lines first — adding never loses anything.
  const fresh = input.lines
    .map((l, i) => ({ l, i }))
    .filter(({ l }) => !l.id || !current.lines.some((o) => o.id === l.id));
  if (fresh.length > 0) {
    const { error } = await supabase.from("extra_sales").insert(
      fresh.map(({ l, i }) => ({
        ...base,
        category: categoryFor(l.description),
        description: l.description,
        quantity: l.quantity,
        total_price: l.totalPrice,
        amount_paid_cash: shares[i].cash,
        amount_paid_momo: shares[i].momo,
      }))
    );
    if (error) throw new Error(error.message);
  }

  // 2. then the lines that stay.
  for (const [i, l] of input.lines.entries()) {
    if (!l.id || !current.lines.some((o) => o.id === l.id)) continue;
    const { error } = await supabase
      .from("extra_sales")
      .update({
        ...base,
        category: categoryFor(l.description),
        description: l.description,
        quantity: l.quantity,
        total_price: l.totalPrice,
        amount_paid_cash: shares[i].cash,
        amount_paid_momo: shares[i].momo,
      })
      .eq("id", l.id);
    if (error) throw new Error(error.message);
  }

  // 3. last, lines taken out (never one with money collected later).
  const removed = current.lines.filter(
    (o) => !input.lines.some((l) => l.id === o.id) && o.collected <= 0
  );
  if (removed.length > 0) {
    const { error } = await supabase
      .from("extra_sales")
      .delete()
      .in(
        "id",
        removed.map((r) => r.id)
      );
    if (error) throw new Error(error.message);
  }

  const after = await reloadInvoice({
    ...current,
    soldAt: input.soldAt,
    clientId: input.client.id,
    clientName: input.client.name,
  });
  if (!after) throw new Error("Saved, but the invoice could not be re-read. Refresh the page.");
  return after;
}

export async function deleteProductInvoice(inv: ProductInvoice): Promise<void> {
  const current = await reloadInvoice(inv);
  if (!current) return;
  if (current.collected > 0) {
    throw new Error(
      "Money was already collected later on this invoice, so it can't be deleted. Edit it instead."
    );
  }
  const ok = await backup("delete", current.key, { before: current });
  if (!ok) {
    throw new Error(
      "Could not write the backup copy to the activity log, so nothing was deleted. Check the internet and try again."
    );
  }
  const { error } = await supabase
    .from("extra_sales")
    .delete()
    .in(
      "id",
      current.lines.map((l) => l.id)
    );
  if (error) throw new Error(error.message);
}
