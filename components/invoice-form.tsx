"use client";

import { useState, useEffect, useRef } from "react";
import { useForm, useFieldArray } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CurrencyInput } from "@/components/ui/currency-input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Plus, Trash2 } from "lucide-react";
import { SERVICES } from "@/lib/services";
import { searchItemCatalog } from "@/lib/item-catalog";
import { loadItemCatalog } from "@/lib/item-catalog-db";
import { useSupabaseStore } from "@/lib/supabase-store";
import { PickupQuickPicker } from "@/components/pickup-quick-picker";
import { formatCurrency, generateInvoiceId, getLocalDateString, normalizePhoneForMatch } from "@/lib/utils";
import { toast } from "@/hooks/use-toast";
import type { Client, Invoice, InvoiceItem } from "@/lib/types";
import { Badge } from "@/components/ui/badge";
import { PaymentStatusBadge, RecordPaymentButton, PaymentHistoryRow } from "@/components/payment-status";
import {
  InvoicePhotos,
  PendingPhotoGrid,
  PhotoPickerButtons,
  usePendingPhotos,
} from "@/components/invoice-photos";
import { MAX_PHOTOS_PER_GROUP, uploadInvoicePhoto } from "@/lib/invoice-photos";

const phoneSchema = z
  .string()
  .min(1, "Phone number is required")
  .regex(
    /^\+?[1-9]\d{7,14}$/,
    "Phone must be international format, e.g. +14155552671"
  );

const invoiceSchema = z.object({
  clientName: z.string().min(1, "Client name is required"),
  clientPhone: phoneSchema,
  clientAddress: z.string().optional(),
  items: z
    .array(
      z.object({
        description: z.string().min(1, "Description is required"),
        quantity: z.number().min(1, "Quantity must be at least 1"),
        unitPrice: z.number().min(0, "Unit price must be positive"),
      })
    )
    .min(1, "At least one item is required"),
  paymentMethod: z.string().min(1, "Payment method is required"),
  // Creation date, defaults to today but user can customize
  createdDate: z.string().min(1, "Invoice date is required"),
  pickupDate: z.string().min(1, "Choose a pickup day"),
  pickupTime: z.string().min(1, "Choose a pickup time"),
  isExpress: z.boolean().optional(),
  notes: z.string().optional(),
  status: z.enum(["pending", "completed", "cancelled"]),
});

type InvoiceFormData = z.infer<typeof invoiceSchema>;

interface InvoiceFormProps {
  editingId?: string | null;
  onSave: () => void;
  onCancel: () => void;
}

