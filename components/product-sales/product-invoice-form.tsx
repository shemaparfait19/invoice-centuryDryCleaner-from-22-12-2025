"use client";

// The product invoice form, laid out like the dry-cleaning invoice form:
// client information (name required, phone optional, saved to the same
// clients list the dry cleaner uses), invoice date, items with
// quantity × unit price = amount, payment, notes. Used for a new invoice
// and, inside a dialog, to edit one.
//
// A new invoice being typed is kept on this device as you type, so a
// refresh, a closed tab or a failed save never loses it.

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Minus, Plus, Save, Trash2, UserCheck, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CurrencyInput } from "@/components/ui/currency-input";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/hooks/use-toast";
import { supabase } from "@/lib/supabase";
import {
  formatCurrency,
  getLocalDateString,
  normalizePhoneForMatch,
} from "@/lib/utils";
import { sizesFor } from "@/lib/item-catalog-db";
import { ProductPicker } from "@/components/product-sales/product-picker";
import { SizeIcon } from "@/components/size-icon";
import {
  checkInvoice,
  createProductInvoice,
  soldAtFor,
  updateProductInvoice,
  type ProductInvoice,
  type SaveInput,
} from "@/lib/product-invoices";
import { SELL_FROM_STOCK_ONLY, getSetting } from "@/lib/app-settings";
import { fetchStock, stockKey } from "@/lib/product-stock";

export type ClientOption = { id: string; name: string; phone: string };
type PayMode = "cash" | "momo" | "split" | "credit";

const PAY_LABELS: Record<PayMode, string> = {
  cash: "Cash",
  momo: "MoMo",
  split: "Cash + MoMo",
  credit: "On credit",
};

type Line = {
  key: number;
  id?: string;
  product: string;
  size: string | null;
  quantity: string;
  unitPrice: string;
  collected: number;
};

const DRAFT_KEY = "product-invoice-draft-v1";

const toNumber = (value: string) => Number(String(value).replace(/[^0-9.]/g, "")) || 0;
const nameKey = (name?: string | null) =>
  (name || "").trim().replace(/\s+/g, " ").toLowerCase();
const qtyOf = (line: Line) => Math.max(1, Math.round(Number(line.quantity) || 1));
const lineTotal = (line: Line) => qtyOf(line) * toNumber(line.unitPrice);
const describe = (line: Line) =>
  line.size ? `${line.product} (${line.size})` : line.product;

// Rwandan mobiles: 078… becomes +25078…; anything else is kept as typed.
const cleanPhone = (raw: string) => {
  const v = raw.trim().replace(/\s+/g, "");
  if (!v) return "";
  if (/^0(7[2389])/.test(v)) return v.replace(/^0/, "+250");
  if (/^2507/.test(v)) return "+" + v;
  return v;
};

const ymdOf = (iso: string) => {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

let nextKey = 1;
const emptyLine = (): Line => ({
  key: nextKey++,
  product: "",
  size: null,
  quantity: "1",
  unitPrice: "",
  collected: 0,
});

// "Omo (1L)" → product "Omo", size "1L".
function splitDescription(description: string) {
  const m = description.match(/^(.*?)\s*\(([^)]*)\)\s*$/);
  return m ? { product: m[1], size: m[2] } : { product: description, size: null };
}

function linesFrom(inv: ProductInvoice): Line[] {
  return inv.lines.map((l) => {
    const { product, size } = splitDescription(l.description);
    const qty = Math.max(1, l.quantity || 1);
    return {
      key: nextKey++,
      id: l.id,
      product,
      size,
      quantity: String(qty),
      unitPrice: String(Math.round((l.totalPrice / qty) * 100) / 100),
      collected: l.collected,
    };
  });
}

function payModeOf(inv: ProductInvoice): PayMode {
  const owed = inv.total - inv.collected;
  if (inv.paidCash <= 0 && inv.paidMomo <= 0) return "credit";
  if (inv.paidMomo <= 0 && Math.abs(inv.paidCash - owed) < 1) return "cash";
  if (inv.paidCash <= 0 && Math.abs(inv.paidMomo - owed) < 1) return "momo";
  return "split";
}

