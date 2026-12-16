"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Check, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { supabase } from "@/lib/supabase";
import { toast } from "@/hooks/use-toast";

type Role = "user" | "admin";
type User = { id: string; name: string; phone: string; role: Role; created_at: string };

const ROLES: Role[] = ["user", "admin"];

function cleanPhone(p: string) {
  return p.trim();
}

function dbErrorMessage(error: { code?: string; message?: string }) {
  if (error.code === "23505") return "That phone number already has an account.";
  return error.message || "Something went wrong.";
}

async function audit(action: string, id: string, changes: unknown) {
  try {
    await supabase.from("audit_logs").insert({
      action,
      entity_type: "user",
      entity_id: id,
      actor_phone: localStorage.getItem("ims_user_phone"),
      actor_name: localStorage.getItem("ims_user_name"),
      changes,
    });
  } catch {
    // Audit is best-effort; never block the admin action.
  }
}

export default function AdminUsers() {
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");

  // create
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [role, setRole] = useState<Role>("user");
  const [creating, setCreating] = useState(false);

  // edit
  const [editId, setEditId] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ name: string; phone: string; role: Role }>({ name: "", phone: "", role: "user" });
  const [saving, setSaving] = useState(false);

  // delete
  const [toDelete, setToDelete] = useState<User | null>(null);

  const [me, setMe] = useState<string | null>(null);
  useEffect(() => setMe(localStorage.getItem("ims_user_phone")), []);

  const load = async () => {
    setLoading(true);
    const { data, error } = await supabase.from("users").select("*").order("created_at", { ascending: false });
    if (error) toast({ title: "Could not load users", description: error.message, variant: "destructive" });
    setUsers((data as User[]) || []);
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return users;
    return users.filter((u) => u.name.toLowerCase().includes(q) || u.phone.includes(q));
  }, [users, query]);

  const createUser = async () => {
    const n = name.trim();
    const p = cleanPhone(phone);
    if (!n || !p) return;
    setCreating(true);
    const { data, error } = await supabase.from("users").insert({ name: n, phone: p, role }).select().single();
    setCreating(false);
    if (error) {
      toast({ title: "User not created", description: dbErrorMessage(error), variant: "destructive" });
      return;
    }
    await audit("create", data.id, { name: n, phone: p, role });
    toast({ title: "User created", description: `${n} can now log in with ${p}.` });
    setName("");
    setPhone("");
    setRole("user");
    load();
  };

  const startEdit = (u: User) => {
    setEditId(u.id);
    setDraft({ name: u.name, phone: u.phone, role: u.role });
  };

  const saveEdit = async (u: User) => {
    const next = { name: draft.name.trim(), phone: cleanPhone(draft.phone), role: draft.role };
    if (!next.name || !next.phone) return;
    setSaving(true);
    const { error } = await supabase.from("users").update(next).eq("id", u.id);
    setSaving(false);
    if (error) {
      toast({ title: "Changes not saved", description: dbErrorMessage(error), variant: "destructive" });
      return;
    }
    await audit("update", u.id, { before: { name: u.name, phone: u.phone, role: u.role }, after: next });
    // If an admin edits their own account, keep the session in step.
    if (u.phone === me) {
      localStorage.setItem("ims_user_phone", next.phone);
      localStorage.setItem("ims_user_name", next.name);
      setMe(next.phone);
    }
    toast({ title: "User updated" });
    setEditId(null);
    load();
  };

  const confirmDelete = async () => {
    const u = toDelete;
    if (!u) return;
    setToDelete(null);
    const { error } = await supabase.from("users").delete().eq("id", u.id);
    if (error) {
      toast({ title: "User not deleted", description: dbErrorMessage(error), variant: "destructive" });
      return;
    }
    await audit("delete", u.id, { name: u.name, phone: u.phone, role: u.role });
    toast({ title: "User deleted", description: `${u.name} can no longer log in.` });
    load();
  };

  const roleSelect = (value: Role, onChange: (r: Role) => void, id?: string) => (
    <select
      id={id}
      value={value}
      onChange={(e) => onChange(e.target.value as Role)}
      className="h-10 rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {ROLES.map((r) => (
        <option key={r} value={r}>
          {r === "admin" ? "Admin" : "Staff"}
        </option>
      ))}
    </select>
  );

  return (
    <main className="container mx-auto max-w-4xl px-4 py-8 space-y-6">
      <div className="flex items-center gap-3">
        <Link href="/admin" className="rounded-md p-1.5 hover:bg-accent" aria-label="Back to admin">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <div>
          <h1 className="text-2xl font-bold">Users</h1>
          <p className="text-sm text-muted-foreground">Staff log in with their phone number only.</p>
        </div>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Add a user</CardTitle>
          <CardDescription>Name, phone and role.</CardDescription>
        </CardHeader>
        <CardContent>
          <form
            className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_1fr_auto_auto]"
            onSubmit={(e) => {
              e.preventDefault();
              createUser();
            }}
          >
            <Input placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} aria-label="Name" />
            <Input
              placeholder="Phone (+250…)"
              inputMode="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              aria-label="Phone"
            />
            {roleSelect(role, setRole)}
            <Button type="submit" disabled={!name.trim() || !phone.trim() || creating}>
              <Plus className="mr-1 h-4 w-4" />
              {creating ? "Adding…" : "Add"}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0 pb-3">
          <CardTitle className="text-base">
            All users <span className="font-normal text-muted-foreground">({users.length})</span>
          </CardTitle>
          <div className="relative w-full max-w-[240px]">
            <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search name or phone"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="pl-8"
              aria-label="Search users"
            />
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <p className="p-6 text-sm text-muted-foreground">Loading…</p>
          ) : filtered.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">
              {users.length === 0 ? "No users yet. Add the first one above." : "No user matches that search."}
            </p>
          ) : (
            <ul className="divide-y">
              {filtered.map((u) => {
                const editing = editId === u.id;
                const isMe = u.phone === me;
                return (
                  <li key={u.id} className="px-4 py-3 sm:px-6">
                    {editing ? (
                      <form
                        className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_auto_auto]"
                        onSubmit={(e) => {
                          e.preventDefault();
                          saveEdit(u);
                        }}
                      >
                        <Input
                          value={draft.name}
                          onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                          aria-label="Name"
                          autoFocus
                        />
                        <Input
                          value={draft.phone}
                          inputMode="tel"
                          onChange={(e) => setDraft({ ...draft, phone: e.target.value })}
                          aria-label="Phone"
                        />
                        {roleSelect(draft.role, (r) => setDraft({ ...draft, role: r }))}
                        <div className="flex gap-2">
                          <Button type="submit" size="sm" className="h-10" disabled={saving || !draft.name.trim() || !draft.phone.trim()}>
                            <Check className="mr-1 h-4 w-4" />
                            Save
                          </Button>
                          <Button type="button" size="sm" variant="ghost" className="h-10" onClick={() => setEditId(null)}>
                            <X className="h-4 w-4" />
                            <span className="sr-only">Cancel</span>
                          </Button>
                        </div>
                      </form>
                    ) : (
                      <div className="flex items-center gap-3">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-semibold uppercase">
                          {u.name.slice(0, 2)}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="flex items-center gap-2 truncate font-medium">
                            {u.name}
                            {u.role === "admin" && <Badge variant="secondary">Admin</Badge>}
                            {isMe && <Badge variant="outline">You</Badge>}
                          </p>
                          <p className="text-sm tabular-nums text-muted-foreground">
                            {u.phone}
                            <span className="hidden sm:inline">
                              {" · added "}
                              {new Date(u.created_at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}
                            </span>
                          </p>
                        </div>
                        <Button size="sm" variant="ghost" onClick={() => startEdit(u)} aria-label={`Edit ${u.name}`}>
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-destructive hover:text-destructive"
                          onClick={() => setToDelete(u)}
                          disabled={isMe}
                          title={isMe ? "You can't delete the account you're logged in with" : undefined}
                          aria-label={`Delete ${u.name}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      <AlertDialog open={!!toDelete} onOpenChange={(o) => !o && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {toDelete?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              They will no longer be able to log in with {toDelete?.phone}. Invoices they created keep their name.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  );
}
