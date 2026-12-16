"use client";

import { useEffect, useState } from "react";

// A ring that shrinks from drop-off to the promised pickup time.
// Full ring = all the time we gave the client; empty = the deadline.
// Colour follows the status palette (good → warning → critical) and the
// time left is always written inside, so colour never carries it alone.

type Props = {
  start: string | Date; // when the clock started (invoice created)
  end: Date; // promised pickup moment
  size?: number;
  done?: boolean; // picked up / completed: freeze the ring
  className?: string;
};

export function pickupDateTime(date?: string, time?: string): Date | null {
  if (!date || !time) return null;
  const d = new Date(`${date}T${time.length === 5 ? `${time}:00` : time}`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function formatLeft(ms: number) {
  const abs = Math.abs(ms);
  const m = Math.floor(abs / 60000);
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  const mm = m % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${mm.toString().padStart(2, "0")}m`;
  if (m > 0) return `${mm}m`;
  return `${Math.floor(abs / 1000)}s`;
}

export function ExpressCountdown({ start, end, size = 64, done, className = "" }: Props) {
  // Start from the drop-off moment on the server render, then switch to the
  // real clock after mount, so server and browser HTML always match.
  const [now, setNow] = useState(() => new Date(start).getTime());
  useEffect(() => setNow(Date.now()), []);
  const startMs = new Date(start).getTime();
  const endMs = end.getTime();
  const left = endMs - now;

  useEffect(() => {
    if (done) return;
    // Every second in the last hour, otherwise twice a minute.
    const every = left < 3_600_000 ? 1000 : 30_000;
    const t = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(t);
  }, [done, left < 3_600_000]);

  const total = Math.max(endMs - startMs, 1);
  const fraction = done ? 1 : Math.min(Math.max(left / total, 0), 1);
  const overdue = !done && left < 0;

  const color = done
    ? "#0aac23"
    : overdue || fraction < 0.2
    ? "#dc3c3d"
    : fraction < 0.5
    ? "#f2a600"
    : "#0aac23";

  const stroke = Math.max(4, Math.round(size / 11));
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const label = done ? "Done" : overdue ? formatLeft(left) : formatLeft(left);
  const sub = done ? "" : overdue ? "late" : "left";
  const big = size >= 56;
  // Fit the label inside the ring with room to breathe: use ~60% of the
  // inner width, shrink for longer labels ("1h 05m"), never above 12px.
  const inner = size - stroke * 2;
  const fontSize = Math.max(6, Math.min(12, inner * 0.3, (inner * 0.6) / (label.length * 0.6)));

  return (
    <div
      className={`relative inline-flex items-center justify-center shrink-0 ${overdue ? "animate-pulse" : ""} ${className}`}
      style={{ width: size, height: size }}
      role="timer"
      aria-label={
        done ? "Express order completed" : overdue ? `Express pickup overdue by ${formatLeft(left)}` : `${formatLeft(left)} left until express pickup`
      }
      title={`Pickup ${end.toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })}`}
    >
      {/* Inline size: wins over parent rules like buttons' [&_svg]:size-4. */}
      <svg width={size} height={size} className="-rotate-90" style={{ width: size, height: size }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeWidth={stroke} className="text-muted/70" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={overdue ? 0 : c * (1 - fraction)}
          style={{ transition: "stroke-dashoffset 1s linear, stroke 0.6s" }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center leading-none text-center">
        <span
          className="font-semibold tabular-nums"
          style={{ fontSize, letterSpacing: "-0.02em", ...(overdue ? { color: "#c22f30" } : {}) }}
        >
          {label}
        </span>
        {big && sub && <span className="text-[9px] uppercase tracking-wide text-muted-foreground mt-0.5">{sub}</span>}
      </div>
    </div>
  );
}
