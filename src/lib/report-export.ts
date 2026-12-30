import {
  AGING_BUCKETS, getAging, getBreakdowns, getCategoryRows, getPercentChange,
  getProfitAndLoss, getSalesByMonth, roundCents,
  type CountBy, type ReportData, type ReportRange, type CategoryRow, type OpenRow,
} from "@/lib/reports";
import { formatDate } from "@/lib/format";

export type ReportSort = { key: string; direction: "asc" | "desc" } | null;
export type SortValue = string | number | null;

export function nextReportSort(sort: ReportSort, key: string, first: "asc" | "desc"): ReportSort {
  return { key, direction: sort?.key === key ? (sort.direction === "asc" ? "desc" : "asc") : first };
}

/** Missing values stay last in both directions; do not modify the source order. */
export function sortReportRows<T>(rows: T[], sort: ReportSort, value: (row: T, key: string) => SortValue): T[] {
  if (!sort) return rows;
  return [...rows].sort((a, b) => {
    const av = value(a, sort.key), bv = value(b, sort.key);
    if (av === null) return bv === null ? 0 : 1;
    if (bv === null) return -1;
    const difference = typeof av === "number" && typeof bv === "number"
      ? av - bv : String(av).localeCompare(String(bv), "en", { numeric: true, sensitivity: "base" });
    return sort.direction === "asc" ? difference : -difference;
  });
}

export function breakdownSortValue(row: CategoryRow, key: string): SortValue {
  switch (key) {
    case "name": return row.name;
    case "current": return row.current;
    case "previous": return row.previous;
    case "change": return getPercentChange(row.current, row.previous);
    default: return null;
  }
}

export function agingSortValue(row: OpenRow, key: string): SortValue {
  switch (key) {
    case "number": return row.number || null;
    case "name": return row.name;
    case "dueDate": return row.dueDate;
    case "daysOverdue": return row.dueDate ? row.daysOverdue : null;
    case "amount": return row.amount;
    default: return null;
  }
}

export type ExportOptions = {
  data: ReportData;
  range: ReportRange;
  countBy: CountBy;
  lastYearRange: ReportRange | null;
  companyName: string;
  today: string;
  createdAt: Date;
};
export type ExportKind = "profit-loss" | "full-report";
type Cell = string | number | null;
type ColumnKind = "text" | "money" | "percent" | "integer";
export type ExportSection = {
  title: string;
  headings: string[];
  kinds: ColumnKind[];
  rows: Cell[][];
  note?: string;
  aging?: Cell[][];
};
export type ExportReport = { title: string; options: ExportOptions; sections: ExportSection[] };

const change = (now: number, before: number): Cell[] => [before, roundCents(now - before), getPercentChange(now, before)];
const largest = <T,>(rows: T[], amount: (row: T) => number): T[] => [...rows].sort((a, b) => amount(b) - amount(a));

