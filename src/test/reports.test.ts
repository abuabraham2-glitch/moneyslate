import { test } from 'node:test';
import assert from 'node:assert/strict';
import { daysOverdue, getAging, getBreakdowns, getProfitAndLoss, itemName, type ReportData } from '../lib/reports';

const range = { from: '2025-01-01', to: '2025-12-31' };
const data: ReportData = {
  invoices: [{ id: 'i', invoice_number: 'I', client: '', total: 100, status: 'sent', issue_date: '2025-01-01', date_paid: null, due_date: '2025-01-01' }],
  bills: [{ id: 'b', bill_number: 'B', vendor: '', total: 20, status: 'unpaid', bill_date: '2025-01-01', date_paid: null, due_date: null }],
  expenses: [{ id: 'e', amount: 10, expense_date: '2025-01-01', category: 'Office' }],
  products: [{ id: 'p', name: 'Screen' }],
  lines: [{ id: 'l', invoice_id: 'i', product_service_id: 'p', description: null, line_total: 80 }],
};
test('breakdowns match P&L in both views, including unitemized amounts and missing names', () => {
  for (const mode of ['invoiced', 'paid'] as const) {
    const p = getProfitAndLoss(data, range, mode), b = getBreakdowns(data, range, null, mode);
    assert.deepEqual([b.clients.total,b.items.total,b.categories.total,b.vendors.total], [p.sales,p.sales,p.expenses,p.costOfGoods]);
  }
  const b = getBreakdowns(data, range, null, 'invoiced');
  assert.deepEqual(b.items.rows, [{ name:'Screen',current:80,previous:0 }, { name:'Not itemized',current:20,previous:0 }]);
  assert.equal(b.clients.rows[0]?.name, 'No client'); assert.equal(b.vendors.rows[0]?.name, 'No vendor');
});
test('all item classification rules and product-first negative lines', () => {
  const products = new Map([['p','Screen']]);
  for (const [description, expected] of [['bOtTlEs: x','Bottles & caps'],['CAPS:','Bottles & caps'],['Labor:','Labor'],['Frames:','Frames'],['Screens:','Screen'],['Sample x','Samples'],['Storage:','Storage'],['unknown','Other']]) {
    assert.equal(itemName({ id:'l',invoice_id:'i',description:description!,line_total:1,product_service_id:null },products),expected);
  }
  assert.equal(itemName({...data.lines[0]!,product_service_id:null,line_total:-1},products),'Credits & discounts');
  assert.equal(itemName({...data.lines[0]!,line_total:-1},products),'Screen');
});
test('prior-only rows survive, zero rows disappear, negatives sort last', () => {
  const b = getBreakdowns({...data,lines:[...data.lines,{...data.lines[0]!,id:'zero',line_total:0,product_service_id:null,description:'Storage:'},{...data.lines[0]!,id:'credit',line_total:-5,product_service_id:null}]}, {from:'2026-01-01',to:'2026-12-31'},range,'invoiced');
  assert.equal(b.items.total,0); assert.equal(b.items.previousTotal,100);
  assert.equal(b.items.rows.at(-1)?.name,'Credits & discounts'); assert.ok(!b.items.rows.some(r=>r.name==='Storage'));
});
test('aging boundaries use calendar days: today/missing/future are not overdue', () => {
  for (const [due,expected] of [[null,0],['2025-04-01',0],['2025-04-02',0],['2025-03-31',1],['2025-03-02',30],['2025-03-01',31],['2025-01-31',60],['2025-01-30',61],['2025-01-01',90],['2024-12-31',91]] as const) assert.equal(daysOverdue(due,'2025-04-01'),expected);
});
test('aging filters status, includes all dates, reconciles buckets and sorts overdue first', () => {
  const invoices = [null,'2025-04-01','2025-03-31','2025-03-01','2025-01-30','2024-12-31'].map((due_date,i)=>({...data.invoices[0]!,id:String(i),due_date,total:10}));
  const a = getAging({...data,invoices:[...invoices,{...invoices[0]!,status:'draft'},{...invoices[0]!,status:'paid'}]},'invoices','2025-04-01');
  assert.equal(a.total,60); assert.deepEqual(Object.values(a.buckets),[20,10,10,10,10]);
  assert.deepEqual(a.rows.map(r=>r.daysOverdue),[91,61,31,1,0,0]);
  assert.equal(getAging(data,'bills','2025-04-01').buckets['Not due yet'],20);
});
test('Home shared totals retain negative net profit and all-open aging across date ranges', () => {
  const sample={...data,invoices:[{...data.invoices[0]!,total:5}],bills:[{...data.bills[0]!,due_date:'2024-01-01'}]};
  assert.equal(getProfitAndLoss(sample,range,'invoiced').netProfit,-25);
  const aging=getAging(sample,'bills','2025-04-01');
  assert.equal(aging.rows[0]?.daysOverdue,456);
  assert.equal(aging.buckets['Over 90 days'],20);
  assert.equal(getProfitAndLoss(sample,{from:'2022-01-01',to:'2022-12-31'},'invoiced').sales,0);
  assert.equal(aging.total,20);
});
