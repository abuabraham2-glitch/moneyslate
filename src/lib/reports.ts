import { supabase } from "@/integrations/supabase/client";

/** All dates are plain YYYY-MM-DD text and are compared as text. */
export type ReportRange = { from: string; to: string };
export type CountBy = "invoiced" | "paid";
export type RangePreset =
  | "this_month"
  | "last_month"
  | "this_quarter"
  | "ytd"
  | "annual"
  | "trailing_6"
  | "trailing_12"
  | "custom";

export type ReportInvoice = {
  id: string;
  total: number;
  status: "draft" | "sent" | "paid";
  invoice_number: string;
  due_date: string | null;
  client: string;
  issue_date: string;
  date_paid: string | null;
};
export type ReportBill = {
  id: string;
  total: number;
  status: "unpaid" | "paid";
  bill_number: string;
  due_date: string | null;
  vendor: string;
  bill_date: string;
  date_paid: string | null;
};
export type ReportExpense = { id: string; amount: number; expense_date: string; category: string };
export type ReportLine = { id: string; invoice_id: string; product_service_id: string | null; description: string | null; line_total: number };
export type ReportProduct = { id: string; name: string };
export type ReportData = { invoices: ReportInvoice[]; bills: ReportBill[]; expenses: ReportExpense[]; lines: ReportLine[]; products: ReportProduct[] };

export type ProfitAndLoss = {
  sales: number;
  costOfGoods: number;
  grossProfit: number;
  expenses: number;
  expensesByCategory: Record<string, number>;
  netProfit: number;
};
export type MonthSales = { month: string; thisPeriod: number; lastYear: number };
export type CategoryRow = { name: string; current: number; previous: number };

export const FIRST_REPORT_YEAR = 2018;

/* ---------- Loading ---------- */

const PAGE_SIZE = 1000;

/** Reads every page. Throws if any request fails, so a failure is never shown as $0. */
export async function loadAllPages<T>(
  loadPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let start = 0; ; start += PAGE_SIZE) {
    const { data, error } = await loadPage(start, start + PAGE_SIZE - 1);
    if (error) throw error;
    if (!data) throw new Error("No data was returned.");
    rows.push(...data);
    if (data.length < PAGE_SIZE) return rows;
  }
}

export async function loadReportData(): Promise<ReportData> {
  const [invoices, bills, expenses, lines, products] = await Promise.all([
    loadAllPages((from, to) =>
      supabase.from("invoices").select("id, invoice_number, total, status, issue_date, date_paid, due_date, client:clients(company_name)").order("id").range(from, to),
    ),
    loadAllPages((from, to) =>
      supabase.from("bills").select("id, bill_number, total, status, bill_date, date_paid, due_date, vendor:vendors(company_name)").order("id").range(from, to),
    ),
    loadAllPages((from, to) =>
      supabase
        .from("expenses")
        .select("id, amount, expense_date, category:expense_categories(name)")
        .order("id")
        .range(from, to),
    ),
    loadAllPages((from, to) =>
      supabase.from("invoice_line_items").select("id, invoice_id, product_service_id, description, line_total").order("id").range(from, to),
    ),
    loadAllPages((from, to) =>
      supabase.from("products_services").select("id, name").order("id").range(from, to),
    ),
  ]);

  return {
    invoices: invoices.map((r) => ({ ...r, total: Number(r.total), client: r.client?.company_name || "No client" })),
    bills: bills.map((r) => ({ ...r, total: Number(r.total), vendor: r.vendor?.company_name || "No vendor" })),
    lines: lines.map((r) => ({ ...r, line_total: Number(r.line_total) })),
    products,
    expenses: expenses.map((r) => ({
      id: r.id,
      amount: Number(r.amount),
      expense_date: r.expense_date,
      category: r.category?.name || "Uncategorized",
    })),
  };
}

/* ---------- Dates ---------- */

const pad = (n: number) => String(n).padStart(2, "0");

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Moves a YYYY-MM month by a number of months. */
function shiftMonth(month: string, by: number): string {
  const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + by;
  return `${String(Math.floor(index / 12)).padStart(4, "0")}-${pad((index % 12) + 1)}`;
}