/** All amounts and classifications come from the same report functions as the page. */
export function buildExportReport(options: ExportOptions, kind: ExportKind): ExportReport {
  const { data, range, countBy, lastYearRange, today } = options;
  const current = getProfitAndLoss(data, range, countBy);
  const previous = lastYearRange ? getProfitAndLoss(data, lastYearRange, countBy) : null;
  const comparison = previous !== null;
  const headings = ["Line", "This period", ...(comparison ? ["Last year", "$ change", "% change"] : [])];
  const kinds: ColumnKind[] = ["text", "money", ...(comparison ? ["money", "money", "percent"] as const : [])];
  const pnlRow = (name: string, now: number, before: number): Cell[] => [name, now, ...(comparison ? change(now, before) : [])];
  const sections: ExportSection[] = [{
    title: "Profit & Loss", headings, kinds,
    rows: [
      pnlRow("Sales", current.sales, previous?.sales ?? 0),
      pnlRow("Cost of goods (vendor bills)", current.costOfGoods, previous?.costOfGoods ?? 0),
      pnlRow("Gross profit", current.grossProfit, previous?.grossProfit ?? 0),
      pnlRow("Expenses", current.expenses, previous?.expenses ?? 0),
      ...getCategoryRows(current, previous).map((row) => pnlRow(`  ${row.name}`, row.current, row.previous)),
      pnlRow("Net profit", current.netProfit, previous?.netProfit ?? 0),
    ],
  }];
  if (kind === "full-report") {
    const months = getSalesByMonth(data, range, lastYearRange, countBy).sort((a, b) => a.month.localeCompare(b.month));
    sections.push({
      title: "Sales by month",
      headings: ["Month", "This period", ...(comparison ? ["Last year"] : [])],
      kinds: ["text", "money", ...(comparison ? ["money"] as const : [])],
      rows: [
        ...months.map((row) => [row.month, row.thisPeriod, ...(comparison ? [row.lastYear] : [])]),
        ["Total", current.sales, ...(comparison ? [previous.sales] : [])],
      ],
    });
    const breakdowns = getBreakdowns(data, range, lastYearRange, countBy);
    for (const [title, breakdown] of [
      ["Sales by client", breakdowns.clients], ["Sales by item", breakdowns.items],
      ["Expenses by category", breakdowns.categories], ["Vendor costs", breakdowns.vendors],
    ] as const) {
      const cells = (name: string, now: number, before: number): Cell[] => [
        name, now, breakdown.total === 0 ? null : now / breakdown.total * 100,
        ...(comparison ? [before, getPercentChange(now, before)] : []),
      ];
      sections.push({
        title,
        headings: ["Name", "This period", "% of total", ...(comparison ? ["Last year", "% change"] : [])],
        kinds: ["text", "money", "percent", ...(comparison ? ["money", "percent"] as const : [])],
        rows: [
          ...largest(breakdown.rows, (row) => row.current).map((row) => cells(row.name, row.current, row.previous)),
          cells("Total", breakdown.total, breakdown.previousTotal ?? 0),
        ],
      });
    }
    for (const kind of ["invoices", "bills"] as const) {
      const aging = getAging(data, kind, today);
      const invoices = kind === "invoices";
      sections.push({
        title: invoices ? "Who owes me" : "What I owe",
        note: `All open as of ${today}`,
        headings: ["Number", invoices ? "Client" : "Vendor", "Due date", "Days overdue", "Amount"],
        kinds: ["text", "text", "text", "integer", "money"],
        aging: AGING_BUCKETS.map((bucket) => [bucket, aging.buckets[bucket]]),
        rows: [
          ...(!aging.rows.length ? [[invoices ? "Nothing is owed to you right now." : "You don't owe anything right now.", "", "", "", ""]] : []),
          ...largest(aging.rows, (row) => row.amount).map((row) => [row.number, row.name, row.dueDate, row.dueDate ? row.daysOverdue : null, row.amount]),
          ["Total", "", "", "", aging.total],
        ],
      });
    }
  }
  return { title: kind === "profit-loss" ? "Profit & Loss" : "Full report", options, sections };
}

export function exportFilename(options: ExportOptions, kind: ExportKind, extension: "pdf" | "csv"): string {
  return `money-slate-${kind}-${options.range.from}-to-${options.range.to}-${options.countBy}.${extension}`;
}

/** Helvetica supports Latin-1; replace typographic punctuation and transliterate other characters. */
export function plainPdfText(value: string): string {
  return value.replace(/[\u2010-\u2015\u2212]/g, "-").replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"').replace(/\u2026/g, "...").replace(/\u00a0/g, " ")
    .replace(/[^\x20-\x7e\xa0-\xff\n]/g, (character) => character.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^\x20-\x7e\xa0-\xff]/g, "?"));
}

