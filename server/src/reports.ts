import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { Response } from 'express';
import { loadDb } from './db';
import { ConsumptionRecord, FloatRequest, Service } from './types';

export type Period = 'daily' | 'monthly' | 'quarterly' | 'yearly';

export interface ReportFilters {
  period: Period;
  from?: string; // YYYY-MM-DD
  to?: string;
  serviceIds?: string[] | null; // null = all visible
  status?: string;
}

export interface ReportRow {
  bucket: string;
  serviceId: string;
  serviceName: string;
  category: string;
  bank: string;
  sob: number;
  cob: number;
  topUps: number;
  consumption: number;
  avgDailyConsumption: number;
  endStatus: string;
}

function bucketOf(date: string, period: Period): string {
  const [y, m] = date.split('-');
  if (period === 'daily') return date;
  if (period === 'monthly') return `${y}-${m}`;
  if (period === 'quarterly') return `${y}-Q${Math.ceil(Number(m) / 3)}`;
  return y;
}

export function buildReport(filters: ReportFilters): ReportRow[] {
  const db = loadDb();
  const serviceMap = new Map<string, Service>(db.services.map((s) => [s.id, s]));

  let records: ConsumptionRecord[] = db.consumption;
  if (filters.from) records = records.filter((r) => r.date >= filters.from!);
  if (filters.to) records = records.filter((r) => r.date <= filters.to!);
  if (filters.serviceIds && filters.serviceIds.length > 0) {
    const set = new Set(filters.serviceIds);
    records = records.filter((r) => set.has(r.serviceId));
  }

  const groups = new Map<string, ReportRow & { days: number }>();
  const sorted = [...records].sort((a, b) => a.date.localeCompare(b.date));

  for (const rec of sorted) {
    const service = serviceMap.get(rec.serviceId);
    if (!service) continue;
    const bucket = bucketOf(rec.date, filters.period);
    const key = `${bucket}::${rec.serviceId}`;
    let row = groups.get(key);
    if (!row) {
      row = {
        bucket,
        serviceId: service.id,
        serviceName: service.name,
        category: service.category,
        bank: service.bank,
        sob: rec.sob,
        cob: rec.cob ?? service.currentBalance,
        topUps: 0,
        consumption: 0,
        avgDailyConsumption: 0,
        endStatus: service.status,
        days: 0,
      };
      groups.set(key, row);
    }
    row.cob = rec.cob ?? service.currentBalance;
    row.topUps += rec.topUps;
    row.consumption += rec.consumption;
    row.days += 1;
  }

  const rows = [...groups.values()].map((r) => ({
    ...r,
    avgDailyConsumption: r.days > 0 ? Math.round(r.consumption / r.days) : 0,
  }));

  if (filters.status) {
    return rows.filter((r) => r.endStatus === filters.status);
  }
  return rows.sort((a, b) => b.bucket.localeCompare(a.bucket) || a.serviceName.localeCompare(b.serviceName));
}

/* ------------------------------- Exporters ----------------------------- */

/** Semantic colour of a cell, mapped to each format's own colour syntax. */
export type Tone = 'ok' | 'warning' | 'danger';

const TONE_HEX: Record<Tone, string> = { ok: '#059669', warning: '#d97706', danger: '#dc2626' };
const TONE_ARGB: Record<Tone, string> = { ok: 'FF059669', warning: 'FFD97706', danger: 'FFDC2626' };

export interface ExportColumn<T> {
  header: string;
  /** Numbers are right-formatted with thousands separators in XLSX and PDF. */
  value: (row: T) => string | number;
  /** Column width in PDF points. */
  width: number;
  tone?: (row: T) => Tone | undefined;
}

export interface ExportTable<T> {
  columns: ExportColumn<T>[];
  rows: T[];
  filename: string;
  title: string;
  sheet: string;
}

export function sendCsv<T>(res: Response, table: ExportTable<T>): void {
  const esc = (v: unknown) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [
    table.columns.map((c) => esc(c.header)).join(','),
    ...table.rows.map((r) => table.columns.map((c) => esc(c.value(r))).join(',')),
  ];
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${table.filename}.csv"`);
  res.send(lines.join('\n'));
}

export function sendJson<T>(res: Response, table: ExportTable<T>): void {
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', `attachment; filename="${table.filename}.json"`);
  res.send(JSON.stringify({ generatedAt: new Date().toISOString(), rows: table.rows }, null, 2));
}

export async function sendXlsx<T>(res: Response, table: ExportTable<T>): Promise<void> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Float Management System';
  const ws = wb.addWorksheet(table.sheet);

  ws.mergeCells(1, 1, 1, table.columns.length);
  const titleCell = ws.getCell('A1');
  titleCell.value = table.title;
  titleCell.font = { bold: true, size: 14, color: { argb: 'FF0A2540' } };
  ws.addRow([]);

  const headerRow = ws.addRow(table.columns.map((c) => c.header));
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0A2540' } };
    cell.alignment = { vertical: 'middle' };
  });

  for (const r of table.rows) {
    const row = ws.addRow(table.columns.map((c) => c.value(r)));
    table.columns.forEach((col, i) => {
      const cell = row.getCell(i + 1);
      if (typeof col.value(r) === 'number') cell.numFmt = '#,##0';
      const tone = col.tone?.(r);
      if (tone) cell.font = { bold: true, color: { argb: TONE_ARGB[tone] } };
    });
  }
  ws.columns.forEach((col) => {
    col.width = 20;
  });

  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${table.filename}.xlsx"`);
  await wb.xlsx.write(res);
  res.end();
}

