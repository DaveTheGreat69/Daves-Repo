// Core compound interest math. Pure functions, no DOM.
// All money values are kept at full precision; rounding happens only for display.

export const CONTRIB_FREQ = { weekly: 52, biweekly: 26, monthly: 12, quarterly: 4, yearly: 1 };
export const COMPOUND_FREQ = { daily: 365, monthly: 12, quarterly: 4, yearly: 1 };

const EPS = 1e-9;

/**
 * Simulate an account over time.
 *
 * Contributions happen once per contribution period (weekly ... yearly). Interest is
 * compounded `compoundFreq` times a year; between compounding dates it grows at the
 * equivalent rate, so mixing frequencies (e.g. weekly deposits, monthly compounding) works.
 *
 * @param {object} p
 * @param {number} p.principal        starting amount
 * @param {number} p.contribution     amount added each contribution period
 * @param {string} p.contribFreq      key of CONTRIB_FREQ
 * @param {number} p.rate             annual interest rate in percent
 * @param {number} p.years
 * @param {number} p.months
 * @param {string} p.compoundFreq     key of COMPOUND_FREQ
 * @param {'start'|'end'} p.timing    contribute at the start or end of each period
 * @param {number} p.contribIncrease  % increase of the contribution each year
 * @param {number} p.inflation        annual inflation in percent (for "today's dollars")
 * @param {number} p.taxRate          % of each year's interest paid as tax
 * @param {boolean} [p.simple]        simple interest: interest only on money you put in
 */
export function simulate(p) {
  const {
    principal = 0,
    contribution = 0,
    contribFreq = 'monthly',
    rate = 0,
    years = 0,
    months = 0,
    compoundFreq = 'monthly',
    timing = 'end',
    contribIncrease = 0,
    inflation = 0,
    taxRate = 0,
    simple = false,
  } = p;

  const f = CONTRIB_FREQ[contribFreq] ?? 12;
  const n = COMPOUND_FREQ[compoundFreq] ?? 12;
  const r = rate / 100;
  const tax = taxRate / 100; // share of each year's interest paid as tax
  const infl = inflation / 100;
  const inc = contribIncrease / 100;
  const T = Math.max(0, years + months / 12);

  const totalPeriods = T * f;
  const fullPeriods = Math.floor(totalPeriods + EPS);
  const remainder = totalPeriods - fullPeriods > EPS ? totalPeriods - fullPeriods : 0;
  const periodCount = fullPeriods + (remainder ? 1 : 0);

  const deflate = (t) => Math.pow(1 + infl, t);

  let balance = principal;
  let totalContrib = principal;
  let realContrib = principal;
  let yearContrib = 0;
  let yearRealContrib = 0;
  let yearInterest = 0;
  let prevRealBalance = principal;
  const rows = [];

  const pushRow = (year) => {
    // Tax is settled once a year (and at the very end) on that year's interest.
    const taxDue = Math.max(0, yearInterest) * tax;
    balance -= taxDue;
    yearInterest -= taxDue;
    const realBalance = balance / deflate(year);
    rows.push({
      year,
      contributions: yearContrib,
      interest: yearInterest,
      totalContributions: totalContrib,
      totalInterest: balance - totalContrib,
      balance,
      real: {
        contributions: yearRealContrib,
        interest: realBalance - prevRealBalance - yearRealContrib,
        totalContributions: realContrib,
        totalInterest: realBalance - realContrib,
        balance: realBalance,
      },
    });
    prevRealBalance = realBalance;
    yearContrib = 0;
    yearRealContrib = 0;
    yearInterest = 0;
  };

  const deposit = (amount, t) => {
    if (!amount) return;
    balance += amount;
    totalContrib += amount;
    yearContrib += amount;
    const real = amount / deflate(t);
    realContrib += real;
    yearRealContrib += real;
  };

  for (let i = 0; i < periodCount; i++) {
    const frac = i < fullPeriods ? 1 : remainder; // share of a full period
    const dt = frac / f; // years
    const tStart = i / f;
    const tEnd = tStart + dt;
    const yearIdx = Math.floor(i / f + EPS);
    const amount = contribution * Math.pow(1 + inc, yearIdx);

    if (timing === 'start') deposit(amount, tStart);

    const interest = simple
      ? totalContrib * r * dt
      : balance * (Math.pow(1 + r / n, n * dt) - 1);
    balance += interest;
    yearInterest += interest;

    // An end-of-period deposit only happens if the whole period fits in the horizon.
    if (timing !== 'start' && frac === 1) deposit(amount, tEnd);

    if (frac === 1 && (i + 1) % f === 0) pushRow((i + 1) / f);
  }
  if (rows.length === 0 || rows[rows.length - 1].year < T - EPS) {
    if (T > EPS) pushRow(T);
  }

  return summarize(rows, principal);
}

function summarize(rows, principal) {
  const last = rows[rows.length - 1];
  const nominal = last
    ? { balance: last.balance, contributions: last.totalContributions, interest: last.totalInterest }
    : { balance: principal, contributions: principal, interest: 0 };
  const real = last
    ? { balance: last.real.balance, contributions: last.real.totalContributions, interest: last.real.totalInterest }
    : nominal;
  const withMultiple = (s) => ({ ...s, multiple: s.contributions > 0 ? s.balance / s.contributions : null });
  return { rows, principal, nominal: withMultiple(nominal), real: withMultiple(real) };
}

