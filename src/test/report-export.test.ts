import { test } from 'node:test';
import assert from 'node:assert/strict';
import Papa from 'papaparse';
import { agingSortValue, breakdownSortValue, buildExportReport, exportFilename, makeReportCsv, makeReportPdf, nextReportSort, plainPdfText, sortReportRows, type ExportOptions } from '../lib/report-export';
import { type ReportData } from '../lib/reports';

const data: ReportData = {
  invoices: [{ id:'i',invoice_number:'I',client:'=1+1, José',total:-12.5,status:'sent',issue_date:'2022-01-01',date_paid:null,due_date:null }],
  bills: [], expenses: [], lines: [], products: [],
};
const options: ExportOptions = {data,range:{from:'2022-01-01',to:'2022-12-31'},countBy:'invoiced',lastYearRange:null,companyName:'Business',today:'2026-12-30',createdAt:new Date('2026-12-31T06:00:00Z')};
test('first heading click follows its supplied direction and second reverses it', () => {
  assert.deepEqual(nextReportSort(null,'name','asc'),{key:'name',direction:'asc'});
  assert.deepEqual(nextReportSort({key:'name',direction:'asc'},'name','asc'),{key:'name',direction:'desc'});
  assert.deepEqual(nextReportSort({key:'name',direction:'desc'},'current','desc'),{key:'current',direction:'desc'});
});
test('numeric sorts compare real negatives and keep missing values last both ways', () => {
  const rows=[{name:'B',current:-100,previous:0},{name:'A',current:12,previous:6},{name:'C',current:-2,previous:2}];
  assert.deepEqual(sortReportRows(rows,{key:'current',direction:'desc'},breakdownSortValue).map(r=>r.current),[12,-2,-100]);
  assert.deepEqual(sortReportRows(rows,{key:'current',direction:'asc'},breakdownSortValue).map(r=>r.current),[-100,-2,12]);
  for(const direction of ['asc','desc'] as const) assert.equal(sortReportRows(rows,{key:'change',direction},breakdownSortValue).at(-1)?.name,'B');
  assert.equal(sortReportRows(rows,null,breakdownSortValue),rows);
});
test('sort all rows before top 10 and leave source untouched', () => {
  const rows=Array.from({length:19},(_,i)=>({name:String(i),current:19-i,previous:0}));
  assert.deepEqual(sortReportRows(rows,{key:'current',direction:'asc'},breakdownSortValue).slice(0,10).map(r=>r.current),[1,2,3,4,5,6,7,8,9,10]);
  assert.equal(rows[0]?.current,19);
});
test('open-list number, name, date, overdue and amount values reflect displayed dashes', () => {
  const rows=[{id:'a',number:'INV-2',name:'Z',dueDate:null,daysOverdue:0,amount:-100},{id:'b',number:'INV-10',name:'A',dueDate:'2022-01-01',daysOverdue:30,amount:-2}];
  assert.equal(sortReportRows(rows,{key:'number',direction:'desc'},agingSortValue)[0]?.number,'INV-10');
  assert.equal(sortReportRows(rows,{key:'name',direction:'asc'},agingSortValue)[0]?.name,'A');
  for(const key of ['dueDate','daysOverdue']) for(const direction of ['asc','desc'] as const) assert.equal(sortReportRows(rows,{key,direction},agingSortValue).at(-1)?.id,'a');
  assert.equal(sortReportRows(rows,{key:'amount',direction:'desc'},agingSortValue)[0]?.amount,-2);
});
test('exports include all breakdown rows in real-value largest-first order, with Total last', () => {
  const invoices=Array.from({length:19},(_,i)=>({...data.invoices[0]!,id:String(i),client:`Client ${i}`,total:i-2}));
  const report=buildExportReport({...options,data:{...data,invoices}},'full-report');
  const section=report.sections.find(s=>s.title==='Sales by client')!;
  assert.equal(section.rows.length,19); // zero client omitted, 18 clients + Total
  assert.equal(section.rows[0]?.[1],16);assert.equal(section.rows.at(-2)?.[1],-2);assert.equal(section.rows.at(-1)?.[0],'Total');
  assert.equal(report.sections[0]?.rows[0]?.[1],133);
});
test('cash exports reuse report rules, exclude unpaid sales, and retain all-open balances', () => {
  const report=buildExportReport({...options,countBy:'paid'},'full-report');
  assert.equal(report.sections[0]?.rows[0]?.[1],0);
  assert.equal(report.sections.find(s=>s.title==='Who owes me')?.rows.at(-1)?.at(-1),-12.5);
  assert.equal(exportFilename(options,'profit-loss','pdf'),'money-slate-profit-loss-2022-01-01-to-2022-12-31-invoiced.pdf');
});
test('CSV has UTF-8 BOM, formula-safe names, ISO dates and unescaped numeric negatives with 2 decimals', async () => {
  const blob=await makeReportCsv(buildExportReport(options,'full-report'));
  assert.deepEqual([...new Uint8Array(await blob.arrayBuffer()).slice(0,3)],[239,187,191]);
  const text=await blob.text();assert.ok(text.includes('-12.50'));assert.ok(!text.includes("'-12.50"));assert.ok(text.includes('2022-01-01'));
  const rows=Papa.parse<string[]>(text).data;assert.ok(rows.some(r=>r[0]==="'=1+1, José" && r[1]==='-12.50'));
});
test('PDF uses plain minus/dash and supported punctuation', () => {
  assert.equal(plainPdfText('José — “Invoice” −12…'),'José - "Invoice" -12...');
});
test('monthly exports are chronological even when a later month has more sales', () => {
  const report = buildExportReport({...options,data:{...data,invoices:[data.invoices[0]!,{...data.invoices[0]!,id:'later',issue_date:'2022-06-01',total:999}]}},'full-report');
  assert.deepEqual(report.sections.find(s=>s.title==='Sales by month')?.rows.slice(0,-1).map(r=>r[0]),Array.from({length:12},(_,i)=>`2022-${String(i+1).padStart(2,'0')}`));
});
test('CSV leaves missing values blank and removes category indentation', async () => {
  const report=buildExportReport({...options,data:{...data,expenses:[{id:'e',amount:2,expense_date:'2022-01-01',category:'Office'}]}},'full-report');
  const rows=Papa.parse<string[]>(await (await makeReportCsv(report)).text()).data;
  assert.ok(rows.some(r=>r[0]==='Office' && r[1]==='2.00'));
  assert.ok(rows.some(r=>r[0]==='I' && r[2]==='' && r[3]===''));
  assert.ok(!rows.some(r=>r.some(c=>c==='-' || c==="'-")));
});
test('PDF preserves date-like numbers and names and formats only real date fields', async () => {
  const numbers = ['1043-12', '1043-45', '2026-01-15'];
  const report = buildExportReport({...options, companyName:'Company 1043-45', data:{...data,
    invoices:numbers.map((number,i)=>({...data.invoices[0]!, id:`i${i}`, invoice_number:number,
      client:'Studio 2020-12', total:100, issue_date:'2022-06-01', due_date:'2026-12-30'})),
    bills:numbers.map((number,i)=>({id:`b${i}`, bill_number:number, vendor:'Vendor 1043-45',
      total:50, status:'unpaid', bill_date:'2022-06-01', date_paid:null, due_date:'2026-12-30'})),
    products:[{id:'p',name:'Item 1043-12'}],
    lines:[{id:'l',invoice_id:'i0',product_service_id:'p',description:'',line_total:100}],
  }},'full-report');
  const pdf = await (await makeReportPdf(report)).text();
  // jsPDF writes these ASCII strings in its uncompressed PDF text operators.
  for (const text of [...numbers,'Studio 2020-12','Vendor 1043-45','Item 1043-12','Company 1043-45']) {
    assert.ok(pdf.includes(`(${text})`), `PDF must preserve ${text}`);
  }
  for (const text of ['Jun 2022','Dec 30, 2026','All open as of Dec 30, 2026']) {
    assert.ok(pdf.includes(`(${text})`), `PDF must print ${text}`);
  }
  assert.ok(!pdf.includes('(Dec 1043)'));
  const csv = await (await makeReportCsv(report)).text();
  assert.ok(csv.includes('2022-06'));assert.ok(csv.includes('2026-12-30'));
  assert.ok(!csv.includes('Jun 2022'));assert.ok(!csv.includes('Dec 30, 2026'));
});
