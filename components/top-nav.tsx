"use client";

// Shared top navigation for the whole app. Every page renders it so staff can
// move anywhere in one click, instead of digging through a "More" menu or the
// browser's back button. Everything lives behind real URLs, so reloading a page
// or opening it from another page keeps the right section highlighted.

import Link from "next/link";
import { isChristmasSeason } from "@/components/christmas-hat";
import { useEffect, useMemo, useState, type MouseEvent } from "react";
import type { LucideIcon } from "lucide-react";
import {
  Banknote,
  BarChart3,
  Bell,
  Boxes,
  CalendarClock,
  CalendarRange,
  CheckCircle2,
  ChevronDown,
  Database,
  FileText,
  Images,
  LayoutDashboard,
  LogOut,
  Menu,
  Plus,
  Receipt,
  ShoppingBag,
  Tag,
  User as UserIcon,
  Users,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useSupabaseStore } from "@/lib/supabase-store";
import { ExpressNavChip } from "@/components/express-board";
import { cn } from "@/lib/utils";

export type AppView =
  | "dashboard"
  | "create-invoice"
  | "invoices"
  | "recent-completed"
  | "recent-paid"
  | "clients"
  | "reports"
  | "setup";

type Dest = {
  key: string;
  label: string;
  icon: LucideIcon;
  /** In-app dashboard section (no page of its own). */
  view?: AppView;
  /** Standalone route. */
  href?: string;
};

const PRIMARY: Dest[] = [
  { key: "dashboard", label: "Dashboard", icon: LayoutDashboard, view: "dashboard" },
  { key: "invoices", label: "Invoices", icon: FileText, view: "invoices" },
  { key: "products", label: "Products", icon: ShoppingBag, href: "/products" },
  { key: "clients", label: "Clients", icon: Users, view: "clients" },
];

const REPORTS: Dest[] = [
  { key: "reports", label: "Reports & analytics", icon: BarChart3, view: "reports" },
  { key: "daily-report", label: "Daily cash report", icon: Receipt, href: "/daily-report" },
  { key: "range-report", label: "Sales & debt report", icon: CalendarRange, href: "/range-report" },
];

const WORK: Dest[] = [
  { key: "pickups", label: "Pickup schedule", icon: CalendarClock, href: "/pickups" },
  { key: "photos", label: "Clothes photos", icon: Images, href: "/photos" },
  { key: "recent-completed", label: "Completed invoices", icon: CheckCircle2, view: "recent-completed" },
  { key: "recent-paid", label: "Paid invoices", icon: Banknote, view: "recent-paid" },
];

const CATALOG: Dest[] = [
  { key: "stock", label: "Product stock", icon: Boxes, href: "/products?tab=stock" },
  { key: "items", label: "Items & categories", icon: Tag, href: "/items" },
];

const SYSTEM: Dest[] = [{ key: "setup", label: "Setup", icon: Database, view: "setup" }];

const MORE_GROUPS: { label: string; items: Dest[] }[] = [
  { label: "Daily work", items: WORK },
  { label: "Products & items", items: CATALOG },
  { label: "System", items: SYSTEM },
];

const GROUP_LABEL = "px-2 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground";

function hrefFor(dest: Dest) {
  if (dest.href) return dest.href;
  if (dest.view === "dashboard") return "/";
  return `/?view=${dest.view}`;
}

export interface TopNavProps {
  /** Current in-app section (home page). */
  activeView?: AppView;
  /** Current route, e.g. "/pickups" (standalone pages). */
  activePath?: string;
  /** When provided, in-app sections switch without a full page load. */
  onSelectView?: (view: AppView) => void;
  onNewInvoice?: () => void;
}

