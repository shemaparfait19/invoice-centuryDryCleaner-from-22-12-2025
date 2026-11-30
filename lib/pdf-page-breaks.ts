// Pure page-break calculation for the A4 PDFs. Kept free of DOM/PDF imports so
// it can be unit-tested: no break ever lands inside a row or block.

export interface Box {
  top: number;
  bottom: number;
}

/**
 * Y positions where a new page starts. Each cut is placed either exactly at
 * the page limit when no element straddles it, or at the closest element
 * boundary above the limit, so a page break never splits a row or a line.
 */
export function computePageStarts(
  boxes: Box[],
  totalHeightPx: number,
  pageHeightPx: number
): number[] {
  const boundaries = Array.from(
    new Set(boxes.map((box) => Math.round(box.bottom)))
  )
    .filter((bottom) => bottom > 0 && bottom < totalHeightPx - 1)
    .sort((a, b) => a - b);

  const starts: number[] = [];
  let start = 0;
  let guard = 0;

  while (totalHeightPx - start > pageHeightPx && guard++ < 1000) {
    const limit = start + pageHeightPx;
    const straddles = boxes.some(
      (box) => box.top < limit - 0.5 && box.bottom > limit + 0.5
    );

    if (!straddles) {
      starts.push(limit);
      start = limit;
      continue;
    }

    let candidate = -1;
    for (const boundary of boundaries) {
      if (boundary > limit) break;
      if (boundary > start + 1) candidate = boundary;
    }

    // No boundary fits on this page (an element taller than a page); fall back
    // to the limit so the document still progresses.
    const next = candidate > start ? candidate : limit;
    starts.push(next);
    start = next;
  }

  return starts;
}