/** The same date one year earlier. Feb 29 becomes Feb 28. */
export function oneYearEarlier(date: string): string {
  const year = String(Number(date.slice(0, 4)) - 1).padStart(4, "0");
  const monthDay = date.slice(5);
  return `${year}-${monthDay === "02-29" ? "02-28" : monthDay}`;
}

export function getPresetRange(
  preset: Exclude<RangePreset, "annual" | "custom">,
  today: string,
): ReportRange {
  const month = today.slice(0, 7);
  switch (preset) {
    case "this_month":
      return { from: `${month}-01`, to: today };
    case "last_month": {
      const last = shiftMonth(month, -1);
      const lastDay = daysInMonth(Number(last.slice(0, 4)), Number(last.slice(5, 7)));
      return { from: `${last}-01`, to: `${last}-${pad(lastDay)}` };
    }
    case "this_quarter": {
      const quarterStart = Math.floor((Number(month.slice(5, 7)) - 1) / 3) * 3 + 1;
      return { from: `${month.slice(0, 4)}-${pad(quarterStart)}-01`, to: today };
    }
    case "ytd":
      return { from: `${month.slice(0, 4)}-01-01`, to: today };
    case "trailing_6":
      return { from: `${shiftMonth(month, -5)}-01`, to: today };
    case "trailing_12":
      return { from: `${shiftMonth(month, -11)}-01`, to: today };
  }
}

export function getYearRange(year: number): ReportRange {
  return { from: `${year}-01-01`, to: `${year}-12-31` };
}

/** Years for the Annually dropdown, newest first. */
export function getReportYears(today: string): number[] {
  const current = Number(today.slice(0, 4));
  return Array.from({ length: current - FIRST_REPORT_YEAR + 1 }, (_, i) => current - i);
}

/** A short message when a custom range cannot be used, otherwise null. */
export function getRangeProblem(range: ReportRange): string | null {
  if (!range.from || !range.to) return "Pick both a From and a To date.";
  // While a year is being typed the browser reports values such as 0002-01-01.
  if ([range.from, range.to].some((d) => d < "2000-01-01" || d > "2099-12-31")) {
    return "Use years between 2000 and 2099.";
  }
  if (range.from > range.to) return "From must be on or before To.";
  return null;
}

/**
 * The same dates one year earlier. A range that ends after today is compared only through today's
 * date one year earlier. Returns null when the range has not started yet.
 */
export function getLastYearRange(range: ReportRange, today: string): ReportRange | null {
  if (range.from > today) return null;
  const end = range.to > today ? today : range.to;
  return { from: oneYearEarlier(range.from), to: oneYearEarlier(end) };
}

/* ---------- Math ---------- */

/** Rounds to cents, the same way for negative amounts, and never returns -0. */
export function roundCents(value: number): number {
  return (Math.sign(value) * Math.round(Math.abs(value) * 100 + 1e-6)) / 100 || 0;
}

const sum = (values: number[]) => roundCents(values.reduce((total, v) => total + v, 0));

/** Both ends are included. */
const inRange = (date: string | null, range: ReportRange): date is string =>
  date !== null && date >= range.from && date <= range.to;

/** The date an invoice counts on, or null when it does not count in this view. */
function saleDate(invoice: ReportInvoice, countBy: CountBy): string | null {
  if (countBy === "paid") return invoice.status === "paid" ? invoice.date_paid : null;
  return invoice.status === "sent" || invoice.status === "paid" ? invoice.issue_date : null;
}

function billDate(bill: ReportBill, countBy: CountBy): string | null {
  if (countBy === "paid") return bill.status === "paid" ? bill.date_paid : null;
  return bill.bill_date;
}

export function getProfitAndLoss(data: ReportData, range: ReportRange, countBy: CountBy): ProfitAndLoss {
  const sales = sum(data.invoices.filter((r) => inRange(saleDate(r, countBy), range)).map((r) => r.total));
  const costOfGoods = sum(data.bills.filter((r) => inRange(billDate(r, countBy), range)).map((r) => r.total));
  const expenseRows = data.expenses.filter((r) => inRange(r.expense_date, range));
  const expenses = sum(expenseRows.map((r) => r.amount));

  const amounts = new Map<string, number[]>();
  for (const row of expenseRows) {
    amounts.set(row.category, [...(amounts.get(row.category) ?? []), row.amount]);
  }
  const expensesByCategory = Object.fromEntries([...amounts].map(([name, values]) => [name, sum(values)]));

  const grossProfit = roundCents(sales - costOfGoods);
  return {
    sales,
    costOfGoods,
    grossProfit,
    expenses,
    expensesByCategory,
    netProfit: roundCents(grossProfit - expenses),
  };
}

