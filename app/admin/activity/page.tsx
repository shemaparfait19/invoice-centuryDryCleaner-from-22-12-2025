"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { supabase } from "@/lib/supabase";

type Draft = {
  action: string;
  entity_type: string;
  entity_id: string;
  actor_name: string;
  changes: string;
};

export default function AdminActivity() {
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    const { data } = await supabase
      .from("audit_logs")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(500);
    setRows(data || []);
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const toggle = (id: string, on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const allSelected = rows.length > 0 && selected.size === rows.length;

  const deleteSelected = useCallback(async () => {
    const ids = Array.from(selected);
    if (!ids.length || busy) return;
    if (!window.confirm(`Delete ${ids.length} selected log(s)? This cannot be undone.`))
      return;
    setBusy(true);
    const { error } = await supabase.from("audit_logs").delete().in("id", ids);
    setBusy(false);
    if (error) {
      setMessage(`Delete failed: ${error.message}`);
      return;
    }
    setRows((prev) => prev.filter((r) => !selected.has(r.id)));
    setSelected(new Set());
    setEditing(false);
    setMessage(`Deleted ${ids.length} log(s).`);
  }, [selected, busy]);

  const startEdit = useCallback(() => {
    if (!selected.size) return;
    const d: Record<string, Draft> = {};
    rows
      .filter((r) => selected.has(r.id))
      .forEach((r) => {
        d[r.id] = {
          action: r.action ?? "",
          entity_type: r.entity_type ?? "",
          entity_id: r.entity_id ?? "",
          actor_name: r.actor_name ?? "",
          changes: r.changes ? JSON.stringify(r.changes) : "",
        };
      });
    setDrafts(d);
    setEditing(true);
    setMessage(null);
  }, [selected, rows]);

  const saveEdits = async () => {
    setBusy(true);
    const updated: Record<string, any> = {};
    for (const [id, d] of Object.entries(drafts)) {
      let changes: any = null;
      if (d.changes.trim()) {
        try {
          changes = JSON.parse(d.changes);
        } catch {
          setBusy(false);
          setMessage("Changes must be valid JSON (or empty).");
          return;
        }
      }
      const patch = {
        action: d.action,
        entity_type: d.entity_type,
        entity_id: d.entity_id,
        actor_name: d.actor_name || null,
        changes,
      };
      const { error } = await supabase.from("audit_logs").update(patch).eq("id", id);
      if (error) {
        setBusy(false);
        setMessage(`Save failed: ${error.message}`);
        return;
      }
      updated[id] = patch;
    }
    setRows((prev) => prev.map((r) => (updated[r.id] ? { ...r, ...updated[r.id] } : r)));
    setBusy(false);
    setEditing(false);
    setMessage("Saved.");
  };

  // Hidden keyboard shortcuts (intentionally not shown anywhere in the UI).
  const handlers = useRef({ deleteSelected, startEdit });
  handlers.current = { deleteSelected, startEdit };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
      const k = e.key.toLowerCase();
      if (k !== "d" && k !== "e") return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA") && t.getAttribute("role") !== "checkbox") return;
      e.preventDefault(); // stop the browser's bookmark / search shortcuts
      if (k === "d") handlers.current.deleteSelected();
      else handlers.current.startEdit();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <main className="container mx-auto px-4 py-8 space-y-6">
      <h1 className="text-2xl font-bold">Activity Log</h1>
      <Card>
        <CardHeader>
          <CardTitle>Recent Actions</CardTitle>
          <CardDescription>Who changed what and when</CardDescription>
        </CardHeader>
        <CardContent>
          {message && <p className="mb-3 text-sm text-muted-foreground">{message}</p>}
          {editing && (
            <div className="mb-3 flex gap-2">
              <Button size="sm" onClick={saveEdits} disabled={busy}>
                Save changes
              </Button>
              <Button size="sm" variant="outline" onClick={() => setEditing(false)} disabled={busy}>
                Cancel
              </Button>
            </div>
          )}
          {loading ? (
            "Loading..."
          ) : (
            <div className="overflow-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left">
                    <th className="p-2 w-8">
                      <Checkbox
                        aria-label="Select all"
                        checked={allSelected}
                        onCheckedChange={(v) =>
                          setSelected(v ? new Set(rows.map((r) => r.id)) : new Set())
                        }
                      />
                    </th>
                    <th className="p-2">Time</th>
                    <th className="p-2">Actor</th>
                    <th className="p-2">Action</th>
                    <th className="p-2">Entity</th>
                    <th className="p-2">ID</th>
                    <th className="p-2">Changes</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const d = editing ? drafts[r.id] : undefined;
                    const set = (k: keyof Draft) => (e: React.ChangeEvent<HTMLInputElement>) =>
                      setDrafts((p) => ({ ...p, [r.id]: { ...p[r.id], [k]: e.target.value } }));
                    return (
                      <tr
                        key={r.id}
                        className={`border-t ${selected.has(r.id) ? "bg-accent/50" : ""}`}
                      >
                        <td className="p-2">
                          <Checkbox
                            aria-label="Select log"
                            checked={selected.has(r.id)}
                            onCheckedChange={(v) => toggle(r.id, !!v)}
                          />
                        </td>
                        <td className="p-2 whitespace-nowrap">
                          {new Date(r.created_at).toLocaleString()}
                        </td>
                        {d ? (
                          <>
                            <td className="p-2"><Input value={d.actor_name} onChange={set("actor_name")} /></td>
                            <td className="p-2"><Input value={d.action} onChange={set("action")} /></td>
                            <td className="p-2"><Input value={d.entity_type} onChange={set("entity_type")} /></td>
                            <td className="p-2"><Input value={d.entity_id} onChange={set("entity_id")} /></td>
                            <td className="p-2"><Input value={d.changes} onChange={set("changes")} /></td>
                          </>
                        ) : (
                          <>
                            <td className="p-2">{r.actor_name || r.actor_phone || "Unknown"}</td>
                            <td className="p-2">{r.action}</td>
                            <td className="p-2">{r.entity_type}</td>
                            <td className="p-2">{r.entity_id}</td>
                            <td className="p-2 max-w-[400px] truncate">
                              {r.changes ? JSON.stringify(r.changes) : ""}
                            </td>
                          </>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
