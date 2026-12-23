"use client";

// The downloadable receipt for one product sale. Drawn straight into the PDF
// with jsPDF (text, not a screenshot) so it stays sharp, small, and quick —
// no page rendering involved.

import jsPDF from "jspdf";
import { formatCurrency } from "./utils";
import {
  receiptLines,
  type ProductSaleReceiptData,
} from "@/components/product-sale-receipt";

// The Century logo as a data URL, loaded once.
let logoData: Promise<{ url: string; w: number; h: number } | null> | null = null;
function loadLogo() {
  if (!logoData) {
    logoData = new Promise((resolve) => {
      if (typeof window === "undefined") return resolve(null);
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        const scale = 240 / img.height;
        canvas.width = Math.round(img.width * scale);
        canvas.height = 240;
        canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve({ url: canvas.toDataURL("image/png"), w: canvas.width, h: canvas.height });
      };
      img.onerror = () => resolve(null);
      img.src = "/placeholder-logo.png";
    });
  }
  return logoData;
}

export async function generateProductSalePDF(sale: ProductSaleReceiptData): Promise<void> {
  const logo = await loadLogo();
  const doc = new jsPDF({ orientation: "p", unit: "mm", format: "a4" });

  const left = 15;
  const right = 195;
  const collected = sale.collected || 0;
  const paid = sale.amountPaidCash + sale.amountPaidMomo + collected;
  const balance = Math.max(0, sale.totalPrice - paid);
  const items = receiptLines(sale);
  const status =
    balance <= 0 ? "PAID" : paid > 0 ? "PARTLY PAID" : "ON CREDIT";

  // Header: logo, title, shop name (as on the dry-cleaning invoice)
  let headY = 12;
  if (logo) {
    const h = 20;
    doc.addImage(logo.url, "PNG", left, headY, (logo.w / logo.h) * h, h);
    headY += h + 2;
  }
  doc.setFont("helvetica", "bold");
  doc.setFontSize(24);
  doc.text(sale.lines?.length ? "INVOICE" : "RECEIPT", left, headY + 8);
  doc.setFontSize(15);
  doc.text("Century Dry Cleaner", left, headY + 15);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text("Products & cleaning supplies", left, headY + 20);
  const shift = headY - 12 + 3; // move everything below down past the logo

  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.text(`#${sale.number || sale.id.slice(0, 8).toUpperCase()}`, right, 22, {
    align: "right",
  });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text(`Date: ${new Date(sale.soldAt).toLocaleDateString()}`, right, 29, {
    align: "right",
  });
  doc.text(`Time: ${new Date(sale.soldAt).toLocaleTimeString()}`, right, 35, {
    align: "right",
  });

  doc.setLineWidth(0.8);
  doc.line(left, 42 + shift, right, 42 + shift);

  // Customer and payment state
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text("CUSTOMER", left, 52 + shift);
  doc.text("PAYMENT", 110, 52 + shift);
  doc.setFont("helvetica", "normal");
  doc.setLineWidth(0.3);
  doc.line(left, 54 + shift, 95, 54 + shift);
  doc.line(110, 54 + shift, right, 54 + shift);
  doc.setFontSize(12);
  doc.text(sale.clientName || "Walk-in customer", left, 61 + shift);
  if (sale.clientPhone) {
    doc.setFontSize(10);
    doc.text(sale.clientPhone, left, 66 + shift);
    doc.setFontSize(12);
  }
  doc.setFont("helvetica", "bold");
  doc.text(status, 110, 61 + shift);

  // The item
  const tableTop = 72 + shift;
  doc.setFontSize(10);
  doc.setFillColor(240, 240, 240);
  doc.rect(left, tableTop, right - left, 8, "F");
  doc.setFont("helvetica", "bold");
  doc.text("Item", left + 2, tableTop + 5.5);
  doc.text("Qty", 130, tableTop + 5.5, { align: "right" });
  doc.text("Unit price", 165, tableTop + 5.5, { align: "right" });
  doc.text("Amount", right - 2, tableTop + 5.5, { align: "right" });
  doc.setFont("helvetica", "normal");
  const rowH = 9;
  doc.rect(left, tableTop, right - left, 8 + rowH * items.length);
  items.forEach((item, i) => {
    const rowY = tableTop + 8 + rowH * i;
    doc.line(left, rowY, right, rowY);
    const unit = item.quantity ? item.totalPrice / item.quantity : item.totalPrice;
    doc.text(item.description, left + 2, rowY + 6);
    doc.text(String(item.quantity), 130, rowY + 6, { align: "right" });
    doc.text(formatCurrency(unit), 165, rowY + 6, { align: "right" });
    doc.text(formatCurrency(item.totalPrice), right - 2, rowY + 6, {
      align: "right",
    });
  });

  // Money
  let y = tableTop + 8 + rowH * items.length + 11;
  const amountX = right - 2;
  const labelX = 130;
  const line = (label: string, value: string, bold = false) => {
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.text(label, labelX, y, { align: "right" });
    doc.text(value, amountX, y, { align: "right" });
  };
  line("Total", formatCurrency(sale.totalPrice));
  y += 6;
  line("Cash", formatCurrency(sale.amountPaidCash));
  y += 6;
  line("MoMo", formatCurrency(sale.amountPaidMomo));
  y += 6;
  if (collected > 0) {
    line("Collected later", formatCurrency(collected));
    y += 6;
  }
  doc.setLineWidth(0.6);
  doc.line(120, y - 4, right, y - 4);
  line("Balance due", formatCurrency(balance), true);

  // Footer
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  const footY = Math.max(150, y + 20);
  doc.text("Thank you for your business.", left, footY);
  doc.text("Served by", 150, footY - 4);
  doc.setLineWidth(0.3);
  doc.line(150, footY + 4, right, footY + 4);

  doc.save(
    `receipt-${sale.id.slice(0, 8)}-${new Date(sale.soldAt)
      .toISOString()
      .slice(0, 10)}.pdf`
  );
}
