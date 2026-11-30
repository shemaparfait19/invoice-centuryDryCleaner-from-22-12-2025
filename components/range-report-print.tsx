"use client";

// The PDF layout for /range-report. Kept to tables and simple blocks so
// html2canvas renders it predictably, and in the same black-and-white style
// as the invoice PDF.

import { forwardRef, type CSSProperties } from "react";
import { formatCurrency } from "@/lib/utils";
import {
  paymentStateOf,
  type ReportClientGroup,
  type ReportInvoice,
  type ReportTotals,
} from "@/lib/sales-report";

interface RangeReportPrintProps {
  fromLabel: string;
  toLabel: string;
  filterLabel: string;
  generatedAt: string;
  groups: ReportClientGroup[];
}

const cell: CSSProperties = {
  border: "1px solid #000",
  padding: "5px 6px",
  fontSize: "11px",
  verticalAlign: "top",
};

const headCell: CSSProperties = {
  ...cell,
  backgroundColor: "#000",
  color: "#fff",
  fontWeight: 700,
  letterSpacing: "0.04em",
  textTransform: "uppercase",
  fontSize: "10px",
};

const STATE_LABEL = {
  paid: "PAID",
  partial: "PARTLY PAID",
  unpaid: "NOT PAID",
} as const;

function totalsOf(groups: ReportClientGroup[]): ReportTotals {
  const invoices = groups.flatMap((group) => group.invoices);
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
  }

  return {
    invoiceCount: invoices.length,
    billed,
    paid,
    outstanding,
    paidCount,
    partialCount,
    unpaidCount,
    clientCount: groups.length,
    debtorCount: groups.filter((group) => group.balanceDue > 0.5).length,
  };
}

