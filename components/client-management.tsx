"use client";

import { useState, useEffect, useMemo } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Search,
  Users,
  Award,
  Gift,
  Plus,
  Edit,
  Trash2,
  Phone,
  MapPin,
  Calendar,
  DollarSign,
  FileText,
  RefreshCw,
} from "lucide-react";
import { useSupabaseStore } from "@/lib/supabase-store";
import { supabase } from "@/lib/supabase";
import { formatCurrency, normalizePhoneForMatch } from "@/lib/utils";
import {
  REWARD_MILESTONE,
  getRewardsAvailable,
  getVisitsUntilNextReward,
} from "@/lib/loyalty";
import { toast } from "@/hooks/use-toast";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useRouter } from "next/navigation";
import type { Client } from "@/lib/types";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ClientInsights } from "@/components/client-insights";
import { ClientRetention } from "@/components/client-retention";
import {
  buildClientAnalytics,
  clientHealth,
  monthKey,
  monthLong,
  type InvoiceRow,
} from "@/lib/client-analytics";

type ListFilter = "all" | "new" | "active" | "rewards" | "at-risk" | "lost";
type PageTab = "overview" | "retention" | "list";
type SortKey = "recent" | "spent" | "name" | "newest";

interface ClientFormData {
  name: string;
  phone: string;
  address: string;
}

