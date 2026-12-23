"use client";

// Admin switch: "Every product must come from stock".

import { useEffect, useState } from "react";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/hooks/use-toast";
import {
  SELL_FROM_STOCK_ONLY,
  SETTINGS_SQL,
  getSetting,
  setSetting,
} from "@/lib/app-settings";
import { useSupabaseStore } from "@/lib/supabase-store";

export function AdminStockRule() {
  const [on, setOn] = useState(false);
  const [ready, setReady] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    getSetting(SELL_FROM_STOCK_ONLY, false).then(({ value, ready }) => {
      setOn(Boolean(value));
      setReady(ready);
      setLoading(false);
    });
  }, []);

  const change = async (next: boolean) => {
    setSaving(true);
    try {
      const { currentUserName, currentUserPhone } = useSupabaseStore.getState();
      await setSetting(SELL_FROM_STOCK_ONLY, next, currentUserName || currentUserPhone || "admin");
      setOn(next);
      toast({
        title: next
          ? "Products can now only be sold from stock"
          : "Products can be sold without stock",
      });
    } catch (error: any) {
      toast({ title: "Not saved", description: error?.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className={on ? "border-amber-400 bg-amber-50/50" : ""}>
      <CardHeader>
        <div className="flex items-start justify-between gap-4">
          <div>
            <CardTitle>Sell only from stock</CardTitle>
            <CardDescription className="mt-1">
              When on, a product invoice can only use products and sizes that are in stock, and
              never more than how many are left.
            </CardDescription>
          </div>
          <Switch
            checked={on}
            onCheckedChange={change}
            disabled={loading || saving || !ready}
            aria-label="Sell only from stock"
          />
        </div>
        {!ready && !loading && (
          <p className="mt-2 text-xs text-amber-800">
            Run <code>{SETTINGS_SQL}</code> in Supabase once to use this switch.
          </p>
        )}
        {ready && !loading && (
          <p className={`mt-2 text-sm font-medium ${on ? "text-amber-800" : "text-muted-foreground"}`}>
            {on ? "ON — every product must come from stock" : "OFF"}
          </p>
        )}
      </CardHeader>
    </Card>
  );
}