export const RangeReportPrint = forwardRef<HTMLDivElement, RangeReportPrintProps>(
  ({ fromLabel, toLabel, filterLabel, generatedAt, groups }, ref) => {
    const totals = totalsOf(groups);
    const invoices = groups
      .flatMap((group) => group.invoices)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

    const summary: Array<[string, string]> = [
      ["Invoices", String(totals.invoiceCount)],
      ["Total billed", formatCurrency(totals.billed)],
      ["Paid", formatCurrency(totals.paid)],
      ["Outstanding", formatCurrency(totals.outstanding)],
    ];

    return (
      <div
        ref={ref}
        style={{
          width: "210mm",
          minHeight: "297mm",
          backgroundColor: "#fff",
          color: "#000",
          padding: "12mm",
          fontFamily: "ui-sans-serif, system-ui, sans-serif",
          fontSize: "12px",
          lineHeight: 1.35,
        }}
      >
        {/* Header */}
        <div
          style={{
            borderBottom: "4px solid #000",
            paddingBottom: "10px",
            marginBottom: "12px",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
          }}
        >
          <div>
            <div
              style={{
                fontSize: "10px",
                letterSpacing: "0.22em",
                fontWeight: 700,
                marginBottom: "4px",
              }}
            >
              CENTURY DRY CLEANER
            </div>
            <div style={{ fontSize: "26px", fontWeight: 900, lineHeight: 1.1 }}>
              SALES &amp; DEBT REPORT
            </div>
            <div style={{ fontSize: "11px", marginTop: "4px" }}>
              {totals.paidCount} paid · {totals.partialCount} partly paid ·{" "}
              {totals.unpaidCount} not paid · {totals.debtorCount} client
              {totals.debtorCount === 1 ? "" : "s"} owing
            </div>
          </div>
          <div style={{ textAlign: "right", fontSize: "11px" }}>
            <div style={{ fontWeight: 700 }}>
              {fromLabel} – {toLabel}
            </div>
            <div>Showing: {filterLabel}</div>
            <div>Generated: {generatedAt}</div>
          </div>
        </div>

        {/* Summary boxes */}
        <table
          style={{ width: "100%", borderCollapse: "collapse", marginBottom: "12px" }}
        >
          <tbody>
            <tr>
              {summary.map(([label, value]) => (
                <td
                  key={label}
                  style={{
                    width: "25%",
                    border: "2px solid #000",
                    padding: "8px",
                    verticalAlign: "top",
                  }}
                >
                  <div style={{ fontSize: "10px", textTransform: "uppercase" }}>
                    {label}
                  </div>
                  <div style={{ fontSize: "16px", fontWeight: 900 }}>{value}</div>
                </td>
              ))}
            </tr>
          </tbody>
        </table>

        {/* Balances by client */}
        <div style={{ fontSize: "13px", fontWeight: 900, margin: "14px 0 6px" }}>
          BALANCES BY CLIENT
        </div>
        {groups.length === 0 ? (
          <div style={{ border: "1px solid #000", padding: "10px" }}>
            No invoices in this period.
          </div>
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th style={{ ...headCell, textAlign: "left" }}>Client</th>
                <th style={{ ...headCell, textAlign: "left" }}>Phone</th>
                <th style={{ ...headCell, textAlign: "right" }}>Invoices</th>
                <th style={{ ...headCell, textAlign: "right" }}>Billed</th>
                <th style={{ ...headCell, textAlign: "right" }}>Paid</th>
                <th style={{ ...headCell, textAlign: "right" }}>Balance</th>
              </tr>
            </thead>
            <tbody>
              {groups.map((group) => (
                <tr key={group.key}>
                  <td style={{ ...cell, fontWeight: 700 }}>{group.name}</td>
                  <td style={cell}>{group.phone || "—"}</td>
                  <td style={{ ...cell, textAlign: "right" }}>
                    {group.invoices.length}
                  </td>
                  <td style={{ ...cell, textAlign: "right" }}>
                    {formatCurrency(group.totalBilled)}
                  </td>
                  <td style={{ ...cell, textAlign: "right" }}>
                    {formatCurrency(group.totalPaid)}
                  </td>
                  <td
                    style={{
                      ...cell,
                      textAlign: "right",
                      fontWeight: group.balanceDue > 0.5 ? 900 : 400,
                    }}
                  >
                    {formatCurrency(group.balanceDue)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {/* Invoice list */}
        <div style={{ fontSize: "13px", fontWeight: 900, margin: "14px 0 6px" }}>
          INVOICE LIST
        </div>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={{ ...headCell, textAlign: "left" }}>Date</th>
              <th style={{ ...headCell, textAlign: "left" }}>Invoice</th>
              <th style={{ ...headCell, textAlign: "left" }}>Client</th>
              <th style={{ ...headCell, textAlign: "right" }}>Total</th>
              <th style={{ ...headCell, textAlign: "right" }}>Paid</th>
              <th style={{ ...headCell, textAlign: "right" }}>Balance</th>
              <th style={{ ...headCell, textAlign: "left" }}>Status</th>
            </tr>
          </thead>
          <tbody>
            {invoices.map((invoice: ReportInvoice) => (
              <tr key={invoice.id}>
                <td style={cell}>
                  {new Date(invoice.createdAt).toLocaleDateString()}
                </td>
                <td style={{ ...cell, fontFamily: "monospace", fontSize: "10px" }}>
                  {invoice.id}
                </td>
                <td style={cell}>
                  {invoice.clientName}
                  {invoice.clientPhone ? (
                    <span style={{ color: "#444" }}> · {invoice.clientPhone}</span>
                  ) : null}
                </td>
                <td style={{ ...cell, textAlign: "right" }}>
                  {formatCurrency(invoice.total)}
                </td>
                <td style={{ ...cell, textAlign: "right" }}>
                  {formatCurrency(invoice.amountPaid)}
                </td>
                <td
                  style={{
                    ...cell,
                    textAlign: "right",
                    fontWeight: invoice.balanceDue > 0.5 ? 900 : 400,
                  }}
                >
                  {formatCurrency(invoice.balanceDue)}
                </td>
                <td style={{ ...cell, fontWeight: 700 }}>
                  {STATE_LABEL[paymentStateOf(invoice)]}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <div
          style={{
            borderTop: "2px solid #000",
            marginTop: "14px",
            paddingTop: "6px",
            fontSize: "10px",
            display: "flex",
            justifyContent: "space-between",
          }}
        >
          <span>Amounts in RWF · Balance = total − payments received</span>
          <span>Century Dry Cleaner</span>
        </div>
      </div>
    );
  }
);

RangeReportPrint.displayName = "RangeReportPrint";
