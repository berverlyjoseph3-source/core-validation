import { words } from './parts';
import type { Report } from './useReport';

// A cell starting with = + - @ would run as a formula in a spreadsheet.
export const cell = (value: string | number) => {
  const text = String(value);
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
};

export function reportCsv(report: Report): string {
  const rows: (string | number)[][] = [['Section', 'Item', 'Currency', 'Count', 'Value']];
  const add = (section: string, list: { label: string; count: number }[]) =>
    list.forEach((r) => rows.push([section, words(r.label), '', r.count, '']));
  add('Leads by status', report.leadsByStatus);
  add('Leads by source', report.leadsBySource);
  add('Appointments', report.appointmentsByStatus);
  add('Conversations', report.conversationsByChannel);
  report.pipeline.forEach((p) => rows.push(['Pipeline', words(p.stage), p.currency, p.count, (p.valueCents / 100).toFixed(2)]));
  return rows.map((row) => row.map(cell).join(',')).join('\r\n');
}