export function ClientManagement() {
  const router = useRouter();
  const [searchTerm, setSearchTerm] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editingClient, setEditingClient] = useState<Client | null>(null);
  const [deleteClientId, setDeleteClientId] = useState<string | null>(null);
  const [formData, setFormData] = useState<ClientFormData>({
    name: "",
    phone: "",
    address: "",
  });
  const {
    clients,
    loading,
    addClient,
    updateClient,
    deleteClient,
    redeemClientReward,
  } = useSupabaseStore();
  const [redeemingId, setRedeemingId] = useState<string | null>(null);

  // Per-client invoice stats, fetched directly and completely from
  // Supabase — the store's `invoices` is only a paginated slice of the
  // most recent invoices, so deriving stats from it silently showed
  // wrong (usually zero) numbers for any client whose invoices were
  // older than that window, until you opened their full Details page.
  type ClientStats = {
    totalInvoices: number;
    totalSpent: number;
    completedInvoices: number;
    lastInvoice: Date | null;
  };
  const [statsById, setStatsById] = useState<Record<string, ClientStats>>({});
  const [statsLoading, setStatsLoading] = useState(true);
  const [invoiceRows, setInvoiceRows] = useState<InvoiceRow[]>([]);
  const [tab, setTab] = useState<PageTab>("overview");
  const [listFilter, setListFilter] = useState<ListFilter>("all");
  const [filterMonth, setFilterMonth] = useState(monthKey(new Date()));
  const [sortKey, setSortKey] = useState<SortKey>("recent");

  const loadClientStats = async () => {
    setStatsLoading(true);
    try {
      const pageSize = 1000;
      const allRows: any[] = [];
      let page = 0;
      for (;;) {
        const from = page * pageSize;
        const to = from + pageSize - 1;
        const { data, error } = await supabase
          .from("invoices")
          .select("client_id, total, status, created_at")
          .range(from, to);
        if (error) throw error;
        if (!data || data.length === 0) break;
        allRows.push(...data);
        if (data.length < pageSize) break;
        page++;
      }

      const byClient: Record<string, ClientStats> = {};
      for (const row of allRows) {
        const key = row.client_id;
        if (!byClient[key]) {
          byClient[key] = { totalInvoices: 0, totalSpent: 0, completedInvoices: 0, lastInvoice: null };
        }
        const entry = byClient[key];
        entry.totalInvoices += 1;
        entry.totalSpent += parseFloat(row.total) || 0;
        if (row.status === "completed") entry.completedInvoices += 1;
        const createdAt = new Date(row.created_at);
        if (!entry.lastInvoice || createdAt > entry.lastInvoice) entry.lastInvoice = createdAt;
      }
      setStatsById(byClient);
      setInvoiceRows(allRows);
    } catch (error) {
      console.error("Error loading client invoice stats:", error);
    } finally {
      setStatsLoading(false);
    }
  };

  useEffect(() => {
    loadClientStats();
  }, []);

  const handleRedeemReward = async (client: Client) => {
    setRedeemingId(client.id);
    try {
      await redeemClientReward(client.id);
    } catch {
      // Store already surfaced a toast.
    } finally {
      setRedeemingId(null);
    }
  };

  // Loose search: name match ignores case, and phone match is tolerant of
  // formatting — "0788123456", "+250788123456" and "250 788 123 456" all
  // match the same client regardless of how the search term is typed.
  // Duplicate records of one person (same phone, any format) are folded
  // into the oldest one, so statistics count each client once even before
  // the duplicates are merged in the database.
  const { canonicalOf, duplicateCount } = useMemo(() => {
    const oldestByPhone = new Map<string, Client>();
    for (const c of clients) {
      const key = normalizePhoneForMatch(c.phone);
      if (!key) continue;
      const cur = oldestByPhone.get(key);
      if (!cur || new Date(c.createdAt) < new Date(cur.createdAt)) oldestByPhone.set(key, c);
    }
    const map = new Map<string, string>();
    let dups = 0;
    for (const c of clients) {
      const keep = oldestByPhone.get(normalizePhoneForMatch(c.phone));
      if (keep && keep.id !== c.id) {
        map.set(c.id, keep.id);
        dups++;
      }
    }
    return { canonicalOf: map, duplicateCount: dups };
  }, [clients]);

  const uniqueClients = useMemo(
    () => clients.filter((c) => !canonicalOf.has(c.id)),
    [clients, canonicalOf]
  );

  const analytics = useMemo(
    () =>
      buildClientAnalytics(
        canonicalOf.size
          ? invoiceRows.map((r) =>
              canonicalOf.has(r.client_id) ? { ...r, client_id: canonicalOf.get(r.client_id)! } : r
            )
          : invoiceRows,
        uniqueClients
      ),
    [invoiceRows, uniqueClients, canonicalOf]
  );

  const matchesSearch = (client: Client) => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return true;
    if (client.name.toLowerCase().includes(q)) return true;
    const qDigits = normalizePhoneForMatch(searchTerm);
    return qDigits.length > 0 && normalizePhoneForMatch(client.phone).includes(qDigits);
  };

  const healthMap = useMemo(() => clientHealth(analytics), [analytics]);
  const matchesFilter = (client: Client) => {
    switch (listFilter) {
      case "new":
        return analytics.firstMonth.get(client.id) === filterMonth;
      case "active":
        return analytics.spendByClientMonth.get(client.id)?.has(filterMonth) ?? false;
      case "rewards":
        return getRewardsAvailable(client) > 0;
      case "at-risk":
        return healthMap.get(client.id)?.health === "at-risk";
      case "lost": {
        const h = healthMap.get(client.id)?.health;
        return h === "lost" || h === "one-time";
      }
      default:
        return true;
    }
  };

  const filteredClients = clients
    .filter((c) => matchesSearch(c) && matchesFilter(c))
    .sort((a, b) => {
      switch (sortKey) {
        case "spent":
          return (statsById[b.id]?.totalSpent ?? 0) - (statsById[a.id]?.totalSpent ?? 0);
        case "name":
          return a.name.localeCompare(b.name);
        case "newest":
          return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        default:
          return (
            (analytics.lastVisit.get(b.id)?.getTime() ?? 0) -
            (analytics.lastVisit.get(a.id)?.getTime() ?? 0)
          );
      }
    });

  const filterCounts = useMemo(() => {
    const thisM = filterMonth;
    let n = 0, act = 0, rew = 0, risk = 0, lost = 0;
    for (const c of clients) {
      if (analytics.firstMonth.get(c.id) === thisM) n++;
      if (analytics.spendByClientMonth.get(c.id)?.has(thisM)) act++;
      if (getRewardsAvailable(c) > 0) rew++;
      const h = healthMap.get(c.id)?.health;
      if (h === "at-risk") risk++;
      if (h === "lost" || h === "one-time") lost++;
    }
    return { all: clients.length, new: n, active: act, rewards: rew, "at-risk": risk, lost };
  }, [clients, analytics, healthMap, filterMonth]);

  const daysSince = (d: Date | null) =>
    d ? Math.floor((Date.now() - d.getTime()) / (24 * 60 * 60 * 1000)) : null;

  const getClientStats = (clientId: string): ClientStats =>
    statsById[clientId] ?? {
      totalInvoices: 0,
      totalSpent: 0,
      completedInvoices: 0,
      lastInvoice: null,
    };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!formData.name.trim() || !formData.phone.trim()) {
      toast({
        title: "Validation Error",
        description: "Name and phone are required fields.",
        variant: "destructive",
      });
      return;
    }

    try {
      if (editingClient) {
        await updateClient(editingClient.id, {
          name: formData.name.trim(),
          phone: formData.phone.trim(),
          address: formData.address.trim() || undefined,
        });
        toast({ title: "Client updated successfully!" });
      } else {
        await addClient({
          name: formData.name.trim(),
          phone: formData.phone.trim(),
          address: formData.address.trim() || "",
          visitCount: 0,
          rewardClaimed: false,
          rewardsRedeemed: 0,
          lastVisit: new Date().toISOString(),
        });
        // The store already says "added" or "already registered".
      }

      handleCancel();
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message || "Failed to save client",
        variant: "destructive",
      });
    }
  };

  const handleEdit = (client: Client) => {
    setEditingClient(client);
    setFormData({
      name: client.name,
      phone: client.phone,
      address: client.address || "",
    });
    setShowForm(true);
  };

  const handleCancel = () => {
    setShowForm(false);
    setEditingClient(null);
    setFormData({ name: "", phone: "", address: "" });
  };

  const handleDelete = async () => {
    if (!deleteClientId) return;

    try {
      await deleteClient(deleteClientId);
      toast({ title: "Client deleted successfully!" });
      setDeleteClientId(null);
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message || "Failed to delete client",
        variant: "destructive",
      });
    }
  };

  return (
    <div className="space-y-4 sm:space-y-6 p-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between space-y-4 sm:space-y-0">
        <div className="flex items-center gap-2">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold leading-tight">Clients</h1>
            <p className="text-xs text-muted-foreground">
              {clients.length.toLocaleString()} clients ·{" "}
              {filterCounts.active.toLocaleString()} served in {monthLong(filterMonth)}
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={loadClientStats}
            disabled={statsLoading}
            title="Refresh invoice stats"
          >
            <RefreshCw className={`h-4 w-4 ${statsLoading ? "animate-spin" : ""}`} />
          </Button>
        </div>
        <div className="flex flex-col sm:flex-row space-y-2 sm:space-y-0 sm:space-x-2">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 h-4 w-4" />
            <Input
              placeholder="Search clients..."
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                if (e.target.value.trim()) setTab("list");
              }}
              className="pl-10 w-full sm:w-64"
            />
          </div>
          <Button
            onClick={() => setShowForm(true)}
            className="w-full sm:w-auto"
          >
            <Plus className="h-4 w-4 mr-2" />
            Add Client
          </Button>
        </div>
      </div>
      {statsLoading && (
        <p className="text-xs text-muted-foreground -mt-2">
          Loading invoice stats for all clients…
        </p>
      )}

      {duplicateCount > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
          <span>
            <strong>{duplicateCount}</strong> duplicate client record{duplicateCount === 1 ? "" : "s"} found (same phone
            number). Statistics already count each person once; merge them to clean up their history.
          </span>
          <Button size="sm" variant="outline" onClick={() => router.push("/admin/duplicate-clients")}>
            Review &amp; merge
          </Button>
        </div>
      )}

      {/* Client Form Dialog */}
      <Dialog open={showForm} onOpenChange={setShowForm}>
        <DialogContent className="sm:max-w-[500px]">
          <DialogHeader>
            <DialogTitle>
              {editingClient ? "Edit Client" : "Add New Client"}
            </DialogTitle>
            <DialogDescription>
              {editingClient
                ? "Update the client information below."
                : "Fill in the details to create a new client."}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Label htmlFor="name">Name *</Label>
                <Input
                  id="name"
                  value={formData.name}
                  onChange={(e) =>
                    setFormData({ ...formData, name: e.target.value })
                  }
                  placeholder="Client name"
                  required
                />
              </div>
              <div>
                <Label htmlFor="phone">Phone *</Label>
                <Input
                  id="phone"
                  value={formData.phone}
                  onChange={(e) =>
                    setFormData({ ...formData, phone: e.target.value })
                  }
                  placeholder="+250XXXXXXXXX"
                  required
                />
              </div>
            </div>
            <div>
              <Label htmlFor="address">Address</Label>
              <Textarea
                id="address"
                value={formData.address}
                onChange={(e) =>
                  setFormData({ ...formData, address: e.target.value })
                }
                placeholder="Client address (optional)"
                rows={2}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={handleCancel}>
                Cancel
              </Button>
              <Button type="submit">
                {editingClient ? "Update Client" : "Create Client"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Tabs value={tab} onValueChange={(v) => setTab(v as PageTab)}>
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="retention" className="gap-1.5">
            Retention
            {filterCounts["at-risk"] > 0 && (
              <span className="rounded-full bg-amber-500 text-white text-[10px] font-bold px-1.5 leading-4">
                {filterCounts["at-risk"]}
              </span>
            )}
          </TabsTrigger>
          <TabsTrigger value="list">All clients</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="mt-4">
          <ClientInsights
            analytics={analytics}
            clients={uniqueClients}
            loading={statsLoading}
            onOpenClient={(id) => router.push(`/clients/${id}`)}
            onShowClients={(filter, month) => {
              setListFilter(filter);
              setFilterMonth(month);
              setSearchTerm("");
              setTab("list");
            }}
          />
        </TabsContent>

        <TabsContent value="retention" className="mt-4">
          <ClientRetention
            analytics={analytics}
            clients={uniqueClients}
            loading={statsLoading}
            onOpenClient={(id) => router.push(`/clients/${id}`)}
          />
        </TabsContent>

        <TabsContent value="list" className="mt-4 space-y-4">
      {/* Filters + sort: one row, above the list */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ["all", "All", filterCounts.all],
              ["new", `New in ${monthLong(filterMonth)}`, filterCounts.new],
              ["active", `Served in ${monthLong(filterMonth)}`, filterCounts.active],
              ["rewards", "Reward ready", filterCounts.rewards],
              ["at-risk", "At risk", filterCounts["at-risk"]],
              ["lost", "Lost / never returned", filterCounts.lost],
            ] as [ListFilter, string, number][]
          ).map(([key, label, count]) => (
            <button
              key={key}
              onClick={() => setListFilter(key)}
              className={`rounded-full border px-3 py-1 text-xs sm:text-sm transition-colors ${
                listFilter === key
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-background hover:bg-muted"
              }`}
            >
              {label}
              <span className={`ml-1.5 tabular-nums ${listFilter === key ? "opacity-80" : "text-muted-foreground"}`}>
                {count}
              </span>
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          Sort
          <select
            value={sortKey}
            onChange={(e) => setSortKey(e.target.value as SortKey)}
            className="h-9 rounded-md border bg-background px-2 text-sm text-foreground"
          >
            <option value="recent">Last visit</option>
            <option value="spent">Top spenders</option>
            <option value="newest">Newest clients</option>
            <option value="name">Name A–Z</option>
          </select>
        </label>
      </div>
      <p className="text-xs text-muted-foreground -mt-2">
        Showing {filteredClients.length.toLocaleString()} of {clients.length.toLocaleString()}
      </p>

      {/* Clients Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
        {filteredClients.map((client) => {
          const stats = getClientStats(client.id);
          return (
            <Card key={client.id} className="hover:shadow-lg transition-shadow">
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle className="text-lg flex items-center gap-2">
                    {client.name}
                    {analytics.firstMonth.get(client.id) === monthKey(new Date()) && (
                      <span className="rounded bg-primary/10 text-primary text-[10px] font-semibold px-1.5 py-0.5">NEW</span>
                    )}
                  </CardTitle>
                  {client.visitCount >= 5 && (
                    <Badge className="bg-amber-500 text-white">
                      <Award className="h-3 w-3 mr-1" />
                      VIP
                    </Badge>
                  )}
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Phone className="h-4 w-4" />
                    <span>{client.phone}</span>
                  </div>
                  {client.address && (
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      <MapPin className="h-4 w-4" />
                      <span>{client.address}</span>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-4 pt-4 border-t">
                  <div className="text-center">
                    <p className="text-xl sm:text-2xl font-bold text-blue-600">
                      {stats.totalInvoices}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Total Invoices
                    </p>
                  </div>
                  <div className="text-center">
                    <p className="text-xl sm:text-2xl font-bold text-green-600">
                      {stats.completedInvoices}
                    </p>
                    <p className="text-xs text-muted-foreground">Completed</p>
                  </div>
                </div>

                <div className="pt-2 space-y-1">
                  <div className="flex items-center gap-2 text-sm">
                    <DollarSign className="h-4 w-4 text-green-600" />
                    <span>
                      <strong>Total Spent:</strong>{" "}
                      {formatCurrency(stats.totalSpent)}
                    </span>
                  </div>
                  {stats.lastInvoice && (
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      <Calendar className="h-4 w-4" />
                      <span>
                        <strong>Last Visit:</strong>{" "}
                        {stats.lastInvoice.toLocaleDateString()}
                        {(() => {
                          const d = daysSince(stats.lastInvoice);
                          if (d === null) return null;
                          return (
                            <span className={d > 90 ? " text-amber-700 font-medium" : ""}>
                              {" "}({d === 0 ? "today" : d === 1 ? "yesterday" : `${d} days ago`})
                            </span>
                          );
                        })()}
                      </span>
                    </div>
                  )}
                </div>

                {/* Loyalty: every REWARD_MILESTONE visits earns one reward. */}
                {getRewardsAvailable(client) > 0 ? (
                  <div className="flex items-center justify-between gap-2 pt-2 border-t bg-purple-50 -mx-6 px-6 py-3">
                    <span className="flex items-center gap-2 text-sm font-medium text-purple-800">
                      <Gift className="h-4 w-4" />
                      {getRewardsAvailable(client)} reward
                      {getRewardsAvailable(client) > 1 ? "s" : ""} available
                    </span>
                    <Button
                      size="sm"
                      onClick={() => handleRedeemReward(client)}
                      disabled={redeemingId === client.id}
                      className="bg-purple-600 hover:bg-purple-700"
                    >
                      {redeemingId === client.id ? "Redeeming..." : "Redeem"}
                    </Button>
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground pt-2 border-t">
                    {getVisitsUntilNextReward(client)} more visit
                    {getVisitsUntilNextReward(client) !== 1 ? "s" : ""} until next
                    reward (every {REWARD_MILESTONE} visits)
                  </p>
                )}

                <div className="flex items-center gap-2 pt-2">
                  <Users className="h-4 w-4 text-muted-foreground" />
                  <span className="text-sm text-muted-foreground">
                    Member since{" "}
                    {new Date(client.createdAt).toLocaleDateString()}
                  </span>
                </div>

                {/* Action Buttons */}
                <div className="flex flex-wrap gap-2 pt-4 border-t">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => router.push(`/clients/${client.id}`)}
                    className="flex-1 sm:flex-none"
                  >
                    <Users className="h-4 w-4 mr-2" />
                    Details
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleEdit(client)}
                    className="flex-1 sm:flex-none"
                  >
                    <Edit className="h-4 w-4 mr-2" />
                    Edit
                  </Button>
                  <Button
                    variant="destructive"
                    size="sm"
                    onClick={() => setDeleteClientId(client.id)}
                    className="flex-1 sm:flex-none"
                  >
                    <Trash2 className="h-4 w-4 mr-2" />
                    Delete
                  </Button>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {filteredClients.length === 0 && (
        <Card>
          <CardContent className="text-center py-8">
            <Users className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
            <p className="text-muted-foreground">
              {searchTerm || listFilter !== "all"
                ? "No clients match this search or filter."
                : "No clients yet. Add your first client!"}
            </p>
          </CardContent>
        </Card>
      )}
        </TabsContent>
      </Tabs>

      {/* Delete Confirmation Dialog */}
      <AlertDialog
        open={!!deleteClientId}
        onOpenChange={() => setDeleteClientId(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Are you sure?</AlertDialogTitle>
            <AlertDialogDescription>
              This action cannot be undone. This will permanently delete the
              client and all associated data will be lost.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className="bg-red-600 hover:bg-red-700"
            >
              Delete Client
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
