"use client";

// Type-to-search product box for the products page. Matches the product name
// and its "also called" names as you type; arrows move, Enter picks, Esc
// closes.

import { useEffect, useMemo, useState, type RefObject } from "react";
import { Search, X } from "lucide-react";
import Link from "next/link";
import { Input } from "@/components/ui/input";
import { PRODUCT_ITEM_NAMES } from "@/lib/item-catalog";
import { getCatalogRecords } from "@/lib/item-catalog-db";

const norm = (value: string) =>
  value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

// Best matches first: exact name, then names starting with the text, then
// names with a word starting with it, then anything containing every word.
export function rankProducts(query: string, limit = 8): string[] {
  const q = norm(query);
  if (!q) return PRODUCT_ITEM_NAMES.slice(0, limit);
  const words = q.split(" ");
  const aliases = new Map(
    getCatalogRecords().map((record) => [record.name, record.aliases])
  );
  const scored: { name: string; score: number }[] = [];
  for (const name of PRODUCT_ITEM_NAMES) {
    const n = norm(name);
    const haystack = norm([name, ...(aliases.get(name) || [])].join(" "));
    if (!words.every((word) => haystack.includes(word))) continue;
    const score =
      n === q
        ? 0
        : n.startsWith(q)
          ? 1
          : n.split(" ").some((part) => part.startsWith(words[0]))
            ? 2
            : 3;
    scored.push({ name, score });
  }
  return scored
    .sort((a, b) => a.score - b.score || a.name.localeCompare(b.name))
    .slice(0, limit)
    .map((entry) => entry.name);
}

export function ProductPicker({
  value,
  onPick,
  inputRef,
}: {
  value: string;
  onPick: (name: string) => void;
  inputRef?: RefObject<HTMLInputElement | null>;
}) {
  const [query, setQuery] = useState(value);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  useEffect(() => setQuery(value), [value]);

  // With a product already picked, opening the list shows everything.
  const matches = useMemo(
    () => rankProducts(query === value ? "" : query, 8),
    [query, value]
  );

  const pick = (name: string) => {
    onPick(name);
    setQuery(name);
    setOpen(false);
  };

  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        ref={inputRef as RefObject<HTMLInputElement>}
        id="product-search"
        value={query}
        placeholder="Type a product: omo, jik, isabune..."
        autoComplete="off"
        role="combobox"
        aria-expanded={open}
        aria-controls="product-search-list"
        className="h-11 pl-9 pr-9 text-base"
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
          setActive(0);
          if (value) onPick("");
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setOpen(true);
            setActive((i) => Math.min(i + 1, matches.length - 1));
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            setActive((i) => Math.max(i - 1, 0));
          } else if (event.key === "Enter") {
            if (open && matches[active]) {
              event.preventDefault();
              pick(matches[active]);
            }
          } else if (event.key === "Escape") {
            setOpen(false);
          }
        }}
      />
      {query && (
        <button
          type="button"
          title="Clear"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            setQuery("");
            onPick("");
            setOpen(true);
          }}
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:bg-muted"
        >
          <X className="h-4 w-4" />
        </button>
      )}
      {open && (
        <ul
          id="product-search-list"
          role="listbox"
          className="absolute z-30 mt-1 max-h-72 w-full overflow-auto rounded-md border bg-background shadow-lg"
        >
          {matches.length === 0 ? (
            <li className="px-3 py-2 text-sm text-muted-foreground">
              No product matches “{query}”.{" "}
              <Link
                href="/items"
                className="text-primary underline"
                onMouseDown={(event) => event.preventDefault()}
              >
                Add it to the item list
              </Link>
            </li>
          ) : (
            matches.map((name, index) => (
              <li key={name} role="option" aria-selected={index === active}>
                <button
                  type="button"
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setActive(index)}
                  onClick={() => pick(name)}
                  className={`w-full px-3 py-2 text-left text-sm ${
                    index === active ? "bg-muted" : ""
                  } ${name === value ? "font-semibold" : ""}`}
                >
                  {name}
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