export function sendPdf<T>(res: Response, table: ExportTable<T>): void {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${table.filename}.pdf"`);

  const doc = new PDFDocument({ margin: 36, size: 'A4', layout: 'landscape' });
  doc.pipe(res);

  doc.fillColor('#0a2540').fontSize(16).text(table.title, { align: 'left' });
  doc
    .fontSize(9)
    .fillColor('#64748b')
    .text(`Generated ${new Date().toLocaleString('en-GB')} - Float Management System`, { align: 'left' })
    .moveDown(0.8);

  const cols = table.columns.map((c) => c.width);
  const tableWidth = cols.reduce((a, b) => a + b, 0);
  const startX = doc.page.margins.left;
  let y = doc.y;

  const drawRow = (values: (string | number)[], header: boolean, row?: T) => {
    if (y > doc.page.height - 60) {
      doc.addPage();
      y = doc.page.margins.top;
    }
    let x = startX;
    if (header) {
      doc.rect(startX, y - 2, tableWidth, 16).fill('#0a2540');
    }
    values.forEach((v, i) => {
      const text = typeof v === 'number' ? v.toLocaleString('en-US') : String(v);
      let color = header ? '#ffffff' : '#334155';
      if (!header && row) {
        const tone = table.columns[i].tone?.(row);
        if (tone) color = TONE_HEX[tone];
      }
      doc
        .fontSize(7.5)
        .fillColor(color)
        .text(text, x + 2, y, { width: cols[i] - 4, lineBreak: false });
      x += cols[i];
    });
    y += 15;
    if (!header) {
      doc
        .moveTo(startX, y - 3)
        .lineTo(startX + tableWidth, y - 3)
        .strokeColor('#e2e8f0')
        .lineWidth(0.5)
        .stroke();
    }
  };

  drawRow(table.columns.map((c) => c.header), true);
  table.rows.forEach((r) => drawRow(table.columns.map((c) => c.value(r)), false, r));

  if (table.rows.length === 0) {
    doc.fontSize(10).fillColor('#64748b').text('No data for the selected filters.', startX, y + 10);
  }
  doc.end();
}

/* ---------------------------- Column definitions ------------------------ */

const floatTone = (status: string): Tone | undefined =>
  status === 'LOW' ? 'danger' : status === 'MEDIUM' ? 'warning' : 'ok';

export const REPORT_COLUMNS: ExportColumn<ReportRow>[] = [
  { header: 'Period', value: (r) => r.bucket, width: 70 },
  { header: 'Service', value: (r) => r.serviceName, width: 130 },
  { header: 'Category', value: (r) => r.category, width: 70 },
  { header: 'Bank', value: (r) => r.bank, width: 70 },
  { header: 'Balance SOB (XAF)', value: (r) => r.sob, width: 75 },
  { header: 'Balance COB (XAF)', value: (r) => r.cob, width: 75 },
  { header: 'Top-ups (XAF)', value: (r) => r.topUps, width: 65 },
  { header: 'Consumption (XAF)', value: (r) => r.consumption, width: 80 },
  { header: 'Avg daily consumption (XAF)', value: (r) => r.avgDailyConsumption, width: 80 },
  { header: 'Float status', value: (r) => r.endStatus, width: 55, tone: (r) => floatTone(r.endStatus) },
];

/** A float request joined with the name of the service it targets. */
export interface RequestExportRow extends FloatRequest {
  serviceName: string;
}

const requestTone = (status: string): Tone | undefined =>
  status === 'APPROVED' ? 'ok' : status === 'REJECTED' ? 'danger' : 'warning';

const dateTime = (iso: string | null) => (iso ? iso.replace('T', ' ').slice(0, 16) : '—');

export const REQUEST_COLUMNS: ExportColumn<RequestExportRow>[] = [
  { header: 'Reference', value: (r) => r.id, width: 75 },
  { header: 'Service', value: (r) => r.serviceName, width: 110 },
  { header: 'Amount (XAF)', value: (r) => r.amount, width: 70 },
  { header: 'Cover (days)', value: (r) => r.coverDays, width: 45 },
  { header: 'Status', value: (r) => r.status, width: 55, tone: (r) => requestTone(r.status) },
  { header: 'Reason', value: (r) => r.reason || '—', width: 105 },
  { header: 'Initiator (Maker)', value: (r) => r.initiatorName, width: 85 },
  { header: 'Requested at', value: (r) => dateTime(r.createdAt), width: 80 },
  { header: 'Approver (Checker)', value: (r) => r.approverName ?? '—', width: 85 },
  { header: 'Decided at', value: (r) => dateTime(r.decidedAt), width: 80 },
  { header: 'Receipt reference', value: (r) => r.receiptReference ?? '—', width: 85 },
  { header: 'Approver comment', value: (r) => r.approverComment ?? '—', width: 95 },
];