/** Every category with an amount in either period, largest first. */
export function getCategoryRows(current: ProfitAndLoss, previous: ProfitAndLoss | null): CategoryRow[] {
  const names = new Set([
    ...Object.keys(current.expensesByCategory),
    ...Object.keys(previous?.expensesByCategory ?? {}),
  ]);
  return [...names]
    .map((name) => ({
      name,
      current: current.expensesByCategory[name] ?? 0,
      previous: previous?.expensesByCategory[name] ?? 0,
    }))
    .sort((a, b) => b.current - a.current || b.previous - a.previous || a.name.localeCompare(b.name));
}

/** One entry per month in the range. Last year's sales sit on the matching month of this period. */
export function getSalesByMonth(
  data: ReportData,
  range: ReportRange,
  lastYearRange: ReportRange | null,
  countBy: CountBy,
): MonthSales[] {
  const totalsByMonth = (within: ReportRange | null) => {
    const totals = new Map<string, number>();
    if (!within) return totals;
    for (const invoice of data.invoices) {
      const date = saleDate(invoice, countBy);
      if (!inRange(date, within)) continue;
      const month = date.slice(0, 7);
      totals.set(month, (totals.get(month) ?? 0) + invoice.total);
    }
    return totals;
  };
  const current = totalsByMonth(range);
  const previous = totalsByMonth(lastYearRange);

  const months: MonthSales[] = [];
  for (let month = range.from.slice(0, 7); month <= range.to.slice(0, 7); month = shiftMonth(month, 1)) {
    months.push({
      month,
      thisPeriod: roundCents(current.get(month) ?? 0),
      lastYear: roundCents(previous.get(shiftMonth(month, -12)) ?? 0),
    });
  }
  return months;
}

/** Everything still open, whatever its date. Draft invoices are not included. */
export function getOpenTotals(data: ReportData): { owedToMe: number; iOwe: number } {
  return {
    owedToMe: sum(data.invoices.filter((r) => r.status === "sent").map((r) => r.total)),
    iOwe: sum(data.bills.filter((r) => r.status === "unpaid").map((r) => r.total)),
  };
}

/** Percent change against last year, or null when last year is 0. */
export function getPercentChange(current: number, previous: number): number | null {
  return previous === 0 ? null : ((current - previous) / Math.abs(previous)) * 100;
}

/* ---------- Breakdowns ---------- */
export type Breakdown = { rows: CategoryRow[]; total: number; previousTotal: number | null };
export type Breakdowns = { clients: Breakdown; items: Breakdown; categories: Breakdown; vendors: Breakdown };

export function itemName(line: ReportLine, products: Map<string, string>): string {
  if (line.product_service_id) return products.get(line.product_service_id) || "Other";
  if (line.line_total < 0) return "Credits & discounts";
  const description = (line.description || "").trimStart().toLowerCase();
  if (/^(bottles:|caps:)/.test(description)) return "Bottles & caps";
  if (description.startsWith("labor:")) return "Labor";
  if (description.startsWith("frames:")) return "Frames";
  if (description.startsWith("screens:")) return [...products.values()].find((name) => name.toLowerCase() === "screen") || "Screen";
  if (description.startsWith("sample")) return "Samples";
  if (description.startsWith("storage:")) return "Storage";
  return "Other";
}

function makeBreakdown(current: Map<string, number>, previous: Map<string, number> | null): Breakdown {
  const rows = [...new Set([...current.keys(), ...(previous?.keys() ?? [])])]
    .map((name) => ({ name, current: roundCents(current.get(name) ?? 0), previous: roundCents(previous?.get(name) ?? 0) }))
    .filter((row) => row.current !== 0 || row.previous !== 0)
    .sort((a, b) => Number(a.current < 0 || (a.current === 0 && a.previous < 0)) - Number(b.current < 0 || (b.current === 0 && b.previous < 0)) || b.current - a.current || b.previous - a.previous || a.name.localeCompare(b.name));
  return { rows, total: sum(rows.map((r) => r.current)), previousTotal: previous ? sum(rows.map((r) => r.previous)) : null };
}

