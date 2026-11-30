"use client";

// Shared A4 pagination for the html2canvas + jsPDF documents (range report and
// invoice). A tall document is split into pages only at element boundaries
// (table rows and top-level blocks), so a page break can never cut through a
// row or a line of text and no content is lost between pages.

import jsPDF from "jspdf";
import html2canvas from "html2canvas";
import { computePageStarts, type Box } from "./pdf-page-breaks";

const A4_WIDTH_MM = 210;
const A4_HEIGHT_MM = 297;

/**
 * Element boxes in canvas pixels, measured from the captured element's top.
 * Only safe break points are collected: table rows, whole tables, and blocks
 * that are not inside a table (a div inside a cell would split its row).
 */
function collectBoxes(container: HTMLElement, pxPerCss: number): Box[] {
  const root = container.getBoundingClientRect();
  const boxes: Box[] = [];

  container.querySelectorAll<HTMLElement>("tr, table, div").forEach((node) => {
    if (node.closest("table") && node.tagName !== "TR" && node.tagName !== "TABLE") {
      return;
    }
    const style = window.getComputedStyle(node);
    if (style.display === "inline" || style.display === "inline-block") return;
    const rect = node.getBoundingClientRect();
    if (rect.height <= 0) return;
    boxes.push({
      top: (rect.top - root.top) * pxPerCss,
      bottom: (rect.bottom - root.top) * pxPerCss,
    });
  });

  return boxes;
}

/**
 * Renders the element to an A4 PDF at the given scale, paginating without
 * splitting rows or blocks. Returns the jsPDF document for saving/sharing.
 */
export async function renderElementToPdf(
  container: HTMLElement,
  options: { scale?: number } = {}
): Promise<jsPDF> {
  const canvas = await html2canvas(container, {
    scale: options.scale ?? 1.5,
    useCORS: true,
    allowTaint: true,
    backgroundColor: "#ffffff",
  });

  const cssWidth = container.getBoundingClientRect().width || canvas.width;
  const pxPerCss = canvas.width / cssWidth;
  const pageHeightPx = Math.floor((canvas.width * A4_HEIGHT_MM) / A4_WIDTH_MM);
  const boxes = collectBoxes(container, pxPerCss);
  const starts = computePageStarts(boxes, canvas.height, pageHeightPx);
  const segments: Array<[number, number]> = [];
  let from = 0;
  for (const start of starts) {
    segments.push([from, start]);
    from = start;
  }
  segments.push([from, canvas.height]);

  const pdf = new jsPDF({
    orientation: "p",
    unit: "mm",
    format: "a4",
    compress: true,
  });

  segments.forEach(([top, bottom], index) => {
    const sliceHeight = Math.max(1, Math.round(bottom - top));
    const pageCanvas = document.createElement("canvas");
    pageCanvas.width = canvas.width;
    pageCanvas.height = sliceHeight;
    const context = pageCanvas.getContext("2d");
    if (!context) throw new Error("Could not prepare the PDF pages");

    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
    context.drawImage(
      canvas,
      0,
      top,
      canvas.width,
      sliceHeight,
      0,
      0,
      canvas.width,
      sliceHeight
    );

    if (index > 0) pdf.addPage();
    pdf.addImage(
      pageCanvas.toDataURL("image/jpeg", 0.85),
      "JPEG",
      0,
      0,
      A4_WIDTH_MM,
      (sliceHeight * A4_WIDTH_MM) / canvas.width,
      undefined,
      "FAST"
    );
  });

  return pdf;
}
