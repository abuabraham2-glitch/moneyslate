import { test } from "node:test";
import assert from "node:assert/strict";
import { getVendorTotals, type VendorBill, type VendorExpense } from "../lib/vendor-totals";

const bill = (vendor_id: string, bill_date: string, total: number, status = "paid"): VendorBill => ({ vendor_id, bill_date, total, status });
const expense = (vendor_name: string, expense_date: string, amount: number): VendorExpense => ({ id: expense_date, vendor_name, expense_date, amount, category: "Supplies" });

const bills = [bill("a", "2026-06-01", 100.1, "unpaid"), bill("a", "2025-12-31", 50), bill("b", "2026-06-01", 999)];
const expenses = [expense(" ups ", "2026-01-01", 0.2), expense("UPS", "2019-05-05", 10), expense("UPS Store", "2026-05-05", 77)];

test("adds bills by vendor and expenses by name", () => {
  assert.deepEqual(getVendorTotals({ id: "a", company_name: "UPS" }, bills, expenses, "2026-12-31"), {
    last12: { bills: 100.1, expenses: 0.2, total: 100.3 },
    lifetime: { bills: 150.1, expenses: 10.2, total: 160.3 },
    owed: 100.1,
  });
});

test("last 12 months does not reset on January 1", () => {
  assert.equal(getVendorTotals({ id: "a", company_name: "UPS" }, bills, expenses, "2027-01-01").last12.total, 100.1);
});
