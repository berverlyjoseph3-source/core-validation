import { describe, expect, it } from 'vitest';
import { openPipeline } from './Dashboard';

describe('open pipeline', () => {
  it('leaves out closed deals and never adds currencies together', () => {
    const row = (stage: string, currency: string, valueCents: number) => ({ stage, currency, valueCents, count: 1 });
    expect(openPipeline([row('PROPOSAL', 'USD', 150000), row('QUALIFIED', 'USD', 50000), row('WON', 'USD', 999), row('LOST', 'USD', 999), row('PROPOSAL', 'UGX', 7000000)]))
      .toBe('USD 2,000 · UGX 70,000');
    expect(openPipeline([])).toBe('—');
  });
});
