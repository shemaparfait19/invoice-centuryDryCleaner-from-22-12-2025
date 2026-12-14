-- Sizes for the shop's products, edited from /items.
--
-- Each item keeps a list of the sizes it is sold in, with an optional price
-- for one of that size:
--   [{"label": "Box", "price": 12000}, {"label": "1L", "price": 1500}]
-- The products page shows them as buttons once a product is picked, and fills
-- the amount from the price. A sale is saved as "Product (Size)", so the daily
-- report and stock still count it under the product.
--
-- Run this once. Every product starts with Box, Ijerekani, Akabido 5L and 1L
-- (no price yet); rename, remove or price them from /items.

ALTER TABLE public.item_catalog
  ADD COLUMN IF NOT EXISTS sizes JSONB NOT NULL DEFAULT '[]'::jsonb;

DO $$
DECLARE
  default_sizes JSONB := '[
    {"label": "Box", "price": null},
    {"label": "Ijerekani", "price": null},
    {"label": "Akabido 5L", "price": null},
    {"label": "1L", "price": null}
  ]'::jsonb;
BEGIN
  IF to_regclass('public.item_categories') IS NOT NULL THEN
    UPDATE public.item_catalog AS item
    SET sizes = default_sizes
    WHERE item.sizes = '[]'::jsonb
      AND (
        item.category = 'product'
        OR EXISTS (
          SELECT 1
          FROM public.item_categories AS cat
          WHERE cat.key = item.category AND cat.counts_as = 'product'
        )
      );
  ELSE
    UPDATE public.item_catalog
    SET sizes = default_sizes
    WHERE sizes = '[]'::jsonb AND category = 'product';
  END IF;
END $$;

-- Faster lookups for the products page: the debt list and the date filters.
CREATE INDEX IF NOT EXISTS idx_extra_sales_sold_at
  ON public.extra_sales(sold_at DESC);
