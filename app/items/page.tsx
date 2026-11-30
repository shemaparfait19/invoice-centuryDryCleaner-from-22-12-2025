"use client";

import { ItemCatalogManager } from "@/components/item-catalog-manager";
import { TopNav } from "@/components/top-nav";

export default function ItemsPage() {
  return (
    <div className="min-h-screen bg-background">
      <TopNav activePath="/items" />
      <ItemCatalogManager />
    </div>
  );
}
