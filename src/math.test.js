import { describe, it, expect } from 'vitest';
import {
  simulate,
  pick,
  finalBalance,
  solveContribution,
  solveTime,
  simulateRetirement,
} from './math.js';
import { parseNumber, validateField } from './validate.js';
import { money, duration, yearLabel, multiple } from './format.js';

const base = {
  principal: 0,
  contribution: 0,
  contribFreq: 'monthly',
  rate: 0,
  years: 0,
  months: 0,
  compoundFreq: 'monthly',
  timing: 'end',
  contribIncrease: 0,
  inflation: 0,
  taxRate: 0,
};
const run = (p) => pick(simulate({ ...base, ...p }), false);

describe('simulate: edge cases', () => {
  it('0% interest and 0 contributions keeps the starting amount', () => {
    const r = run({ principal: 5000, years: 10 });
    expect(r.final).toBe(5000);
    expect(r.interest).toBe(0);
    expect(r.contributions).toBe(5000);
    expect(r.multiple).toBe(1);
    expect(r.rows).toHaveLength(10);
  });

  it('0% interest with contributions just adds them up', () => {
    const r = run({ principal: 1000, contribution: 100, years: 2 });
    expect(r.final).toBeCloseTo(1000 + 100 * 24, 9);
    expect(r.interest).toBeCloseTo(0, 9);
  });

  it('everything zero gives zero and no growth multiple', () => {
    const r = run({ years: 5, rate: 7 });
    expect(r.final).toBe(0);
    expect(r.multiple).toBeNull();
  });

  it('0 contributions grows only the starting amount', () => {
    const r = run({ principal: 1000, rate: 10, years: 2, compoundFreq: 'yearly' });
    expect(r.final).toBeCloseTo(1210, 9);
    expect(r.interest).toBeCloseTo(210, 9);
  });

  it('zero time returns the starting amount with no rows', () => {
    const r = run({ principal: 1234, rate: 8 });
    expect(r.final).toBe(1234);
    expect(r.rows).toHaveLength(0);
  });
});

describe('simulate: compounding', () => {
  it('monthly compounding', () => {
    expect(run({ principal: 1000, rate: 12, years: 1 }).final).toBeCloseTo(1000 * 1.01 ** 12, 9);
  });

  it('daily compounding', () => {
    expect(run({ principal: 1000, rate: 5, years: 3, compoundFreq: 'daily' }).final).toBeCloseTo(
      1000 * (1 + 0.05 / 365) ** (365 * 3),
      8,
    );
  });

  it('quarterly compounding with yearly deposits uses the equivalent annual rate', () => {
    const eff = (1 + 0.08 / 4) ** 4;
    const expected = 1000 * eff ** 2 + 500 * eff + 500;
    const r = run({ principal: 1000, contribution: 500, contribFreq: 'yearly', rate: 8, years: 2, compoundFreq: 'quarterly' });
    expect(r.final).toBeCloseTo(expected, 8);
  });

  it('end-of-period contributions match the ordinary annuity formula', () => {
    const i = 0.01;
    const expected = 100 * (((1 + i) ** 12 - 1) / i);
    expect(run({ contribution: 100, rate: 12, years: 1 }).final).toBeCloseTo(expected, 8);
  });

  it('start-of-period contributions match the annuity-due formula', () => {
    const i = 0.01;
    const expected = 100 * (((1 + i) ** 12 - 1) / i) * (1 + i);
    expect(run({ contribution: 100, rate: 12, years: 1, timing: 'start' }).final).toBeCloseTo(expected, 8);
  });

  it('weekly contributions count 52 per year', () => {
    expect(run({ contribution: 10, contribFreq: 'weekly', years: 1 }).final).toBeCloseTo(520, 9);
    expect(run({ contribution: 10, contribFreq: 'biweekly', years: 1 }).final).toBeCloseTo(260, 9);
    expect(run({ contribution: 10, contribFreq: 'quarterly', years: 1 }).final).toBeCloseTo(40, 9);
  });

  it('year rows add up to the totals', () => {
    const r = run({ principal: 2000, contribution: 150, rate: 6.5, years: 7, compoundFreq: 'daily' });
    const sumC = r.rows.reduce((s, x) => s + x.contributions, 0);
    const sumI = r.rows.reduce((s, x) => s + x.interest, 0);
    expect(2000 + sumC).toBeCloseTo(r.contributions, 6);
    expect(sumI).toBeCloseTo(r.interest, 6);
    expect(r.contributions + r.interest).toBeCloseTo(r.final, 6);
  });
});