function Section({
  n,
  title,
  hint,
  children,
}: {
  n: number;
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="px-4 py-4 sm:px-6">
      <div className="mb-3 flex items-center gap-2">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
          {n}
        </span>
        <span className="font-semibold">{title}</span>
        {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
      </div>
      {children}
    </section>
  );
}

export function ProductInvoiceForm({
  clients,
  catalogReady,
  editing,
  debtFor,
  onClientSaved,
  onSaved,
  onCancel,
}: {
  clients: ClientOption[];
  catalogReady: boolean;
  // When set, the form edits this invoice instead of making a new one.
  editing?: ProductInvoice | null;
  debtFor: (name: string) => { owed: number; count: number } | undefined;
  onClientSaved: (client: ClientOption) => void;
  onSaved: (invoice: ProductInvoice, clientPhone: string | null) => Promise<void> | void;
  onCancel?: () => void;
}) {
  const isEdit = Boolean(editing);
  const today = getLocalDateString();

  // --- state --------------------------------------------------------------
  const [clientName, setClientName] = useState(editing?.clientName || "");
  const [clientPhone, setClientPhone] = useState(
    (editing && clients.find((c) => c.id === editing.clientId)?.phone) || ""
  );
  const [clientId, setClientId] = useState<string | null>(editing?.clientId ?? null);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [date, setDate] = useState(editing ? ymdOf(editing.soldAt) : today);
  const [lines, setLines] = useState<Line[]>(() =>
    editing ? linesFrom(editing) : [emptyLine()]
  );
  const [payMode, setPayMode] = useState<PayMode>(editing ? payModeOf(editing) : "cash");
  const [splitCash, setSplitCash] = useState(editing ? String(editing.paidCash || "") : "");
  const [splitMomo, setSplitMomo] = useState(editing ? String(editing.paidMomo || "") : "");
  const [notes, setNotes] = useState(editing?.notes || "");
  const [saving, setSaving] = useState(false);
  const [restored, setRestored] = useState(false);
  const nameInput = useRef<HTMLInputElement>(null);
  const firstProduct = useRef<HTMLInputElement>(null);

  // --- "sell only from stock" (switched on in /admin) ----------------------
  const [stockOnly, setStockOnly] = useState(false);
  const [stockLeft, setStockLeft] = useState<Map<string, number>>(new Map());
  const loadStock = async (): Promise<{ on: boolean; left: Map<string, number> }> => {
    const { value } = await getSetting(SELL_FROM_STOCK_ONLY, false);
    const on = Boolean(value);
    let left = new Map<string, number>();
    if (on) {
      const { rows } = await fetchStock();
      left = new Map(rows.map((r) => [stockKey(r.name), r.closing]));
    }
    setStockOnly(on);
    setStockLeft(left);
    return { on, left };
  };
  useEffect(() => {
    loadStock().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // --- keep the draft of a new invoice on this device ----------------------
  const loaded = useRef(false);
  useEffect(() => {
    if (isEdit) return;
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (raw) {
        const d = JSON.parse(raw);
        if (d && (d.clientName || d.lines?.some((l: Line) => l.product))) {
          setClientName(d.clientName || "");
          setClientPhone(d.clientPhone || "");
          setClientId(d.clientId ?? null);
          if (d.date && d.date <= today) setDate(d.date);
          if (Array.isArray(d.lines) && d.lines.length) {
            setLines(d.lines.map((l: Line) => ({ ...l, key: nextKey++ })));
          }
          setPayMode(d.payMode || "cash");
          setSplitCash(d.splitCash || "");
          setSplitMomo(d.splitMomo || "");
          setNotes(d.notes || "");
          setRestored(true);
        }
      }
    } catch {
      /* a broken draft is ignored */
    }
    loaded.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (isEdit || !loaded.current) return;
    const empty = !clientName.trim() && !lines.some((l) => l.product) && !notes.trim();
    try {
      if (empty) localStorage.removeItem(DRAFT_KEY);
      else
        localStorage.setItem(
          DRAFT_KEY,
          JSON.stringify({
            clientName,
            clientPhone,
            clientId,
            date,
            lines,
            payMode,
            splitCash,
            splitMomo,
            notes,
          })
        );
    } catch {
      /* storage full or blocked */
    }
  }, [isEdit, clientName, clientPhone, clientId, date, lines, payMode, splitCash, splitMomo, notes]);

  // Leaving the page with an unsaved edit asks first.
  const dirty = isEdit || clientName.trim() !== "" || lines.some((l) => l.product);
  useEffect(() => {
    if (!dirty || !isEdit) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, isEdit]);

  // --- client -------------------------------------------------------------
  const picked = clientId ? clients.find((c) => c.id === clientId) : undefined;
  const phoneKey = normalizePhoneForMatch(clientPhone);
  const byPhone =
    !picked && phoneKey.length >= 9
      ? clients.find((c) => normalizePhoneForMatch(c.phone) === phoneKey)
      : undefined;
  const sameName = !picked
    ? clients.filter((c) => nameKey(c.name) === nameKey(clientName))
    : [];
  // The client this invoice will be linked to, if it already exists.
  const existing =
    picked ||
    byPhone ||
    (!phoneKey && sameName.length === 1 ? sameName[0] : undefined);
  // Editing an invoice whose client isn't in the list (an old sale typed by
  // name only): keep its id rather than making a new client.
  const keepId = isEdit && clientId && !picked && nameKey(clientName) === nameKey(editing?.clientName)
    ? clientId
    : null;

  const suggestions = useMemo(() => {
    const q = clientName.trim().toLowerCase();
    if (!q || picked) return [];
    const digits = normalizePhoneForMatch(q);
    return clients
      .filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          (digits.length >= 3 && normalizePhoneForMatch(c.phone).includes(digits))
      )
      .slice(0, 8);
  }, [clientName, clients, picked]);

  const pickClient = (c: ClientOption) => {
    setClientId(c.id);
    setClientName(c.name);
    setClientPhone(c.phone || "");
    setShowSuggestions(false);
  };

  const debt = existing && !isEdit ? debtFor(existing.name) : undefined;

  // --- items --------------------------------------------------------------
  const update = (key: number, patch: Partial<Line>) =>
    setLines((all) => all.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const pickProduct = (line: Line, name: string) => {
    const sizes = catalogReady ? sizesFor(name) : [];
    const only = sizes.length === 1 && sizes[0].price ? sizes[0] : null;
    update(line.key, {
      product: name,
      size: only ? only.label : null,
      unitPrice: only ? String(only.price) : name === line.product ? line.unitPrice : "",
    });
  };

  const pickSize = (line: Line, label: string | null) => {
    const price =
      label && catalogReady
        ? sizesFor(line.product).find((s) => s.label === label)?.price ?? null
        : null;
    update(line.key, { size: label, unitPrice: price ? String(price) : line.unitPrice });
  };

  const removeLine = (line: Line) => {
    if (line.collected > 0) {
      toast({
        title: "This item can't be removed",
        description: `${formatCurrency(line.collected)} was already collected on it later.`,
        variant: "destructive",
      });
      return;
    }
    setLines((all) => all.filter((l) => l.key !== line.key));
  };

  // How many of this product+size this invoice may use: what is in stock,
  // plus what this invoice already took when it was first saved.
  const availableFor = (name: string, left: Map<string, number>) => {
    const k = stockKey(name);
    if (!left.has(k)) return null; // not in stock at all
    const already = (editing?.lines || [])
      .filter((l) => stockKey(l.description) === k)
      .reduce((n, l) => n + l.quantity, 0);
    return (left.get(k) || 0) + already;
  };
  const wantedFor = (name: string) =>
    lines
      .filter((l) => l.product && stockKey(describe(l)) === stockKey(name))
      .reduce((n, l) => n + qtyOf(l), 0);
  const stockProblems = (left: Map<string, number>) => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const l of lines.filter((x) => x.product)) {
      const name = describe(l);
      if (seen.has(stockKey(name))) continue;
      seen.add(stockKey(name));
      const have = availableFor(name, left);
      if (have === null) out.push(`${name} is not in stock`);
      else if (wantedFor(name) > have) out.push(`${name}: only ${Math.max(0, have)} left`);
    }
    return out;
  };

  const filled = lines.filter((l) => l.product);
  const total = filled.reduce((sum, l) => sum + lineTotal(l), 0);
  const collected = filled.reduce((sum, l) => sum + l.collected, 0);

  // --- payment ------------------------------------------------------------
  const due = Math.max(0, total - collected);
  const paidCash = payMode === "cash" ? due : payMode === "split" ? toNumber(splitCash) : 0;
  const paidMomo = payMode === "momo" ? due : payMode === "split" ? toNumber(splitMomo) : 0;
  const balance = Math.max(0, total - collected - paidCash - paidMomo);

  const reset = () => {
    setClientName("");
    setClientPhone("");
    setClientId(null);
    setDate(today);
    setLines([emptyLine()]);
    setPayMode("cash");
    setSplitCash("");
    setSplitMomo("");
    setNotes("");
    setRestored(false);
    try {
      localStorage.removeItem(DRAFT_KEY);
    } catch {}
  };

  // Finds the client, or saves a new one in the shared clients list.
  const ensureClient = async (): Promise<ClientOption> => {
    const phone = cleanPhone(clientPhone);
    if (keepId) return { id: keepId, name: clientName.trim(), phone };
    if (existing) {
      if (phone && !existing.phone) {
        const { error } = await supabase.from("clients").update({ phone }).eq("id", existing.id);
        if (!error) {
          const updated = { ...existing, phone };
          onClientSaved(updated);
          return updated;
        }
      }
      return existing;
    }
    const { data, error } = await supabase
      .from("clients")
      .insert({ name: clientName.trim().replace(/\s+/g, " "), phone: phone || null })
      .select("id, name, phone")
      .single();
    if (error) {
      if (/null value|not-null/i.test(error.message)) {
        throw new Error(
          "Clients without a phone can't be saved yet. Run scripts/make-client-phone-optional.sql in Supabase, or enter the phone."
        );
      }
      if (/duplicate|unique/i.test(error.message)) {
        throw new Error("Another client already has this phone number — pick them from the list.");
      }
      throw new Error(error.message);
    }
    const saved = { ...(data as any), phone: (data as any).phone || "" } as ClientOption;
    onClientSaved(saved);
    return saved;
  };

  const soldAt = () => {
    // Same day as before: keep the original time so the report doesn't move.
    if (editing && ymdOf(editing.soldAt) === date) return editing.soldAt;
    return soldAtFor(date);
  };

  const submit = async () => {
    if (saving) return;
    if (!clientName.trim()) {
      toast({ title: "Enter the client's name", variant: "destructive" });
      nameInput.current?.focus();
      return;
    }
    if (sameName.length > 1 && !existing) {
      toast({
        title: "Several clients have this name",
        description: "Pick the right one from the list, or type the phone number.",
        variant: "destructive",
      });
      return;
    }
    const draft: Omit<SaveInput, "client"> = {
      soldAt: "",
      lines: filled.map((l) => ({
        id: l.id,
        description: describe(l),
        quantity: qtyOf(l),
        totalPrice: lineTotal(l),
      })),
      paidCash,
      paidMomo,
      notes: notes.trim() || null,
    };
    const problem = checkInvoice({ ...draft, client: { id: "", name: "" } }, editing);
    if (problem) {
      toast({ title: problem, variant: "destructive" });
      if (filled.length === 0) firstProduct.current?.focus();
      return;
    }

    setSaving(true);
    try {
      // Re-read the rule and the stock right now, not from when the page opened.
      const rule = await loadStock();
      if (rule.on) {
        const problems = stockProblems(rule.left);
        if (problems.length > 0) {
          throw new Error(`Products must come from stock. ${problems.join("; ")}.`);
        }
      }
      const client = await ensureClient();
      const input: SaveInput = {
        ...draft,
        soldAt: soldAt(),
        client: { id: client.id, name: client.name },
      };
      const saved = editing
        ? await updateProductInvoice(editing, input)
        : await createProductInvoice(input);
      toast({
        title: editing ? `Invoice ${saved.number} updated` : `Invoice ${saved.number} saved`,
        description: `${client.name} · ${filled.length} item(s) · ${formatCurrency(total)}`,
      });
      if (!editing) reset();
      await onSaved(saved, client.phone || null);
    } catch (error: any) {
      // The form keeps everything typed, so nothing is lost: fix and retry.
      toast({
        title: "Not saved — your entries are kept",
        description: error?.message || "Please try again.",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="overflow-hidden rounded-xl border bg-card shadow-sm">
      {!isEdit && (
        <div className="flex items-center justify-between border-b bg-muted/40 px-4 py-3 sm:px-6">
          <p className="text-lg font-semibold">
            New product invoice
            {stockOnly && (
              <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 align-middle text-xs font-medium text-amber-800">
                Sold from stock only
              </span>
            )}
          </p>
          {restored && (
            <span className="flex items-center gap-2 text-xs text-amber-700">
              Unsaved invoice restored
              <button type="button" className="underline" onClick={reset}>
                Clear
              </button>
            </span>
          )}
        </div>
      )}

      <div className="divide-y">
        {/* 1. client -------------------------------------------------------- */}
        <Section n={1} title="Client information">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="relative">
              <Label htmlFor="pi-client-name">Client name</Label>
              <Input
                id="pi-client-name"
                ref={nameInput}
                value={clientName}
                autoComplete="off"
                placeholder="Type a name or phone to find the client…"
                onChange={(e) => {
                  setClientName(e.target.value);
                  setClientId(null);
                  setShowSuggestions(true);
                }}
                onFocus={() => setShowSuggestions(true)}
                onBlur={() => setTimeout(() => setShowSuggestions(false), 150)}
              />
              {showSuggestions && suggestions.length > 0 && (
                <ul className="absolute z-30 mt-1 max-h-60 w-full overflow-auto rounded-md border bg-background shadow-md">
                  {suggestions.map((c) => (
                    <li key={c.id}>
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => pickClient(c)}
                        className="flex w-full items-center justify-between px-3 py-2.5 text-left text-sm hover:bg-muted"
                      >
                        <span className="font-medium">{c.name}</span>
                        <span className="ml-4 text-xs text-muted-foreground">
                          {c.phone || "no phone"}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <Label htmlFor="pi-client-phone">
                Phone number{" "}
                <span className="font-normal text-muted-foreground">(optional)</span>
              </Label>
              <Input
                id="pi-client-phone"
                type="tel"
                value={clientPhone}
                placeholder="+250XXXXXXXXX"
                onChange={(e) => {
                  setClientPhone(e.target.value.replace(/^0(7[2389])/, "+250$1"));
                  if (picked && picked.phone) setClientId(null);
                }}
              />
            </div>
          </div>
          {clientName.trim() && (
            <div className="mt-2">
              {existing || keepId ? (
                <p className="flex items-center gap-1.5 text-xs text-emerald-700">
                  <UserCheck className="h-3.5 w-3.5" />
                  Existing client{existing?.phone ? ` · ${existing.phone}` : ""}
                </p>
              ) : sameName.length > 1 ? (
                <p className="text-xs text-amber-700">
                  {sameName.length} clients are called “{clientName.trim()}” — pick one from the
                  list or type the phone.
                </p>
              ) : (
                <p className="flex items-center gap-1.5 text-xs text-blue-700">
                  <UserPlus className="h-3.5 w-3.5" />
                  New client — will be saved to the client list
                </p>
              )}
            </div>
          )}
          {debt && debt.owed > 0 && (
            <p className="mt-2 rounded bg-red-50 px-2 py-1 text-xs text-red-700">
              Already owes <strong>{formatCurrency(debt.owed)}</strong> on {debt.count} sale(s).
            </p>
          )}
          <div className="mt-4 sm:w-1/2">
            <Label htmlFor="pi-date">Invoice date</Label>
            <Input
              id="pi-date"
              type="date"
              value={date}
              max={today}
              onChange={(e) => e.target.value && setDate(e.target.value)}
            />
          </div>
        </Section>

        {/* 2. items --------------------------------------------------------- */}
        <Section
          n={2}
          title="Items"
          hint={`${filled.length} ${filled.length === 1 ? "item" : "items"}`}
        >
          <div className="space-y-3">
            {lines.map((line, index) => {
              const sizes = line.product && catalogReady ? sizesFor(line.product) : [];
              const qty = qtyOf(line);
              const missingPrice = Boolean(line.product) && toNumber(line.unitPrice) <= 0;
              return (
                <div key={line.key} className="rounded-lg border bg-background p-3 sm:p-4">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-sm font-semibold text-muted-foreground">
                      Item {index + 1}
                      {line.collected > 0 && (
                        <span className="ml-2 text-xs font-normal text-emerald-700">
                          {formatCurrency(line.collected)} collected later
                        </span>
                      )}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="font-bold tabular-nums">
                        {formatCurrency(lineTotal(line))}
                      </span>
                      {lines.length > 1 && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-destructive hover:bg-destructive-soft"
                          title="Remove item"
                          onClick={() => removeLine(line)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  </div>

                  <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_auto_10rem]">
                    <div>
                      <Label className="text-xs text-muted-foreground">Description</Label>
                      <ProductPicker
                        value={line.product}
                        onPick={(name) => pickProduct(line, name)}
                        inputRef={index === 0 ? firstProduct : undefined}
                      />
                    </div>
                    <div>
                      <Label className="text-xs text-muted-foreground">Quantity</Label>
                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          className="h-10 w-10"
                          onClick={() => update(line.key, { quantity: String(Math.max(1, qty - 1)) })}
                          disabled={qty <= 1}
                          title="One less"
                        >
                          <Minus className="h-4 w-4" />
                        </Button>
                        <Input
                          value={line.quantity}
                          inputMode="numeric"
                          onChange={(e) =>
                            update(line.key, { quantity: e.target.value.replace(/[^0-9]/g, "") })
                          }
                          onBlur={() => update(line.key, { quantity: String(qty) })}
                          className="h-10 w-14 text-center"
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          className="h-10 w-10"
                          onClick={() => update(line.key, { quantity: String(qty + 1) })}
                          title="One more"
                        >
                          <Plus className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                    <div>
                      <Label className="text-xs text-muted-foreground">Unit price (RWF)</Label>
                      <CurrencyInput
                        value={line.unitPrice}
                        onChange={(value) => update(line.key, { unitPrice: value })}
                        placeholder="0"
                      />
                    </div>
                  </div>

                  {line.product && sizes.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {sizes.map((s) => (
                        <Button
                          key={s.label}
                          type="button"
                          size="sm"
                          variant={line.size === s.label ? "default" : "outline"}
                          onClick={() => pickSize(line, s.label)}
                          className="h-9 gap-1.5 px-3"
                        >
                          <SizeIcon label={s.label} className="h-4 w-4 shrink-0" />
                          {s.label}
                          {s.price ? (
                            <span className="ml-1.5 text-[11px] opacity-70">
                              {formatCurrency(s.price)}
                            </span>
                          ) : null}
                        </Button>
                      ))}
                      <Button
                        type="button"
                        size="sm"
                        variant={line.size === null ? "secondary" : "ghost"}
                        onClick={() => pickSize(line, null)}
                      >
                        No size
                      </Button>
                    </div>
                  )}
                  {line.product && sizes.length === 0 && catalogReady && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      No sizes for {line.product} —{" "}
                      <Link href="/items" className="text-primary underline">
                        add them with prices
                      </Link>{" "}
                      to fill the unit price by itself.
                    </p>
                  )}
                  <p
                    className={`mt-2 text-sm tabular-nums ${
                      missingPrice ? "text-red-600" : "text-muted-foreground"
                    }`}
                  >
                    {missingPrice
                      ? "Enter the unit price"
                      : `${qty} × ${formatCurrency(toNumber(line.unitPrice))} = ${formatCurrency(lineTotal(line))}`}
                  </p>
                  {stockOnly && line.product && (() => {
                    const have = availableFor(describe(line), stockLeft);
                    const short = have === null || wantedFor(describe(line)) > have;
                    return (
                      <p className={`mt-1 text-xs font-medium ${short ? "text-red-600" : "text-emerald-700"}`}>
                        {have === null
                          ? `${describe(line)} is not in stock — add it in the Stock tab first`
                          : `In stock: ${Math.max(0, have)}${short ? " — not enough" : ""}`}
                      </p>
                    );
                  })()}
                </div>
              );
            })}
            <Button
              type="button"
              variant="outline"
              className="w-full border-dashed bg-secondary/40"
              onClick={() => setLines((all) => [...all, emptyLine()])}
            >
              <Plus className="mr-2 h-4 w-4" /> Add item
            </Button>
            <div className="flex items-center justify-between rounded-lg border border-primary/20 bg-secondary px-4 py-3 text-secondary-foreground">
              <span className="font-semibold">Total amount</span>
              <span className="text-xl font-bold tabular-nums">{formatCurrency(total)}</span>
            </div>
          </div>
        </Section>

        {/* 3. payment ------------------------------------------------------- */}
        <Section n={3} title="Payment">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {(Object.keys(PAY_LABELS) as PayMode[]).map((mode) => (
              <Button
                key={mode}
                type="button"
                variant={payMode === mode ? "default" : "outline"}
                onClick={() => setPayMode(mode)}
              >
                {PAY_LABELS[mode]}
              </Button>
            ))}
          </div>
          {payMode === "split" && (
            <div className="mt-3 grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs text-muted-foreground">Cash paid</Label>
                <CurrencyInput value={splitCash} onChange={setSplitCash} />
              </div>
              <div>
                <Label className="text-xs text-muted-foreground">MoMo paid</Label>
                <CurrencyInput value={splitMomo} onChange={setSplitMomo} />
              </div>
            </div>
          )}
          <div className="mt-3 space-y-1 rounded-lg border px-4 py-3 text-sm tabular-nums">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Total</span>
              <span>{formatCurrency(total)}</span>
            </div>
            {collected > 0 && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">Collected later</span>
                <span>{formatCurrency(collected)}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-muted-foreground">Paid at the counter</span>
              <span>{formatCurrency(paidCash + paidMomo)}</span>
            </div>
            <div className="flex justify-between border-t pt-1 font-semibold">
              <span>Balance owed</span>
              <span className={balance > 0 ? "text-destructive" : "text-success"}>{formatCurrency(balance)}</span>
            </div>
          </div>
        </Section>

        {/* 4. notes --------------------------------------------------------- */}
        <Section n={4} title="Notes" hint="(optional)">
          <Textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="e.g. will pay on Friday, delivered to office…"
            rows={2}
            maxLength={500}
            className="resize-none"
          />
        </Section>
      </div>

      <div className="flex flex-col-reverse gap-2 border-t bg-muted/40 p-4 sm:flex-row sm:justify-end sm:px-6">
        {onCancel && (
          <Button type="button" variant="outline" onClick={onCancel} disabled={saving}>
            Cancel
          </Button>
        )}
        <Button
          onClick={submit}
          disabled={saving}
          variant={isEdit ? "default" : "action"}
          className="h-11 text-base sm:min-w-[16rem]"
        >
          <Save className="mr-2 h-4 w-4" />
          {saving
            ? "Saving..."
            : isEdit
              ? `Save changes · ${formatCurrency(total)}`
              : `Create invoice · ${formatCurrency(total)}`}
        </Button>
      </div>
    </div>
  );
}
