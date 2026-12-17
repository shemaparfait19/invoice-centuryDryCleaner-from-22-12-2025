"use client";

import { useRef, useState } from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { supabase } from "@/lib/supabase";

// Parents before children so a restore never hits a missing foreign key.
const TABLES = [
  "users",
  "clients",
  "invoices",
  "invoice_items",
  "payments",
  "invoice_photos",
  "extra_sales",
  "extra_sale_payments",
  "daily_balances",
  "daily_report_comments",
  "product_production",
  "withdrawals",
  "item_categories",
  "item_catalog",
  "audit_logs",
];

const PAGE = 1000;

function stamp() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}

async function readTable(table: string): Promise<any[] | null> {
  const out: any[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from(table)
      .select("*")
      .range(from, from + PAGE - 1);
    if (error) return null; // table not set up in this database
    out.push(...(data || []));
    if (!data || data.length < PAGE) break;
  }
  return out;
}

export default function AdminBackup() {
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const add = (s: string) => setLog((l) => [...l, s]);

  const createBackup = async () => {
    setBusy(true);
    setLog([]);
    const tables: Record<string, any[]> = {};
    for (const t of TABLES) {
      const rows = await readTable(t);
      if (rows === null) {
        add(`${t}: skipped (not found)`);
        continue;
      }
      tables[t] = rows;
      add(`${t}: ${rows.length} rows`);
    }
    const payload = {
      app: "century-dry-cleaner",
      version: 1,
      created_at: new Date().toISOString(),
      tables,
    };
    const blob = new Blob([JSON.stringify(payload)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${stamp()}_century-backup.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    add(`Downloaded ${a.download}`);
    setBusy(false);
  };

  const restore = async (file: File) => {
    let data: any;
    try {
      data = JSON.parse(await file.text());
    } catch {
      setLog(["That file is not a valid backup."]);
      return;
    }
    if (data?.app !== "century-dry-cleaner" || !data.tables) {
      setLog(["That file is not a Century backup."]);
      return;
    }
    const counts = Object.values<any[]>(data.tables).reduce((n, r) => n + r.length, 0);
    if (
      !window.confirm(
        `Restore ${counts} records from ${file.name}?\n\nExisting records with the same ID will be overwritten. Nothing is deleted.`,
      )
    )
      return;
    setBusy(true);
    setLog([]);
    for (const t of TABLES) {
      const rows: any[] | undefined = data.tables[t];
      if (!rows?.length) continue;
      let failed: string | null = null;
      for (let i = 0; i < rows.length && !failed; i += 500) {
        const { error } = await supabase.from(t).upsert(rows.slice(i, i + 500));
        if (error) failed = error.message;
      }
      add(failed ? `${t}: FAILED - ${failed}` : `${t}: restored ${rows.length} rows`);
    }
    add("Restore finished.");
    setBusy(false);
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setOver(false);
    const f = e.dataTransfer.files?.[0];
    if (f && !busy) restore(f);
  };

  return (
    <main className="container mx-auto px-4 py-8 space-y-6">
      <h1 className="text-2xl font-bold">Backup</h1>
      <Card>
        <CardHeader>
          <CardTitle>Create backup</CardTitle>
          <CardDescription>
            Downloads all clients, invoices, payments, sales and logs as one file named
            with the date and time. Keep copies on a flash drive or email.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button onClick={createBackup} disabled={busy}>
            {busy ? "Working..." : "Download backup"}
          </Button>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Restore backup</CardTitle>
          <CardDescription>Drag a backup file here to put the data back.</CardDescription>
        </CardHeader>
        <CardContent>
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={onDrop}
            onClick={() => input.current?.click()}
            className={`cursor-pointer rounded-lg border-2 border-dashed p-10 text-center text-sm ${
              over ? "bg-accent border-primary" : "text-muted-foreground"
            }`}
          >
            Drop backup file here, or click to choose
          </div>
          <input
            ref={input}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) restore(f);
              e.target.value = "";
            }}
          />
        </CardContent>
      </Card>
      {log.length > 0 && (
        <pre className="rounded border p-3 text-xs whitespace-pre-wrap">{log.join("\n")}</pre>
      )}
    </main>
  );
}
