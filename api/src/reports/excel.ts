import { Workbook } from 'exceljs';
import type { Report, ColType } from './reports.service';

const FORMATS: Partial<Record<ColType, string>> = {
  qty: '#,##0.###',
  money: '#,##0.00',
  cost: '#,##0.00####',
  number: '#,##0.##',
  percent: '0.00"%"',
};

function cell(v: unknown, type: ColType): string | number | Date | null {
  if (v === null || v === undefined || v === '') return null;
  if (type === 'date' || type === 'datetime') return v instanceof Date ? v : new Date(String(v));
  if (type === 'text') return String(v);
  const n = Number(typeof v === 'object' ? String(v) : v);
  return Number.isFinite(n) ? n : String(v);
}

/** ملف Excel للتقرير: ورقة من اليمين لليسار، عنوان، فلاتر، جدول، مجاميع، ملخص */
export async function reportToXlsx(r: Report, filterText: string, factoryName: string): Promise<Buffer> {
  const wb = new Workbook();
  wb.creator = 'FeedMaster';
  wb.created = new Date();
  const ws = wb.addWorksheet(r.title.slice(0, 31), { views: [{ rightToLeft: true, state: 'frozen', ySplit: 4 }] });
  const n = Math.max(r.columns.length, 2);

  ws.mergeCells(1, 1, 1, n);
  ws.getCell(1, 1).value = `${factoryName} — ${r.title}`;
  ws.getCell(1, 1).font = { bold: true, size: 14 };
  ws.mergeCells(2, 1, 2, n);
  ws.getCell(2, 1).value = `${filterText} · تاريخ الاستخراج: ${new Date().toLocaleString('en-GB')}`;
  ws.getCell(2, 1).font = { color: { argb: 'FF667085' } };

  const header = ws.getRow(4);
  r.columns.forEach((c, i) => {
    const h = header.getCell(i + 1);
    h.value = c.label;
    h.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    h.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF10204A' } };
    h.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  });
  header.height = 30;

  let rowNo = 5;
  for (const row of r.rows) {
    const x = ws.getRow(rowNo++);
    r.columns.forEach((c, i) => {
      const v = cell(row[c.key], c.type);
      const target = x.getCell(i + 1);
      target.value = v;
      if (FORMATS[c.type]) target.numFmt = FORMATS[c.type]!;
      if (c.type === 'date') target.numFmt = 'dd/mm/yyyy';
      if (c.type === 'datetime') target.numFmt = 'dd/mm/yyyy hh:mm';
    });
  }
  if (r.totals) {
    const x = ws.getRow(rowNo++);
    r.columns.forEach((c, i) => {
      const v = r.totals![c.key];
      const target = x.getCell(i + 1);
      target.value = v === undefined ? null : typeof v === 'string' && c.type !== 'text' && isNaN(Number(v)) ? v : cell(v, c.type === 'date' || c.type === 'datetime' ? 'text' : c.type);
      if (FORMATS[c.type]) target.numFmt = FORMATS[c.type]!;
      target.font = { bold: true };
      target.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEEF1F6' } };
    });
  }
  if (r.summary?.length) {
    rowNo++;
    for (const s of r.summary) {
      const x = ws.getRow(rowNo++);
      x.getCell(1).value = s.label;
      x.getCell(1).font = { bold: true };
      const v = x.getCell(2);
      v.value = cell(s.value, s.type);
      if (FORMATS[s.type]) v.numFmt = FORMATS[s.type]!;
    }
  }

  r.columns.forEach((c, i) => {
    ws.getColumn(i + 1).width = c.type === 'text' ? 22 : c.type === 'datetime' ? 18 : 16;
  });
  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf as ArrayBuffer);
}
