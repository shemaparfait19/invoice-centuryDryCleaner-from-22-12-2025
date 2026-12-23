"use client";

import React, { useState, useRef, useEffect } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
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
  Search,
  MoreHorizontal,
  Edit,
  Trash2,
  Download,
  Share,
  Send,
  Eye,
  StickyNote,
  Tags,
  User,
  RefreshCw,
  Copy,
  Check,
  Camera,
} from "lucide-react";
import { useSupabaseStore } from "@/lib/supabase-store";
import { formatCurrency, formatDateTime } from "@/lib/utils";
import { useModalDismiss } from "@/hooks/use-modal-dismiss";
import { generatePDF, sharePDF, shareViaWhatsApp } from "@/lib/pdf-utils";
import { InvoicePrint } from "@/components/invoice-print";
import { InvoicePhotosWithItems } from "@/components/invoice-photos";
import { InvoiceMobilePreview } from "@/components/invoice-mobile-preview";
import { toast } from "@/hooks/use-toast";
import type { Invoice } from "@/lib/types";
import { InvoiceStatusManager } from "@/components/invoice-status-manager";
import { PaymentStatusBadge, RecordPaymentButton, PaymentMethodLabel } from "@/components/payment-status";

interface InvoiceListProps {
  onEdit: (invoiceId: string) => void;
}