export function getBreakdowns(data: ReportData, range: ReportRange, previousRange: ReportRange | null, countBy: CountBy): Breakdowns {
  const products = new Map(data.products.map((p) => [p.id, p.name]));
  const linesByInvoice = new Map<string, ReportLine[]>();
  for (const line of data.lines) {
    const lines = linesByInvoice.get(line.invoice_id) ?? [];
    lines.push(line);
    linesByInvoice.set(line.invoice_id, lines);
  }
  const within = (dates: ReportRange) => {
    const clients = new Map<string, number>(), items = new Map<string, number>(), vendors = new Map<string, number>();
    const add = (map: Map<string, number>, name: string, amount: number) => map.set(name, (map.get(name) ?? 0) + amount);
    for (const invoice of data.invoices) {
      if (!inRange(saleDate(invoice, countBy), dates)) continue;
      add(clients, invoice.client || "No client", invoice.total);
      const lines = linesByInvoice.get(invoice.id) ?? [];
      for (const line of lines) add(items, itemName(line, products), line.line_total);
      const difference = roundCents(invoice.total - sum(lines.map((line) => line.line_total)));
      if (difference !== 0) add(items, "Not itemized", difference);
    }
    for (const bill of data.bills) {
      if (inRange(billDate(bill, countBy), dates)) add(vendors, bill.vendor || "No vendor", bill.total);
    }
    const categories = new Map(Object.entries(getProfitAndLoss(data, dates, countBy).expensesByCategory));
    return { clients, items, categories, vendors };
  };
  const current = within(range), previous = previousRange ? within(previousRange) : null;
  return {
    clients: makeBreakdown(current.clients, previous?.clients ?? null),
    items: makeBreakdown(current.items, previous?.items ?? null),
    categories: makeBreakdown(current.categories, previous?.categories ?? null),
    vendors: makeBreakdown(current.vendors, previous?.vendors ?? null),
  };
}

/* ---------- All open aging ---------- */
export const AGING_BUCKETS = ["Not due yet", "1-30 days", "31-60 days", "61-90 days", "Over 90 days"] as const;
export type OpenRow = { id: string; number: string; name: string; dueDate: string | null; daysOverdue: number; amount: number };
export type Aging = { rows: OpenRow[]; buckets: Record<(typeof AGING_BUCKETS)[number], number>; total: number };

export function daysOverdue(dueDate: string | null, today: string): number {
  if (!dueDate || dueDate >= today) return 0;
  return Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${dueDate}T00:00:00Z`)) / 86400000);
}

export function getAging(data: ReportData, kind: "invoices" | "bills", today: string): Aging {
  const rows: OpenRow[] = kind === "invoices"
    ? data.invoices.filter((r) => r.status === "sent").map((r) => ({ id: r.id, number: r.invoice_number, name: r.client || "No client", dueDate: r.due_date, daysOverdue: daysOverdue(r.due_date, today), amount: r.total }))
    : data.bills.filter((r) => r.status === "unpaid").map((r) => ({ id: r.id, number: r.bill_number, name: r.vendor || "No vendor", dueDate: r.due_date, daysOverdue: daysOverdue(r.due_date, today), amount: r.total }));
  rows.sort((a, b) => b.daysOverdue - a.daysOverdue || (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999") || a.number.localeCompare(b.number));
  const buckets = Object.fromEntries(AGING_BUCKETS.map((b) => [b, 0])) as Aging["buckets"];
  for (const row of rows) {
    const days = row.daysOverdue;
    const bucket = days === 0 ? "Not due yet" : days <= 30 ? "1-30 days" : days <= 60 ? "31-60 days" : days <= 90 ? "61-90 days" : "Over 90 days";
    buckets[bucket] += row.amount;
  }
  for (const bucket of AGING_BUCKETS) buckets[bucket] = roundCents(buckets[bucket]);
  return { rows, buckets, total: sum(rows.map((r) => r.amount)) };
}
