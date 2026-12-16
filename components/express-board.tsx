"use client";

import { Zap } from "lucide-react";
import type { Invoice } from "@/lib/types";
import { ExpressCountdown, pickupDateTime } from "@/components/express-countdown";

// Dashboard strip of every open express order, soonest pickup first,
// each with a large shrinking ring so staff see the rush at a glance.
export function ExpressBoard({
  invoices,
  onView,
}: {
  invoices: Invoice[];
  onView: (invoice: Invoice) => void;
}) {
  const open = invoices
    .filter((inv) => inv.isExpress && inv.status === "pending")
    .map((inv) => ({ inv, end: pickupDateTime(inv.pickupDate, inv.pickupTime) }))
    .filter((x): x is { inv: Invoice; end: Date } => x.end !== null)
    .sort((a, b) => a.end.getTime() - b.end.getTime());

  if (open.length === 0) return null;

  return (
    <section className="rounded-xl border border-amber-200 bg-amber-50/60 p-4">
      <div className="mb-3 flex items-center gap-2">
        <Zap className="h-4 w-4 text-amber-600" />
        <h2 className="text-sm font-semibold">Express orders</h2>
        <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[11px] font-bold text-white">
          {open.length}
        </span>
      </div>
      <div className="flex gap-3 overflow-x-auto pb-1">
        {open.map(({ inv, end }) => (
          <button
            key={inv.id}
            type="button"
            onClick={() => onView(inv)}
            className="flex min-w-[150px] flex-col items-center gap-2 rounded-lg border bg-background p-3 text-center transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
          >
            <ExpressCountdown start={inv.createdAt} end={end} size={84} />
            <div className="w-full">
              <p className="truncate text-sm font-medium">{inv.client.name}</p>
              <p className="text-xs text-muted-foreground">
                Pickup{" "}
                {end.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}
              </p>
            </div>
          </button>
        ))}
      </div>
    </section>
  );
}
