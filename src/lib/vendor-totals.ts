import { getPresetRange, loadAllPages, roundCents } from "@/lib/reports";
import { normalizeVendorName } from "@/lib/vendor-names";
import { supabase } from "@/integrations/supabase/client";

export type VendorBill = { vendor_id: string | null; bill_date: string; total: number; status: string };
export type VendorExpense = { id: string; vendor_name: string | null; expense_date: string; amount: number; category: string };
export type VendorTotals = {
  last12: { bills: number; expenses: number; total: number };
  lifetime: { bills: number; expenses: number; total: number };
  owed: number;
};

const add = (values: number[]) => roundCents(values.reduce((t, v) => t + v, 0));

/** Expenses are saved with a plain vendor name, so they are matched by name. */
export function expensesForVendor(name: string, expenses: VendorExpense[]): VendorExpense[] {
  const key = normalizeVendorName(name);
  return key ? expenses.filter((e) => normalizeVendorName(e.vendor_name) === key) : [];
}

/** Last 12 months uses the same dates as "Trailing 12" on Reports. */
export function getVendorTotals(
  vendor: { id: string; company_name: string },
  bills: VendorBill[],
  expenses: VendorExpense[],
  today: string,
): VendorTotals {
  const { from, to } = getPresetRange("trailing_12", today);
  const recent = (date: string) => date >= from && date <= to;
  const mine = bills.filter((b) => b.vendor_id === vendor.id);
  const spent = expensesForVendor(vendor.company_name, expenses);
  const totals = (b: VendorBill[], e: VendorExpense[]) => {
    const billTotal = add(b.map((x) => x.total));
    const expenseTotal = add(e.map((x) => x.amount));
    return { bills: billTotal, expenses: expenseTotal, total: roundCents(billTotal + expenseTotal) };
  };
  return {
    last12: totals(mine.filter((b) => recent(b.bill_date)), spent.filter((e) => recent(e.expense_date))),
    lifetime: totals(mine, spent),
    owed: add(mine.filter((b) => b.status === "unpaid").map((b) => b.total)),
  };
}

export async function loadVendorBills(): Promise<VendorBill[]> {
  const rows = await loadAllPages((from, to) =>
    supabase.from("bills").select("vendor_id,bill_date,total,status").order("id").range(from, to));
  return rows.map((r) => ({ ...r, total: Number(r.total) }));
}

/** Newest first. */
export async function loadVendorExpenses(): Promise<VendorExpense[]> {
  const rows = await loadAllPages((from, to) =>
    supabase.from("expenses").select("id,vendor_name,expense_date,amount,category:expense_categories(name)")
      .order("expense_date", { ascending: false }).order("id").range(from, to));
  return rows.map(({ category, ...r }) => ({ ...r, amount: Number(r.amount), category: category?.name || "—" }));
}
