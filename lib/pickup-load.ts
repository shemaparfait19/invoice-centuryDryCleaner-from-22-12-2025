"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { getLocalDateString } from "@/lib/utils";

// How many pickups are already booked per day (and per hour) over the next
// weeks, read straight from the database: the store only holds a slice of
// recent invoices, so counting there would under-report busy days.

export type DayLoad = { total: number; byHour: Record<number, number> };

const LIMIT_KEY = "pickupDailyLimit";
export const DEFAULT_DAILY_LIMIT = 25;

export function getDailyLimit(): number {
  if (typeof window === "undefined") return DEFAULT_DAILY_LIMIT;
  const v = parseInt(localStorage.getItem(LIMIT_KEY) || "", 10);
  return Number.isFinite(v) && v > 0 ? v : DEFAULT_DAILY_LIMIT;
}

export function setDailyLimit(v: number) {
  localStorage.setItem(LIMIT_KEY, String(v));
}

export function usePickupLoad(days = 21, excludeInvoiceId?: string | null) {
  const [load, setLoad] = useState<Record<string, DayLoad>>({});
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const from = getLocalDateString();
      const end = new Date();
      end.setDate(end.getDate() + days);
      const to = getLocalDateString(end);
      const rows: { id: string; pickup_date: string; pickup_time: string | null }[] = [];
      for (let page = 0; ; page++) {
        const { data, error } = await supabase
          .from("invoices")
          .select("id, pickup_date, pickup_time")
          .gte("pickup_date", from)
          .lte("pickup_date", to)
          .neq("status", "cancelled")
          .range(page * 1000, page * 1000 + 999);
        if (error) throw error;
        if (!data?.length) break;
        rows.push(...(data as any));
        if (data.length < 1000) break;
      }
      const next: Record<string, DayLoad> = {};
      for (const r of rows) {
        if (!r.pickup_date || r.id === excludeInvoiceId) continue;
        const day = (next[r.pickup_date] ??= { total: 0, byHour: {} });
        day.total++;
        const h = r.pickup_time ? parseInt(r.pickup_time.slice(0, 2), 10) : NaN;
        if (!Number.isNaN(h)) day.byHour[h] = (day.byHour[h] || 0) + 1;
      }
      setLoad(next);
    } catch (e) {
      console.error("Could not load pickup load:", e);
    } finally {
      setLoading(false);
    }
  }, [days, excludeInvoiceId]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return { load, loading, refresh };
}
