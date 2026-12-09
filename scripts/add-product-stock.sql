-- Product stock: what the shop MAKES.
-- Run this once in the Supabase SQL editor. It only creates a new table; it
-- does not touch or rewrite any existing row.
--
-- Stock of a product = everything made (this table) minus everything sold
-- (extra_sales, including sales to an internal client such as "Dry cleaning").
-- The product name must match the name in the item list (/items), so each size
-- is its own product, e.g. "Multipurpose Liquid Detergent 5L".
--
-- The first row for a product is its opening stock (write "Opening stock" in
-- the note). Sales made before a product's first row are ignored for stock.

CREATE TABLE IF NOT EXISTS public.product_production (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  made_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  product_name TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  note TEXT,
  created_by TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_product_production_made_at
  ON public.product_production(made_at);
CREATE INDEX IF NOT EXISTS idx_product_production_name
  ON public.product_production(product_name);

-- Same "allow all" pattern the other app tables use (the app gates access
-- with its own phone-code login and the manager /admin area).
ALTER TABLE public.product_production ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow all on product_production" ON public.product_production;
CREATE POLICY "Allow all on product_production"
  ON public.product_production FOR ALL USING (true);

GRANT ALL ON public.product_production TO authenticated;
GRANT ALL ON public.product_production TO anon;
