"use client";

// Turns a React report layout into a multi-page A4 PDF. Unlike an invoice
// (normally one page), a range report can run several pages; the shared
// pagination helper cuts only between table rows/blocks so no content is lost.

import React from "react";
import { createRoot } from "react-dom/client";
import { renderElementToPdf } from "./pdf-pagination";

export async function downloadReportPdf(
  element: React.ReactElement,
  filename: string
): Promise<void> {
  const container = document.createElement("div");
  container.style.position = "absolute";
  container.style.left = "-9999px";
  container.style.top = "0";
  container.style.background = "#ffffff";
  document.body.appendChild(container);

  const root = createRoot(container);
  try {
    root.render(element);
    // Two frames so fonts and layout settle before the capture. A hidden or
    // minimised tab never fires rAF, so a timer fallback keeps downloads
    // working there too.
    await new Promise<void>((resolve) => {
      let settled = false;
      const finish = () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      };
      requestAnimationFrame(() => requestAnimationFrame(finish));
      setTimeout(finish, 250);
    });

    const pdf = await renderElementToPdf(container);
    pdf.save(filename);
  } finally {
    root.unmount();
    document.body.removeChild(container);
  }
}
