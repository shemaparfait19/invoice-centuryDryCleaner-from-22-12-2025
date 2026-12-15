"use client";

import { useEffect, useMemo, useState } from "react";
import { useSupabaseStore } from "@/lib/supabase-store";
import { formatCurrency, formatTime } from "@/lib/utils";
import type { Invoice } from "@/lib/types";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { LoadingSpinner } from "@/components/loading-spinner";
import {
  Phone,
  Clock,
  CheckCircle2,
  User,
  RefreshCw,
} from "lucide-react";
import { TopNav } from "@/components/top-nav";
import { ExpressCountdown } from "@/components/express-countdown";

type Urgency = "overdue" | "due-soon" | "today" | "upcoming" | "completed";

function getUrgency(invoice: Invoice, now: Date, pickupAt: Date): Urgency {
  if (invoice.status === "completed") return "completed";
  const diffMs = pickupAt.getTime() - now.getTime();
  if (diffMs < 0) return "overdue";
  if (diffMs <= 2 * 60 * 60 * 1000) return "due-soon";
  if (pickupAt.toDateString() === now.toDateString()) return "today";
  return "upcoming";
}

const URGENCY_META: Record<
  Urgency,
  { border: string; bg: string; badge: string; label: string }
> = {
  overdue: {
    border: "border-l-red-500",
    bg: "bg-red-50",
    badge: "bg-red-600 text-white border-transparent",
    label: "Overdue",
  },
  "due-soon": {
    border: "border-l-orange-500",
    bg: "bg-orange-50",
    badge: "bg-orange-600 text-white border-transparent",
    label: "Due Soon",
  },
  today: {
    border: "border-l-amber-400",
    bg: "bg-amber-50",
    badge: "bg-amber-500 text-white border-transparent",
    label: "Today",
  },
  upcoming: {
    border: "border-l-blue-400",
    bg: "bg-blue-50",
    badge: "bg-blue-600 text-white border-transparent",
    label: "Upcoming",
  },
  completed: {
    border: "border-l-green-500",
    bg: "bg-green-50",
    badge: "bg-green-600 text-white border-transparent",
    label: "Picked Up",
  },
};

export default function PickupSchedulePage() {
  const {
    invoices,
    isInitialized,
    loading,
    initializeDatabase,
    updateInvoiceStatus,
  } = useSupabaseStore();
  const [now, setNow] = useState(new Date());
  const [showCompleted, setShowCompleted] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  useEffect(() => {
    // Avoid re-running the full connectivity check (and risking a false
    // "offline" state) if the store was already initialized from another
    // page — just refresh data instead.
    if (useSupabaseStore.getState().isInitialized) {
      useSupabaseStore.getState().loadData();
    } else {
      initializeDatabase();
    }
  }, [initializeDatabase]);

  // Keep urgency colors current without a full page reload.
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(timer);
  }, []);

  const scheduled = useMemo(() => {
    return invoices
      .filter(
        (inv) =>
          inv.pickupDate && inv.pickupTime && inv.status !== "cancelled"
      )
      .filter((inv) => showCompleted || inv.status !== "completed")
      .map((inv) => {
        const pickupAt = new Date(`${inv.pickupDate}T${inv.pickupTime}`);
        return { invoice: inv, pickupAt, urgency: getUrgency(inv, now, pickupAt) };
      })
      .sort((a, b) => a.pickupAt.getTime() - b.pickupAt.getTime());
  }, [invoices, now, showCompleted]);

  const overdueCount = scheduled.filter((s) => s.urgency === "overdue").length;
  const dueSoonCount = scheduled.filter((s) => s.urgency === "due-soon").length;

  const handleMarkPickedUp = async (id: string) => {
    setUpdatingId(id);
    try {
      await updateInvoiceStatus(id, "completed");
    } catch {
      // Store already surfaced a toast (e.g. payment not confirmed yet).
    } finally {
      setUpdatingId(null);
    }
  };

  if (loading && !isInitialized) {
    return (
      <div className="min-h-screen bg-background">
        <main className="container mx-auto px-4 py-8">
          <LoadingSpinner />
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <TopNav activePath="/pickups" />

      <main className="container mx-auto px-4 py-6 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-xl font-bold">Pickup schedule</h1>
            <p className="text-sm text-muted-foreground">
              Every scheduled pickup, soonest first. Color shows how urgent it
              is.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {overdueCount > 0 && (
              <Badge className="bg-red-600 text-white border-transparent">
                {overdueCount} overdue
              </Badge>
            )}
            {dueSoonCount > 0 && (
              <Badge className="bg-orange-600 text-white border-transparent">
                {dueSoonCount} due soon
              </Badge>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={() => useSupabaseStore.getState().loadData()}
            >
              <RefreshCw className="h-4 w-4" />
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowCompleted((v) => !v)}
            >
              {showCompleted ? "Hide" : "Show"} picked-up
            </Button>
          </div>
        </div>

        {scheduled.length === 0 ? (
          <Card>
            <CardContent className="py-16 text-center text-muted-foreground">
              No scheduled pickups yet. Set a pickup date & time on an invoice
              to see it here.
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-3">
            {scheduled.map(({ invoice, urgency, pickupAt }) => {
              const meta = URGENCY_META[urgency];
              return (
                <Card
                  key={invoice.id}
                  className={`border-l-4 ${meta.border} ${meta.bg}`}
                >
                  <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div className="flex items-center gap-4">
                    {invoice.isExpress && (
                      <ExpressCountdown
                        start={invoice.createdAt}
                        end={pickupAt}
                        size={72}
                        done={urgency === "completed"}
                      />
                    )}
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Badge className={meta.badge}>{meta.label}</Badge>
                        {invoice.isExpress && (
                          <Badge className="bg-amber-500 hover:bg-amber-500 text-white">EXPRESS</Badge>
                        )}
                        <span className="font-mono text-xs text-muted-foreground">
                          {invoice.id}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 font-semibold">
                        <User className="h-4 w-4 text-muted-foreground" />
                        {invoice.client.name}
                      </div>
                      <div className="flex items-center gap-2 text-sm text-muted-foreground">
                        <Phone className="h-3.5 w-3.5" />
                        {invoice.client.phone}
                      </div>
                      <div className="flex items-center gap-2 text-sm font-medium">
                        <Clock className="h-3.5 w-3.5" />
                        {pickupAt.toLocaleDateString(undefined, {
                          weekday: "short",
                          month: "short",
                          day: "numeric",
                        })}{" "}
                        at {formatTime(invoice.pickupTime)}
                      </div>
                    </div>
                    </div>

                    <div className="flex flex-col sm:items-end gap-2">
                      <span className="font-bold">
                        {formatCurrency(invoice.total)}
                      </span>
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            window.open(`tel:${invoice.client.phone}`, "_self")
                          }
                        >
                          <Phone className="h-3.5 w-3.5" />
                        </Button>
                        {urgency !== "completed" && (
                          <Button
                            size="sm"
                            onClick={() => handleMarkPickedUp(invoice.id)}
                            disabled={updatingId === invoice.id}
                            className="bg-green-600 hover:bg-green-700"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
                            Picked Up
                          </Button>
                        )}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
