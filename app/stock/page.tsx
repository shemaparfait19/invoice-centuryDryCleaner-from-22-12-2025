"use client";

import { ProductStock } from "@/components/product-stock";
import { TopNav } from "@/components/top-nav";

export default function StockPage() {
  return (
    <div className="min-h-screen bg-background">
      <TopNav activePath="/stock" />
      <ProductStock />
    </div>
  );
}
