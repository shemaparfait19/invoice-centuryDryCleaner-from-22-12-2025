"use client";

// One table of product sales, used for every list on the products page: a
// day's sales, a client's debts and the search results. Rows edit in place
// (pencil, Enter saves, Esc cancels) and open their receipt on click.

import { Check, Pencil, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CurrencyInput } from "@/components/ui/currency-input";
import { formatCurrency } from "@/lib/utils";
import type { ReportExtraSale } from "@/lib/daily-cash-report";

export type SaleRowData = Omit<ReportExtraSale, "account"> & {
  account?: ReportExtraSale["account"];
  collected?: number;
};

export type EditValues = {
  name: string;
  client: string;
  quantity: string;
  amount: string;
  cash: string;
  momo: string;
};

export type SaleEditor = {
  editingId: string | null;
  values: EditValues;
  set: (patch: Partial<EditValues>) => void;
  start: (sale: SaleRowData) => void;
  cancel: () => void;
  save: (sale: SaleRowData) => void;
  saving: boolean;
};

export const PRODUCT_OPTIONS_ID = "product-sale-options";

const num = (value: string) => Number(value.replace(/[^0-9.]/g, "")) || 0;
const money = (value: number) => (value ? formatCurrency(value) : "—");

export function owingOf(sale: SaleRowData): number {
  return Math.max(
    0,
    sale.totalPrice -
      sale.amountPaidCash -
      sale.amountPaidMomo -
      (sale.collected || 0)
  );
}

export function totalsOf(sales: SaleRowData[]) {
  return sales.reduce(
    (sum, sale) => ({
      qty: sum.qty + sale.quantity,
      total: sum.total + sale.totalPrice,
      cash: sum.cash + sale.amountPaidCash,
      momo: sum.momo + sale.amountPaidMomo,
      collected: sum.collected + (sale.collected || 0),
      owing: sum.owing + owingOf(sale),
    }),
    { qty: 0, total: 0, cash: 0, momo: 0, collected: 0, owing: 0 }
  );
}

const cell = "border border-border px-2 py-1.5";
const field =
  "h-8 rounded border border-input bg-background px-1 text-sm";

