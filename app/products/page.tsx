"use client";

import { ProductSales } from "@/components/product-sales";
import { TopNav } from "@/components/top-nav";

export default function ProductsPage() {
  return (
    <div className="min-h-screen bg-background">
      <TopNav activePath="/products" />
      <ProductSales />
    </div>
  );
}
