"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, CalendarDays, Clock, Pencil, Zap } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { formatTime, getLocalDateString } from "@/lib/utils";
import { getDailyLimit, setDailyLimit, usePickupLoad } from "@/lib/pickup-load";
import { ExpressCountdown, pickupDateTime } from "@/components/express-countdown";

// One-tap pickup scheduling: staff pick a day chip and a time chip instead of
// fighting native date/time pickers. Each day shows how many pickups are
// already booked; a full day warns and offers a lighter day or Express.

const DAY_OFFSETS = [0, 1, 2, 3, 4, 7];
const TIMES = ["08:00", "10:00", "12:00", "14:00", "16:00", "17:00", "18:00", "19:00"];
const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
// Express turnarounds, in minutes.
const EXPRESS_MINUTES = [30, 60, 120, 180, 240, 360, 1440];
const expressLabel = (m: number) => (m < 60 ? `${m} min` : m === 1440 ? "24h" : `${m / 60}h`);

const addDays = (n: number) => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + n);
  return d;
};

const dayLabel = (n: number) =>
  n === 0 ? "Today" : n === 1 ? "Tomorrow" : n === 7 ? "Next week" : WEEKDAY[addDays(n).getDay()];

const niceDate = (value: string) =>
  new Date(`${value}T00:00`).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short" });

type Level = "free" | "busy" | "full";
const levelOf = (count: number, limit: number): Level =>
  count >= limit ? "full" : count >= limit * 0.75 ? "busy" : "free";

const LEVEL_DOT: Record<Level, string> = {
  free: "bg-emerald-500",
  busy: "bg-amber-500",
  full: "bg-red-600",
};

const chip = (active: boolean, disabled = false, level?: Level) =>
  `relative flex flex-col items-center justify-center rounded-lg border px-2.5 py-1.5 text-sm leading-tight transition-colors min-w-[68px] ${
    disabled
      ? "opacity-40 cursor-not-allowed"
      : active
      ? level === "full"
        ? "bg-red-600 text-white border-red-600 shadow-sm"
        : "bg-primary text-primary-foreground border-primary shadow-sm"
      : level === "full"
      ? "bg-red-50 border-red-200 hover:bg-red-100 dark:bg-red-950/30"
      : "bg-background hover:bg-muted"
  }`;

type Props = {
  date: string;
  time: string;
  onDate: (v: string) => void;
  onTime: (v: string) => void;
  isExpress: boolean;
  onExpress: (v: boolean) => void;
  /** When editing: don't count this invoice against its own day. */
  excludeInvoiceId?: string | null;
  /** When the countdown started (invoice created). Defaults to now. */
  startedAt?: string;
  dateError?: string;
  timeError?: string;
};

