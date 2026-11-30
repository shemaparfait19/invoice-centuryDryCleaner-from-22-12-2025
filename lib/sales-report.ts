"use client";

// Data for the range report (/range-report): every invoice created inside a
// chosen period, with how much of each was actually paid, so the shop can see
// who still owes money ("loaning list") for any month or custom range.

import { supabase } from "./supabase";
import { getLocalDateString } from "./utils";

export type PaymentState = "paid" | "partial" | "unpaid";

export interface ReportPayment {
  id: string;
  amount: number;
  method: string;
  createdAt: string;
  paidByName?: string;
}

export interface ReportInvoice {
  id: string;
  createdAt: string;
  total: number;
  amountPaid: number;
  balanceDue: number;
  status: "pending" | "completed" | "cancelled";
  paymentMethod: string;
  clientId: string | null;
  clientName: string;
  clientPhone: string;
  payments: ReportPayment[];
}

export interface ReportClientGroup {
  key: string;
  name: string;
  phone: string;
  invoices: ReportInvoice[];
  totalBilled: number;
  totalPaid: number;
  balanceDue: number;
}

export interface ReportTotals {
  invoiceCount: number;
  billed: number;
  paid: number;
  outstanding: number;
  paidCount: number;
  partialCount: number;
  unpaidCount: number;
  clientCount: number;
  debtorCount: number;
}

/** \"YYYY-MM-DD\" as local midnight (not UTC — see lib/utils.getLocalDateString). */
export function parseLocalDate(ymd: string): Date {
  const [y, m, d] = ymd.split("-").map((n) => Number(n));
  return new Date(y, (m || 1) - 1, d || 1);
}

export function formatDayLabel(ymd: string): string {
  if (!ymd) return "";
  return parseLocalDate(ymd).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/** Includes the whole end day. */
function endOfLocalDay(ymd: string): Date {
  const date = parseLocalDate(ymd);
  date.setHours(23, 59, 59, 999);
  return date;
}

export function lastMonthRange(): { from: string; to: string } {
  const now = new Date();
  return {
    from: getLocalDateString(new Date(now.getFullYear(), now.getMonth() - 1, 1)),
    to: getLocalDateString(new Date(now.getFullYear(), now.getMonth(), 0)),
  };
}

export function thisMonthRange(): { from: string; to: string } {
  const now = new Date();
  return {
    from: getLocalDateString(new Date(now.getFullYear(), now.getMonth(), 1)),
    to: getLocalDateString(new Date(now.getFullYear(), now.getMonth() + 1, 0)),
  };
}

export function lastNDaysRange(days: number): { from: string; to: string } {
  const today = new Date();
  const start = new Date(today);
  start.setDate(start.getDate() - (days - 1));
  return { from: getLocalDateString(start), to: getLocalDateString(today) };
}

export function paymentStateOf(invoice: ReportInvoice): PaymentState {
  if (invoice.balanceDue <= 0.5) return "paid";
  if (invoice.amountPaid > 0) return "partial";
  return "unpaid";
}

function mapInvoice(row: any): ReportInvoice {
  const payments: ReportPayment[] = (row.payments || []).map((p: any) => ({
    id: p.id,
    amount: Number(p.amount || 0),
    method: p.method || "",
    createdAt: p.created_at,
    paidByName: p.paid_by_name || undefined,
  }));
  const total = Number(row.total || 0);
  // Same convention as lib/supabase-store: every recorded payment counts.
  const amountPaid = payments.reduce((sum, p) => sum + p.amount, 0);
  return {
    id: row.id,
    createdAt: row.created_at,
    total,
    amountPaid,
    balanceDue: Math.max(0, total - amountPaid),
    status: row.status || "pending",
    paymentMethod: row.payment_method || "",
    clientId: row.client_id ?? null,
    clientName: row.client?.name || "Unknown client",
    clientPhone: row.client?.phone || "",
    payments,
  };
}

/**
 * Every non-cancelled invoice created between the two local dates (inclusive),
 * with its client and payment rows, paged past Supabase's 1000-row limit.
 */
export async function fetchRangeInvoices(
  fromYmd: string,
  toYmd: string
): Promise<ReportInvoice[]> {
  const fromIso = parseLocalDate(fromYmd).toISOString();
  const toIso = endOfLocalDay(toYmd).toISOString();
  const pageSize = 1000;
  const all: ReportInvoice[] = [];

  for (let page = 0; page < 50; page++) {
    const { data, error } = await supabase
      .from("invoices")
      .select(
        "*, client:clients(id, name, phone), payments(id, amount, method, created_at, paid_by_name, paid_by_phone)"
      )
      .neq("status", "cancelled")
      .gte("created_at", fromIso)
      .lte("created_at", toIso)
      .order("created_at", { ascending: true })
      .range(page * pageSize, page * pageSize + pageSize - 1);

    if (error) throw new Error(error.message);
    if (!data || data.length === 0) break;
    all.push(...data.map(mapInvoice));
    if (data.length < pageSize) break;
  }

  return all;
}

export function summarizeReport(invoices: ReportInvoice[]): {
  groups: ReportClientGroup[];
  totals: ReportTotals;
} {
  const groupMap = new Map<string, ReportClientGroup>();
  let billed = 0;
  let paid = 0;
  let outstanding = 0;
  let paidCount = 0;
  let partialCount = 0;
  let unpaidCount = 0;

  for (const invoice of invoices) {
    billed += invoice.total;
    paid += invoice.amountPaid;
    outstanding += invoice.balanceDue;

    const state = paymentStateOf(invoice);
    if (state === "paid") paidCount++;
    else if (state === "partial") partialCount++;
    else unpaidCount++;

    const key =
      invoice.clientId || invoice.clientPhone || invoice.clientName || invoice.id;
    const group = groupMap.get(key);
    if (group) {
      group.invoices.push(invoice);
      group.totalBilled += invoice.total;
      group.totalPaid += invoice.amountPaid;
      group.balanceDue += invoice.balanceDue;
    } else {
      groupMap.set(key, {
        key,
        name: invoice.clientName,
        phone: invoice.clientPhone,
        invoices: [invoice],
        totalBilled: invoice.total,
        totalPaid: invoice.amountPaid,
        balanceDue: invoice.balanceDue,
      });
    }
  }

  const groups = Array.from(groupMap.values()).sort(
    (a, b) =>
      b.balanceDue - a.balanceDue ||
      b.totalBilled - a.totalBilled ||
      a.name.localeCompare(b.name)
  );
  for (const group of groups) {
    group.invoices.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  return {
    groups,
    totals: {
      invoiceCount: invoices.length,
      billed,
      paid,
      outstanding,
      paidCount,
      partialCount,
      unpaidCount,
      clientCount: groups.length,
      debtorCount: groups.filter((g) => g.balanceDue > 0.5).length,
    },
  };
}
