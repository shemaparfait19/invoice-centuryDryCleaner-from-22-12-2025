"use client";

// Sales & debt report for any date range (/range-report). Defaults to last
// month, but staff can pick any two dates. Every non-cancelled invoice created
// in the period is grouped by client so the shop can see who paid in full, who
// paid part, and who still owes — then download the whole thing as a PDF.

import { useEffect, useMemo, useState } from "react";
import {
  CalendarDays,
  Download,
  Loader2,
  RefreshCw,
  Users,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { toast } from "@/hooks/use-toast";
import { formatCurrency } from "@/lib/utils";
import {
  fetchRangeInvoices,
  formatDayLabel,
  lastMonthRange,
  lastNDaysRange,
  paymentStateOf,
  summarizeReport,
  thisMonthRange,
  type PaymentState,
  type ReportClientGroup,
  type ReportInvoice,
} from "@/lib/sales-report";
import { downloadReportPdf } from "@/lib/report-pdf";
import { RangeReportPrint } from "@/components/range-report-print";
import { TopNav } from "@/components/top-nav";

type Filter = "all" | PaymentState;

const STATE_LABEL: Record<PaymentState, string> = {
  paid: "Paid",
  partial: "Partly paid",
  unpaid: "Not paid",
};

const STATE_BADGE: Record<PaymentState, string> = {
  paid: "border-emerald-200 bg-emerald-50 text-emerald-700",
  partial: "border-amber-200 bg-amber-50 text-amber-800",
  unpaid: "border-red-200 bg-red-50 text-red-700",
};

const PRESETS: Array<{ label: string; range: () => { from: string; to: string } }> = [
  { label: "Last month", range: lastMonthRange },
  { label: "This month", range: thisMonthRange },
  { label: "Last 7 days", range: () => lastNDaysRange(7) },
];

function filterGroup(group: ReportClientGroup, filter: Filter): ReportClientGroup | null {
  if (filter === "all") return group;
  const invoices = group.invoices.filter(
    (invoice) => paymentStateOf(invoice) === filter
  );
  if (invoices.length === 0) return null;
  return {
    ...group,
    invoices,
    totalBilled: invoices.reduce((sum, invoice) => sum + invoice.total, 0),
    totalPaid: invoices.reduce((sum, invoice) => sum + invoice.amountPaid, 0),
    balanceDue: invoices.reduce((sum, invoice) => sum + invoice.balanceDue, 0),
  };
}

export default function RangeReportPage() {
  const initial = useMemo(() => lastMonthRange(), []);
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const [invoices, setInvoices] = useState<ReportInvoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [downloading, setDownloading] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const rangeValid = Boolean(from && to && from <= to);

  useEffect(() => {
    if (!rangeValid) return;
    let cancelled = false;

    (async () => {
      setLoading(true);
      setError(null);
      try {
        const rows = await fetchRangeInvoices(from, to);
        if (!cancelled) setInvoices(rows);
      } catch (err: any) {
        if (!cancelled) {
          setError(err?.message || "Could not load the report.");
          setInvoices([]);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [from, to, rangeValid, reloadKey]);

  const { groups, totals } = useMemo(() => summarizeReport(invoices), [invoices]);

  const visibleGroups = useMemo(
    () =>
      groups
        .map((group) => filterGroup(group, filter))
        .filter((group): group is ReportClientGroup => Boolean(group)),
    [groups, filter]
  );

  const visibleInvoices = useMemo(
    () => visibleGroups.flatMap((group) => group.invoices),
    [visibleGroups]
  );

  const visibleTotals = useMemo(
    () => summarizeReport(visibleInvoices).totals,
    [visibleInvoices]
  );

  const filterCounts: Record<Filter, number> = {
    all: totals.invoiceCount,
    paid: totals.paidCount,
    partial: totals.partialCount,
    unpaid: totals.unpaidCount,
  };

  const filterLabel: Record<Filter, string> = {
    all: "All invoices",
    paid: "Fully paid",
    partial: "Partly paid",
    unpaid: "Not paid",
  };

  const handleDownload = async () => {
    if (visibleInvoices.length === 0) return;
    setDownloading(true);
    try {
      await downloadReportPdf(
        <RangeReportPrint
          fromLabel={formatDayLabel(from)}
          toLabel={formatDayLabel(to)}
          filterLabel={filterLabel[filter]}
          generatedAt={new Date().toLocaleString()}
          groups={visibleGroups}
        />,
        `century-sales-report-${from}_to_${to}${
          filter === "all" ? "" : `-${filter}`
        }.pdf`
      );
    } catch (err: any) {
      toast({
        title: "Could not create the PDF",
        description: err?.message || "Please try again.",
        variant: "destructive",
      });
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <TopNav activePath="/range-report" />

      <div className="container mx-auto flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <Wallet className="h-6 w-6 text-muted-foreground" />
          <div>
            <h1 className="text-xl font-bold">Sales &amp; debt report</h1>
            <p className="text-sm text-muted-foreground">
              Invoices for any period, with who paid, who paid part and who
              still owes.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            onClick={() => setReloadKey((key) => key + 1)}
            disabled={loading || !rangeValid}
            className="flex items-center gap-2"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          <Button
            onClick={handleDownload}
            disabled={downloading || loading || visibleInvoices.length === 0}
            className="flex items-center gap-2"
          >
            {downloading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Download className="h-4 w-4" />
            )}
            Download PDF
          </Button>
        </div>
      </div>

      <div className="container mx-auto space-y-4 px-4 pb-10">
        <Card>
          <CardContent className="space-y-3 p-4">
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-muted-foreground">
                  From
                </label>
                <Input
                  type="date"
                  value={from}
                  onChange={(event) => setFrom(event.target.value)}
                  className="w-40"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted-foreground">
                  To
                </label>
                <Input
                  type="date"
                  value={to}
                  onChange={(event) => setTo(event.target.value)}
                  className="w-40"
                />
              </div>
              <div className="flex flex-wrap items-center gap-2 pb-0.5">
                <CalendarDays className="h-4 w-4 text-muted-foreground" />
                {PRESETS.map((preset) => (
                  <Button
                    key={preset.label}
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      const range = preset.range();
                      setFrom(range.from);
                      setTo(range.to);
                    }}
                  >
                    {preset.label}
                  </Button>
                ))}
              </div>
            </div>
            {!rangeValid && (
              <p className="text-sm text-red-600">
                The start date must be on or before the end date.
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              Only invoices created inside these dates are listed. A bill from an
              earlier period is not carried over, so widen the range to include it.
            </p>
          </CardContent>
        </Card>

        {error && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
            <p className="font-semibold">Could not load the report.</p>
            <p className="mt-1">{error}</p>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Card>
            <CardContent className="p-4">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">
                Invoices
              </p>
              <p className="text-2xl font-bold">
                {loading && invoices.length === 0 ? "—" : totals.invoiceCount}
              </p>
              <p className="text-xs text-muted-foreground">
                {totals.clientCount} client{totals.clientCount === 1 ? "" : "s"}
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">
                Total billed
              </p>
              <p className="text-2xl font-bold">{formatCurrency(totals.billed)}</p>
              <p className="text-xs text-muted-foreground">in this period</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">
                Paid
              </p>
              <p className="text-2xl font-bold text-emerald-600">
                {formatCurrency(totals.paid)}
              </p>
              <p className="text-xs text-muted-foreground">
                {totals.paidCount} paid · {totals.partialCount} part
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">
                Outstanding
              </p>
              <p
                className={`text-2xl font-bold ${
                  totals.outstanding > 0 ? "text-red-600" : "text-emerald-600"
                }`}
              >
                {formatCurrency(totals.outstanding)}
              </p>
              <p className="text-xs text-muted-foreground">
                {totals.debtorCount} client{totals.debtorCount === 1 ? "" : "s"}{" "}
                owing · {totals.unpaidCount} not paid
              </p>
            </CardContent>
          </Card>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(["all", "unpaid", "partial", "paid"] as Filter[]).map((value) => (
            <Button
              key={value}
              variant={filter === value ? "default" : "outline"}
              size="sm"
              onClick={() => setFilter(value)}
            >
              {filterLabel[value]} ({filterCounts[value]})
            </Button>
          ))}
        </div>

        {loading && invoices.length === 0 ? (
          <p className="flex items-center gap-2 py-10 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading invoices…
          </p>
        ) : visibleGroups.length === 0 ? (
          !error && (
            <div className="rounded-lg border py-16 text-center text-muted-foreground">
              {invoices.length === 0
                ? "No invoices were created in this period."
                : `No ${filterLabel[filter].toLowerCase()} invoices in this period.`}
            </div>
          )
        ) : (
          <div className="space-y-3">
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Users className="h-4 w-4" />
              {visibleGroups.length} client
              {visibleGroups.length === 1 ? "" : "s"} ·{" "}
              {visibleInvoices.length} invoice
              {visibleInvoices.length === 1 ? "" : "s"} ·{" "}
              {formatCurrency(visibleTotals.billed)} billed ·{" "}
              {formatCurrency(visibleTotals.outstanding)} still owed
            </p>

            {visibleGroups.map((group) => (
              <div key={group.key} className="rounded-lg border">
                <div className="flex flex-wrap items-start justify-between gap-2 border-b px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{group.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {group.phone || "No phone"} · {group.invoices.length}{" "}
                      invoice{group.invoices.length === 1 ? "" : "s"} ·{" "}
                      {formatCurrency(group.totalBilled)} billed ·{" "}
                      {formatCurrency(group.totalPaid)} paid
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs uppercase tracking-wide text-muted-foreground">
                      Balance
                    </p>
                    <p
                      className={`text-lg font-bold ${
                        group.balanceDue > 0
                          ? "text-red-600"
                          : "text-emerald-600"
                      }`}
                    >
                      {formatCurrency(group.balanceDue)}
                    </p>
                  </div>
                </div>

                <div className="overflow-x-auto px-4 py-2">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                        <th className="py-2 pr-3 font-medium">Invoice</th>
                        <th className="py-2 pr-3 font-medium">Date</th>
                        <th className="py-2 pr-3 text-right font-medium">Total</th>
                        <th className="py-2 pr-3 text-right font-medium">Paid</th>
                        <th className="py-2 pr-3 text-right font-medium">
                          Balance
                        </th>
                        <th className="py-2 font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...group.invoices].reverse().map((invoice) => {
                        const state = paymentStateOf(invoice);
                        return (
                          <tr key={invoice.id} className="border-b last:border-0">
                            <td className="py-2 pr-3 font-mono text-xs">
                              {invoice.id}
                            </td>
                            <td className="py-2 pr-3 text-muted-foreground">
                              {new Date(invoice.createdAt).toLocaleDateString()}
                            </td>
                            <td className="py-2 pr-3 text-right">
                              {formatCurrency(invoice.total)}
                            </td>
                            <td className="py-2 pr-3 text-right">
                              {formatCurrency(invoice.amountPaid)}
                            </td>
                            <td
                              className={`py-2 pr-3 text-right ${
                                invoice.balanceDue > 0
                                  ? "font-semibold text-red-600"
                                  : "text-muted-foreground"
                              }`}
                            >
                              {formatCurrency(invoice.balanceDue)}
                            </td>
                            <td className="py-2">
                              <span
                                className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${STATE_BADGE[state]}`}
                              >
                                {STATE_LABEL[state]}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