describe('simulate: options', () => {
  it('handles years plus months, adding a partial final row', () => {
    const r = run({ contribution: 100, years: 1, months: 6 });
    expect(r.final).toBeCloseTo(1800, 9);
    expect(r.rows.map((x) => x.year)).toEqual([1, 1.5]);
  });

  it('months only', () => {
    expect(run({ principal: 1000, rate: 12, months: 3 }).final).toBeCloseTo(1000 * 1.01 ** 3, 9);
  });

  it('raises contributions each year', () => {
    const r = run({ contribution: 1000, contribFreq: 'yearly', years: 3, contribIncrease: 10 });
    expect(r.final).toBeCloseTo(1000 + 1100 + 1210, 9);
  });

  it('takes tax out of interest', () => {
    const r = run({ principal: 1000, rate: 10, years: 1, compoundFreq: 'yearly', taxRate: 25 });
    expect(r.final).toBeCloseTo(1075, 9);
  });

  it('shows results in today\'s dollars', () => {
    const sim = simulate({ ...base, principal: 1000, years: 2, inflation: 10 });
    const real = pick(sim, true);
    expect(real.final).toBeCloseTo(1000 / 1.21, 9);
    expect(real.contributions).toBe(1000);
    expect(real.interest).toBeCloseTo(1000 / 1.21 - 1000, 9);
    expect(pick(sim, false).final).toBe(1000);
  });

  it('simple interest only earns on money put in', () => {
    const r = run({ principal: 1000, rate: 10, years: 3, simple: true });
    expect(r.final).toBeCloseTo(1300, 9);
  });

  it('compound beats simple for positive rates', () => {
    const p = { principal: 1000, contribution: 100, rate: 7, years: 20 };
    expect(run(p).final).toBeGreaterThan(run({ ...p, simple: true }).final);
  });
});

describe('solveContribution', () => {
  it('finds the monthly amount that hits the target exactly', () => {
    const p = { ...base, principal: 5000, rate: 6, years: 15 };
    const { contribution, possible } = solveContribution(p, 250000);
    expect(possible).toBe(true);
    expect(finalBalance({ ...p, contribution })).toBeCloseTo(250000, 4);
  });

  it('returns 0 when the starting amount already gets there', () => {
    const r = solveContribution({ ...base, principal: 100000, rate: 7, years: 30 }, 50000);
    expect(r.contribution).toBe(0);
    expect(r.alreadyReached).toBe(true);
  });

  it('is impossible with no time', () => {
    expect(solveContribution({ ...base, principal: 10 }, 1000).possible).toBe(false);
  });

  it('works at 0% interest', () => {
    const r = solveContribution({ ...base, years: 10 }, 12000);
    expect(r.contribution).toBeCloseTo(100, 9);
  });
});

describe('solveTime', () => {
  it('finds whole months at 0% interest', () => {
    expect(solveTime({ ...base, contribution: 100 }, 1200).months).toBe(12);
    expect(solveTime({ ...base, contribution: 100 }, 1250).months).toBe(13);
  });

  it('is 0 when already there', () => {
    expect(solveTime({ ...base, principal: 2000 }, 1000).months).toBe(0);
  });

  it('is not possible when nothing grows', () => {
    const r = solveTime({ ...base, principal: 100 }, 1000);
    expect(r.possible).toBe(false);
    expect(r.months).toBeNull();
  });

  it('doubling at 12% monthly takes about 70 months', () => {
    // ln 2 / ln 1.01 = 69.66
    expect(solveTime({ ...base, principal: 1000, rate: 12 }, 2000).months).toBe(70);
  });
});

