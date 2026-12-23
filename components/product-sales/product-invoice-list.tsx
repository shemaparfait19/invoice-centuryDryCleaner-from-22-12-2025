"use client";

// Product invoices, listed like the dry-cleaning invoices: search, filters,
// and per invoice View (receipt), Edit (dialog), Collect money, PDF, Delete.

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Copy,
  Download,
  Edit,
  Eye,
  HandCoins,
  RefreshCw,
  Search,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { CurrencyInput } from "@/components/ui/currency-input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { toast } from "@/hooks/use-toast";
import { formatCurrency, getLocalDateString } from "@/lib/utils";
import { addDaysYmd, addExtraSalePayment, getDayRangeIso } from "@/lib/daily-cash-report";
import {
  deleteProductInvoice,
  fetchProductInvoices,
  type ProductInvoice,
} from "@/lib/product-invoices";
import {
  ProductSaleReceipt,
  type ProductSaleReceiptData,
} from "@/components/product-sale-receipt";
import { generateProductSalePDF } from "@/lib/product-receipt-pdf";
import {
  ProductInvoiceForm,
  type ClientOption,
} from "@/components/product-sales/product-invoice-form";

type Period = "today" | "7" | "30" | "90" | "all";
type Status = "all" | "paid" | "owing";

const toNumber = (v: string) => Number(v.replace(/[^0-9.]/g, "")) || 0;

export function receiptOf(inv: ProductInvoice, phone?: string | null): ProductSaleReceiptData {
  return {
    id: inv.key,
    number: inv.number,
    soldAt: inv.soldAt,
    description: inv.lines.map((l) => l.description).join(", "),
    quantity: inv.lines.reduce((n, l) => n + l.quantity, 0),
    totalPrice: inv.total,
    amountPaidCash: inv.paidCash,
    amountPaidMomo: inv.paidMomo,
    collected: inv.collected,
    clientName: inv.clientName,
    clientPhone: phone || null,
    lines: inv.lines.map((l) => ({
      description: l.description,
      quantity: l.quantity,
      totalPrice: l.totalPrice,
    })),
  };
}

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

