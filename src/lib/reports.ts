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
  issue_date: string;
  date_paid: string | null;
};
export type ReportBill = {
  id: string;
  total: number;
  status: "unpaid" | "paid";
  bill_date: string;
  date_paid: string | null;
};
export type ReportExpense = { id: string; amount: number; expense_date: string; category: string };
export type ReportData = { invoices: ReportInvoice[]; bills: ReportBill[]; expenses: ReportExpense[] };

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
async function loadAllPages<T>(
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
  const [invoices, bills, expenses] = await Promise.all([
    loadAllPages((from, to) =>
      supabase.from("invoices").select("id, total, status, issue_date, date_paid").order("id").range(from, to),
    ),
    loadAllPages((from, to) =>
      supabase.from("bills").select("id, total, status, bill_date, date_paid").order("id").range(from, to),
    ),
    loadAllPages((from, to) =>
      supabase
        .from("expenses")
        .select("id, amount, expense_date, category:expense_categories(name)")
        .order("id")
        .range(from, to),
    ),
  ]);

  return {
    invoices: invoices.map((r) => ({ ...r, total: Number(r.total) })),
    bills: bills.map((r) => ({ ...r, total: Number(r.total) })),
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