describe('simulateRetirement', () => {
  it('runs out on schedule at 0% interest', () => {
    const r = simulateRetirement({ ...base, principal: 12000 }, { withdrawal: 1000 });
    expect(r.depletedAfterMonths).toBe(12);
    expect(r.totalWithdrawn).toBeCloseTo(12000, 9);
  });

  it('counts a partial last withdrawal', () => {
    const r = simulateRetirement({ ...base, principal: 2500 }, { withdrawal: 1000 });
    expect(r.depletedAfterMonths).toBe(2);
    expect(r.totalWithdrawn).toBeCloseTo(2500, 9);
  });

  it('lasts forever when withdrawals are below the interest', () => {
    const r = simulateRetirement(
      { ...base, principal: 1_000_000, rate: 6, compoundFreq: 'monthly' },
      { withdrawal: 1000, maxYears: 30 },
    );
    expect(r.depletedAfterMonths).toBeNull();
    expect(r.retirementRows).toHaveLength(30);
    expect(r.retirementRows.at(-1).balance).toBeGreaterThan(1_000_000);
  });

  it('builds up first, then withdraws', () => {
    const r = simulateRetirement({ ...base, contribution: 1000, years: 1 }, { withdrawal: 500 });
    expect(r.balanceAtRetirement).toBeCloseTo(12000, 9);
    expect(r.depletedAfterMonths).toBe(24);
    expect(r.retirementRows[0].year).toBe(2);
  });

  it('raises withdrawals with inflation', () => {
    const flat = simulateRetirement({ ...base, principal: 50000 }, { withdrawal: 1000, raiseWithInflation: false });
    const raised = simulateRetirement({ ...base, principal: 50000, inflation: 5 }, { withdrawal: 1000, raiseWithInflation: true });
    expect(raised.depletedAfterMonths).toBeLessThan(flat.depletedAfterMonths);
  });
});

describe('validation', () => {
  it('parses friendly number formats', () => {
    expect(parseNumber('1,234.50')).toBe(1234.5);
    expect(parseNumber(' $2,000 ')).toBe(2000);
    expect(parseNumber('7%')).toBe(7);
    expect(parseNumber('.5')).toBe(0.5);
    expect(parseNumber('')).toBeNull();
    expect(Number.isNaN(parseNumber('abc'))).toBe(true);
    expect(Number.isNaN(parseNumber('1.2.3'))).toBe(true);
  });

  it('treats empty as the fallback with a note', () => {
    expect(validateField('', { fallback: 0 })).toMatchObject({ value: 0, level: 'note' });
  });

  it('rejects negatives', () => {
    expect(validateField('-5')).toMatchObject({ value: 0, level: 'error' });
  });

  it('rejects text', () => {
    expect(validateField('ten', { fallback: 3 })).toMatchObject({ value: 3, level: 'error' });
  });

  it('caps absurd values', () => {
    const r = validateField('1e99', { max: 100 });
    expect(r.level).toBe('error'); // "1e99" is not plain number notation
    expect(validateField('5000', { max: 100 })).toMatchObject({ value: 100, level: 'note' });
  });

  it('rounds where whole numbers are needed', () => {
    expect(validateField('2.6', { integer: true, max: 11 })).toMatchObject({ value: 3, level: 'note' });
  });

  it('accepts good values silently', () => {
    expect(validateField('7.25', { max: 50 })).toEqual({ value: 7.25, message: '', level: '' });
  });
});

describe('formatting', () => {
  it('formats money with commas and rounds only for display', () => {
    expect(money(1234567.891, 'USD')).toBe('$1,234,568');
    expect(money(1234567.891, 'USD', 2)).toBe('$1,234,567.89');
    expect(money(-0.0001, 'USD')).toBe('$0');
    expect(money(1000, 'EUR')).toBe('€1,000');
  });

  it('formats durations and year labels', () => {
    expect(duration(0)).toBe('0 months');
    expect(duration(13)).toBe('1 year 1 month');
    expect(duration(240)).toBe('20 years');
    expect(yearLabel(3)).toBe('3');
    expect(yearLabel(2.5)).toBe('2y 6m');
    expect(multiple(2.456)).toBe('2.46×');
    expect(multiple(null)).toBe('—');
  });
});

describe('validation fallbacks', () => {
  it('uses the invalid fallback for text but 0 for empty', () => {
    expect(validateField('abc', { fallback: 0, invalidFallback: 7 }).value).toBe(7);
    expect(validateField('', { fallback: 0, invalidFallback: 7 }).value).toBe(0);
  });
});
