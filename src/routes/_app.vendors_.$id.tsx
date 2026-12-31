import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageContainer, PageHeader } from "@/components/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatCurrency, formatDate, todayPacific } from "@/lib/format";
import { expensesForVendor, getVendorTotals, loadVendorExpenses } from "@/lib/vendor-totals";
import { StatusBadge } from "@/components/status-badge";
import { ArrowLeft } from "lucide-react";

export const Route = createFileRoute("/_app/vendors_/$id")({ component: VendorDetail });

function VendorDetail() {
  const { id } = Route.useParams();
  const { data, isError } = useQuery({
    queryKey: ["vendor", id],
    // Always reload on opening, so a bill or expense saved a moment ago is counted.
    refetchOnMount: "always",
    queryFn: async () => {
      const [v, pos, bills, expenses] = await Promise.all([
        supabase.from("vendors").select("*").eq("id", id).single(),
        supabase.from("purchase_orders").select("*").eq("vendor_id", id).order("issue_date", { ascending: false }),
        supabase.from("bills").select("*").eq("vendor_id", id).order("bill_date", { ascending: false }),
        loadVendorExpenses(),
      ]);
      const error = v.error || pos.error || bills.error;
      if (error) throw error;
      return { vendor: v.data!, pos: pos.data!, bills: bills.data!, expenses: expensesForVendor(v.data!.company_name, expenses) };
    },
  });

  if (isError) return <PageContainer>This vendor could not be loaded. Refresh the page to try again.</PageContainer>;
  if (!data?.vendor) return <PageContainer>Loading…</PageContainer>;
  const v = data.vendor;
  const { last12, lifetime, owed } = getVendorTotals(
    v, data.bills.map((b) => ({ ...b, total: Number(b.total) })), data.expenses, todayPacific(),
  );

  return (
    <PageContainer>
      <Link to="/vendors" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground mb-4">
        <ArrowLeft className="h-4 w-4 mr-1" /> Back to vendors
      </Link>
      <PageHeader title={v.company_name} description={v.contact_name || ""} />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <TotalCard title="Last 12 months" value={formatCurrency(last12.total)} note={`Bills ${formatCurrency(last12.bills)}, expenses ${formatCurrency(last12.expenses)}`} />
        <TotalCard title="Lifetime" value={formatCurrency(lifetime.total)} note={`Bills ${formatCurrency(lifetime.bills)}, expenses ${formatCurrency(lifetime.expenses)}`} />
        <TotalCard title="I owe" value={formatCurrency(owed)} note="Unpaid bills" red={owed > 0} />
        <TotalCard title="Payment Terms" value={v.payment_terms || "—"} />
      </div>

      <Card className="shadow-card mb-4">
        <CardHeader><CardTitle className="text-base">Purchase Orders</CardTitle></CardHeader>
        <CardContent className="p-0">
          <table className="w-full text-sm">
            <thead className="bg-muted/40"><tr><th className="text-left px-4 py-2 text-xs uppercase">PO #</th><th className="text-left px-4 py-2 text-xs uppercase">Date</th><th className="text-left px-4 py-2 text-xs uppercase">Status</th><th className="text-right px-4 py-2 text-xs uppercase">Total</th></tr></thead>
            <tbody>
              {data.pos.length === 0 && <tr><td colSpan={4} className="p-6 text-center text-muted-foreground">None</td></tr>}
              {data.pos.map((p: any) => (
                <tr key={p.id} className="border-t"><td className="px-4 py-2"><Link to="/purchase-orders/$id" params={{ id: p.id }} className="font-medium hover:text-primary">{p.po_number}</Link></td><td className="px-4 py-2">{formatDate(p.issue_date)}</td><td className="px-4 py-2"><StatusBadge status={p.status} /></td><td className="px-4 py-2 text-right">{formatCurrency(p.total)}</td></tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Card className="shadow-card mb-4">
        <CardHeader><CardTitle className="text-base">Bills</CardTitle></CardHeader>
        <CardContent className="p-0">
          <table className="w-full text-sm">
            <thead className="bg-muted/40"><tr><th className="text-left px-4 py-2 text-xs uppercase">Bill #</th><th className="text-left px-4 py-2 text-xs uppercase">Date</th><th className="text-left px-4 py-2 text-xs uppercase">Due</th><th className="text-left px-4 py-2 text-xs uppercase">Status</th><th className="text-right px-4 py-2 text-xs uppercase">Total</th></tr></thead>
            <tbody>
              {data.bills.length === 0 && <tr><td colSpan={5} className="p-6 text-center text-muted-foreground">None</td></tr>}
              {data.bills.map((b: any) => (
                <tr key={b.id} className="border-t"><td className="px-4 py-2"><Link to="/bills/$id" params={{ id: b.id }} className="font-medium hover:text-primary">{b.bill_number}</Link></td><td className="px-4 py-2">{formatDate(b.bill_date)}</td><td className="px-4 py-2">{formatDate(b.due_date)}</td><td className="px-4 py-2"><StatusBadge status={b.status} dueDate={b.due_date} /></td><td className="px-4 py-2 text-right">{formatCurrency(b.total)}</td></tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Card className="shadow-card">
        <CardHeader><CardTitle className="text-base">Expenses</CardTitle></CardHeader>
        <CardContent className="p-0">
          <table className="w-full text-sm">
            <thead className="bg-muted/40"><tr><th className="text-left px-4 py-2 text-xs uppercase">Date</th><th className="text-left px-4 py-2 text-xs uppercase">Category</th><th className="text-right px-4 py-2 text-xs uppercase">Amount</th></tr></thead>
            <tbody>
              {data.expenses.length === 0 && <tr><td colSpan={3} className="p-6 text-center text-muted-foreground">None</td></tr>}
              {data.expenses.map((e) => (
                <tr key={e.id} className="border-t"><td className="px-4 py-2">{formatDate(e.expense_date)}</td><td className="px-4 py-2">{e.category}</td><td className="px-4 py-2 text-right">{formatCurrency(e.amount)}</td></tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </PageContainer>
  );
}

function TotalCard({ title, value, note, red }: { title: string; value: string; note?: string; red?: boolean }) {
  return (
    <Card className="shadow-card">
      <CardHeader><CardTitle className="text-sm text-muted-foreground">{title}</CardTitle></CardHeader>
      <CardContent>
        <p className={`text-2xl font-semibold ${red ? "text-[#E24B4A]" : ""}`}>{value}</p>
        {note && <p className="text-xs text-muted-foreground mt-1">{note}</p>}
      </CardContent>
    </Card>
  );
}
