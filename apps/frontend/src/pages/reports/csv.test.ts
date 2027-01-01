import { describe, expect, it } from 'vitest';
import { cell, reportCsv } from './csv';

describe('report export', () => {
  it('neutralises spreadsheet formulas and escapes quotes', () => {
    expect(cell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(cell('@cmd')).toBe(`"'@cmd"`);
    expect(cell(5)).toBe('"5"');
  });

  it('keeps each currency on its own row', () => {
    const csv = reportCsv({
      leadsByStatus: [], leadsBySource: [], appointmentsByStatus: [], conversationsByChannel: [],
      pipeline: [{ stage: 'WON', currency: 'USD', count: 2, valueCents: 1500 }, { stage: 'WON', currency: 'UGX', count: 1, valueCents: 70000 }],
    } as never);
    expect(csv.split('\r\n')).toEqual([
      '"Section","Item","Currency","Count","Value"',
      '"Pipeline","Won","USD","2","15.00"',
      '"Pipeline","Won","UGX","1","700.00"',
    ]);
  });
});
