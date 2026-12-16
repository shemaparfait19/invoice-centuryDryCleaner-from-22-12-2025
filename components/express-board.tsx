"use client";

import Link from "next/link";
import { Zap } from "lucide-react";
import type { Invoice } from "@/lib/types";
import { ExpressCountdown, pickupDateTime } from "@/components/express-countdown";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

// Open express orders, soonest pickup first.
function openExpress(invoices: Invoice[]) {
  return invoices
    .filter((inv) => inv.isExpress && inv.status === "pending")
    .map((inv) => ({ inv, end: pickupDateTime(inv.pickupDate, inv.pickupTime) }))
    .filter((x): x is { inv: Invoice; end: Date } => x.end !== null)
    .sort((a, b) => a.end.getTime() - b.end.getTime());
}

// Compact header chip: a mini ring for the most urgent express order plus a
// count; opens a list with every open express order and its own ring.
export function ExpressNavChip({ invoices }: { invoices: Invoice[] }) {
  const open = openExpress(invoices);
  if (open.length === 0) return null;
  const first = open[0];

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="h-9 gap-1.5 border-amber-300 bg-amber-50 px-1 pr-2.5 hover:bg-amber-100"
          aria-label={`${open.length} express order${open.length === 1 ? "" : "s"} open`}
        >
          <ExpressCountdown start={first.inv.createdAt} end={first.end} size={32} />
          <Zap className="h-3.5 w-3.5 text-amber-600" />
          <span className="text-xs font-semibold text-amber-700 tabular-nums">{open.length}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuLabel className="flex items-center gap-1.5 text-xs uppercase tracking-wide text-muted-foreground">
          <Zap className="h-3.5 w-3.5 text-amber-600" />
          Express orders · {open.length}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <div className="max-h-80 overflow-y-auto">
          {open.map(({ inv, end }) => (
            <DropdownMenuItem key={inv.id} asChild className="cursor-pointer gap-3 py-2">
              <Link href="/pickups">
                <ExpressCountdown start={inv.createdAt} end={end} size={40} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{inv.client.name}</p>
                  <p className="text-xs text-muted-foreground">
                    Pickup {end.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}
                    {end.getTime() < Date.now() && <span className="font-semibold text-red-600"> · late</span>}
                  </p>
                </div>
              </Link>
            </DropdownMenuItem>
          ))}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
