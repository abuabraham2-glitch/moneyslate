import { useEffect, useId, useMemo, useState } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { PageContainer, PageHeader } from "@/components/page-header";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatCurrency, formatDate, todayPacific } from "@/lib/format";
import {
  AGING_BUCKETS,
  getAging,
  getBreakdowns,
  type Aging,
  type Breakdown,
  getCategoryRows,
  getLastYearRange,
  getOpenTotals,
  getPercentChange,
  getPresetRange,
  getProfitAndLoss,
  getRangeProblem,
  getReportYears,
  getSalesByMonth,
  getYearRange,
  loadReportData,
  roundCents,
  type CountBy,
  type MonthSales,
  type ProfitAndLoss,
  type RangePreset,
  type ReportRange,
} from "@/lib/reports";
import { cn } from "@/lib/utils";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { supabase } from "@/integrations/supabase/client";
import { agingSortValue, breakdownSortValue, nextReportSort, sortReportRows, type ReportSort } from "@/lib/report-export";

export const Route = createFileRoute("/_app/reports")({
  component: ReportsPage,
  head: () => ({ meta: [
    { title: "Reports | Money Slate" },
    { name: "description", content: "Sales, costs, profit and all open balances in Money Slate." },
    { property: "og:title", content: "Reports | Money Slate" },
    { property: "og:description", content: "Sales, costs, profit and all open balances in Money Slate." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
});

const THIS_PERIOD_COLOR = "#D8E5D2";
const LAST_YEAR_COLOR = "#997839";
const CARD = "rounded-xl bg-[#2D3838] p-5";
type CardTitle = "Sales by month" | "Profit & Loss" | "Sales by client" | "Sales by item" | "Expenses by category" | "Vendor costs";
type CardExpansion = Record<CardTitle, boolean>;

const PILL = "rounded-full px-4 py-2 text-sm font-medium transition-colors";
const SELECTED = "bg-[#D8E5D2] text-[#232929]";
const UNSELECTED = "bg-[#2D3838] text-[#A39E96] hover:text-[#D8E5D2]";

const PILLS_BEFORE_YEAR = [
  { preset: "this_month", label: "This month" },
  { preset: "last_month", label: "Last month" },
  { preset: "this_quarter", label: "This quarter" },
  { preset: "ytd", label: "Year to date" },
] as const;
const PILLS_AFTER_YEAR = [
  { preset: "trailing_6", label: "Trailing 6" },
  { preset: "trailing_12", label: "Trailing 12" },
] as const;

const showRange = (range: ReportRange) => `${formatDate(range.from)} to ${formatDate(range.to)}`;

function ReportsPage() {
  const today = todayPacific();
  const [expanded, setExpanded] = useState<CardExpansion>({
    "Sales by month": false,
    "Profit & Loss": true,
    "Sales by client": false,
    "Sales by item": false,
    "Expenses by category": false,
    "Vendor costs": false,
  });
  const toggleCard = (title: CardTitle) => setExpanded((cards) => ({ ...cards, [title]: !cards[title] }));
  const [preset, setPreset] = useState<RangePreset>("ytd");
  const [year, setYear] = useState(() => Number(today.slice(0, 4)) - 1);
  const [custom, setCustom] = useState<ReportRange | null>(null);
  const [countBy, setCountBy] = useState<CountBy>("invoiced");
  const [sorts, setSorts] = useState<Record<string, ReportSort>>({});
  const setSort = (title: string, sort: ReportSort) => setSorts((values) => ({ ...values, [title]: sort }));
  const [exporting, setExporting] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const { data: companyName, isFetching: companyLoading, isError: companyError } = useQuery({
    queryKey: ["report-company"],
    queryFn: async () => {
      const { data: settings, error } = await supabase.from("settings").select("company_name").limit(1).single();
      if (error) throw error;
      return settings.company_name || "";
    },
    staleTime: 0,
    retry: 1,
  });
  const [compareTo, setCompareTo] = useState<"last_year" | "none">("last_year");

  const { data, isError, isFetching, refetch } = useQuery({
    queryKey: ["reports"],
    queryFn: loadReportData,
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: 1,
  });

  const range: ReportRange =
    preset === "annual"
      ? getYearRange(year)
      : preset === "custom"
        ? (custom ?? getPresetRange("ytd", today))
        : getPresetRange(preset, today);
  const problem = getRangeProblem(range);
  const comparing = compareTo === "last_year";
  const lastYearRange = comparing && !problem ? getLastYearRange(range, today) : null;

  const hasComparison = lastYearRange !== null;
  useEffect(() => {
    if (!hasComparison) setSorts((values) => Object.fromEntries(Object.entries(values).map(([title, sort]) =>
      [title, sort?.key === "previous" || sort?.key === "change" ? null : sort],
    )));
  }, [hasComparison]);

  const downloadsDisabled = isFetching || isError || !data || !!problem || companyLoading || companyError || exporting;
  const download = async (kind: "profit-loss" | "full-report", format: "pdf" | "csv") => {
    if (downloadsDisabled || companyName === undefined) return;
    setDownloadError(null); setExporting(true);
    try {
      const { buildExportReport, makeReportPdf, makeReportCsv, exportFilename, deliverReport } = await import("@/lib/report-export");
      const options = { data, range, countBy, lastYearRange, companyName, today, createdAt: new Date() };
      const report = buildExportReport(options, kind);
      const blob = format === "pdf" ? await makeReportPdf(report) : await makeReportCsv(report);
      await deliverReport(blob, exportFilename(options, kind, format));
    } catch {
      setDownloadError("Your report could not be downloaded. Please try again.");
    } finally { setExporting(false); }
  };

  const openCustom = () => {
    if (!custom) setCustom(range);
    setPreset("custom");
  };

  const pill = (value: RangePreset, label: string, onClick: () => void) => (
    <button
      key={value}
      type="button"
      aria-pressed={preset === value}
      onClick={onClick}
      className={cn(PILL, preset === value ? SELECTED : UNSELECTED)}
    >
      {label}
    </button>
  );

  return (
    <PageContainer className="text-[#D8E5D2]">
      <PageHeader title="Reports" description="Sales, costs and profit" action={
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" disabled={downloadsDisabled} className="rounded-lg bg-[#997839] px-4 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-50">
              Download
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => void download("profit-loss", "pdf")}>Profit &amp; Loss (PDF)</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void download("full-report", "pdf")}>Full report (PDF)</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void download("full-report", "csv")}>Full report (CSV for Excel)</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      } />
      {(downloadError || companyError) && <p role="alert" className="mb-4 text-sm text-[#E24B4A]">{downloadError || "Your company details could not be loaded for downloads. Reload the page to try again."}</p>}

      <div className="mb-6 space-y-4">
        <div role="group" aria-label="Date range" className="flex flex-wrap items-center gap-2">
          {PILLS_BEFORE_YEAR.map((p) => pill(p.preset, p.label, () => setPreset(p.preset)))}
          <div className={cn("flex items-center rounded-full", preset === "annual" ? SELECTED : UNSELECTED)}>
            <button
              type="button"
              aria-pressed={preset === "annual"}
              onClick={() => setPreset("annual")}
              className="rounded-full py-2 pl-4 pr-1 text-sm font-medium"
            >
              Annually
            </button>
            <Select
              value={String(year)}
              onValueChange={(v) => {
                setYear(Number(v));
                setPreset("annual");
              }}
            >
              <SelectTrigger
                aria-label="Year"
                className="w-auto gap-1 rounded-full border-0 pl-2 pr-3 font-medium shadow-none"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {getReportYears(today).map((y) => (
                  <SelectItem key={y} value={String(y)}>
                    {y}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {PILLS_AFTER_YEAR.map((p) => pill(p.preset, p.label, () => setPreset(p.preset)))}
          {pill("custom", "Custom", openCustom)}
        </div>

        {preset === "custom" && (
          <div className="flex flex-wrap gap-3">
            <label className="space-y-1 text-xs text-[#A39E96]">
              <span className="block">From</span>
              <Input
                type="date"
                value={range.from}
                onChange={(e) => setCustom({ ...range, from: e.target.value })}
                className="w-40"
              />
            </label>
            <label className="space-y-1 text-xs text-[#A39E96]">
              <span className="block">To</span>
              <Input
                type="date"
                value={range.to}
                onChange={(e) => setCustom({ ...range, to: e.target.value })}
                className="w-40"
              />
            </label>
          </div>
        )}

        {problem ? (
          <p role="alert" className="text-sm">
            {problem}
          </p>
        ) : (
          <div className="space-y-1 text-sm">
            <p data-testid="range-dates">{showRange(range)}</p>
            {comparing && (
              <p data-testid="comparison-dates" className="text-[#A39E96]">
                {lastYearRange
                  ? `Compared to ${showRange(lastYearRange)}`
                  : "These dates have not started yet, so there is nothing to compare."}
              </p>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 text-sm text-[#A39E96]">
          <div className="flex items-center gap-2">
            <span id="count-by">Count by</span>
            <div role="group" aria-labelledby="count-by" className="flex rounded-full bg-[#2D3838] p-1">
              {(
                [
                  ["invoiced", "Invoiced"],
                  ["paid", "Paid (cash)"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={countBy === value}
                  onClick={() => setCountBy(value)}
                  className={cn(
                    "rounded-full px-3 py-1.5 font-medium transition-colors",
                    countBy === value ? SELECTED : UNSELECTED,
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span id="compare-to">Compare to</span>
            <Select value={compareTo} onValueChange={(v) => setCompareTo(v === "none" ? "none" : "last_year")}>
              <SelectTrigger
                aria-labelledby="compare-to"
                className="w-48 border-[#3a4646] bg-[#2D3838] text-[#D8E5D2]"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="last_year">Same time last year</SelectItem>
                <SelectItem value="none">No comparison</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>

      {isFetching ? (
        <div role="status" className={cn(CARD, "py-16 text-center text-sm text-[#A39E96]")}>
          Loading reports…
        </div>
      ) : isError || !data ? (
        <div role="alert" className={cn(CARD, "py-12 text-center")}>
          <p className="text-sm">Your reports could not be loaded. Check your connection and try again.</p>
          <button type="button" onClick={() => refetch()} className={cn(PILL, SELECTED, "mt-4")}>
            Retry
          </button>
        </div>
      ) : (
        <ReportResults
          data={data}
          range={problem ? null : range}
          lastYearRange={lastYearRange}
          countBy={countBy}
          expanded={expanded}
          toggleCard={toggleCard}
          sorts={sorts}
          setSort={setSort}
        />
      )}
    </PageContainer>
  );
}

function ReportResults({
  data,
  range,
  lastYearRange,
  countBy,
  expanded,
  toggleCard,
  sorts,
  setSort,
}: {
  data: Awaited<ReturnType<typeof loadReportData>>;
  range: ReportRange | null;
  lastYearRange: ReportRange | null;
  countBy: CountBy;
  expanded: CardExpansion;
  toggleCard: (title: CardTitle) => void;
  sorts: Record<string, ReportSort>;
  setSort: (title: string, sort: ReportSort) => void;
}) {
  const open = useMemo(() => getOpenTotals(data), [data]);
  const current = range && getProfitAndLoss(data, range, countBy);
  const previous = lastYearRange && getProfitAndLoss(data, lastYearRange, countBy);
  const breakdowns = range && getBreakdowns(data, range, lastYearRange, countBy);

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard
          label="Gross profit"
          value={current && current.grossProfit}
          hint="Sales minus vendor bills"
        />
        <SummaryCard label="Net profit" value={current && current.netProfit} hint="After all expenses" />
        <SummaryCard label="Owed to me" value={open.owedToMe} hint="All open" alert={open.owedToMe > 0} />
        <SummaryCard label="I owe" value={open.iOwe} hint="All open" alert={open.iOwe > 0} />
      </div>
      {range && current && (
        <>
          <ReportCard title="Sales by month" total={current.sales} expanded={expanded["Sales by month"]} onToggle={() => toggleCard("Sales by month")}>
          <SalesChart
            months={getSalesByMonth(data, range, lastYearRange, countBy)}
            thisPeriodTotal={current.sales}
            lastYearTotal={previous && previous.sales}
          />
          </ReportCard>
          <ReportCard title="Profit & Loss" total={current.netProfit} totalLabel="Net profit" expanded={expanded["Profit & Loss"]} onToggle={() => toggleCard("Profit & Loss")}>
            <ProfitAndLossTable current={current} previous={previous} />
          </ReportCard>
          {breakdowns && <div className="min-w-0 space-y-6">
            <ReportCard title="Sales by client" total={breakdowns.clients.total} expanded={expanded["Sales by client"]} onToggle={() => toggleCard("Sales by client")}>
              <BreakdownCard breakdown={breakdowns.clients} sort={sorts["Sales by client"] ?? null} onSort={(sort) => setSort("Sales by client", sort)} />
            </ReportCard>
            <ReportCard title="Sales by item" total={breakdowns.items.total} expanded={expanded["Sales by item"]} onToggle={() => toggleCard("Sales by item")}>
              <BreakdownCard breakdown={breakdowns.items} sort={sorts["Sales by item"] ?? null} onSort={(sort) => setSort("Sales by item", sort)} />
            </ReportCard>
            <ReportCard title="Expenses by category" total={breakdowns.categories.total} expanded={expanded["Expenses by category"]} onToggle={() => toggleCard("Expenses by category")}>
              <BreakdownCard breakdown={breakdowns.categories} sort={sorts["Expenses by category"] ?? null} onSort={(sort) => setSort("Expenses by category", sort)} />
            </ReportCard>
            <ReportCard title="Vendor costs" total={breakdowns.vendors.total} expanded={expanded["Vendor costs"]} onToggle={() => toggleCard("Vendor costs")}>
              <BreakdownCard breakdown={breakdowns.vendors} sort={sorts["Vendor costs"] ?? null} onSort={(sort) => setSort("Vendor costs", sort)} />
            </ReportCard>
          </div>}
        </>
      )}
      <div className="grid min-w-0 gap-4 xl:grid-cols-2">
        <AgingCard kind="invoices" aging={getAging(data, "invoices", todayPacific())} sort={sorts["Who owes me"] ?? null} onSort={(sort) => setSort("Who owes me", sort)} />
        <AgingCard kind="bills" aging={getAging(data, "bills", todayPacific())} sort={sorts["What I owe"] ?? null} onSort={(sort) => setSort("What I owe", sort)} />
      </div>
    </div>
  );
}

function ReportCard({ title, total, totalLabel, expanded, onToggle, children }: {
  title: CardTitle;
  total: number;
  totalLabel?: string;
  expanded: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  const contentId = useId();
  const Chevron = expanded ? ChevronDown : ChevronRight;
  return (
    <section aria-label={title} className={cn(CARD, "min-w-0")}>
      <h2>
        <button type="button" aria-expanded={expanded} aria-controls={contentId} onClick={onToggle}
          className="flex w-full items-center gap-3 rounded-sm text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#D8E5D2]">
          <Chevron aria-hidden className="size-5 shrink-0 text-[#A39E96]" />
          <span className="min-w-0 flex-1 text-lg font-semibold">{title}</span>
          <span className="shrink-0 text-right">
            {totalLabel && <span className="block text-xs text-[#A39E96]">{totalLabel}</span>}
            <span className="whitespace-nowrap text-sm font-semibold tabular-nums sm:text-lg">{formatCurrency(total)}</span>
          </span>
        </button>
      </h2>
      <div id={contentId} hidden={!expanded}>
        {expanded && <div className="mt-4 min-w-0">{children}</div>}
      </div>
    </section>
  );
}

function SummaryCard({
  label,
  value,
  hint,
  alert = false,
}: {
  label: string;
  value: number | null;
  hint: string;
  alert?: boolean;
}) {
  return (
    <section aria-label={label} className={CARD}>
      <p className="text-sm text-[#A39E96]">{label}</p>
      <p className={cn("mt-2 text-2xl font-semibold tabular-nums", alert && "text-[#E24B4A]")}>
        {value === null ? "—" : formatCurrency(value)}
      </p>
      <p className="mt-1 text-xs text-[#A39E96]">{hint}</p>
    </section>
  );
}

/** "2026-01" becomes "Jan 2026". */
const monthLabel = (month: string) => {
  const [name, , year] = formatDate(`${month}-01`).split(" ");
  return `${name} ${year}`;
};
const shortDollars = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  notation: "compact",
  maximumFractionDigits: 1,
});

function SalesChart({
  months,
  thisPeriodTotal,
  lastYearTotal,
}: {
  months: MonthSales[];
  thisPeriodTotal: number;
  lastYearTotal: number | null;
}) {
  const comparing = lastYearTotal !== null;
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-end gap-3">
        <div data-testid="chart-legend" className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
          <LegendItem color={THIS_PERIOD_COLOR} label="This period" total={thisPeriodTotal} />
          {comparing && <LegendItem color={LAST_YEAR_COLOR} label="Last year" total={lastYearTotal} />}
        </div>
      </div>
      <div className="overflow-x-auto">
        <div className="h-72 min-w-[480px] sm:min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={months} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid vertical={false} stroke="#3a4646" />
              <XAxis
                dataKey="month"
                tickFormatter={(m: string) => monthLabel(m).replace(/ \d\d/, " ’")}
                tick={{ fill: "#A39E96", fontSize: 12 }}
                axisLine={{ stroke: "#3a4646" }}
                tickLine={false}
              />
              <YAxis
                width={64}
                tickFormatter={(v: number) => shortDollars.format(v)}
                tick={{ fill: "#A39E96", fontSize: 12 }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                cursor={{ fill: "#3a4646", opacity: 0.5 }}
                content={({ active, payload }) => {
                  const row = payload?.[0]?.payload as MonthSales | undefined;
                  if (!active || !row) return null;
                  return (
                    <div className="rounded-lg border border-[#3a4646] bg-[#232929] p-3 text-sm text-[#D8E5D2]">
                      <p className="mb-1 font-medium">{monthLabel(row.month)}</p>
                      <LegendItem color={THIS_PERIOD_COLOR} label="This period" total={row.thisPeriod} />
                      {comparing && (
                        <LegendItem color={LAST_YEAR_COLOR} label="Last year" total={row.lastYear} />
                      )}
                    </div>
                  );
                }}
              />
              <Bar
                dataKey="thisPeriod"
                name="This period"
                fill={THIS_PERIOD_COLOR}
                radius={[3, 3, 0, 0]}
                maxBarSize={48}
                isAnimationActive={false}
              />
              {comparing && (
                <Bar
                  dataKey="lastYear"
                  name="Last year"
                  fill={LAST_YEAR_COLOR}
                  radius={[3, 3, 0, 0]}
                  maxBarSize={48}
                  isAnimationActive={false}
                />
              )}
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}

function LegendItem({ color, label, total }: { color: string; label: string; total: number }) {
  return (
    <p className="flex items-center gap-2">
      <span aria-hidden className="size-3 shrink-0 rounded-sm" style={{ background: color }} />
      <span className="text-[#A39E96]">{label}</span>
      <span className="font-medium tabular-nums">{formatCurrency(total)}</span>
    </p>
  );
}

function ProfitAndLossTable({ current, previous }: { current: ProfitAndLoss; previous: ProfitAndLoss | null }) {
  const [showCategories, setShowCategories] = useState(false);
  const Chevron = showCategories ? ChevronDown : ChevronRight;

  const row = (label: React.ReactNode, now: number, before: number, key: string, className?: string) => (
    <tr key={key} className={cn("border-t border-[#3a4646]", className)}>
      <th scope="row" className="py-3 pr-4 text-left [font-weight:inherit]">
        {label}
      </th>
      <AmountCells now={now} before={previous ? before : null} />
    </tr>
  );

  return (
      <div className="overflow-x-auto">
        <table className={cn("w-full text-sm", previous && "min-w-[640px] sm:min-w-0")}>
          <thead>
            <tr className="text-[#A39E96]">
              <th className="py-2 pr-4">
                <span className="sr-only">Line</span>
              </th>
              {(previous ? ["This period", "Last year", "$ change", "% change"] : ["This period"]).map((h) => (
                <th key={h} scope="col" className="py-2 pl-4 text-right font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {row("Sales", current.sales, previous?.sales ?? 0, "sales")}
            {row("Cost of goods (vendor bills)", current.costOfGoods, previous?.costOfGoods ?? 0, "cost")}
            {row("Gross profit", current.grossProfit, previous?.grossProfit ?? 0, "gross", "font-bold")}
            {row(
              <button
                type="button"
                aria-expanded={showCategories}
                onClick={() => setShowCategories((v) => !v)}
                className="flex items-center gap-1"
              >
                Expenses
                <Chevron aria-hidden className="size-4 text-[#A39E96]" />
              </button>,
              current.expenses,
              previous?.expenses ?? 0,
              "expenses",
            )}
            {showCategories &&
              getCategoryRows(current, previous).map((c) =>
                row(
                  <span className="block pl-5">{c.name}</span>,
                  c.current,
                  c.previous,
                  `category-${c.name}`,
                  "text-[#A39E96]",
                ),
              )}
            {row("Net profit", current.netProfit, previous?.netProfit ?? 0, "net", "text-lg font-bold")}
          </tbody>
        </table>
      </div>
  );
}

function AmountCells({ now, before }: { now: number; before: number | null }) {
  const cell = "whitespace-nowrap py-3 pl-4 text-right tabular-nums";
  if (before === null) return <td className={cell}>{formatCurrency(now)}</td>;
  const percent = getPercentChange(now, before);
  return (
    <>
      <td className={cell}>{formatCurrency(now)}</td>
      <td className={cell}>{formatCurrency(before)}</td>
      <td className={cell}>{formatCurrency(roundCents(now - before))}</td>
      <td className={cell}>{percent === null ? "—" : `${(Math.round(percent * 10) / 10 || 0).toFixed(1)}%`}</td>
    </>
  );
}

const percentText = (value: number | null) => value === null ? "—" : `${(Math.round(value * 10) / 10 || 0).toFixed(1)}%`;
const NUMBER_CELL = "whitespace-nowrap py-3 pl-4 text-right tabular-nums";

function SortHeading({ label, column, sort, onSort, first, alignRight = false, compact = false }: {
  label: string; column: string; sort: ReportSort; onSort: (sort: ReportSort) => void;
  first: "asc" | "desc"; alignRight?: boolean; compact?: boolean;
}) {
  const active = sort?.key === column;
  return <th scope="col" aria-sort={active ? (sort.direction === "asc" ? "ascending" : "descending") : "none"}
    className={cn("py-2 font-medium", alignRight ? (compact ? "pl-2 text-right" : "pl-4 text-right") : (compact ? "pr-2 text-left" : "pr-4 text-left"))}>
    <button type="button" onClick={() => onSort(nextReportSort(sort, column, first))}
      className={cn("flex w-full items-center gap-1 rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D8E5D2]", alignRight && "justify-end")}>
      {label}{active && <span aria-hidden className="shrink-0">{sort.direction === "asc" ? "↑" : "↓"}</span>}
    </button>
  </th>;
}

function BreakdownCard({ breakdown, sort, onSort }: { breakdown: Breakdown; sort: ReportSort; onSort: (sort: ReportSort) => void }) {
  const [showAll, setShowAll] = useState(false);
  const comparing = breakdown.previousTotal !== null;
  const activeSort = !comparing && (sort?.key === "previous" || sort?.key === "change") ? null : sort;
  const rows = sortReportRows(breakdown.rows, activeSort, breakdownSortValue);
  const cells = (amount: number, previous: number) => <>
    <td className={NUMBER_CELL}>{formatCurrency(amount)}</td>
    <td className={NUMBER_CELL}>{percentText(breakdown.total === 0 ? null : amount / breakdown.total * 100)}</td>
    {comparing && <>
      <td className={NUMBER_CELL}>{formatCurrency(previous)}</td>
      <td className={NUMBER_CELL}>{percentText(getPercentChange(amount, previous))}</td>
    </>}
  </>;
  return <div className="min-w-0">
    {breakdown.rows.every((row) => row.current === 0) && <p className="mb-3 text-sm text-[#A39E96]">Nothing in these dates.</p>}
    <div className="overflow-x-auto">
      <table className={cn("w-full text-sm", comparing ? "min-w-[600px] sm:min-w-0" : "min-w-[360px] sm:min-w-0")}>
        <thead><tr className="text-[#A39E96]">
          <SortHeading label="Name" column="name" sort={activeSort} onSort={onSort} first="asc" />
          <SortHeading label="This period" column="current" sort={activeSort} onSort={onSort} first="desc" alignRight />
          <th scope="col" className="py-2 pl-4 text-right font-medium">% of total</th>
          {comparing && <>
            <SortHeading label="Last year" column="previous" sort={activeSort} onSort={onSort} first="desc" alignRight />
            <SortHeading label="% change" column="change" sort={activeSort} onSort={onSort} first="desc" alignRight />
          </>}
        </tr></thead>
        <tbody>
          {(showAll ? rows : rows.slice(0, 10)).map((row) => <tr key={row.name} className="border-t border-[#3a4646]">
            <th scope="row" className="py-3 pr-4 text-left font-normal [overflow-wrap:anywhere]">{row.name}</th>
            {cells(row.current, row.previous)}
          </tr>)}
          {breakdown.rows.length > 10 && <tr className="border-t border-[#3a4646]">
            <td colSpan={comparing ? 5 : 3} className="py-2">
              <button type="button" aria-expanded={showAll} onClick={() => setShowAll((v) => !v)} className={cn(PILL, UNSELECTED)}>
                {showAll ? "Show top 10" : `Show all ${breakdown.rows.length}`}
              </button>
            </td>
          </tr>}
          <tr className="border-t border-[#3a4646] font-bold"><th scope="row" className="py-3 pr-4 text-left">Total</th>{cells(breakdown.total, breakdown.previousTotal ?? 0)}</tr>
        </tbody>
      </table>
    </div>

  </div>;
}

function AgingCard({ kind, aging, sort, onSort }: { kind: "invoices" | "bills"; aging: Aging; sort: ReportSort; onSort: (sort: ReportSort) => void }) {
  const rows = sortReportRows(aging.rows, sort, agingSortValue);
  const invoices = kind === "invoices";
  const title = invoices ? "Who owes me" : "What I owe";
  return <section aria-label={title} className={cn(CARD, "min-w-0")}>
    <h2 className="text-lg font-semibold">{title}</h2>
    <p className="mb-4 text-xs text-[#A39E96]">All open</p>
    <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
      {AGING_BUCKETS.map((bucket) => <div key={bucket}>
        <p className="text-xs text-[#A39E96]">{bucket}</p>
        <p className="mt-1 font-semibold tabular-nums">{formatCurrency(aging.buckets[bucket])}</p>
      </div>)}
    </div>
    {!aging.rows.length && <p className="mb-3 text-sm text-[#A39E96]">{invoices ? "Nothing is owed to you right now." : "You don't owe anything right now."}</p>}
    {aging.rows.length > 0 && <div className="overflow-x-auto">
      <table className="w-full min-w-[420px] text-xs sm:min-w-0">
        <thead><tr className="text-[#A39E96]">
          <SortHeading label="Number" column="number" sort={sort} onSort={onSort} first="desc" compact />
          <SortHeading label={invoices ? "Client" : "Vendor"} column="name" sort={sort} onSort={onSort} first="asc" compact />
          <SortHeading label="Due date" column="dueDate" sort={sort} onSort={onSort} first="asc" compact />
          <SortHeading label="Days overdue" column="daysOverdue" sort={sort} onSort={onSort} first="desc" alignRight compact />
          <SortHeading label="Amount" column="amount" sort={sort} onSort={onSort} first="desc" alignRight compact />
        </tr></thead>
        <tbody>
          {rows.map((row) => <tr key={row.id} className="border-t border-[#3a4646]">
            <th scope="row" className="py-2 pr-2 text-left font-normal">
              {invoices ? <Link to="/invoices/$id" params={{ id: row.id }} className="underline underline-offset-4">{row.number}</Link> : <Link to="/bills/$id" params={{ id: row.id }} className="underline underline-offset-4">{row.number}</Link>}
            </th>
            <td className="py-2 pr-2 [overflow-wrap:anywhere]">{row.name}</td>
            <td className="whitespace-nowrap py-2 pr-2">{formatDate(row.dueDate)}</td>
            <td className="whitespace-nowrap py-2 pl-2 text-right tabular-nums">{row.dueDate ? row.daysOverdue : "—"}</td>
            <td className={cn("whitespace-nowrap py-2 pl-2 text-right tabular-nums", row.daysOverdue > 0 && "text-[#E24B4A]")}>{formatCurrency(row.amount)}</td>
          </tr>)}
          <tr className="border-t border-[#3a4646] font-bold"><th scope="row" colSpan={4} className="py-2 text-left">Total</th><td className="whitespace-nowrap py-2 pl-2 text-right tabular-nums">{formatCurrency(aging.total)}</td></tr>
        </tbody>
      </table>
    </div>}
  </section>;
}
