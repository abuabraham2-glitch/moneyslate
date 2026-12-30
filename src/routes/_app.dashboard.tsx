import { useState, type ReactNode } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { addDays, formatCurrency, formatDate, todayPacific } from "@/lib/format";
import {
  AGING_BUCKETS, getAging, getPresetRange, getProfitAndLoss, getReportYears,
  getYearRange, loadReportData, roundCents, type Aging,
} from "@/lib/reports";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_app/dashboard")({
  component: Dashboard,
  head: () => ({ meta: [
    { title: "Home | Money Slate" },
    { name: "description", content: "Business profit, open balances and items needing your attention in Money Slate." },
    { property: "og:title", content: "Home | Money Slate" },
    { property: "og:description", content: "Business profit, open balances and items needing your attention in Money Slate." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
});

const CARD = "min-w-0 rounded-xl bg-[#2D3838] p-5";
const MUTED = "text-[#A39E96]";
const PILL = "rounded-full px-4 py-2 text-sm font-medium transition-colors";
const SELECTED = "bg-[#D8E5D2] text-[#232929]";
const UNSELECTED = "bg-[#2D3838] text-[#A39E96] hover:text-[#D8E5D2]";
const PRESETS = [
  { value: "this_month", label: "This month" },
  { value: "last_month", label: "Last month" },
  { value: "ytd", label: "Year to date" },
] as const;
type HomePreset = (typeof PRESETS)[number]["value"] | "annual";

function relativeDate(dateStr: string | null | undefined): string {
  if (!dateStr) return "";
  const date = dateStr.length === 10 ? dateStr : new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date(dateStr));
  const diff = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${todayPacific()}T00:00:00Z`)) / 86400000);
  if (diff === 0) return "today";
  if (diff === -1) return "yesterday";
  if (diff === 1) return "tomorrow";
  if (diff < 0 && diff >= -6) return `${-diff} days ago`;
  if (diff > 0 && diff <= 6) return `in ${diff} days`;
  if (diff > 6 && diff <= 13) return "in a week";
  if (diff < -6 && diff >= -13) return "a week ago";
  if (diff > 0) return `in ${Math.round(diff / 7)} weeks`;
  return `${Math.round(-diff / 7)} weeks ago`;
}

function Dashboard() {
  const navigate = useNavigate();
  const { session } = useAuth();
  const user = session?.user;
  const meta = user?.user_metadata || {};
  const rawFirst = meta.first_name || meta.full_name?.split(" ")[0] || (user?.email ? user.email.split("@")[0] : "there");
  const firstName = rawFirst ? rawFirst.charAt(0).toUpperCase() + rawFirst.slice(1) : rawFirst;
  const now = new Date();
  const today = todayPacific();
  const dateLine = now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" }).replace(",", " ·");
  const hour = now.getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const [preset, setPreset] = useState<HomePreset>("this_month");
  const [year, setYear] = useState(() => Number(today.slice(0, 4)) - 1);
  const range = preset === "annual" ? getYearRange(year) : getPresetRange(preset, today);
  const reports = useQuery({
    queryKey: ["dashboard-reports"], queryFn: loadReportData,
    staleTime: 0, gcTime: 0, refetchOnMount: "always",
    refetchOnWindowFocus: false, refetchOnReconnect: false, retry: 1,
  });
  const drafts = useQuery({
    queryKey: ["dash-actions"],
    queryFn: async () => {
      const { data, error } = await supabase.from("invoices")
        .select("id, invoice_number, total, created_at, client:clients(company_name), invoice_line_items(id)")
        .eq("status", "draft").order("created_at", { ascending: true });
      if (error) throw error;
      return data;
    },
    staleTime: 0, gcTime: 0, refetchOnMount: "always", retry: 1,
  });
  const ready = !reports.isFetching && !reports.isError && !!reports.data;
  const pnl = ready ? getProfitAndLoss(reports.data!, range, "invoiced") : null;
  const invoiceAging = ready ? getAging(reports.data!, "invoices", today) : null;
  const billAging = ready ? getAging(reports.data!, "bills", today) : null;
  const costs = pnl ? roundCents(pnl.costOfGoods + pnl.expenses) : 0;
  const barMax = pnl ? Math.max(pnl.sales, costs, 0) : 0;
  const items: ReactNode[] = [];
  const overdueInvoices = invoiceAging?.rows.filter((row) => row.daysOverdue > 0) ?? [];
  const oldestInvoice = overdueInvoices[0];
  if (oldestInvoice) items.push(
    <ActionItem key="overdue-invoice" late title={`Invoice ${oldestInvoice.number} is overdue`}
      description={`${oldestInvoice.name} · ${oldestInvoice.daysOverdue} days late · ${formatCurrency(oldestInvoice.amount)}${overdueInvoices.length > 1 ? ` · + ${overdueInvoices.length - 1} more` : ""}`}
      button={{ label: "View", onClick: () => navigate({ to: "/invoices/$id", params: { id: oldestInvoice.id } }) }} />,
  );
  const overdueBills = billAging?.rows.filter((row) => row.daysOverdue > 0) ?? [];
  for (const bill of overdueBills) items.push(
    <ActionItem key={bill.id} late title={`Pay ${bill.name} bill`}
      description={`${bill.daysOverdue} days late · ${formatCurrency(bill.amount)}`}
      button={{ label: "Pay", onClick: () => navigate({ to: "/bills/$id", params: { id: bill.id } }) }} />,
  );
  const allDrafts = drafts.data ?? [];
  const sendable = allDrafts.find((row) => row.invoice_line_items.length > 0);
  if (sendable) items.push(
    <ActionItem key="send" title={`Send ${sendable.invoice_number} to ${sendable.client?.company_name || "client"}`}
      description={`Order completed ${relativeDate(sendable.created_at)} · ${formatCurrency(Number(sendable.total))}`}
      button={{ label: "Send", onClick: () => navigate({ to: "/invoices/$id", params: { id: sendable.id } }) }} />,
  );
  const nextBill = !overdueBills.length ? billAging?.rows.find((row) => row.dueDate && row.dueDate >= today && row.dueDate <= addDays(today, 14)) : null;
  if (nextBill) items.push(
    <ActionItem key="pay" title={`Pay ${nextBill.name} bill`}
      description={`Due ${relativeDate(nextBill.dueDate)} · ${formatCurrency(nextBill.amount)}`}
      button={{ label: "Pay", onClick: () => navigate({ to: "/bills/$id", params: { id: nextBill.id } }) }} />,
  );
  if (allDrafts.length) {
    const numbers = allDrafts.slice(0, 3).map((row) => row.invoice_number).join(", ") + (allDrafts.length > 3 ? "…" : "");
    items.push(<ActionItem key="review" title={`Review ${allDrafts.length} draft invoice${allDrafts.length === 1 ? "" : "s"}`}
      description={`${numbers} · waiting since ${relativeDate(allDrafts[0]?.created_at)}`}
      button={{ label: "Review", onClick: () => navigate({ to: "/invoices" }) }} />);
  }

  return (
    <div className="min-h-full bg-[#232929] px-4 py-8 text-[#D8E5D2] sm:px-6">
      <div className="mx-auto max-w-[1100px] font-sans">
        <h1 className="mb-5 text-center text-[32px] font-semibold tracking-wide">Bottles &amp; Print</h1>
        <div className="mb-4">
          <h2 className="text-2xl font-medium">{greeting}, {firstName}</h2>
          <div className="mt-1 text-sm tracking-wide">{dateLine}</div>
        </div>
        <div className="mb-5 grid items-start gap-5 lg:grid-cols-2">
          <section aria-label="Needs your attention" className={CARD}>
            <h2 className="mb-4 text-xl font-medium">{items.length ? `${items.length} thing${items.length === 1 ? "" : "s"} need${items.length === 1 ? "s" : ""} your attention today` : "Needs your attention"}</h2>
            {reports.isFetching || drafts.isFetching ? <p role="status" className={MUTED}>Loading attention items…</p>
              : reports.isError || drafts.isError ? <LoadError onRetry={() => { void reports.refetch(); void drafts.refetch(); }} />
              : items.length ? <div className="space-y-2">{items}</div> : <p className={MUTED}>All clear!</p>}
          </section>
          <section aria-label="Business at a glance" className={CARD}>
            <h2 className="mb-4 text-xl font-medium">Business at a glance</h2>
            <div role="group" aria-label="Date range" className="mb-3 flex flex-wrap items-center gap-2">
              {PRESETS.map((pill) => <button key={pill.value} type="button" aria-pressed={preset === pill.value}
                onClick={() => setPreset(pill.value)} className={cn(PILL, preset === pill.value ? SELECTED : UNSELECTED)}>{pill.label}</button>)}
              <div className={cn("flex items-center rounded-full", preset === "annual" ? SELECTED : UNSELECTED)}>
                <button type="button" aria-pressed={preset === "annual"} onClick={() => setPreset("annual")} className="rounded-full py-2 pl-4 pr-1 text-sm font-medium">Annually</button>
                <Select value={String(year)} onValueChange={(value) => { setYear(Number(value)); setPreset("annual"); }}>
                  <SelectTrigger aria-label="Year" className="w-auto gap-1 rounded-full border-0 pl-2 pr-3 font-medium shadow-none"><SelectValue /></SelectTrigger>
                  <SelectContent>{getReportYears(today).map((value) => <SelectItem key={value} value={String(value)}>{value}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>
            <p className={cn("text-sm", MUTED)}>{formatDate(range.from)} to {formatDate(range.to)}</p>
            <p className={cn("mt-1 text-xs", MUTED)}>Counted by invoice date</p>
            {reports.isFetching ? <p role="status" className={cn("mt-5", MUTED)}>Loading business totals…</p>
              : reports.isError ? <LoadError onRetry={() => { void reports.refetch(); }} />
              : pnl && <div className="mt-5 space-y-5">
                <div><p className={cn("text-sm", MUTED)}>Net profit</p><p className="mt-1 text-4xl font-medium tabular-nums" data-testid="home-net">{formatCurrency(pnl.netProfit)}</p></div>
                <AmountBar label="Income" amount={pnl.sales} maximum={barMax} color="#639922" />
                <AmountBar label="Costs" amount={costs} maximum={barMax} color="#997839" />
                <p className={cn("text-xs", MUTED)}>Vendor bills {formatCurrency(pnl.costOfGoods)} + Expenses {formatCurrency(pnl.expenses)}</p>
              </div>}
          </section>
        </div>
        {reports.isFetching ? <p role="status" className={MUTED}>Loading open balances…</p>
          : reports.isError ? <LoadError onRetry={() => { void reports.refetch(); }} />
          : invoiceAging && billAging && <div className="grid gap-5 md:grid-cols-2">
            <OpenBalanceCard title="Invoices owed to me" aging={invoiceAging} empty="Nothing owed to you right now." />
            <OpenBalanceCard title="Bills I owe" aging={billAging} empty="You don't owe anything right now." />
          </div>}
        <div className="pt-8 text-center"><Link to="/reports" className="text-sm text-[#A39E96]">See charts and reports →</Link></div>
      </div>
    </div>
  );
}

function LoadError({ onRetry }: { onRetry: () => void }) {
  return <div role="alert" className="mt-4 text-sm"><p>Your numbers could not be loaded. Please try again.</p>
    <button type="button" onClick={onRetry} className="mt-3 rounded-lg bg-[#997839] px-4 py-2 text-white">Retry</button></div>;
}

function AmountBar({ label, amount, maximum, color }: { label: string; amount: number; maximum: number; color: string }) {
  const width = maximum > 0 ? Math.max(0, amount) / maximum * 100 : 0;
  return <div><div className="mb-2 flex justify-between gap-3 text-sm"><span>{label}</span><span className="tabular-nums" data-testid={`home-${label.toLowerCase()}`}>{formatCurrency(amount)}</span></div>
    <div aria-label={`${label} bar`} className="h-3 overflow-hidden rounded-full bg-[#3a4646]"><div className="h-full rounded-full" style={{ width: `${width}%`, background: color }} /></div></div>;
}

function OpenBalanceCard({ title, aging, empty }: { title: string; aging: Aging; empty: string }) {
  const overdue = roundCents(AGING_BUCKETS.slice(1).reduce((total, bucket) => total + aging.buckets[bucket], 0));
  const notDue = aging.buckets["Not due yet"];
  const barTotal = Math.max(0, overdue) + Math.max(0, notDue);
  return <section aria-label={title} className={CARD}>
    <h2 className="text-xl font-medium">{title}</h2><p className="my-4 text-3xl font-medium tabular-nums">{formatCurrency(aging.total)}</p>
    <div className="mb-2 flex flex-wrap justify-between gap-2 text-xs">
      <span className="text-[#E24B4A]">Overdue {formatCurrency(overdue)}</span><span className={MUTED}>Not due yet {formatCurrency(notDue)}</span>
    </div>
    <div aria-label={`${title} balance bar`} className="flex h-3 overflow-hidden rounded-full bg-[#3a4646]">
      <div className="h-full bg-[#E24B4A]" style={{ width: `${barTotal ? Math.max(0, overdue) / barTotal * 100 : 0}%` }} />
      <div className="h-full bg-[#A39E96]" style={{ width: `${barTotal ? Math.max(0, notDue) / barTotal * 100 : 0}%` }} />
    </div>
    {!aging.rows.length && <p className={cn("mt-4 text-sm", MUTED)}>{empty}</p>}
  </section>;
}

function ActionItem({ title, description, button, late = false }: {
  title: string; description: string; button: { label: string; onClick: () => void }; late?: boolean;
}) {
  return <div className="flex items-center justify-between gap-3 rounded-lg bg-[#3a4646] px-3.5 py-3">
    <div className="min-w-0"><div className={cn("text-sm font-medium [overflow-wrap:anywhere]", late && "text-[#E24B4A]")}>{title}</div>
      <div className={cn("mt-0.5 text-xs [overflow-wrap:anywhere]", MUTED)}>{description}</div></div>
    <button type="button" onClick={button.onClick} className="shrink-0 rounded-lg bg-[#232929] px-3.5 py-1.5 text-sm font-medium text-[#D8E5D2]">{button.label}</button>
  </div>;
}
