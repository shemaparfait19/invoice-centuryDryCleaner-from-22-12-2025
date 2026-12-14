"use client";

// Edits the sizes one item is sold in (Box, Ijerekani, Akabido 5L, 1L...) and
// the price of one of each. Opened from the Sizes column on /items.

import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CurrencyInput } from "@/components/ui/currency-input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DEFAULT_PRODUCT_SIZES,
  cleanSizes,
  updateCatalogItem,
  type CatalogRecord,
  type ProductSize,
} from "@/lib/item-catalog-db";
import { formatCurrency } from "@/lib/utils";
import { toast } from "@/hooks/use-toast";

type DraftSize = { label: string; price: string };

const toDraft = (sizes: ProductSize[]): DraftSize[] =>
  sizes.map((size) => ({
    label: size.label,
    price: size.price ? String(size.price) : "",
  }));

// The chips shown in the item table.
export function SizeChips({ sizes }: { sizes: ProductSize[] }) {
  if (sizes.length === 0) {
    return <span className="text-muted-foreground">—</span>;
  }
  return (
    <div className="flex flex-wrap gap-1">
      {sizes.map((size) => (
        <span
          key={size.label}
          className="rounded bg-muted px-2 py-0.5 text-xs whitespace-nowrap"
        >
          {size.label}
          {size.price ? (
            <span className="ml-1 text-muted-foreground">
              {formatCurrency(size.price)}
            </span>
          ) : null}
        </span>
      ))}
    </div>
  );
}

export function ProductSizesDialog({
  record,
  onClose,
  onSaved,
}: {
  record: CatalogRecord | null;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const [draft, setDraft] = useState<DraftSize[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (record) {
      setDraft(
        toDraft(record.sizes.length ? record.sizes : DEFAULT_PRODUCT_SIZES)
      );
    }
  }, [record]);

  const change = (index: number, patch: Partial<DraftSize>) =>
    setDraft((rows) =>
      rows.map((row, i) => (i === index ? { ...row, ...patch } : row))
    );

  const save = async () => {
    if (!record) return;
    const sizes = cleanSizes(
      draft.map((row) => ({
        label: row.label,
        price: Number(row.price.replace(/[^0-9.]/g, "")) || null,
      }))
    );
    setSaving(true);
    try {
      await updateCatalogItem(record.id, {
        name: record.name,
        category: record.category,
        aliases: record.aliases,
        sizes,
      });
      await onSaved();
      toast({ title: `Sizes saved for ${record.name}` });
      onClose();
    } catch (error: any) {
      toast({
        title: "Could not save the sizes",
        description: error?.message || "Please try again.",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={Boolean(record)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Sizes of {record?.name}</DialogTitle>
          <DialogDescription>
            The products page shows these as buttons and fills the amount from
            the price of one. Leave the price empty to type it at the counter.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          {draft.length === 0 && (
            <p className="text-sm text-muted-foreground">
              No sizes: the product is sold without one.
            </p>
          )}
          {draft.map((row, index) => (
            <div key={index} className="flex items-center gap-2">
              <Input
                value={row.label}
                placeholder="Size, e.g. 1L"
                onChange={(event) => change(index, { label: event.target.value })}
                className="flex-1"
              />
              <CurrencyInput
                value={row.price}
                placeholder="Price"
                onChange={(value) => change(index, { price: value })}
                className="w-32"
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                title="Remove this size"
                onClick={() =>
                  setDraft((rows) => rows.filter((_, i) => i !== index))
                }
              >
                <Trash2 className="h-4 w-4 text-red-600" />
              </Button>
            </div>
          ))}
          <div className="flex flex-wrap gap-2 pt-1">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setDraft((rows) => [...rows, { label: "", price: "" }])}
            >
              <Plus className="mr-1 h-4 w-4" /> Add a size
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setDraft(toDraft(DEFAULT_PRODUCT_SIZES))}
            >
              Reset to the usual four
            </Button>
          </div>
        </div>

        <DialogFooter>
          <Button onClick={save} disabled={saving}>
            {saving ? "Saving..." : "Save sizes"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