const percent = (value: number) => `${(Math.round(value * 10) / 10 || 0).toFixed(1)}%`;
function pdfCell(value: Cell, kind: ColumnKind, dateKind?: "month" | "date"): string {
  if (value === null) return "-";
  if (typeof value !== "number") {
    if (value && dateKind === "month" && value !== "Total") return new Intl.DateTimeFormat("en-US", {
      month: "short", year: "numeric", timeZone: "UTC",
    }).format(new Date(`${value}-01T00:00:00Z`));
    if (value && dateKind === "date") return formatDate(value);
    return plainPdfText(value);
  }
  if (kind === "money") return `${value < 0 ? "-" : ""}$${Math.abs(value).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return kind === "percent" ? percent(value) : String(value);
}

export async function makeReportPdf(report: ExportReport): Promise<Blob> {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const doc = new jsPDF({ orientation: "portrait", unit: "pt", format: "letter" });
  const { options } = report;
  const width = 540, left = 36;
  let y = 42;
  const line = (text: string, size: number, bold = false) => {
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.setFontSize(size); doc.setTextColor(25);
    const lines = doc.splitTextToSize(plainPdfText(text), width);
    doc.text(lines, left, y);
    y += lines.length * size * 1.25 + 5;
  };
  line(report.title, 18, true);
  line(options.companyName, 12, true);
  line(`${formatDate(options.range.from)} to ${formatDate(options.range.to)}`, 10);
  line(`Counted by: ${options.countBy === "invoiced" ? "Invoiced" : "Paid (cash)"}`, 10);
  if (options.lastYearRange) line(`Compared to ${formatDate(options.lastYearRange.from)} to ${formatDate(options.lastYearRange.to)}`, 10);
  y += 8;
  for (const section of report.sections) {
    // Keep a section title with its first rows; aging includes a second table.
    const firstRowsHeight = 50 + Math.min(section.rows.length, 3) * 34;
    const requiredHeight = firstRowsHeight + (section.aging ? 200 : 0);
    if (y + requiredHeight > 750) { doc.addPage(); y = 42; }
    line(section.title, 12, true);
    if (section.note) line(section.aging ? `All open as of ${formatDate(options.today)}` : section.note, 9);
    const table = (headings: string[], rows: Cell[][], kinds: ColumnKind[], dateColumns: Record<number, "month" | "date"> = {}) => {
      const columnStyles = Object.fromEntries(kinds.map((kind, i) => [i, {
        halign: kind === "text" ? "left" as const : "right" as const,
        ...(kind !== "text" ? { cellWidth: kinds.length === 5 ? 76 : 92 } : {}),
      }]));
      autoTable(doc, {
        startY: y, margin: { left, right: 36, top: 36, bottom: 42 }, tableWidth: width,
        head: [headings.map(plainPdfText)], body: rows.map((row) => row.map((value, i) => pdfCell(value, kinds[i] ?? "text", dateColumns[i]))),
        theme: "grid", showHead: "everyPage", rowPageBreak: "avoid",
        styles: { font: "helvetica", fontSize: 9, textColor: 25, fillColor: 255, lineColor: 190, lineWidth: 0.3, cellPadding: 5, overflow: "linebreak" },
        headStyles: { fillColor: 235, textColor: 15, fontStyle: "bold", halign: "right" },
        columnStyles,
        didParseCell: (cell) => {
          if (cell.section === "head" && kinds[cell.column.index] === "text") cell.cell.styles.halign = "left";
          if (cell.section === "body" && ["Total", "Gross profit", "Net profit"].includes(String(rows[cell.row.index]?.[0]))) cell.cell.styles.fontStyle = "bold";
        },
      });
      y = (doc as typeof doc & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y;
      y += 16;
    };
    if (section.aging) table(["Aging", "Amount"], section.aging, ["text", "money"]);
    table(section.headings, section.rows, section.kinds, section.title === "Sales by month" ? { 0: "month" }
      : section.title === "Who owes me" || section.title === "What I owe" ? { 2: "date" } : {});
    y += 12;
  }
  const pages = doc.getNumberOfPages();
  const created = plainPdfText(new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles", year: "numeric", month: "short", day: "numeric",
    hour: "numeric", minute: "2-digit", timeZoneName: "short",
  }).format(options.createdAt));
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page); doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.setTextColor(60);
    doc.text(`Created ${created}`, left, 768);
    doc.text(`Page ${page} of ${pages}`, 576, 768, { align: "right" });
  }
  return doc.output("blob");
}

export async function makeReportCsv(report: ExportReport): Promise<Blob> {
  const { default: Papa } = await import("papaparse");
  const lines: string[] = [];
  // Pass numeric cells to Papa as numbers so escapeFormulae never prefixes a negative amount.
  // Then apply the required decimal display to the safe numeric token, not to a text cell.
  const row = (values: Cell[], kinds: ColumnKind[] = []) => lines.push(values.map((value, i) => {
    const encoded = Papa.unparse([[typeof value === "string" ? value.trimStart() : value ?? ""]], { escapeFormulae: true });
    return typeof value === "number" && kinds[i] === "money" ? Number(encoded).toFixed(2)
      : typeof value === "number" && kinds[i] === "percent" ? (Math.round(value * 10) / 10 || 0).toFixed(1) : encoded;
  }).join(","));
  const { options } = report;
  row([report.title]); row([options.companyName]);
  row(["From", options.range.from, "To", options.range.to]);
  row(["Counted by", options.countBy === "invoiced" ? "Invoiced" : "Paid (cash)"]);
  if (options.lastYearRange) row(["Compared from", options.lastYearRange.from, "To", options.lastYearRange.to]);
  row(["Created", options.today]);
  for (const section of report.sections) {
    lines.push(""); row([section.title]);
    if (section.note) row([section.note]);
    if (section.aging) { row(["Aging", "Amount"]); for (const values of section.aging) row(values, ["text", "money"]); }
    row(section.headings);
    for (const values of section.rows) row(values, section.kinds);
  }
  return new Blob(["\uFEFF", lines.join("\r\n"), "\r\n"], { type: "text/csv;charset=utf-8" });
}

export async function deliverReport(blob: Blob, filename: string): Promise<void> {
  const file = new File([blob], filename, { type: blob.type });
  if (matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: filename }); return; }
    catch (error) { if ((error as DOMException).name === "AbortError") return; }
  }
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url; anchor.download = filename; document.body.appendChild(anchor);
  try { anchor.click(); } finally { anchor.remove(); setTimeout(() => URL.revokeObjectURL(url), 30_000); }
}