export function SaleTable({
  sales,
  editor,
  emptyText,
  showDate = false,
  showTime = false,
  showCollected = false,
  showTotals = true,
  onOpen,
  onDelete,
  onCollect,
}: {
  sales: SaleRowData[];
  editor: SaleEditor;
  emptyText: string;
  showDate?: boolean;
  showTime?: boolean;
  showCollected?: boolean;
  showTotals?: boolean;
  onOpen: (sale: SaleRowData) => void;
  onDelete: (sale: SaleRowData) => void;
  onCollect?: (sale: SaleRowData) => void;
}) {
  const totals = totalsOf(sales);
  const columns = 7 + (showCollected ? 1 : 0) + (showDate || showTime ? 1 : 0);

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="bg-muted">
            {(showDate || showTime) && (
              <th className={`${cell} text-left`}>{showDate ? "Sold" : "Time"}</th>
            )}
            <th className={`${cell} text-left`}>Product</th>
            <th className={`${cell} text-left`}>Client</th>
            <th className={`${cell} text-right`}>Qty</th>
            <th className={`${cell} text-right`}>Amount</th>
            <th className={`${cell} text-right`}>Cash</th>
            <th className={`${cell} text-right`}>MoMo</th>
            {showCollected && (
              <th className={`${cell} text-right`}>Collected later</th>
            )}
            <th className={`${cell} text-right`}>Owing</th>
            <th className={cell} />
          </tr>
        </thead>
        <tbody>
          {sales.length === 0 && (
            <tr>
              <td
                className={`${cell} text-muted-foreground`}
                colSpan={columns + 1}
              >
                {emptyText}
              </td>
            </tr>
          )}
          {sales.map((sale) => {
            const when = new Date(sale.soldAt);
            const whenCell = (showDate || showTime) && (
              <td className={`${cell} whitespace-nowrap text-muted-foreground`}>
                {showDate
                  ? when.toLocaleDateString()
                  : when.toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
              </td>
            );

            if (editor.editingId === sale.id) {
              const v = editor.values;
              const rowOwing = Math.max(
                0,
                num(v.amount) - num(v.cash) - num(v.momo) - (sale.collected || 0)
              );
              return (
                <tr
                  key={sale.id}
                  className="bg-muted/40"
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      editor.save(sale);
                    }
                    if (event.key === "Escape") editor.cancel();
                  }}
                >
                  {whenCell}
                  <td className={cell}>
                    <input
                      value={v.name}
                      list={PRODUCT_OPTIONS_ID}
                      autoFocus
                      onChange={(event) => editor.set({ name: event.target.value })}
                      className={`${field} w-full min-w-[10rem]`}
                    />
                  </td>
                  <td className={cell}>
                    <input
                      value={v.client}
                      placeholder="Walk-in"
                      onChange={(event) =>
                        editor.set({ client: event.target.value })
                      }
                      className={`${field} w-32`}
                    />
                  </td>
                  <td className={`${cell} text-right`}>
                    <input
                      value={v.quantity}
                      inputMode="numeric"
                      onChange={(event) =>
                        editor.set({
                          quantity: event.target.value.replace(/[^0-9]/g, ""),
                        })
                      }
                      className={`${field} w-12 text-right`}
                    />
                  </td>
                  <td className={`${cell} text-right`}>
                    <CurrencyInput
                      value={v.amount}
                      onChange={(amount) => editor.set({ amount })}
                      className="h-8 w-24 text-right"
                    />
                  </td>
                  <td className={`${cell} text-right`}>
                    <CurrencyInput
                      value={v.cash}
                      onChange={(cash) => editor.set({ cash })}
                      className="h-8 w-24 text-right"
                    />
                  </td>
                  <td className={`${cell} text-right`}>
                    <CurrencyInput
                      value={v.momo}
                      onChange={(momo) => editor.set({ momo })}
                      className="h-8 w-24 text-right"
                    />
                  </td>
                  {showCollected && (
                    <td className={`${cell} text-right`}>
                      {money(sale.collected || 0)}
                    </td>
                  )}
                  <td
                    className={`${cell} text-right ${
                      rowOwing > 0 ? "font-bold text-red-600" : ""
                    }`}
                  >
                    {money(rowOwing)}
                  </td>
                  <td className={`${cell} whitespace-nowrap text-center`}>
                    <button
                      type="button"
                      title="Save (Enter)"
                      onClick={() => editor.save(sale)}
                      disabled={editor.saving}
                      className="mr-2 rounded p-1 text-green-700 hover:bg-green-50"
                    >
                      <Check className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      title="Cancel (Esc)"
                      onClick={editor.cancel}
                      className="rounded p-1 text-muted-foreground hover:bg-muted"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </td>
                </tr>
              );
            }

            const owing = owingOf(sale);
            return (
              <tr
                key={sale.id}
                className="cursor-pointer hover:bg-muted/40"
                onClick={() => onOpen(sale)}
                title="Open the receipt"
              >
                {whenCell}
                <td className={cell}>
                  {sale.description}
                  {sale.notes ? (
                    <div className="mt-0.5 max-w-[16rem] truncate text-xs italic text-muted-foreground" title={sale.notes}>
                      {sale.notes}
                    </div>
                  ) : null}
                </td>
                <td className={cell}>
                  {sale.clientName || (
                    <span className="text-muted-foreground">Walk-in</span>
                  )}
                </td>
                <td className={`${cell} text-right`}>{sale.quantity}</td>
                <td className={`${cell} text-right`}>{money(sale.totalPrice)}</td>
                <td className={`${cell} text-right`}>
                  {money(sale.amountPaidCash)}
                </td>
                <td className={`${cell} text-right`}>
                  {money(sale.amountPaidMomo)}
                </td>
                {showCollected && (
                  <td className={`${cell} text-right`}>
                    {money(sale.collected || 0)}
                  </td>
                )}
                <td
                  className={`${cell} text-right ${
                    owing > 0 ? "font-bold text-red-600" : ""
                  }`}
                >
                  {money(owing)}
                </td>
                <td className={`${cell} whitespace-nowrap text-center`}>
                  {onCollect && owing > 0 && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="mr-2 h-7 px-2"
                      onClick={(event) => {
                        event.stopPropagation();
                        onCollect(sale);
                      }}
                    >
                      Collect
                    </Button>
                  )}
                  <button
                    type="button"
                    title="Edit this sale"
                    onClick={(event) => {
                      event.stopPropagation();
                      editor.start(sale);
                    }}
                    className="mr-1 rounded p-1 text-primary hover:bg-accent"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    title="Delete this sale"
                    onClick={(event) => {
                      event.stopPropagation();
                      onDelete(sale);
                    }}
                    className="rounded p-1 text-red-600 hover:bg-red-50"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
        {showTotals && sales.length > 0 && (
          <tfoot>
            <tr className="bg-muted/50 font-bold">
              {(showDate || showTime) && <td className={cell} />}
              <td className={cell}>TOTAL</td>
              <td className={cell} />
              <td className={`${cell} text-right`}>{totals.qty}</td>
              <td className={`${cell} text-right`}>
                {formatCurrency(totals.total)}
              </td>
              <td className={`${cell} text-right`}>
                {formatCurrency(totals.cash)}
              </td>
              <td className={`${cell} text-right`}>
                {formatCurrency(totals.momo)}
              </td>
              {showCollected && (
                <td className={`${cell} text-right`}>
                  {formatCurrency(totals.collected)}
                </td>
              )}
              <td className={`${cell} text-right text-red-600`}>
                {formatCurrency(totals.owing)}
              </td>
              <td className={cell} />
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}