export function InvoiceForm({ editingId, onSave, onCancel }: InvoiceFormProps) {
  const [showSuggestions, setShowSuggestions] = useState(false);
  // Index of the item row whose service-suggestion dropdown is open, or
  // null when none are. Only ever one open at a time, and it closes as
  // soon as a suggestion is picked or the field loses focus, so it never
  // lingers over the Quantity/Unit Price fields beneath it.
  const [activeItemSuggestion, setActiveItemSuggestion] = useState<number | null>(null);
  const clientInputRef = useRef<HTMLInputElement | null>(null);
  // Set when a save was refused because an item has no price, so the empty
  // price fields stay marked red until they are filled in.
  const [showPriceErrors, setShowPriceErrors] = useState(false);

  // Payment lines for a brand-new invoice — lets the client split between
  // methods (part cash, part MoMo) and/or pay only part of the total up
  // front, right at creation. Only used when creating (editingId is null);
  // editing an existing invoice keeps recording new payments in the
  // invoice detail view's Record Payment flow, so it isn't re-triggered
  // on every unrelated edit-and-save.
  const [paymentLines, setPaymentLines] = useState<
    { id: string; amount: string; method: string }[]
  >([{ id: "line-1", amount: "", method: "CASH" }]);

  const addPaymentLine = () => {
    const used = new Set(paymentLines.map((l) => l.method));
    const nextMethod = ["CASH", "MOMO", "BANK", "CARD"].find((m) => !used.has(m)) || "CASH";
    setPaymentLines((prev) => [
      ...prev,
      { id: `line-${prev.length}-${Date.now()}`, amount: "", method: nextMethod },
    ]);
  };
  const removePaymentLine = (id: string) =>
    setPaymentLines((prev) => (prev.length > 1 ? prev.filter((l) => l.id !== id) : prev));
  const updatePaymentLine = (id: string, patch: Partial<{ amount: string; method: string }>) =>
    setPaymentLines((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));

  // Drop-off details (hangers/covers) — asked once per invoice via a
  // required dialog so staff never have to rely on memory at pickup.
  const [dropoffOpen, setDropoffOpen] = useState(false);
  const [dropoffConfirmed, setDropoffConfirmed] = useState(false);
  const [hangersBrought, setHangersBrought] = useState<boolean | null>(null);
  const [hangersCount, setHangersCount] = useState(1);
  const [coversBrought, setCoversBrought] = useState<boolean | null>(null);
  const [coversCount, setCoversCount] = useState(1);
  // True when the dialog was opened because the user tried to save without
  // confirming drop-off details first — so confirming should immediately
  // finish the save instead of making them press Create/Update again.
  const [pendingSubmit, setPendingSubmit] = useState(false);

  const canConfirmDropoff =
    hangersBrought !== null &&
    coversBrought !== null &&
    (!hangersBrought || hangersCount >= 1) &&
    (!coversBrought || coversCount >= 1);

  const handleConfirmDropoff = () => {
    if (!canConfirmDropoff) return;
    setDropoffConfirmed(true);
    setDropoffOpen(false);
  };
  // Photos picked before the invoice exists — compressed in the browser and
  // uploaded right after Create, so staff can snap clothes at drop-off.
  const pendingPhotos = usePendingPhotos();

  const { invoices, clients, addInvoice, updateInvoice, addClient, loading } =
    useSupabaseStore();

  const editingInvoice = editingId
    ? invoices.find((inv) => inv.id === editingId)
    : null;

  const form = useForm<InvoiceFormData>({
    resolver: zodResolver(invoiceSchema),
    defaultValues: {
      clientName: "",
      clientPhone: "",
      clientAddress: "",
      items: [{ description: "", quantity: 1, unitPrice: 0 }],
      paymentMethod: "",
      createdDate: getLocalDateString(),
      pickupDate: "",
      pickupTime: "",
      isExpress: false,
      notes: "",
      status: "pending",
    },
    mode: "onChange", // Add this for better validation feedback
  });

  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: "items",
  });

  // After "Add Item", bring the whole new item into view (top of screen, so
  // the phone keyboard doesn't cover it) and focus its description field.
  const scrollToItemRef = useRef<number | null>(null);
  useEffect(() => {
    const index = scrollToItemRef.current;
    if (index === null) return;
    scrollToItemRef.current = null;
    const el = document.getElementById(`invoice-item-${index}`);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "start" });
    el.querySelector<HTMLInputElement>("input, textarea")?.focus({
      preventScroll: true,
    });
  }, [fields.length]);

  // Item suggestions come from the shop's own list (/items).
  useEffect(() => {
    loadItemCatalog();
  }, []);

  useEffect(() => {
    if (editingInvoice) {
      form.reset({
        clientName: editingInvoice.client.name,
        clientPhone: editingInvoice.client.phone,
        clientAddress: editingInvoice.client.address || "",
        items: editingInvoice.items,
        paymentMethod: editingInvoice.paymentMethod,
        createdDate: getLocalDateString(
          editingInvoice.createdAt ? new Date(editingInvoice.createdAt) : new Date()
        ),
        pickupDate: editingInvoice.pickupDate || "",
        pickupTime: editingInvoice.pickupTime || "",
        isExpress: editingInvoice.isExpress ?? false,
        notes: editingInvoice.notes || "",
        status: editingInvoice.status,
      });
      setHangersBrought(editingInvoice.hangersBrought ?? null);
      setHangersCount(editingInvoice.hangersCount || 1);
      setCoversBrought(editingInvoice.coversBrought ?? null);
      setCoversCount(editingInvoice.coversCount || 1);
      setDropoffConfirmed(
        editingInvoice.hangersBrought !== undefined &&
          editingInvoice.coversBrought !== undefined
      );
    }
  }, [editingInvoice, form]);

  // Removing an item row also drops its pending photos and shifts the
  // remaining rows' photo targets so they still point at the right line.
  const removeItemRow = (index: number) => {
    pendingPhotos.removeForItem(index);
    remove(index);
  };

  const clientNameValue = form.watch("clientName") || "";

  // Loose match: phone comparison ignores formatting (spaces, dashes, a
  // leading 0 vs +250) so staff can type a client's number however it
  // comes to mind and still find the existing record instead of
  // accidentally creating a duplicate.
  const clientSuggestions = clientNameValue.trim().length > 0
    ? clients
        .filter((c) => {
          if (c.name.toLowerCase().includes(clientNameValue.toLowerCase())) return true;
          const qDigits = normalizePhoneForMatch(clientNameValue);
          return qDigits.length > 0 && normalizePhoneForMatch(c.phone).includes(qDigits);
        })
        .slice(0, 8)
    : [];

  const selectClient = (client: Client) => {
    form.setValue("clientName", client.name, { shouldValidate: true });
    form.setValue("clientPhone", client.phone, { shouldValidate: true });
    form.setValue("clientAddress", client.address || "");
    setShowSuggestions(false);
  };

  const calculateTotal = () => {
    const items = form.watch("items");
    return items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0);
  };

  const totalPaymentEntered = paymentLines.reduce(
    (sum, l) => sum + (parseFloat(l.amount) || 0),
    0
  );

  // Keep the schema's required paymentMethod field in sync with the
  // payment lines so validation passes — "UNPAID" if nothing's entered
  // yet, the single method if only one is used, "SPLIT" if several.
  useEffect(() => {
    if (editingId) return; // editing keeps its own Select-bound value
    const active = paymentLines.filter((l) => (parseFloat(l.amount) || 0) > 0);
    const derived =
      active.length === 0 ? "UNPAID" : active.length === 1 ? active[0].method : "SPLIT";
    form.setValue("paymentMethod", derived);
  }, [paymentLines, editingId]);

  // Validation failed: say what is missing and bring the pickup picker into
  // view when that is the problem, instead of a silent no-op.
  const onInvalid = (errors: Record<string, any>) => {
    const messages = Object.values(errors)
      .map((e: any) => e?.message)
      .filter(Boolean);
    toast({
      title: "Some details are missing",
      description: messages.length ? messages.join(" · ") : "Check the highlighted fields.",
      variant: "destructive",
    });
    if (errors.pickupDate || errors.pickupTime) {
      document.getElementById("pickup-picker")?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  };

  const onSubmit = async (data: InvoiceFormData) => {
    try {
      console.log("Form submission started with data:", data);

      // Validate required fields
      if (!data.clientName.trim()) {
        toast({ title: "Client name is required", variant: "destructive" });
        return;
      }

      if (!data.clientPhone.trim()) {
        toast({ title: "Client phone is required", variant: "destructive" });
        return;
      }

      if (!data.paymentMethod) {
        toast({ title: "Payment method is required", variant: "destructive" });
        return;
      }

      // Same rule as everywhere else in the app: an invoice can't be
      // marked completed unless the balance is fully settled. On create,
      // that means the entered payment lines cover the full total; on
      // edit, the invoice's recorded balance (from its payments so far)
      // is the source of truth since changing payment method here
      // doesn't by itself record a new payment.
      const totalDue = calculateTotal();
      const effectivePaid = editingId
        ? editingInvoice
          ? (editingInvoice.balanceDue ?? (editingInvoice.paid ? 0 : editingInvoice.total)) <= 0
          : false
        : totalDue > 0
        ? totalPaymentEntered >= totalDue - 0.01
        : true;
      if (data.status === "completed" && !effectivePaid) {
        toast({
          title: "Payment not confirmed",
          description:
            "Cannot mark this invoice as completed until payment is confirmed. Choose a paid method or mark it paid first.",
          variant: "destructive",
        });
        return;
      }

      if (!dropoffConfirmed) {
        toast({
          title: "Please confirm drop-off details",
          description:
            "Let us know whether the client brought hangers or covers before saving.",
          variant: "destructive",
        });
        setPendingSubmit(true);
        setDropoffOpen(true);
        return;
      }

      if (data.items.length === 0) {
        toast({
          title: "At least one item is required",
          variant: "destructive",
        });
        return;
      }

      // Validate items
      for (let i = 0; i < data.items.length; i++) {
        const item = data.items[i];
        if (!item.description.trim()) {
          toast({
            title: `Item ${i + 1} description is required`,
            variant: "destructive",
          });
          return;
        }
        if (item.quantity <= 0) {
          toast({
            title: `Item ${i + 1} quantity must be greater than 0`,
            variant: "destructive",
          });
          return;
        }
        if (item.unitPrice < 0) {
          toast({
            title: `Item ${i + 1} unit price cannot be negative`,
            variant: "destructive",
          });
          return;
        }
      }

      // An invoice saved with no money on it is almost always a forgotten
      // price: stop, take the user to the first empty price and mark it.
      const zeroIndex = data.items.findIndex(
        (item) => !(Number(item.unitPrice) > 0)
      );
      if (zeroIndex !== -1) {
        setShowPriceErrors(true);
        toast({
          title: "The price is RF 0",
          description:
            data.items.length > 1
              ? `Item ${zeroIndex + 1} has no price. Enter the amount before saving.`
              : "Enter the amount before saving.",
          variant: "destructive",
        });
        const field = document.getElementById(`unit-price-${zeroIndex}`);
        field?.scrollIntoView({ behavior: "smooth", block: "center" });
        window.setTimeout(() => (field as HTMLInputElement | null)?.focus(), 350);
        return;
      }

      // Find or create client. Match loosely on phone (ignoring
      // formatting) so e.g. "0788123456" typed for an existing client
      // saved as "+250788123456" doesn't spawn a duplicate record.
      const enteredPhoneDigits = normalizePhoneForMatch(data.clientPhone);
      let client = clients.find(
        (c) =>
          c.phone === data.clientPhone ||
          (enteredPhoneDigits.length > 0 &&
            normalizePhoneForMatch(c.phone) === enteredPhoneDigits)
      );
      if (!client) {
        console.log("Creating new client...");
        const newClient = await addClient({
          name: data.clientName,
          phone: data.clientPhone,
          address: data.clientAddress || "",
          visitCount: 0,
          rewardClaimed: false,
          rewardsRedeemed: 0,
          lastVisit: new Date().toISOString(),
        });
        if (!newClient) {
          toast({ title: "Failed to create client", variant: "destructive" });
          return;
        }
        client = newClient;
      }

      const total = calculateTotal();
      console.log("Calculated total:", total);

      // Build createdAt by combining selected date with current local time
      const buildCreatedAt = (dateOnly: string) => {
        const now = new Date();
        const [y, m, d] = dateOnly.split("-").map((v) => parseInt(v, 10));
        const local = new Date(
          y,
          (m || 1) - 1,
          d || 1,
          now.getHours(),
          now.getMinutes(),
          now.getSeconds(),
          now.getMilliseconds()
        );
        return local.toISOString();
      };

      const createdAtIso = buildCreatedAt(data.createdDate);

      const invoiceData: Omit<Invoice, "createdAt" | "updatedAt"> = {
        id: editingId || generateInvoiceId(),
        client,
        items: data.items.map((item) => ({
          id: crypto.randomUUID(),
          ...item,
          totalPrice: item.quantity * item.unitPrice,
        })),
        total,
        paymentMethod: data.paymentMethod,
        status: data.status,
        pickupDate: data.pickupDate || undefined,
        pickupTime: data.pickupTime || undefined,
        // Only send the flag when it matters, so non-express saves keep
        // working before the express migration has been run.
        isExpress: data.isExpress ? true : editingInvoice?.isExpress ? false : undefined,
        notes: data.notes || undefined,
        hangersBrought: hangersBrought ?? false,
        hangersCount: hangersBrought ? hangersCount : undefined,
        coversBrought: coversBrought ?? false,
        coversCount: coversBrought ? coversCount : undefined,
      };

      console.log("Invoice data prepared:", invoiceData);

      if (editingId) {
        console.log("Updating existing invoice...");
        await updateInvoice(editingId, {
          ...invoiceData,
          createdAt: createdAtIso,
        });
        toast({ title: "Invoice updated successfully!" });
      } else {
        console.log("Creating new invoice...");
        const initialPayments = paymentLines
          .map((l) => ({ amount: parseFloat(l.amount) || 0, method: l.method }))
          .filter((l) => l.amount > 0);
        await addInvoice({
          ...invoiceData,
          // Pass optional createdAt to override DB default when user customizes
          createdAt: createdAtIso,
          initialPayments,
        } as any);
        toast({ title: "Invoice created successfully!" });

        // The invoice now exists, so the photos chosen above can be stored.
        // A failed photo never blocks the invoice itself.
        if (pendingPhotos.photos.length > 0) {
          let failed = 0;
          for (const photo of pendingPhotos.photos) {
            const label =
              photo.itemIndex === null
                ? null
                : data.items[photo.itemIndex]?.description?.trim() || null;
            try {
              await uploadInvoicePhoto(invoiceData.id, photo.blob, label);
            } catch (photoError) {
              console.error("Failed to upload invoice photo:", photoError);
              failed++;
            }
          }
          pendingPhotos.clear();
          if (failed > 0) {
            toast({
              title: `${failed} photo${failed === 1 ? "" : "s"} could not be saved`,
              description:
                "The invoice was saved. Run scripts/add-invoice-photos.sql in Supabase if photos keep failing.",
              variant: "destructive",
            });
          }
        }
      }

      console.log("Invoice operation completed, calling onSave...");
      onSave();
    } catch (error: any) {
      console.error("Error in form submission:", error);
      toast({
        title: "Error saving invoice",
        description: error.message || "Please try again.",
        variant: "destructive",
      });
    }
  };

  // If saving was blocked because drop-off details weren't confirmed yet,
  // confirming them in the dialog should finish the save right away rather
  // than making the user press Create/Update Invoice a second time.
  useEffect(() => {
    if (pendingSubmit && dropoffConfirmed) {
      setPendingSubmit(false);
      form.handleSubmit(onSubmit, onInvalid)();
    }
  }, [pendingSubmit, dropoffConfirmed]);

  return (
    <div className="max-w-4xl mx-auto space-y-4 p-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between space-y-4 sm:space-y-0">
        <h1 className="text-xl sm:text-2xl font-bold">
          {editingId ? "Edit Invoice" : "Create New Invoice"}
        </h1>
        <div className="flex flex-col sm:flex-row space-y-2 sm:space-y-0 sm:space-x-2">
          <Button
            type="button"
            variant="outline"
            onClick={onCancel}
            className="w-full sm:w-auto"
          >
            Cancel
          </Button>
          <Button
            type="submit"
            disabled={loading}
            onClick={form.handleSubmit(onSubmit, onInvalid)}
            className="w-full sm:w-auto"
          >
            {loading ? "Saving..." : editingId ? "Update" : "Create"} Invoice
          </Button>
        </div>
      </div>

      <form onSubmit={form.handleSubmit(onSubmit, onInvalid)} className="space-y-4">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-lg">Client Information</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="relative">
              <Label htmlFor="clientName">Client Name</Label>
              <Input
                id="clientName"
                {...form.register("clientName")}
                ref={(el) => {
                  form.register("clientName").ref(el);
                  clientInputRef.current = el;
                }}
                placeholder="Type a name or phone to find existing client…"
                autoComplete="off"
                onChange={(e) => {
                  form.setValue("clientName", e.target.value, { shouldValidate: true });
                  setShowSuggestions(e.target.value.trim().length > 0);
                }}
                onFocus={() => {
                  if (clientNameValue.trim().length > 0) setShowSuggestions(true);
                }}
                onBlur={() => setTimeout(() => setShowSuggestions(false), 150)}
              />
              {form.formState.errors.clientName && (
                <p className="text-sm text-red-500">
                  {form.formState.errors.clientName.message}
                </p>
              )}

              {showSuggestions && clientSuggestions.length > 0 && (
                <div className="absolute z-20 left-0 right-0 mt-1 bg-white border rounded-lg shadow-lg overflow-hidden">
                  <p className="px-3 pt-2 pb-1 text-xs text-muted-foreground font-medium uppercase tracking-wide">
                    Existing clients
                  </p>
                  <ul className="max-h-48 overflow-y-auto divide-y">
                    {clientSuggestions.map((client) => (
                      <li
                        key={client.id}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => selectClient(client)}
                        className="flex items-center justify-between px-3 py-2.5 hover:bg-blue-50 cursor-pointer transition-colors"
                      >
                        <span className="font-medium text-sm">{client.name}</span>
                        <span className="text-xs text-muted-foreground ml-4">{client.phone}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="px-3 py-2 text-xs text-muted-foreground border-t bg-gray-50">
                    Not listed? Keep typing to create a new client.
                  </p>
                </div>
              )}
            </div>

            <div>
              <Label htmlFor="clientPhone">Phone Number</Label>
              <Input
                id="clientPhone"
                type="tel"
                {...form.register("clientPhone", {
                  // Rwandan mobiles: 078/079/072/073... becomes +25078...
                  onChange: (e) => {
                    const value: string = e.target.value;
                    const prefixed = value.replace(/^0(7[2389])/, "+250$1");
                    if (prefixed !== value) {
                      form.setValue("clientPhone", prefixed, {
                        shouldValidate: true,
                      });
                    }
                  },
                })}
                placeholder="+250XXXXXXXXX"
              />
              {form.formState.errors.clientPhone && (
                <p className="text-sm text-red-500">
                  {form.formState.errors.clientPhone.message}
                </p>
              )}
            </div>

            <div>
              <Label htmlFor="clientAddress">Address (Optional)</Label>
              <Textarea
                id="clientAddress"
                {...form.register("clientAddress")}
                placeholder="Enter client address"
              />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <CardTitle className="text-lg">Invoice Items</CardTitle>
              <span className="text-sm text-muted-foreground">
                {fields.length} {fields.length === 1 ? "item" : "items"}
              </span>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {fields.map((field, index) => (
              <div
                key={field.id}
                id={`invoice-item-${index}`}
                className="grid grid-cols-1 gap-3 rounded-lg border bg-muted/20 p-4 scroll-mt-20"
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-muted-foreground">
                    Item {index + 1}
                  </span>
                  <div className="flex items-center gap-3">
                    <span className="text-sm font-medium">
                      {formatCurrency(
                        (Number(form.watch(`items.${index}.quantity`)) || 0) *
                          (Number(form.watch(`items.${index}.unitPrice`)) || 0)
                      )}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => removeItemRow(index)}
                      disabled={fields.length === 1}
                      aria-label={`Remove item ${index + 1}`}
                      className="h-8 w-8 text-red-600 hover:bg-red-50 hover:text-red-700"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
                <div>
                  <Label>Description</Label>
                  <div className="relative">
                    <Input
                      {...form.register(`items.${index}.description`)}
                      placeholder="Start typing a service..."
                      autoComplete="off"
                      onChange={(e) => {
                        form.setValue(
                          `items.${index}.description`,
                          e.target.value
                        );
                        setActiveItemSuggestion(index);
                      }}
                      onFocus={() => {
                        if (form.getValues(`items.${index}.description`)?.trim()) {
                          setActiveItemSuggestion(index);
                        }
                      }}
                      onBlur={() =>
                        setTimeout(
                          () =>
                            setActiveItemSuggestion((cur) =>
                              cur === index ? null : cur
                            ),
                          150
                        )
                      }
                    />
                    {activeItemSuggestion === index &&
                      form.watch(`items.${index}.description`) &&
                      (() => {
                        const query = (
                          form.watch(`items.${index}.description`) || ""
                        ).toLowerCase();
                        // Short catalog names first (Shirt, Pants, Bed cover…) so
                        // staff pick consistent wording, then the longer service
                        // descriptions for anything more specific.
                        const catalogMatches = searchItemCatalog(query);
                        const serviceMatches = SERVICES.filter(
                          (s) =>
                            s.toLowerCase().includes(query) &&
                            !catalogMatches.includes(s)
                        );
                        const matches = [
                          ...catalogMatches,
                          ...serviceMatches,
                        ].slice(0, 8);
                        // Nothing to suggest, or the field already exactly
                        // matches the only suggestion — no point showing it.
                        if (
                          matches.length === 0 ||
                          (matches.length === 1 &&
                            matches[0] === form.watch(`items.${index}.description`))
                        ) {
                          return null;
                        }
                        return (
                          <div className="absolute z-20 mt-1 w-full max-h-40 overflow-auto rounded border bg-white shadow">
                            {matches.map((s) => (
                              <button
                                type="button"
                                key={s}
                                className="w-full text-left px-3 py-2 hover:bg-muted"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => {
                                  form.setValue(`items.${index}.description`, s, {
                                    shouldValidate: true,
                                  });
                                  setActiveItemSuggestion(null);
                                }}
                              >
                                {s}
                              </button>
                            ))}
                          </div>
                        );
                      })()}
                  </div>
                </div>
                {!editingId ? (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs text-muted-foreground">
                        Photo (optional)
                      </span>
                      <PhotoPickerButtons
                        compact
                        busy={pendingPhotos.busy}
                        disabled={
                          pendingPhotos.photos.filter(
                            (p) => p.itemIndex === index
                          ).length >= MAX_PHOTOS_PER_GROUP
                        }
                        onFiles={(files) => pendingPhotos.add(files, index)}
                      />
                    </div>
                    <PendingPhotoGrid
                      photos={pendingPhotos.photos.filter(
                        (p) => p.itemIndex === index
                      )}
                      onRemove={pendingPhotos.remove}
                    />
                  </div>
                ) : form.watch(`items.${index}.description`)?.trim() ? (
                  <InvoicePhotos
                    invoiceId={editingId}
                    itemLabel={form
                      .watch(`items.${index}.description`)
                      .trim()}
                    title="Photo"
                    compact
                  />
                ) : null}
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label>Quantity</Label>
                    <Input
                      type="number"
                      {...form.register(`items.${index}.quantity`, {
                        valueAsNumber: true,
                      })}
                      min="1"
                    />
                  </div>
                  <div>
                    <Label>Unit Price (RWF)</Label>
                    <Input
                      id={`unit-price-${index}`}
                      type="number"
                      {...form.register(`items.${index}.unitPrice`, {
                        valueAsNumber: true,
                      })}
                      min="0"
                      step="0.01"
                      aria-invalid={
                        showPriceErrors &&
                        !(Number(form.watch(`items.${index}.unitPrice`)) > 0)
                      }
                      className={
                        showPriceErrors &&
                        !(Number(form.watch(`items.${index}.unitPrice`)) > 0)
                          ? "border-red-500 ring-2 ring-red-500/30 focus-visible:ring-red-500"
                          : undefined
                      }
                    />
                    {showPriceErrors &&
                      !(Number(form.watch(`items.${index}.unitPrice`)) > 0) && (
                        <p className="mt-1 text-sm font-medium text-red-600">
                          The price is RF 0 — enter the amount.
                        </p>
                      )}
                  </div>
                </div>
              </div>
            ))}

            <Button
              type="button"
              variant="outline"
              onClick={() => {
                scrollToItemRef.current = fields.length;
                append(
                  { description: "", quantity: 1, unitPrice: 0 },
                  { shouldFocus: false }
                );
              }}
              className="w-full border-dashed py-6"
            >
              <Plus className="h-4 w-4 mr-2" />
              Add Item
            </Button>

            <div className="flex items-center justify-between rounded-lg bg-muted/40 px-4 py-3">
              <span className="text-sm text-muted-foreground">Total</span>
              <span className="text-lg font-semibold">
                {formatCurrency(calculateTotal())}
              </span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-lg">Photos (Optional)</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {editingId ? (
              <InvoicePhotos
                invoiceId={editingId}
                itemLabel={null}
                title="All clothes together"
                description="Photos of the whole order. Useful for shoes or items that are hard to name."
              />
            ) : (
              <>
                <p className="text-sm text-muted-foreground">
                  Take one picture of all the clothes together — handy for
                  shoes or anything that can't be named. Photos are shrunk to
                  about 4 KB each to keep storage small.
                </p>
                <PhotoPickerButtons
                  busy={pendingPhotos.busy}
                  disabled={
                    pendingPhotos.photos.filter((p) => p.itemIndex === null)
                      .length >= MAX_PHOTOS_PER_GROUP
                  }
                  onFiles={(files) => pendingPhotos.add(files, null)}
                />
                <PendingPhotoGrid
                  photos={pendingPhotos.photos.filter(
                    (p) => p.itemIndex === null
                  )}
                  onRemove={pendingPhotos.remove}
                />
              </>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-lg">Drop-off Details</CardTitle>
          </CardHeader>
          <CardContent>
            {dropoffConfirmed ? (
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="flex flex-wrap gap-2">
                  <Badge variant="secondary">
                    Hangers: {hangersBrought ? hangersCount : "Not brought"}
                  </Badge>
                  <Badge variant="secondary">
                    Covers: {coversBrought ? coversCount : "Not brought"}
                  </Badge>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setDropoffOpen(true)}
                  className="w-full sm:w-auto"
                >
                  Edit
                </Button>
              </div>
            ) : (
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <p className="text-sm text-muted-foreground">
                  Confirm whether the client brought hangers or covers with this order.
                </p>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setDropoffOpen(true)}
                  className="w-full sm:w-auto"
                >
                  Confirm Details
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-lg">Payment & Delivery</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <Label htmlFor="createdDate">Invoice Date</Label>
              <Input
                id="createdDate"
                type="date"
                {...form.register("createdDate")}
              />
              {form.formState.errors.createdDate && (
                <p className="text-sm text-red-500">
                  {form.formState.errors.createdDate.message}
                </p>
              )}
            </div>

            {editingId ? (
              <div className="space-y-2">
                <Label>Payment</Label>
                {editingInvoice && (
                  <>
                    <div className="flex flex-wrap items-center gap-2">
                      <PaymentStatusBadge invoice={editingInvoice} />
                      <RecordPaymentButton invoice={editingInvoice} size="sm" />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Total: {formatCurrency(editingInvoice.total)} · Paid:{" "}
                      {formatCurrency(editingInvoice.amountPaid ?? (editingInvoice.paid ? editingInvoice.total : 0))}{" "}
                      · Balance:{" "}
                      {formatCurrency(
                        editingInvoice.balanceDue ??
                          (editingInvoice.paid ? 0 : editingInvoice.total)
                      )}
                    </p>
                    {(editingInvoice.payments?.length ?? 0) > 0 && (
                      <div className="space-y-1 pt-1">
                        <p className="text-xs font-medium text-muted-foreground">
                          Payment history — click to edit or remove a split
                        </p>
                        <div className="space-y-1">
                          {editingInvoice.payments!.map((p) => (
                            <PaymentHistoryRow key={p.id} invoice={editingInvoice} payment={p} />
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                <Label>Payment</Label>
                <div className="space-y-2">
                  {paymentLines.map((line) => (
                    <div key={line.id} className="flex gap-2 items-start">
                      <CurrencyInput
                        placeholder="Amount"
                        value={line.amount}
                        onChange={(raw) => updatePaymentLine(line.id, { amount: raw })}
                        className="flex-1"
                      />
                      <Select
                        value={line.method}
                        onValueChange={(value) => updatePaymentLine(line.id, { method: value })}
                      >
                        <SelectTrigger className="w-36">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="CASH">Cash</SelectItem>
                          <SelectItem value="MOMO">Mobile Money</SelectItem>
                          <SelectItem value="BANK">Bank Transfer</SelectItem>
                          <SelectItem value="CARD">Card Payment</SelectItem>
                        </SelectContent>
                      </Select>
                      {paymentLines.length > 1 && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => removePaymentLine(line.id)}
                          className="text-red-600 flex-shrink-0"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={addPaymentLine}
                  className="flex items-center gap-2"
                >
                  <Plus className="h-4 w-4" />
                  Split Payment
                </Button>

                <div className="text-xs pt-1 space-y-0.5">
                  <p className="text-muted-foreground">
                    Leave the amount blank (or 0) for a client paying nothing
                    yet — the invoice will be Unpaid / On Account. Use "Split
                    Payment" to add another line for a different method (e.g.
                    part cash, part Mobile Money) or to pay only part of the
                    total now.
                  </p>
                  {calculateTotal() > 0 && (
                    <p
                      className={
                        totalPaymentEntered >= calculateTotal() - 0.01
                          ? "text-green-700 font-medium"
                          : totalPaymentEntered > 0
                          ? "text-blue-700 font-medium"
                          : "text-yellow-700 font-medium"
                      }
                    >
                      Total: {formatCurrency(calculateTotal())} · Entered:{" "}
                      {formatCurrency(totalPaymentEntered)} · Remaining:{" "}
                      {formatCurrency(Math.max(0, calculateTotal() - totalPaymentEntered))}
                    </p>
                  )}
                </div>

                {form.formState.errors.paymentMethod && (
                  <p className="text-sm text-red-500">
                    {form.formState.errors.paymentMethod.message}
                  </p>
                )}
              </div>
            )}

            <div id="pickup-picker" className="scroll-mt-24">
            <PickupQuickPicker
              date={form.watch("pickupDate") || ""}
              time={form.watch("pickupTime") || ""}
              onDate={(v) => form.setValue("pickupDate", v, { shouldValidate: true, shouldDirty: true })}
              onTime={(v) => form.setValue("pickupTime", v, { shouldValidate: true, shouldDirty: true })}
              dateError={form.formState.errors.pickupDate?.message}
              timeError={form.formState.errors.pickupTime?.message}
              isExpress={!!form.watch("isExpress")}
              onExpress={(v) => form.setValue("isExpress", v, { shouldDirty: true })}
              excludeInvoiceId={editingId}
              startedAt={editingInvoice?.createdAt}
            />
            </div>

            <div>
              <Label htmlFor="status">Status</Label>
              <Select
                value={form.watch("status")}
                onValueChange={(value) => form.setValue("status", value as any)}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="pending">Pending</SelectItem>
                  <SelectItem value="completed">Completed</SelectItem>
                  <SelectItem value="cancelled">Cancelled</SelectItem>
                </SelectContent>
              </Select>

              {form.formState.errors.status && (
                <p className="text-sm text-red-500">
                  {form.formState.errors.status.message}
                </p>
              )}
            </div>

            <div>
              <Label htmlFor="notes" className="flex items-center gap-2">
                <span>Notes & Instructions</span>
                {form.watch("notes") && (
                  <Badge variant="secondary" className="text-xs">
                    Has Notes
                  </Badge>
                )}
              </Label>
              <Textarea
                id="notes"
                {...form.register("notes")}
                placeholder="Add special instructions, delivery notes, or any important information for this invoice..."
                rows={3}
                className="min-h-[80px]"
              />
              <p className="text-xs text-muted-foreground mt-1">
                Use this field to add special instructions, delivery notes, or
                any important information that staff should know.
              </p>
            </div>
          </CardContent>
        </Card>

        {/* Mirrors the button bar at the top so saving doesn't require
            scrolling back up after filling out the whole form. */}
        <div className="flex flex-col sm:flex-row sm:justify-end space-y-2 sm:space-y-0 sm:space-x-2 pt-2">
          <Button
            type="button"
            variant="outline"
            onClick={onCancel}
            className="w-full sm:w-auto"
          >
            Cancel
          </Button>
          <Button
            type="submit"
            disabled={loading}
            onClick={form.handleSubmit(onSubmit, onInvalid)}
            className="w-full sm:w-auto"
          >
            {loading ? "Saving..." : editingId ? "Update" : "Create"} Invoice
          </Button>
        </div>
      </form>

      <Dialog
        open={dropoffOpen}
        onOpenChange={(open) => {
          // Required step — block dismissal via overlay/Escape/X until answered.
          if (!open && !dropoffConfirmed) return;
          setDropoffOpen(open);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Drop-off Details</DialogTitle>
            <DialogDescription>
              Confirm what the client brought with this order so nothing gets
              mixed up or forgotten by pickup time.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5">
            <div className="space-y-2">
              <Label>Did the client bring hangers?</Label>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant={hangersBrought === true ? "default" : "outline"}
                  className="flex-1"
                  onClick={() => setHangersBrought(true)}
                >
                  Yes
                </Button>
                <Button
                  type="button"
                  variant={hangersBrought === false ? "default" : "outline"}
                  className="flex-1"
                  onClick={() => setHangersBrought(false)}
                >
                  No
                </Button>
              </div>
              {hangersBrought === true && (
                <div>
                  <Label className="text-xs text-muted-foreground">
                    How many hangers?
                  </Label>
                  <Input
                    type="number"
                    min="1"
                    value={hangersCount}
                    onChange={(e) =>
                      setHangersCount(Math.max(1, parseInt(e.target.value, 10) || 1))
                    }
                  />
                </div>
              )}
            </div>

            <div className="space-y-2">
              <Label>Did the client bring covers?</Label>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant={coversBrought === true ? "default" : "outline"}
                  className="flex-1"
                  onClick={() => setCoversBrought(true)}
                >
                  Yes
                </Button>
                <Button
                  type="button"
                  variant={coversBrought === false ? "default" : "outline"}
                  className="flex-1"
                  onClick={() => setCoversBrought(false)}
                >
                  No
                </Button>
              </div>
              {coversBrought === true && (
                <div>
                  <Label className="text-xs text-muted-foreground">
                    How many covers?
                  </Label>
                  <Input
                    type="number"
                    min="1"
                    value={coversCount}
                    onChange={(e) =>
                      setCoversCount(Math.max(1, parseInt(e.target.value, 10) || 1))
                    }
                  />
                </div>
              )}
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              onClick={handleConfirmDropoff}
              disabled={!canConfirmDropoff}
              className="w-full sm:w-auto"
            >
              Confirm & Continue
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