/**
 * Flatten a simulation into one set of units: nominal dollars or today's dollars.
 * Returns { rows, final, contributions, interest, multiple, principal }.
 */
export function pick(result, useReal) {
  const s = useReal ? result.real : result.nominal;
  const rows = result.rows.map((r) => {
    const v = useReal ? r.real : r;
    return {
      year: r.year,
      contributions: v.contributions,
      interest: v.interest,
      totalContributions: v.totalContributions,
      totalInterest: v.totalInterest,
      balance: v.balance,
    };
  });
  return {
    rows,
    principal: result.principal,
    final: s.balance,
    contributions: s.contributions,
    interest: s.interest,
    multiple: s.multiple,
  };
}

/** Final balance for the given inputs, in the chosen units. */
export function finalBalance(p, useReal = false) {
  return pick(simulate(p), useReal).final;
}

/**
 * Solve for the monthly contribution needed to reach `target` within p.years/p.months.
 * The balance is linear in the contribution, so two simulations give the exact answer.
 * Returns { contribution, alreadyReached, possible }.
 */
export function solveContribution(p, target, useReal = false) {
  const base = { ...p, contribFreq: 'monthly' };
  const fv0 = finalBalance({ ...base, contribution: 0 }, useReal);
  if (target <= fv0 + EPS) return { contribution: 0, alreadyReached: true, possible: true };
  const fv1 = finalBalance({ ...base, contribution: 1 }, useReal);
  const slope = fv1 - fv0;
  if (slope <= EPS) return { contribution: null, alreadyReached: false, possible: false };
  return { contribution: (target - fv0) / slope, alreadyReached: false, possible: true };
}

/**
 * Solve for the shortest time (whole months) to reach `target`.
 * Balance never shrinks over time (no negative inputs), so a binary search is exact.
 * Returns { months, possible } where months is null if not reachable within maxYears.
 */
export function solveTime(p, target, useReal = false, maxYears = 100) {
  const at = (m) => finalBalance({ ...p, years: Math.floor(m / 12), months: m % 12 }, useReal);
  if (at(0) >= target - EPS) return { months: 0, possible: true };
  let hi = maxYears * 12;
  if (at(hi) < target - EPS) return { months: null, possible: false };
  let lo = 0;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (at(mid) >= target - EPS) hi = mid;
    else lo = mid;
  }
  return { months: hi, possible: true };
}

/**
 * Retirement: grow the money until retirement (p.years/p.months), then withdraw
 * `withdrawal` at the start of every month while the rest keeps earning interest.
 * With raiseWithInflation, the withdrawal grows by the inflation rate every year.
 */
export function simulateRetirement(p, { withdrawal = 0, raiseWithInflation = false, maxYears = 60 } = {}) {
  const accumulation = simulate(p);
  const T = Math.max(0, p.years + p.months / 12);
  const r = (p.rate ?? 0) / 100;
  const n = COMPOUND_FREQ[p.compoundFreq] ?? 12;
  const tax = (p.taxRate ?? 0) / 100;
  const infl = (p.inflation ?? 0) / 100;
  const monthlyGrowth = Math.pow(1 + r / n, n / 12) - 1;

  let balance = accumulation.nominal.balance;
  const balanceAtRetirement = balance;
  let totalWithdrawn = 0;
  let realWithdrawn = 0;
  let depletedAfterMonths = null;
  const rows = [];
  let yW = 0;
  let yI = 0;
  let yRealW = 0;
  let prevReal = balance / Math.pow(1 + infl, T);

  for (let m = 0; m < maxYears * 12; m++) {
    const k = Math.floor(m / 12);
    const t = T + m / 12;
    const want = withdrawal * (raiseWithInflation ? Math.pow(1 + infl, k) : 1);
    const take = Math.min(want, balance);
    balance -= take;
    totalWithdrawn += take;
    yW += take;
    const realTake = take / Math.pow(1 + infl, t);
    realWithdrawn += realTake;
    yRealW += realTake;

    const interest = balance * monthlyGrowth;
    balance += interest;
    yI += interest;

    const depleted = take < want - EPS || balance <= 0.005;
    if (depleted && depletedAfterMonths === null) {
      // If the last withdrawal was only partial, the money ran out during this month.
      depletedAfterMonths = take < want - EPS ? m : m + 1;
      balance = Math.max(0, balance);
    }
    if ((m + 1) % 12 === 0 || depleted) {
      const taxDue = Math.min(balance, Math.max(0, yI) * tax);
      balance -= taxDue;
      yI -= taxDue;
      const year = T + (m + 1) / 12;
      const real = balance / Math.pow(1 + infl, year);
      rows.push({
        year,
        withdrawals: yW,
        interest: yI,
        balance,
        real: { withdrawals: yRealW, interest: real - prevReal + yRealW, balance: real },
      });
      prevReal = real;
      yW = 0;
      yI = 0;
      yRealW = 0;
    }
    if (depleted) break;
  }

  return {
    accumulation,
    retirementRows: rows,
    balanceAtRetirement,
    realBalanceAtRetirement: accumulation.real.balance,
    totalWithdrawn,
    realWithdrawn,
    depletedAfterMonths,
    maxYears,
  };
}

/** Split a month count into { years, months }. */
export function splitMonths(total) {
  return { years: Math.floor(total / 12), months: total % 12 };
}
