// Shop-wide switches the manager sets in /admin, stored in public.app_settings
// (scripts/add-app-settings.sql) so every device follows the same rule.

import { supabase } from "@/lib/supabase";

const db = supabase as any;

export const SETTINGS_SQL = "scripts/add-app-settings.sql";
export const SELL_FROM_STOCK_ONLY = "sell_from_stock_only";

// ready = false when the table doesn't exist yet.
export async function getSetting<T>(
  key: string,
  fallback: T
): Promise<{ value: T; ready: boolean }> {
  const { data, error } = await db
    .from("app_settings")
    .select("value")
    .eq("key", key)
    .maybeSingle();
  if (error) return { value: fallback, ready: false };
  return { value: data ? (data.value as T) : fallback, ready: true };
}

export async function setSetting(key: string, value: unknown, by?: string | null) {
  const { error } = await db.from("app_settings").upsert({
    key,
    value,
    updated_at: new Date().toISOString(),
    updated_by: by || null,
  });
  if (error) throw new Error(error.message);
  await db.from("audit_logs").insert({
    action: "update",
    entity_type: "setting",
    entity_id: key,
    actor_name: by || null,
    changes: { value },
  });
}