export function PickupQuickPicker({
  date,
  time,
  onDate,
  onTime,
  isExpress,
  onExpress,
  excludeInvoiceId,
  startedAt,
  dateError,
  timeError,
}: Props) {
  const { load } = usePickupLoad(21, excludeInvoiceId);
  const [limit, setLimit] = useState(getDailyLimit);
  const [editingLimit, setEditingLimit] = useState(false);
  const [startOfClock] = useState(() => startedAt || new Date().toISOString());

  const today = getLocalDateString();
  const isToday = date === today;
  const nowMinutes = new Date().getHours() * 60 + new Date().getMinutes();
  const pastToday = (t: string) => {
    const [h, m] = t.split(":").map(Number);
    return isToday && h * 60 + m <= nowMinutes;
  };

  const countOf = (d: string) => load[d]?.total ?? 0;
  const selectedCount = date ? countOf(date) : 0;
  const selectedLevel = date ? levelOf(selectedCount, limit) : "free";

  // The nearest later days that still have room, lightest first among ties.
  const alternatives = useMemo(() => {
    if (!date) return [];
    const out: { value: string; count: number }[] = [];
    const base = new Date(`${date}T00:00`);
    for (let i = 1; i <= 14 && out.length < 2; i++) {
      const d = new Date(base);
      d.setDate(d.getDate() + i);
      const value = getLocalDateString(d);
      const count = countOf(value);
      if (levelOf(count, limit) === "free") out.push({ value, count });
    }
    return out;
  }, [date, load, limit]);

  const setExpressIn = (minutes: number) => {
    const d = new Date(Date.now() + minutes * 60_000);
    // round up to the next 5 minutes, so the time reads cleanly
    d.setMinutes(Math.ceil(d.getMinutes() / 5) * 5, 0, 0);
    onDate(getLocalDateString(d));
    onTime(`${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`);
    onExpress(true);
  };

  const end = pickupDateTime(date, time);
  const summary = date && time ? `${niceDate(date)} at ${formatTime(time)}` : null;

  return (
    <div
      className={`space-y-3 rounded-xl border p-3 sm:p-4 transition-colors ${
        isExpress ? "border-amber-400 bg-amber-50/60 dark:bg-amber-950/20" : "bg-muted/20"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold text-sm flex items-center gap-1.5">
          Pickup *
          {isExpress && (
            <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-500 text-white text-[10px] font-bold px-2 py-0.5">
              <Zap className="h-3 w-3" /> EXPRESS
            </span>
          )}
        </p>
        {summary ? (
          <p className="text-sm font-medium text-primary">{summary}</p>
        ) : (
          <p className="text-xs text-muted-foreground">Tap a day, then a time</p>
        )}
      </div>

      {/* Express toggle */}
      <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-background/70 px-3 py-2">
        <Zap className={`h-4 w-4 ${isExpress ? "text-amber-500" : "text-muted-foreground"}`} />
        <Label htmlFor="express-switch" className="text-sm font-medium cursor-pointer">
          Express order
        </Label>
        <Switch id="express-switch" checked={isExpress} onCheckedChange={onExpress} />
        {isExpress && (
          <div className="flex flex-wrap gap-1.5 w-full sm:w-auto sm:ml-auto">
            <span className="text-xs text-muted-foreground self-center mr-1">Ready in</span>
            {EXPRESS_MINUTES.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setExpressIn(m)}
                className="rounded-md border border-amber-300 bg-white px-2 py-1 text-xs font-semibold hover:bg-amber-100 dark:bg-transparent"
              >
                {expressLabel(m)}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Day */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <Label className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <CalendarDays className="h-3.5 w-3.5" /> Day · pickups already booked
          </Label>
          {editingLimit ? (
            <span className="flex items-center gap-1 text-xs">
              Daily limit
              <Input
                type="number"
                min={1}
                autoFocus
                defaultValue={limit}
                className="h-7 w-16 text-xs"
                onBlur={(e) => {
                  const v = parseInt(e.target.value, 10);
                  if (v > 0) {
                    setLimit(v);
                    setDailyLimit(v);
                  }
                  setEditingLimit(false);
                }}
                onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
              />
            </span>
          ) : (
            <button
              type="button"
              onClick={() => setEditingLimit(true)}
              className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
              title="Change how many pickups make a day full"
            >
              Limit {limit}/day <Pencil className="h-3 w-3" />
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {DAY_OFFSETS.map((n) => {
            const d = addDays(n);
            const value = getLocalDateString(d);
            const count = countOf(value);
            const level = levelOf(count, limit);
            return (
              <button
                key={n}
                type="button"
                className={chip(date === value, false, level)}
                onClick={() => onDate(value)}
                aria-pressed={date === value}
                aria-label={`${dayLabel(n)} ${d.getDate()}, ${count} pickups booked${level === "full" ? ", full" : level === "busy" ? ", busy" : ""}`}
              >
                <span className="font-medium">{dayLabel(n)}</span>
                <span className="text-[11px] opacity-80">
                  {n >= 2 && n !== 7 ? "" : `${WEEKDAY[d.getDay()]} `}
                  {d.getDate()}
                </span>
                <span className="mt-0.5 flex items-center gap-1 text-[10px] font-semibold opacity-90">
                  <span className={`h-1.5 w-1.5 rounded-full ${LEVEL_DOT[level]}`} />
                  {level === "full" ? "Full" : `${count}`}
                </span>
              </button>
            );
          })}
          <Input
            type="date"
            aria-label="Other pickup date"
            min={today}
            value={date}
            onChange={(e) => onDate(e.target.value)}
            className="w-auto h-auto min-h-[58px]"
          />
        </div>
        {dateError && <p className="text-sm text-red-500">{dateError}</p>}
      </div>

      {/* Busy / full day warning */}
      {date && selectedLevel !== "free" && !isExpress && (
        <div
          role="alert"
          className={`rounded-lg border px-3 py-2.5 text-sm ${
            selectedLevel === "full"
              ? "border-red-300 bg-red-50 text-red-900 dark:bg-red-950/40 dark:text-red-100"
              : "border-amber-300 bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-100"
          }`}
        >
          <p className="flex items-start gap-2 font-medium">
            <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
            {selectedLevel === "full"
              ? `${niceDate(date)} is full: ${selectedCount} pickup${selectedCount === 1 ? "" : "s"} already booked (limit ${limit}).`
              : `${niceDate(date)} is busy: ${selectedCount} of ${limit} pickups booked.`}
          </p>
          <p className="text-xs mt-1 opacity-80 pl-6">Suggest another day to the client, or make it Express.</p>
          <div className="flex flex-wrap gap-1.5 mt-2 pl-6">
            {alternatives.map((a) => (
              <button
                key={a.value}
                type="button"
                onClick={() => onDate(a.value)}
                className="rounded-md border bg-white px-2.5 py-1 text-xs font-semibold text-foreground hover:bg-muted dark:bg-background"
              >
                Move to {new Date(`${a.value}T00:00`).toLocaleDateString(undefined, { weekday: "short", day: "numeric" })} · {a.count} booked
              </button>
            ))}
            <button
              type="button"
              onClick={() => onExpress(true)}
              className="inline-flex items-center gap-1 rounded-md bg-amber-500 px-2.5 py-1 text-xs font-semibold text-white hover:bg-amber-600"
            >
              <Zap className="h-3 w-3" /> Make it Express
            </button>
          </div>
        </div>
      )}

      {/* Time */}
      <div className="space-y-1.5">
        <Label className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Clock className="h-3.5 w-3.5" /> Time
        </Label>
        <div className="flex flex-wrap gap-1.5">
          {TIMES.map((t) => {
            const disabled = pastToday(t);
            const atHour = date ? load[date]?.byHour[parseInt(t, 10)] ?? 0 : 0;
            return (
              <button
                key={t}
                type="button"
                disabled={disabled}
                className={chip(time === t, disabled)}
                onClick={() => onTime(t)}
                aria-pressed={time === t}
              >
                <span className="font-medium">{formatTime(t)}</span>
                {atHour > 0 && <span className="text-[10px] opacity-75">{atHour} booked</span>}
              </button>
            );
          })}
          <Input
            type="time"
            aria-label="Other pickup time"
            value={time}
            onChange={(e) => onTime(e.target.value)}
            className="w-auto"
          />
        </div>
        {timeError && <p className="text-sm text-red-500">{timeError}</p>}
      </div>

      {/* Express countdown preview */}
      {isExpress && end && (
        <div className="flex items-center gap-3 rounded-lg border border-amber-300 bg-background px-3 py-2">
          <ExpressCountdown start={startOfClock} end={end} size={60} />
          <div className="text-sm">
            <p className="font-semibold">Client comes back {formatTime(time)}</p>
            <p className="text-xs text-muted-foreground">
              The ring shrinks until pickup time. It shows on the dashboard and Pickups page.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