export function InvoiceList({ onEdit }: InvoiceListProps) {
  const [searchTerm, setSearchTerm] = useState("");
  const [isSearchingDb, setIsSearchingDb] = useState(false);
  const [searchResults, setSearchResults] = useState<Invoice[]>([]);
  const [isSearchingLoading, setIsSearchingLoading] = useState(false);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [paidFilter, setPaidFilter] = useState<string>("all");
  const [deleteInvoiceId, setDeleteInvoiceId] = useState<string | null>(null);
  const [viewInvoice, setViewInvoice] = useState<Invoice | null>(null);
  const dismissViewInvoice = useModalDismiss(Boolean(viewInvoice), () =>
    setViewInvoice(null)
  );
  const [notesInvoice, setNotesInvoice] = useState<Invoice | null>(null);
  const [photosInvoice, setPhotosInvoice] = useState<Invoice | null>(null);
  const [notesText, setNotesText] = useState("");
  const [sectionInvoice, setSectionInvoice] = useState<Invoice | null>(null);
  const [sectionSelected, setSectionSelected] = useState<string>("");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [copiedPhone, setCopiedPhone] = useState<string | null>(null);

  // IntersectionObserver for infinite scroll
  const observerRef = useRef<IntersectionObserver | null>(null);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);

  const {
    invoices,
    deleteInvoice,
    loading,
    updateInvoice,
    loadMoreInvoices,
    allInvoicesLoaded,
    isLoadingMore,
    searchInvoicesDb,
    updateInvoiceSection,
  } = useSupabaseStore();

  const activeInvoices = isSearchingDb ? searchResults : invoices;

  // When the store updates an invoice (e.g. status/paid change), sync it into
  // searchResults so the UI reflects the change without requiring a re-search.
  useEffect(() => {
    if (!isSearchingDb || searchResults.length === 0) return;
    setSearchResults((prev) =>
      prev.map((item) => invoices.find((inv) => inv.id === item.id) ?? item)
    );
  }, [invoices]); // eslint-disable-line react-hooks/exhaustive-deps

  // An invoice found by search is not in the store, so a payment on it must
  // update the search copy directly or the row keeps showing "unpaid".
  const syncSearchResult = (updated: Invoice) =>
    setSearchResults((prev) =>
      prev.map((item) => (item.id === updated.id ? { ...item, ...updated } : item))
    );

  const filteredInvoices = activeInvoices
    .filter((invoice) => {
      const matchesSearch =
        invoice.client.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        (invoice.client.phone || "").includes(searchTerm) ||
        invoice.id.toLowerCase().includes(searchTerm.toLowerCase());

      const matchesStatus =
        statusFilter === "all" || invoice.status === statusFilter;
      const matchesPaid =
        paidFilter === "all" ||
        (paidFilter === "paid" ? invoice.paid : !invoice.paid);

      return matchesSearch && matchesStatus && matchesPaid;
    })
    .sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );

  // Setup IntersectionObserver for infinite scroll
  useEffect(() => {
    if (isSearchingDb) {
      if (observerRef.current) {
        observerRef.current.disconnect();
      }
      return;
    }

    if (observerRef.current) {
      observerRef.current.disconnect();
    }

    observerRef.current = new IntersectionObserver(
      (entries) => {
        const [entry] = entries;
        if (entry.isIntersecting && !allInvoicesLoaded && !isLoadingMore) {
          loadMoreInvoices();
        }
      },
      {
        threshold: 0.1,
        rootMargin: "100px",
      }
    );

    if (loadMoreRef.current) {
      observerRef.current.observe(loadMoreRef.current);
    }

    return () => {
      if (observerRef.current) {
        observerRef.current.disconnect();
      }
    };
  }, [allInvoicesLoaded, isLoadingMore, isSearchingDb, loadMoreInvoices]);

  const handleDbSearch = async () => {
    const q = searchTerm.trim();
    if (!q) {
      setIsSearchingDb(false);
      setSearchResults([]);
      return;
    }

    try {
      setIsSearchingLoading(true);
      setIsSearchingDb(true);
      const results = await searchInvoicesDb(q);
      setSearchResults(results);
    } catch (error: any) {
      toast({
        title: "Search failed",
        description: error?.message || "Please try again.",
        variant: "destructive",
      });
    } finally {
      setIsSearchingLoading(false);
    }
  };

  const clearDbSearch = () => {
    setIsSearchingDb(false);
    setSearchResults([]);
    setSearchTerm("");
  };

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      if (isSearchingDb) {
        const results = await searchInvoicesDb(searchTerm.trim());
        setSearchResults(results);
      } else {
        await useSupabaseStore.getState().loadData();
      }
      toast({ title: "Invoices refreshed" });
    } catch (error: any) {
      toast({
        title: "Failed to refresh",
        description: error?.message || "Please try again.",
        variant: "destructive",
      });
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleCopyPhone = async (
    phone: string,
    event: React.MouseEvent
  ) => {
    event.stopPropagation();
    if (!phone) return;

    try {
      await navigator.clipboard.writeText(phone);
    } catch {
      // Fallback for browsers/contexts without the Clipboard API.
      const textarea = document.createElement("textarea");
      textarea.value = phone;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);
    }

    setCopiedPhone(phone);
    window.setTimeout(() => {
      setCopiedPhone((current) => (current === phone ? null : current));
    }, 1500);
  };

  const handleDelete = async (invoiceId: string) => {
    try {
      await deleteInvoice(invoiceId);
      setDeleteInvoiceId(null);
      toast({ title: "Invoice deleted successfully!" });
    } catch (error) {
      toast({
        title: "Error deleting invoice",
        description: "Please try again.",
        variant: "destructive",
      });
    }
  };

  const handleDownloadPDF = async (invoice: Invoice) => {
    try {
      await generatePDF(invoice);
      toast({ title: "PDF downloaded successfully!" });
    } catch (error) {
      toast({
        title: "Error generating PDF",
        description: "Please try again.",
        variant: "destructive",
      });
    }
  };

  const handleShareWhatsApp = async (invoice: Invoice) => {
    try {
      await shareViaWhatsApp(invoice);
      toast({ title: "Opening WhatsApp..." });
    } catch (error) {
      toast({
        title: "Error sharing invoice",
        description: "Please try again.",
        variant: "destructive",
      });
    }
  };

  const handleSharePDF = async (invoice: Invoice) => {
    try {
      const result = await sharePDF(invoice);
      if (result === "downloaded") {
        toast({
          title: "PDF downloaded",
          description: "Direct sharing isn't supported on this browser, so the file was downloaded instead.",
        });
      }
    } catch (error) {
      toast({
        title: "Error sharing PDF",
        description: "Please try again.",
        variant: "destructive",
      });
    }
  };

  const handleOpenNotes = (invoice: Invoice) => {
    setNotesInvoice(invoice);
    setNotesText(invoice.notes || "");
  };

  const handleSaveNotes = async () => {
    if (!notesInvoice) return;

    try {
      await updateInvoice(notesInvoice.id, { notes: notesText.trim() || null });
      setNotesInvoice(null);
      setNotesText("");
      toast({ title: "Notes updated successfully!" });
    } catch (error) {
      toast({
        title: "Error updating notes",
        description: "Please try again.",
        variant: "destructive",
      });
    }
  };

  const handleOpenSection = (invoice: Invoice) => {
    setSectionInvoice(invoice);
    setSectionSelected(invoice.section || "");
  };

  const handleSaveSection = async () => {
    if (!sectionInvoice) return;

    try {
      await updateInvoiceSection(sectionInvoice.id, sectionSelected.trim() || null);
      setSectionInvoice(null);
      setSectionSelected("");
      toast({ title: "Section assigned successfully!" });
    } catch (error) {
      toast({
        title: "Error updating section",
        description: "Please try again.",
        variant: "destructive",
      });
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case "completed":
        return "border-transparent bg-success-soft text-success-soft-foreground hover:bg-success-soft";
      case "pending":
        return "border-transparent bg-warning-soft text-warning-soft-foreground hover:bg-warning-soft";
      case "cancelled":
        return "border-transparent bg-destructive-soft text-destructive-soft-foreground hover:bg-destructive-soft";
      default:
        return "border-transparent bg-muted text-muted-foreground hover:bg-muted";
    }
  };

  return (
    <div className="space-y-4 p-4">
      <div className="flex flex-col space-y-4">
        <div className="flex items-center justify-between">
          <h1 className="text-xl sm:text-2xl font-bold">All Invoices</h1>
          <Button
            variant="outline"
            size="sm"
            onClick={handleRefresh}
            disabled={isRefreshing}
          >
            <RefreshCw
              className={`h-4 w-4 sm:mr-2 ${isRefreshing ? "animate-spin" : ""}`}
            />
            <span className="hidden sm:inline">Refresh</span>
          </Button>
        </div>
        <div className="flex flex-col sm:flex-row sm:items-center space-y-3 sm:space-y-0 sm:space-x-4">
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 h-4 w-4" />
            <Input
              placeholder="Search invoices..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  handleDbSearch();
                }
              }}
              className="pl-10 w-full"
            />
          </div>
          <Button
            onClick={handleDbSearch}
            disabled={isSearchingLoading}
            className="w-full sm:w-auto"
          >
            {isSearchingLoading ? "Searching..." : "Search"}
          </Button>
          {isSearchingDb && (
            <Button
              variant="outline"
              onClick={clearDbSearch}
              className="w-full sm:w-auto"
            >
              Clear
            </Button>
          )}
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="w-full sm:w-40">
              <SelectValue placeholder="Filter by status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Status</SelectItem>
              <SelectItem value="pending">Pending</SelectItem>
              <SelectItem value="completed">Completed</SelectItem>
              <SelectItem value="cancelled">Cancelled</SelectItem>
            </SelectContent>
          </Select>
          <Select value={paidFilter} onValueChange={setPaidFilter}>
            <SelectTrigger className="w-full sm:w-40">
              <SelectValue placeholder="Filter by payment" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Payments</SelectItem>
              <SelectItem value="paid">Paid</SelectItem>
              <SelectItem value="unpaid">Unpaid</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-lg">
            Invoices ({filteredInvoices.length})
          </CardTitle>
        </CardHeader>
        <CardContent>
          {/* Mobile view - Card layout */}
          <div className="block sm:hidden space-y-4">
            {filteredInvoices.map((invoice) => (
              <div key={invoice.id} className="border rounded-lg p-4 space-y-3">
                <div className="flex items-start justify-between">
                  <div className="space-y-1">
                    <p className="font-mono text-sm text-muted-foreground">
                      {invoice.id}
                    </p>
                    <p className="font-medium">{invoice.client.name}</p>
                    <div className="flex items-center gap-1">
                      <p className="text-sm text-muted-foreground">
                        {invoice.client.phone}
                      </p>
                      <button
                        type="button"
                        onClick={(event) =>
                          handleCopyPhone(invoice.client.phone, event)
                        }
                        title="Copy phone number"
                        aria-label="Copy phone number"
                        className="text-muted-foreground hover:text-foreground p-0.5"
                      >
                        {copiedPhone === invoice.client.phone ? (
                          <Check className="h-3.5 w-3.5 text-green-600" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="font-semibold">
                      {formatCurrency(invoice.total)}
                    </p>
                    <Badge className={getStatusColor(invoice.status)}>
                      {invoice.status}
                    </Badge>
                  </div>
                </div>

                <div className="text-sm text-muted-foreground">
                  <p>
                    Date: {formatDateTime(invoice.createdAt)}
                  </p>
                  <p>Created by: {invoice.createdByName || "-"}</p>
                </div>

                {/* Invoice Items Display - Mobile */}
                {invoice.items && invoice.items.length > 0 && (
                  <div className="bg-gray-50 rounded-lg p-3 -mx-2">
                    <p className="text-sm font-medium text-gray-700 mb-2">Items ({invoice.items.length}):</p>
                    <div className="space-y-1">
                      {invoice.items.slice(0, 3).map((item) => (
                        <div key={item.id} className="flex justify-between text-xs">
                          <span className="truncate flex-1">{item.description}</span>
                          <span className="ml-2 font-medium">
                            {item.quantity} × {formatCurrency(item.unitPrice)}
                          </span>
                        </div>
                      ))}
                      {invoice.items.length > 3 && (
                        <p className="text-xs text-muted-foreground italic">
                          +{invoice.items.length - 3} more items
                        </p>
                      )}
                    </div>
                  </div>
                )}
                
                {/* Debug: Show if no items */}
                {(!invoice.items || invoice.items.length === 0) && (
                  <div className="bg-red-50 border border-red-200 rounded-lg p-3 -mx-2">
                    <p className="text-sm text-red-600 font-medium">No items found (Debug)</p>
                  </div>
                )}

                {/* Floating Notes Display */}
                {invoice.notes && (
                  <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 -mx-2">
                    <div className="flex items-start gap-2">
                      <StickyNote className="h-4 w-4 text-blue-600 mt-0.5 flex-shrink-0" />
                      <div className="flex-1">
                        <p className="text-sm font-medium text-blue-800 mb-1">
                          Notes & Updates
                        </p>
                        <p className="text-sm text-blue-700">{invoice.notes}</p>
                      </div>
                    </div>
                  </div>
                )}
                
                {invoice.section && (
                  <div className="bg-purple-50 border border-purple-200 rounded-lg p-3 -mx-2">
                    <div className="flex items-center gap-2">
                      <Tags className="h-4 w-4 text-purple-600 flex-shrink-0" />
                      <p className="text-sm font-medium text-purple-800">
                        Section: {invoice.section}
                      </p>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <PaymentStatusBadge invoice={invoice} className="text-xs" />
                  <PaymentMethodLabel invoice={invoice} className="text-xs" />
                  <RecordPaymentButton invoice={invoice} size="sm" onRecorded={syncSearchResult} />
                </div>

                <div className="pt-2 border-t space-y-2">
                  <InvoiceStatusManager
                    invoice={invoice}
                    compact={true}
                    showDetails={false}
                  />
                  <div className="flex flex-wrap gap-2">
                    {invoice.completedByName && (
                      <span className="flex items-center gap-1 text-xs text-gray-500 bg-gray-50 rounded px-2 py-1">
                        <User className="h-3 w-3" />
                        Completed by: <span className="font-medium text-gray-700">{invoice.completedByName}</span>
                      </span>
                    )}
                    {invoice.paidByName && (
                      <span className="flex items-center gap-1 text-xs text-gray-500 bg-gray-50 rounded px-2 py-1">
                        <User className="h-3 w-3" />
                        Paid by: <span className="font-medium text-gray-700">{invoice.paidByName}</span>
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 pt-2 border-t">
                  <Button
                    variant="info-outline"
                    size="sm"
                    onClick={() => setViewInvoice(invoice)}
                    className="flex-1 sm:flex-none"
                  >
                    <Eye className="h-4 w-4 mr-2" />
                    View
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => onEdit(invoice.id)}
                    className="flex-1 sm:flex-none"
                  >
                    <Edit className="h-4 w-4 mr-2" />
                    Edit
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setPhotosInvoice(invoice)}
                    className="flex-1 sm:flex-none"
                  >
                    <Camera className="h-4 w-4 mr-2" />
                    Photos
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleDownloadPDF(invoice)}
                    className="flex-1 sm:flex-none"
                  >
                    <Download className="h-4 w-4 mr-2" />
                    PDF
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleSharePDF(invoice)}
                    className="flex-1 sm:flex-none"
                  >
                    <Send className="h-4 w-4 mr-2" />
                    Send PDF
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleShareWhatsApp(invoice)}
                    className="flex-1 sm:flex-none"
                  >
                    <Share className="h-4 w-4 mr-2" />
                    Share
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleOpenNotes(invoice)}
                    className="flex-1 sm:flex-none"
                  >
                    <StickyNote className="h-4 w-4 mr-2" />
                    Notes
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleOpenSection(invoice)}
                    className="flex-1 sm:flex-none"
                  >
                    <Tags className="h-4 w-4 mr-2" />
                    Assign Section
                  </Button>
                  <Button
                    variant="destructive"
                    size="sm"
                    onClick={() => setDeleteInvoiceId(invoice.id)}
                    className="flex-1 sm:flex-none"
                  >
                    <Trash2 className="h-4 w-4 mr-2" />
                    Delete
                  </Button>
                </div>
              </div>
            ))}
          </div>

          {/* Desktop view - Table layout */}
          <div className="hidden sm:block overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b">
                  <th className="text-left p-4">Invoice ID</th>
                  <th className="text-left p-4">Client</th>
                  <th className="text-left p-4">Date</th>
                  <th className="text-left p-4">Created By</th>
                  <th className="text-left p-4">Amount</th>
                  <th className="text-left p-4">Status</th>
                  <th className="text-left p-4">Payment</th>
                  <th className="text-left p-4">Section</th>
                  <th className="text-left p-4">Notes</th>
                  <th className="text-left p-4">Photos</th>
                </tr>
              </thead>
              <tbody>
                {filteredInvoices.map((invoice, index) => (
                  <React.Fragment key={invoice.id}>
                    <ContextMenu>
                      <ContextMenuTrigger asChild>
                        <tr 
                          className={`hover:bg-muted/50 cursor-pointer border-b ${index > 0 ? "border-t-[3px] border-gray-300" : ""}`} 
                          onClick={() => setViewInvoice(invoice)}
                        >
                          <td className="p-4 font-mono text-sm">{invoice.id}</td>
                          <td className="p-4">
                            <div>
                              <p className="font-medium">{invoice.client.name}</p>
                              <div className="flex items-center gap-1">
                                <p className="text-sm text-muted-foreground">
                                  {invoice.client.phone}
                                </p>
                                <button
                                  type="button"
                                  onClick={(event) =>
                                    handleCopyPhone(invoice.client.phone, event)
                                  }
                                  title="Copy phone number"
                                  aria-label="Copy phone number"
                                  className="text-muted-foreground hover:text-foreground p-0.5"
                                >
                                  {copiedPhone === invoice.client.phone ? (
                                    <Check className="h-3.5 w-3.5 text-green-600" />
                                  ) : (
                                    <Copy className="h-3.5 w-3.5" />
                                  )}
                                </button>
                              </div>
                            </div>
                          </td>
                          <td className="p-4 whitespace-nowrap">
                            {formatDateTime(invoice.createdAt)}
                          </td>
                          <td className="p-4 text-sm text-muted-foreground">
                            {invoice.createdByName || "-"}
                          </td>
                          <td className="p-4 font-semibold">
                            {formatCurrency(invoice.total)}
                          </td>
                          <td className="p-4">
                            <Badge className={getStatusColor(invoice.status)}>
                              {invoice.status}
                            </Badge>
                          </td>
                          <td className="p-4">
                            <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                              <PaymentStatusBadge invoice={invoice} />
                              <PaymentMethodLabel invoice={invoice} />
                              <RecordPaymentButton invoice={invoice} size="sm" onRecorded={syncSearchResult} />
                            </div>
                          </td>
                          <td className="p-4">
                            <div className="flex flex-col gap-1 items-start">
                               <Badge variant="outline" className={`bg-purple-50 text-purple-700 ${!invoice.section ? 'invisible' : ''}`}>
                                 {invoice.section || 'N/A'}
                               </Badge>
                            </div>
                          </td>
                          <td className="p-4">
                            {invoice.notes && (
                              <div className="bg-blue-50 border border-blue-200 rounded-lg p-2 max-w-xs">
                                <div className="flex items-start gap-2">
                                  <StickyNote className="h-4 w-4 text-blue-600 mt-0.5 flex-shrink-0" />
                                  <div className="flex-1 min-w-0">
                                    <p className="text-xs font-medium text-blue-800 mb-1">
                                      Notes
                                    </p>
                                    <p
                                      className="text-xs text-blue-700 truncate"
                                      title={invoice.notes}
                                    >
                                      {invoice.notes}
                                    </p>
                                  </div>
                                </div>
                              </div>
                            )}
                          </td>
                          <td className="p-4">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={(event) => {
                                event.stopPropagation();
                                setPhotosInvoice(invoice);
                              }}
                              title="Add or view photos"
                              className="whitespace-nowrap"
                            >
                              <Camera className="h-4 w-4 mr-1.5" />
                              Photos
                            </Button>
                          </td>
                        </tr>
                      </ContextMenuTrigger>
                      <ContextMenuContent className="w-48">
                        <ContextMenuItem onClick={(e) => { e.stopPropagation(); onEdit(invoice.id); }}>
                          <Edit className="h-4 w-4 mr-2" />
                          Edit Invoice
                        </ContextMenuItem>
                        <ContextMenuItem onClick={(e) => { e.stopPropagation(); handleOpenSection(invoice); }}>
                          <Tags className="h-4 w-4 mr-2" />
                          Assign Section
                        </ContextMenuItem>
                        <ContextMenuItem onClick={(e) => { e.stopPropagation(); handleDownloadPDF(invoice); }}>
                          <Download className="h-4 w-4 mr-2" />
                          Download PDF
                        </ContextMenuItem>
                        <ContextMenuItem onClick={(e) => { e.stopPropagation(); handleSharePDF(invoice); }}>
                          <Send className="h-4 w-4 mr-2" />
                          Send PDF
                        </ContextMenuItem>
                        <ContextMenuItem onClick={(e) => { e.stopPropagation(); handleShareWhatsApp(invoice); }}>
                          <Share className="h-4 w-4 mr-2" />
                          Share WhatsApp
                        </ContextMenuItem>
                        <ContextMenuItem onClick={(e) => { e.stopPropagation(); handleOpenNotes(invoice); }}>
                          <StickyNote className="h-4 w-4 mr-2" />
                          Edit Notes
                        </ContextMenuItem>
                        <ContextMenuItem onClick={(e) => { e.stopPropagation(); setPhotosInvoice(invoice); }}>
                          <Camera className="h-4 w-4 mr-2" />
                          Photos
                        </ContextMenuItem>
                        <ContextMenuItem 
                          onClick={(e) => { e.stopPropagation(); setDeleteInvoiceId(invoice.id); }}
                          className="text-red-600"
                        >
                          <Trash2 className="h-4 w-4 mr-2" />
                          Delete
                        </ContextMenuItem>
                      </ContextMenuContent>
                    </ContextMenu>
                    <tr
                      key={`${invoice.id}-status`}
                      className="border-b bg-gray-50/50"
                    >
                      <td colSpan={10} className="p-2">
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                          <InvoiceStatusManager
                            invoice={invoice}
                            compact={true}
                            showDetails={false}
                          />
                          {invoice.completedByName && (
                            <span className="flex items-center gap-1 text-xs text-gray-500">
                              <User className="h-3 w-3" />
                              Completed by: <span className="font-medium text-gray-700">{invoice.completedByName}</span>
                            </span>
                          )}
                          {invoice.paidByName && (
                            <span className="flex items-center gap-1 text-xs text-gray-500">
                              <User className="h-3 w-3" />
                              Paid by: <span className="font-medium text-gray-700">{invoice.paidByName}</span>
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                    {/* Invoice Items Row */}
                    {invoice.items && invoice.items.length > 0 && (
                      <tr key={`${invoice.id}-items`} className="border-b bg-gray-25">
                        <td colSpan={10} className="p-3 bg-gray-50">
                          <div className="space-y-2">
                            <p className="text-sm font-medium text-gray-700 mb-2">Invoice Items:</p>
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                              {invoice.items.map((item) => (
                                <div key={item.id} className="flex justify-between text-xs bg-white p-2 rounded border">
                                  <span className="truncate flex-1 font-medium">{item.description}</span>
                                  <span className="ml-2 text-gray-600">
                                    {item.quantity} × {formatCurrency(item.unitPrice)} = {formatCurrency(item.totalPrice)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>

          {filteredInvoices.length === 0 && (
            <div className="text-center py-8 text-muted-foreground">
              No invoices found matching your criteria.
            </div>
          )}

          {/* Infinite Scroll Trigger */}
          {filteredInvoices.length > 0 && !isSearchingDb && (
            <div ref={loadMoreRef} className="py-4">
              {isLoadingMore && (
                <div className="flex justify-center items-center py-4">
                  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
                  <span className="ml-2 text-sm text-muted-foreground">Loading more invoices...</span>
                </div>
              )}
              {allInvoicesLoaded && filteredInvoices.length > 0 && (
                <div className="text-center py-4 text-sm text-muted-foreground">
                  All invoices loaded
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Delete Confirmation Dialog */}
      <AlertDialog
        open={!!deleteInvoiceId}
        onOpenChange={() => setDeleteInvoiceId(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Are you sure?</AlertDialogTitle>
            <AlertDialogDescription>
              This action cannot be undone. This will permanently delete the
              invoice.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleteInvoiceId && handleDelete(deleteInvoiceId)}
              className="bg-red-600 hover:bg-red-700"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Section Assignment Dialog */}
      <AlertDialog
        open={!!sectionInvoice}
        onOpenChange={(open) => !open && setSectionInvoice(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Assign Section</AlertDialogTitle>
            <AlertDialogDescription>
               Categorize this invoice for easier tracking when clothes are done.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="py-4 space-y-4">
            <Select value={sectionSelected} onValueChange={setSectionSelected}>
               <SelectTrigger>
                 <SelectValue placeholder="Select a section" />
               </SelectTrigger>
               <SelectContent>
                  <SelectItem value="Section A">Section A</SelectItem>
                  <SelectItem value="Section B">Section B</SelectItem>
                  <SelectItem value="Section C">Section C</SelectItem>
                  <SelectItem value=" ">None (Clear Section)</SelectItem>
               </SelectContent>
            </Select>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setSectionInvoice(null)}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction onClick={handleSaveSection}>
              Save
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Invoice View Dialog */}
      {viewInvoice && (
        <div
          className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4"
          onMouseDown={dismissViewInvoice}
        >
          <div
            className="bg-white rounded-lg max-w-4xl w-full max-h-[90vh] overflow-y-auto"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="p-4 border-b flex items-center justify-between">
              <h2 className="text-lg font-semibold">Invoice Preview</h2>
              <Button variant="ghost" onClick={() => setViewInvoice(null)}>
                ×
              </Button>
            </div>
            <div className="p-4 space-y-4">
              <div className="hidden sm:block">
                <InvoicePrint invoice={viewInvoice} />
              </div>
              <InvoiceMobilePreview invoice={viewInvoice} />
              <div className="border-t pt-4">
                <InvoicePhotosWithItems
                  invoiceId={viewInvoice.id}
                  items={viewInvoice.items}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Photos Dialog — photo capture for a saved invoice, reachable from
          the invoice card on a phone without opening the full preview. */}
      {photosInvoice && (
        <div
          className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4"
          onMouseDown={() => setPhotosInvoice(null)}
        >
          <div
            className="bg-white rounded-lg max-w-lg w-full max-h-[90vh] overflow-y-auto"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="p-4 border-b flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-lg font-semibold">Clothes Photos</h2>
                <p className="text-sm text-muted-foreground truncate">
                  #{photosInvoice.id} · {photosInvoice.client.name}
                </p>
              </div>
              <Button variant="ghost" onClick={() => setPhotosInvoice(null)}>
                ×
              </Button>
            </div>
            <div className="p-4">
              <InvoicePhotosWithItems
                invoiceId={photosInvoice.id}
                items={photosInvoice.items}
              />
            </div>
          </div>
        </div>
      )}

      {/* Notes Dialog */}
      {notesInvoice && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg max-w-md w-full">
            <div className="p-4 border-b">
              <h2 className="text-lg font-semibold">Invoice Notes</h2>
              <p className="text-sm text-muted-foreground">
                Invoice #{notesInvoice.id} - {notesInvoice.client.name}
              </p>
            </div>
            <div className="p-4">
              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium mb-2">
                    Notes & Updates
                  </label>
                  <textarea
                    value={notesText}
                    onChange={(e) => setNotesText(e.target.value)}
                    placeholder="Add notes like: Client didn't pay all money, delivery delayed, special instructions..."
                    className="w-full p-3 border rounded-lg resize-none"
                    rows={4}
                  />
                  <p className="text-xs text-muted-foreground mt-1">
                    Use this to track important updates, payment issues, or
                    special instructions.
                  </p>
                </div>
              </div>
            </div>
            <div className="p-4 border-t flex gap-2">
              <Button
                variant="outline"
                onClick={() => {
                  setNotesInvoice(null);
                  setNotesText("");
                }}
                className="flex-1"
              >
                Cancel
              </Button>
              <Button onClick={handleSaveNotes} className="flex-1">
                Save Notes
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
