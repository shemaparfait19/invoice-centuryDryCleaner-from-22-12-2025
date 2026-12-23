// Small pictures for product sizes, so staff spot the right button at a
// glance: Box, Ijerekani (jerrycan), Akabido 5L (big container), 1L (bottle).
// Drawn in the same 2px line style as the app's other icons.

type Kind = "box" | "jerrycan" | "container" | "bottle" | "other";

export function sizeKind(label: string): Kind {
  const l = label.toLowerCase();
  if (/box|carton|ikarito/.test(l)) return "box";
  if (/jerekani|jerrycan|jerry/.test(l)) return "jerrycan";
  if (/akabido|bidon|\b[2-9]\d*\s*l\b|\b\d{2,}\s*l\b|gallon/.test(l)) return "container";
  if (/\b(1|0?\.5|500\s*ml|ml)\b|1\s*l\b|litre|liter|bottle|icupa/.test(l)) return "bottle";
  return "other";
}

export function SizeIcon({ label, className = "h-4 w-4" }: { label: string; className?: string }) {
  const kind = sizeKind(label);
  const common = {
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    className,
    "aria-hidden": true,
  };
  switch (kind) {
    case "box":
      return (
        <svg {...common}>
          <path d="M21 8 12 3 3 8v8l9 5 9-5Z" />
          <path d="m3 8 9 5 9-5" />
          <path d="M12 13v8" />
          <path d="m7.5 5.5 9 5" />
        </svg>
      );
    case "jerrycan":
      return (
        <svg {...common}>
          <path d="M5 9a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2Z" />
          <path d="M8 7V4h6v3" />
          <path d="M10 4v3M12 4v3" />
          <path d="M16 7l1.5-3h2" />
          <path d="M8 12h8v5H8z" />
        </svg>
      );
    case "container":
      return (
        <svg {...common}>
          <path d="M8 3h8" />
          <path d="M9 3v3" />
          <path d="M6 6h12a1 1 0 0 1 1 1v12a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V7a1 1 0 0 1 1-1Z" />
          <path d="M15 9h1.5a1.5 1.5 0 0 1 0 3H15" />
          <path d="M5 14h14" />
        </svg>
      );
    case "bottle":
      return (
        <svg {...common}>
          <path d="M10 2h4" />
          <path d="M10 2v4l-2 3v11a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2V9l-2-3V2" />
          <path d="M8 13h8" />
        </svg>
      );
    default:
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8" />
          <path d="M12 8v8M8 12h8" />
        </svg>
      );
  }
}