export function TopNav({ activeView, activePath, onSelectView, onNewInvoice }: TopNavProps) {
  const { currentUserPhone, currentUserName, signOut, isOnline, invoices } = useSupabaseStore();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [mobileAccountOpen, setMobileAccountOpen] = useState(false);

  useEffect(() => {
    setMobileOpen(false);
    setMobileAccountOpen(false);
  }, [activeView, activePath]);

  // Pickups already late or due within 2 hours — worth a nudge in the header.
  const urgentPickups = useMemo(
    () =>
      invoices.filter((invoice) => {
        if (invoice.status !== "pending" || !invoice.pickupDate || !invoice.pickupTime) {
          return false;
        }
        const pickupAt = new Date(`${invoice.pickupDate}T${invoice.pickupTime}`);
        return pickupAt.getTime() - Date.now() <= 2 * 60 * 60 * 1000;
      }).length,
    [invoices]
  );

  const isActive = (dest: Dest) => {
    if (dest.view) return activeView === dest.view;
    if (!activePath || !dest.href) return false;
    const path = dest.href.split("?")[0];
    if (dest.key === "products" && activePath === "/stock") return true;
    if (dest.key === "stock") return activePath === "/stock";
    return activePath === path || activePath.startsWith(`${path}/`);
  };
  const anyActive = (list: Dest[]) => list.some(isActive);

  const handleClick = (dest: Dest) => (event: MouseEvent<HTMLAnchorElement>) => {
    setMobileOpen(false);
    if (dest.view && onSelectView) {
      event.preventDefault();
      // Keep the address bar honest so a reload stays on this section.
      window.history.replaceState(null, "", hrefFor(dest));
      onSelectView(dest.view);
    }
  };

  const badge = (dest: Dest) =>
    dest.key === "pickups" && urgentPickups > 0 ? urgentPickups : null;

  const newInvoiceButton = (
    <Button
      size="sm"
      className="h-9 gap-2 shadow-sm"
      onClick={onNewInvoice ? () => onNewInvoice() : undefined}
      asChild={!onNewInvoice}
      disabled={!isOnline}
      title={!isOnline ? "You're offline — connect to create a new invoice" : undefined}
    >
      {onNewInvoice ? (
        <span className="flex items-center gap-2">
          <Plus className="h-4 w-4" />
          <span className="hidden sm:inline">New invoice</span>
        </span>
      ) : (
        <Link href="/?view=create-invoice">
          <Plus className="h-4 w-4" />
          <span className="hidden sm:inline">New invoice</span>
        </Link>
      )}
    </Button>
  );

  return (
    <header className="no-print sticky top-0 z-40 border-b bg-background/85 backdrop-blur supports-[backdrop-filter]:bg-background/70">
      <div className="container mx-auto flex h-16 items-center gap-3 px-4">
        <Link href="/" className="flex shrink-0 items-center gap-2.5" onClick={() => setMobileOpen(false)}>
          {isChristmasSeason() ? (
            // December: the shop's own festive badge (logo with Santa hat).
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src="/logo-christmas.png"
              alt="Century Cleaning Agency"
              width={42}
              height={44}
              className="h-11 w-auto shrink-0"
            />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src="/logo.png"
              alt="Century Cleaning Agency"
              width={36}
              height={36}
              className="h-9 w-9 shrink-0 rounded-full"
            />
          )}
          <span className="hidden flex-col leading-none sm:flex">
            <span className="text-[15px] font-semibold tracking-tight">Century</span>
            <span className="mt-1 text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground">
              Dry cleaner
            </span>
          </span>
        </Link>

        <nav aria-label="Main" className="hidden items-center gap-1 md:flex">
          {PRIMARY.map((dest) => (
            <Link
              key={dest.key}
              href={hrefFor(dest)}
              onClick={handleClick(dest)}
              aria-current={isActive(dest) ? "page" : undefined}
              className={cn(
                "flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                isActive(dest)
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-slate-700 hover:bg-accent hover:text-primary"
              )}
            >
              <dest.icon className="h-4 w-4" />
              {dest.label}
            </Link>
          ))}

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                className={cn(
                  "h-9 gap-1.5 px-3 text-sm font-medium",
                  anyActive(REPORTS)
                    ? "bg-primary text-primary-foreground shadow-sm hover:bg-primary/90 hover:text-primary-foreground"
                    : "text-slate-700 hover:text-primary data-[state=open]:bg-accent data-[state=open]:text-primary"
                )}
              >
                <BarChart3 className="h-4 w-4" />
                Reports
                <ChevronDown className="h-3.5 w-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-60">
              {REPORTS.map((dest) => (
                <DropdownMenuItem key={dest.key} asChild>
                  <Link
                    href={hrefFor(dest)}
                    onClick={handleClick(dest)}
                    className={cn(
                      "flex w-full cursor-pointer items-center gap-2",
                      isActive(dest) && "bg-primary/10 font-medium text-primary"
                    )}
                  >
                    <dest.icon className="h-4 w-4 text-muted-foreground" />
                    {dest.label}
                    {badge(dest) && (
                      <span className="ml-auto rounded-full bg-orange-500 px-2 py-0.5 text-[11px] font-semibold text-white">
                        {badge(dest)}
                      </span>
                    )}
                  </Link>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                className={cn(
                  "h-9 gap-1.5 px-3 text-sm font-medium",
                  anyActive([...WORK, ...CATALOG, ...SYSTEM])
                    ? "bg-primary text-primary-foreground shadow-sm hover:bg-primary/90 hover:text-primary-foreground"
                    : "text-slate-700 hover:text-primary data-[state=open]:bg-accent data-[state=open]:text-primary"
                )}
              >
                More
                <ChevronDown className="h-3.5 w-3.5" />
                {urgentPickups > 0 && (
                  <span className="ml-0.5 flex h-2 w-2 rounded-full bg-orange-500" />
                )}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-64">
              {MORE_GROUPS.map((group, i) => (
                <div key={group.label}>
                  {i > 0 && <DropdownMenuSeparator />}
                  <DropdownMenuLabel className={GROUP_LABEL}>{group.label}</DropdownMenuLabel>
                  {group.items.map((dest) => (
                <DropdownMenuItem key={dest.key} asChild>
                  <Link
                    href={hrefFor(dest)}
                    onClick={handleClick(dest)}
                    className={cn(
                      "flex w-full cursor-pointer items-center gap-2",
                      isActive(dest) && "bg-primary/10 font-medium text-primary"
                    )}
                  >
                    <dest.icon className="h-4 w-4 text-muted-foreground" />
                    {dest.label}
                    {badge(dest) && (
                      <span className="ml-auto rounded-full bg-orange-500 px-2 py-0.5 text-[11px] font-semibold text-white">
                        {badge(dest)}
                      </span>
                    )}
                  </Link>
                </DropdownMenuItem>
                  ))}
                </div>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </nav>

        <div className="ml-auto flex items-center gap-2">
          {!isOnline && (
            <span
              className="hidden items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800 sm:flex"
              title="You're offline — new invoices and edits are paused"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
              Offline
            </span>
          )}

          <ExpressNavChip invoices={invoices} />

          {urgentPickups > 0 && (
            <Button asChild variant="outline" size="sm" className="h-9 gap-1.5">
              <Link href="/pickups" title={`${urgentPickups} pickup${urgentPickups === 1 ? "" : "s"} due`}>
                <Bell className="h-4 w-4 text-orange-600" />
                <span className="text-xs font-semibold text-orange-600">{urgentPickups}</span>
                <span className="hidden lg:inline text-xs">due</span>
              </Link>
            </Button>
          )}

          <div className="hidden sm:block">{newInvoiceButton}</div>

          {currentUserPhone && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className="h-9 gap-2 px-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-muted text-xs font-semibold uppercase">
                    {(currentUserName || "Staff").slice(0, 2)}
                  </span>
                  <span className="hidden max-w-[10rem] truncate text-sm font-medium lg:inline">
                    {currentUserName || "Staff"}
                  </span>
                  <ChevronDown className="hidden h-3.5 w-3.5 text-muted-foreground lg:block" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel>
                  {/* Never reveal the signed-in phone number in the UI. */}
                  <p className="text-sm font-medium">{currentUserName || "Staff"}</p>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => signOut()}>
                  <LogOut className="mr-2 h-4 w-4" />
                  Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}

          <Button
            variant="ghost"
            size="icon"
            className="h-9 w-9 md:hidden"
            aria-label={mobileOpen ? "Close menu" : "Open menu"}
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((open) => !open)}
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </Button>
        </div>
      </div>

      {mobileOpen && (
        <div className="border-t bg-background md:hidden">
          <div className="container mx-auto space-y-3 px-4 py-4">
            {[
              { label: "Main", items: PRIMARY },
              { label: "Reports", items: REPORTS },
              ...MORE_GROUPS,
            ].map((group) => (
              <div key={group.label}>
                <p className={GROUP_LABEL}>{group.label}</p>
                <div className="grid grid-cols-2 gap-2">
                  {group.items.map((dest) => (
                    <Link
                      key={dest.key}
                      href={hrefFor(dest)}
                      onClick={handleClick(dest)}
                      aria-current={isActive(dest) ? "page" : undefined}
                      className={cn(
                        "flex items-center gap-2 rounded-lg border px-3 py-3 text-sm font-medium transition-colors",
                        isActive(dest)
                          ? "border-primary bg-primary text-primary-foreground"
                          : "text-foreground hover:bg-muted"
                      )}
                    >
                      <dest.icon
                        className={cn(
                          "h-4 w-4 shrink-0",
                          isActive(dest) ? "text-primary-foreground" : "text-muted-foreground"
                        )}
                      />
                      <span className="leading-tight">{dest.label}</span>
                      {badge(dest) && (
                        <span className="ml-auto rounded-full bg-orange-500 px-1.5 text-[11px] font-semibold text-white">
                          {badge(dest)}
                        </span>
                      )}
                    </Link>
                  ))}
                </div>
              </div>
            ))}

            <div className="flex items-center gap-2 border-t pt-3 sm:hidden">{newInvoiceButton}</div>

            {currentUserPhone && (
              <div className="border-t pt-3 sm:hidden">
                <button
                  type="button"
                  onClick={() => setMobileAccountOpen((open) => !open)}
                  className="flex w-full items-center gap-2 text-sm font-medium"
                >
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-muted text-xs font-semibold uppercase">
                    {(currentUserName || "Staff").slice(0, 2)}
                  </span>
                  <span className="truncate">{currentUserName || "Staff"}</span>
                  <ChevronDown className="ml-auto h-4 w-4 text-muted-foreground" />
                </button>
                {mobileAccountOpen && (
                  <div className="mt-2 space-y-1">
                    <Button
                      variant="outline"
                      size="sm"
                      className="w-full justify-start gap-2"
                      onClick={() => signOut()}
                    >
                      <LogOut className="h-4 w-4" />
                      Sign out
                    </Button>
                  </div>
                )}
              </div>
            )}

            <p className="flex items-center gap-1.5 pb-1 text-xs text-muted-foreground">
              <UserIcon className="h-3.5 w-3.5" />
              {isOnline ? "Connected" : "Offline — changes paused"}
            </p>
          </div>
        </div>
      )}
    </header>
  );
}