export function ProductInvoiceList({
  clients,
  catalogReady,
  reloadToken,
  onChanged,
  onClientSaved,
  debtFor,
}: {
  clients: ClientOption[];
  catalogReady: boolean;
  reloadToken: number;
  onChanged: () => void;
  onClientSaved: (client: ClientOption) => void;
  debtFor: (name: string) => { owed: number; count: number } | undefined;
}) {
  const [invoices, setInvoices] = useState<ProductInvoice[]>([]);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [period, setPeriod] = useState<Period>("30");
  const [status, setStatus] = useState<Status>("all");

  const phoneOf = useCallback(
    (inv: ProductInvoice) => clients.find((c) => c.id === inv.clientId)?.phone || null,
    [clients]
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const today = getLocalDateString();
      const fromIso =
        period === "all"
          ? undefined
          : getDayRangeIso(period === "today" ? today : addDaysYmd(today, -Number(period) + 1))
              .fromIso;
      setInvoices(
        await fetchProductInvoices({
          fromIso,
          query: appliedQuery,
          limit: period === "all" ? 1000 : 2000,
        })
      );
    } catch (error: any) {
      toast({
        title: "Could not load product invoices",
        description: error?.message,
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  }, [period, appliedQuery]);

  useEffect(() => {
    load();
  }, [load, reloadToken]);

  // Search as you type, after a short pause.
  useEffect(() => {
    const t = setTimeout(() => setAppliedQuery(query.trim()), 350);
    return () => clearTimeout(t);
  }, [query]);

  const shown = useMemo(
    () =>
      invoices.filter((inv) =>
        status === "all" ? true : status === "paid" ? inv.balance <= 0.5 : inv.balance > 0.5
      ),
    [invoices, status]
  );
  const sums = useMemo(
    () => ({
      total: shown.reduce((s, i) => s + i.total, 0),
      owed: shown.reduce((s, i) => s + i.balance, 0),
    }),
    [shown]
  );

  // --- view -----------------------------------------------------------------
  const [viewing, setViewing] = useState<ProductInvoice | null>(null);
  const [downloading, setDownloading] = useState(false);
  const download = async (inv: ProductInvoice) => {
    setDownloading(true);
    try {
      await generateProductSalePDF(receiptOf(inv, phoneOf(inv)));
    } catch (error: any) {
      toast({ title: "Could not create the PDF", description: error?.message, variant: "destructive" });
    } finally {
      setDownloading(false);
    }
  };

  // --- edit -----------------------------------------------------------------
  const [editing, setEditing] = useState<ProductInvoice | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);

  // --- delete ---------------------------------------------------------------
  const [deleting, setDeleting] = useState<ProductInvoice | null>(null);
  const [busyDelete, setBusyDelete] = useState(false);
  const confirmDelete = async () => {
    if (!deleting) return;
    setBusyDelete(true);
    try {
      await deleteProductInvoice(deleting);
      toast({
        title: `Invoice ${deleting.number} deleted`,
        description: "A copy is kept in the admin activity log.",
      });
      setDeleting(null);
      onChanged();
    } catch (error: any) {
      toast({ title: "Not deleted", description: error?.message, variant: "destructive" });
    } finally {
      setBusyDelete(false);
    }
  };

  // --- collect money owed ----------------------------------------------------
  const [collecting, setCollecting] = useState<ProductInvoice | null>(null);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<"CASH" | "MOMO">("CASH");
  const [busyCollect, setBusyCollect] = useState(false);
  const openCollect = (inv: ProductInvoice) => {
    setCollecting(inv);
    setAmount(String(Math.round(inv.balance)));
    setMethod("CASH");
  };
  const submitCollect = async () => {
    if (!collecting || busyCollect) return;
    const value = toNumber(amount);
    if (value <= 0) {
      toast({ title: "Enter the amount received", variant: "destructive" });
      return;
    }
    if (value > collecting.balance + 0.5) {
      toast({
        title: "That is more than they owe",
        description: `Only ${formatCurrency(collecting.balance)} is still owed.`,
        variant: "destructive",
      });
      return;
    }
    setBusyCollect(true);
    let saved = 0;
    try {
      const paidAt = new Date().toISOString();
      let left = value;
      for (const line of collecting.lines) {
        const owed = line.totalPrice - line.amountPaidCash - line.amountPaidMomo - line.collected;
        if (left <= 0.5) break;
        if (owed <= 0.5) continue;
        const pay = Math.min(left, owed);
        await addExtraSalePayment({ extraSaleId: line.id, amount: pay, method, paidAt });
        saved += pay;
        left -= pay;
      }
      toast({ title: `${formatCurrency(value)} collected from ${collecting.clientName}` });
      setCollecting(null);
    } catch (error: any) {
      toast({
        title: saved > 0 ? `Only ${formatCurrency(saved)} was saved` : "Payment not saved",
        description: error?.message || "Please try again.",
        variant: "destructive",
      });
    } finally {
      setBusyCollect(false);
      onChanged();
    }
  };

  return (
    <div className="space-y-4">
      {/* filters */}
      <div className="flex flex-col gap-3 md:flex-row md:items-center">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by client or product…"
            className="pl-9"
          />
        </div>
        <Select value={period} onValueChange={(v) => setPeriod(v as Period)}>
          <SelectTrigger className="md:w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="today">Today</SelectItem>
            <SelectItem value="7">Last 7 days</SelectItem>
            <SelectItem value="30">Last 30 days</SelectItem>
            <SelectItem value="90">Last 90 days</SelectItem>
            <SelectItem value="all">Latest 1000 sales</SelectItem>
          </SelectContent>
        </Select>
        <Select value={status} onValueChange={(v) => setStatus(v as Status)}>
          <SelectTrigger className="md:w-36">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All</SelectItem>
            <SelectItem value="paid">Paid</SelectItem>
            <SelectItem value="owing">Owing</SelectItem>
          </SelectContent>
        </Select>
        <Button variant="outline" size="icon" onClick={load} disabled={loading} title="Refresh">
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
        </Button>
      </div>

      <div className="rounded-xl border bg-card">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b px-4 py-3">
          <p className="font-semibold">Product invoices ({shown.length})</p>
          <p className="text-sm text-muted-foreground tabular-nums">
            {formatCurrency(sums.total)}
            {sums.owed > 0 && (
              <span className="font-medium text-destructive"> · owing {formatCurrency(sums.owed)}</span>
            )}
          </p>
        </div>

        {shown.length === 0 && (
          <p className="px-4 py-10 text-center text-sm text-muted-foreground">
            {loading ? "Loading…" : "No product invoices here."}
          </p>
        )}

        <ul className="sm:hidden">
          {shown.map((inv, index) => {
            const paid = inv.balance <= 0.5;
            const phone = phoneOf(inv);
            return (
              <li
                key={inv.key}
                className={`px-4 py-3 ${index > 0 ? "border-t-2 border-slate-800/80" : ""}`}
              >
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                  <button
                    type="button"
                    className="min-w-0 flex-1 text-left"
                    onClick={() => setViewing(inv)}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs text-muted-foreground">{inv.number}</span>
                      <span className="font-semibold">{inv.clientName || "No client"}</span>
                      {phone && <span className="text-xs text-muted-foreground">{phone}</span>}
                      <Badge
                        variant={
                          paid
                            ? "success"
                            : inv.paidCash + inv.paidMomo + inv.collected > 0
                              ? "warning"
                              : "danger"
                        }
                      >
                        {paid
                          ? "Paid"
                          : inv.paidCash + inv.paidMomo + inv.collected > 0
                            ? "Partly paid"
                            : "On credit"}
                      </Badge>
                    </div>
                    <p className="mt-0.5 truncate text-sm text-muted-foreground">
                      {when(inv.soldAt)} ·{" "}
                      {inv.lines.map((l) => `${l.quantity} × ${l.description}`).join(", ")}
                    </p>
                  </button>
                  <div className="flex items-center justify-between gap-4 lg:justify-end">
                    <div className="text-right tabular-nums">
                      <p className="font-bold">{formatCurrency(inv.total)}</p>
                      {!paid && (
                        <p className="text-xs font-medium text-destructive">owes {formatCurrency(inv.balance)}</p>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1">
                      <Button size="sm" variant="info-outline" onClick={() => setViewing(inv)}>
                        <Eye className="mr-1.5 h-4 w-4" /> View
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => setEditing(inv)}>
                        <Edit className="mr-1.5 h-4 w-4" /> Edit
                      </Button>
                      {!paid && (
                        <Button size="sm" variant="success-outline" onClick={() => openCollect(inv)}>
                          <HandCoins className="mr-1.5 h-4 w-4" /> Collect
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        title="Download PDF"
                        onClick={() => download(inv)}
                        disabled={downloading}
                      >
                        <Download className="h-4 w-4" />
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive-ghost"
                        title="Delete"
                        onClick={() => setDeleting(inv)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>

        {/* Desktop: a table like the dry-cleaning invoices. Click a row to
            open it; right-click for every action. */}
        {shown.length > 0 && (
          <div className="hidden overflow-x-auto sm:block">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b-2 border-slate-800 bg-secondary/60 text-left text-secondary-foreground">
                  <th className="p-3 font-semibold">Invoice ID</th>
                  <th className="p-3 font-semibold">Client</th>
                  <th className="p-3 font-semibold">Date</th>
                  <th className="p-3 font-semibold">Items</th>
                  <th className="p-3 text-right font-semibold">Amount</th>
                  <th className="p-3 font-semibold">Payment</th>
                  <th className="p-3 text-right font-semibold">Balance</th>
                  <th className="p-3 font-semibold">Notes</th>
                  <th className="p-3" />
                </tr>
              </thead>
              <tbody>
                {shown.map((inv, index) => {
                  const paid = inv.balance <= 0.5;
                  const partly = !paid && inv.paidCash + inv.paidMomo + inv.collected > 0;
                  const phone = phoneOf(inv);
                  return (
                    <ContextMenu key={inv.key}>
                      <ContextMenuTrigger asChild>
                        <tr
                          className={`cursor-pointer align-top transition-colors hover:bg-primary/5 ${
                            index > 0 ? "border-t-2 border-slate-800/80" : ""
                          }`}
                          onClick={() => setViewing(inv)}
                          title="Click to open · right-click for more"
                        >
                          <td className="p-3 font-mono text-xs font-semibold">{inv.number}</td>
                          <td className="p-3">
                            <p className="font-medium">{inv.clientName || "No client"}</p>
                            {phone && <p className="text-xs text-muted-foreground">{phone}</p>}
                          </td>
                          <td className="whitespace-nowrap p-3">{when(inv.soldAt)}</td>
                          <td className="max-w-[18rem] p-3">
                            {inv.lines.map((l) => (
                              <p key={l.id} className="truncate">
                                {l.quantity} × {l.description}
                              </p>
                            ))}
                          </td>
                          <td className="p-3 text-right font-semibold tabular-nums">
                            {formatCurrency(inv.total)}
                          </td>
                          <td className="p-3">
                            <Badge variant={paid ? "success" : partly ? "warning" : "danger"}>
                              {paid ? "Paid" : partly ? "Partly paid" : "On credit"}
                            </Badge>
                          </td>
                          <td
                            className={`p-3 text-right tabular-nums ${
                              paid ? "text-muted-foreground" : "font-semibold text-destructive"
                            }`}
                          >
                            {paid ? "—" : formatCurrency(inv.balance)}
                          </td>
                          <td className="max-w-[12rem] p-3">
                            {inv.notes ? (
                              <p
                                className="truncate rounded border border-info/30 bg-info-soft px-2 py-1 text-xs text-info-soft-foreground"
                                title={inv.notes}
                              >
                                {inv.notes}
                              </p>
                            ) : null}
                          </td>
                          <td className="p-3" onClick={(e) => e.stopPropagation()}>
                            <div className="flex justify-end gap-1">
                              {!paid && (
                                <Button size="sm" variant="success-outline" onClick={() => openCollect(inv)}>
                                  <HandCoins className="mr-1.5 h-4 w-4" /> Collect
                                </Button>
                              )}
                              <Button size="sm" variant="outline" onClick={() => setEditing(inv)}>
                                <Edit className="mr-1.5 h-4 w-4" /> Edit
                              </Button>
                            </div>
                          </td>
                        </tr>
                      </ContextMenuTrigger>
                      <ContextMenuContent className="w-52">
                        <ContextMenuItem onClick={() => setViewing(inv)}>
                          <Eye className="mr-2 h-4 w-4" /> View invoice
                        </ContextMenuItem>
                        <ContextMenuItem onClick={() => setEditing(inv)}>
                          <Edit className="mr-2 h-4 w-4" /> Edit
                        </ContextMenuItem>
                        {!paid && (
                          <ContextMenuItem onClick={() => openCollect(inv)}>
                            <HandCoins className="mr-2 h-4 w-4" /> Collect money
                          </ContextMenuItem>
                        )}
                        <ContextMenuItem onClick={() => download(inv)}>
                          <Download className="mr-2 h-4 w-4" /> Download PDF
                        </ContextMenuItem>
                        {phone && (
                          <ContextMenuItem onClick={() => navigator.clipboard?.writeText(phone)}>
                            <Copy className="mr-2 h-4 w-4" /> Copy phone
                          </ContextMenuItem>
                        )}
                        <ContextMenuSeparator />
                        <ContextMenuItem
                          onClick={() => setDeleting(inv)}
                          className="text-destructive focus:bg-destructive-soft focus:text-destructive-soft-foreground"
                        >
                          <Trash2 className="mr-2 h-4 w-4" /> Delete
                        </ContextMenuItem>
                      </ContextMenuContent>
                    </ContextMenu>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* --- view ------------------------------------------------------------ */}
      <Dialog open={Boolean(viewing)} onOpenChange={(o) => !o && setViewing(null)}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Invoice {viewing?.number}</DialogTitle>
            <DialogDescription>
              {viewing ? `${viewing.clientName || ""} · ${when(viewing.soldAt)}` : ""}
            </DialogDescription>
          </DialogHeader>
          {viewing && (
            <div className="max-h-[60vh] overflow-auto rounded-md border bg-white p-2">
              <div style={{ zoom: 0.62 }}>
                <ProductSaleReceipt sale={receiptOf(viewing, phoneOf(viewing))} />
              </div>
            </div>
          )}
          <DialogFooter className="gap-2">
            {viewing && (
              <Button
                variant="outline"
                onClick={() => {
                  const inv = viewing;
                  setViewing(null);
                  setEditing(inv);
                }}
              >
                <Edit className="mr-2 h-4 w-4" /> Edit
              </Button>
            )}
            <Button onClick={() => viewing && download(viewing)} disabled={downloading}>
              <Download className="mr-2 h-4 w-4" />
              {downloading ? "Preparing..." : "Download PDF"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* --- edit ------------------------------------------------------------ */}
      <Dialog open={Boolean(editing)} onOpenChange={(o) => !o && setConfirmClose(true)}>
        <DialogContent
          className="max-h-[92vh] overflow-y-auto p-0 sm:max-w-3xl"
          onInteractOutside={(e) => e.preventDefault()}
        >
          <DialogHeader className="px-6 pt-6">
            <DialogTitle>Edit invoice {editing?.number}</DialogTitle>
            <DialogDescription>
              Changes are saved only when you press Save. The old version is kept in the
              activity log.
            </DialogDescription>
          </DialogHeader>
          {editing && (
            <div className="px-2 pb-2 sm:px-4 sm:pb-4">
              <ProductInvoiceForm
                key={editing.key}
                editing={editing}
                clients={clients}
                catalogReady={catalogReady}
                debtFor={debtFor}
                onClientSaved={onClientSaved}
                onCancel={() => setConfirmClose(true)}
                onSaved={() => {
                  setEditing(null);
                  onChanged();
                }}
              />
            </div>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmClose} onOpenChange={setConfirmClose}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Close without saving?</AlertDialogTitle>
            <AlertDialogDescription>
              Any changes you made to this invoice will be dropped. The saved invoice stays as it
              was.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setConfirmClose(false);
                setEditing(null);
              }}
            >
              Close
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* --- collect --------------------------------------------------------- */}
      <Dialog open={Boolean(collecting)} onOpenChange={(o) => !o && setCollecting(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Collect money · {collecting?.number}</DialogTitle>
            <DialogDescription>
              {collecting
                ? `${collecting.clientName} still owes ${formatCurrency(collecting.balance)}.`
                : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label>Amount received</Label>
              <CurrencyInput value={amount} onChange={setAmount} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              {(["CASH", "MOMO"] as const).map((m) => (
                <Button
                  key={m}
                  type="button"
                  variant={method === m ? "default" : "outline"}
                  onClick={() => setMethod(m)}
                >
                  {m === "CASH" ? "Cash" : "MoMo"}
                </Button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              Recorded today, so it shows on today&apos;s daily report.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCollecting(null)}>
              Cancel
            </Button>
            <Button variant="success" onClick={submitCollect} disabled={busyCollect}>
              {busyCollect ? "Saving..." : "Save payment"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* --- delete ---------------------------------------------------------- */}
      <AlertDialog open={Boolean(deleting)} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete invoice {deleting?.number}?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleting
                ? `${deleting.clientName} · ${deleting.lines.length} item(s) · ${formatCurrency(
                    deleting.total
                  )}. It will disappear from the reports. A copy is kept in the admin activity log.`
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                confirmDelete();
              }}
              disabled={busyDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {busyDelete ? "Deleting..." : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
