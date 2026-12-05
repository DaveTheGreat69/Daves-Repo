import './style.css';
import { simulate, pick, solveContribution, solveTime, simulateRetirement, splitMonths } from './math.js';
import { validateField } from './validate.js';
import { money, currencySymbol, number, multiple, duration, yearLabel, CURRENCIES } from './format.js';
import { drawStack, drawLines, drawDonut, WHITE, GRAY } from './charts.js';

const STORAGE_KEY = 'compound-calc:v1';
const LIGHT_GRAY = '#a3a3a3';

// ---------- Field definitions ----------
const NUMBER_FIELDS = {
  principal: { kind: 'money', max: 1e9, def: '10,000' },
  contribution: { kind: 'money', max: 1e7, def: '500' },
  rate: { kind: 'percent', max: 50, def: '7' },
  years: { kind: 'int', max: 100, def: '20' },
  months: { kind: 'int', max: 11, def: '0' },
  target: { kind: 'money', max: 1e10, def: '1,000,000' },
  bPrincipal: { kind: 'money', max: 1e9, def: '10,000' },
  bContribution: { kind: 'money', max: 1e7, def: '500' },
  bRate: { kind: 'percent', max: 50, def: '9' },
  bYears: { kind: 'int', max: 100, def: '20' },
  withdrawal: { kind: 'money', max: 1e7, def: '2,000' },
  contribIncrease: { kind: 'percent', max: 50, def: '0' },
  inflation: { kind: 'percent', max: 30, def: '2.5' },
  taxRate: { kind: 'percent', max: 100, def: '0' },
};
const SELECTS = { contribFreq: 'monthly', compoundFreq: 'monthly', currency: 'USD' };
const RADIOS = { timing: 'end', solveFor: 'contribution' };
const CHECKS = { realDollars: false, raiseWithdrawals: true };
const MODES = ['grow', 'goal', 'compare', 'retire', 'simple'];

const FREQ_TEXT = {
  weekly: 'a week',
  biweekly: 'every 2 weeks',
  monthly: 'a month',
  quarterly: 'a quarter',
  yearly: 'a year',
};

const MODE_TEXT = {
  grow: 'See what your savings could grow to.',
  goal: 'Set a target, then find the monthly saving or the time it takes to get there.',
  compare: 'Put two plans side by side to see which comes out ahead.',
  retire: 'Save until you retire, then see how long your money lasts while you withdraw it.',
  simple: 'See why earning interest on your interest makes such a big difference.',
};

const $ = (id) => document.getElementById(id);
const form = $('inputs-panel');
let mode = 'grow';
let lastTable = null;

// ---------- Setup ----------
$('currency').innerHTML = CURRENCIES.map((c) => `<option value="${c.code}">${c.code} · ${c.name}</option>`).join('');

function radio(name) {
  return form.querySelector(`input[name="${name}"]:checked`)?.value ?? RADIOS[name];
}
function setRadio(name, value) {
  const el = form.querySelector(`input[name="${name}"][value="${value}"]`);
  if (el) el.checked = true;
}

function applyState(state = {}) {
  for (const [id, f] of Object.entries(NUMBER_FIELDS)) $(id).value = state.fields?.[id] ?? f.def;
  for (const [id, d] of Object.entries(SELECTS)) {
    const v = state.selects?.[id];
    $(id).value = v && [...$(id).options].some((o) => o.value === v) ? v : d;
  }
  for (const [name, d] of Object.entries(RADIOS)) setRadio(name, state.radios?.[name] ?? d);
  for (const [id, d] of Object.entries(CHECKS)) $(id).checked = state.checks?.[id] ?? d;
  $('more-options').open = !!state.moreOpen;
  setMode(MODES.includes(state.mode) ? state.mode : 'grow', false);
}

function saveState() {
  const state = {
    mode,
    fields: Object.fromEntries(Object.keys(NUMBER_FIELDS).map((id) => [id, $(id).value])),
    selects: Object.fromEntries(Object.keys(SELECTS).map((id) => [id, $(id).value])),
    radios: Object.fromEntries(Object.keys(RADIOS).map((n) => [n, radio(n)])),
    checks: Object.fromEntries(Object.keys(CHECKS).map((id) => [id, $(id).checked])),
    moreOpen: $('more-options').open,
  };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* storage full or disabled: the app still works */
  }
}

function loadState() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
  } catch {
    return {};
  }
}

// ---------- Reading & validating inputs ----------
function fmtFor(kind, currency) {
  if (kind === 'money') return (v) => money(v, currency, v % 1 ? 2 : 0);
  if (kind === 'percent') return (v) => `${number(v, 3)}%`;
  return (v) => String(v);
}

function isFieldActive(id) {
  const input = $(id);
  return !input.closest('[hidden]');
}

function readInputs() {
  const currency = $('currency').value;
  const v = {};
  for (const [id, f] of Object.entries(NUMBER_FIELDS)) {
    const res = validateField($(id).value, {
      max: f.max,
      integer: f.kind === 'int',
      fallback: 0,
      invalidFallback: validateField(f.def).value,
      format: fmtFor(f.kind, currency),
    });
    v[id] = res.value;
    const active = isFieldActive(id);
    showMessage(id, active ? res : { message: '', level: '' });
    // Don't let a problem hide inside the collapsed "More options" panel.
    if (active && res.level === 'error' && $('more-options').contains($(id))) $('more-options').open = true;
  }
  for (const id of Object.keys(SELECTS)) v[id] = $(id).value;
  for (const name of Object.keys(RADIOS)) v[name] = radio(name);
  for (const id of Object.keys(CHECKS)) v[id] = $(id).checked;

  // A friendly nudge when there's no time to grow.
  const usesHorizon = !(mode === 'goal' && v.solveFor === 'time');
  if (usesHorizon && v.years === 0 && v.months === 0 && !$('years-msg').textContent) {
    showMessage('years', { message: 'Add some time so your money can grow.', level: 'note' });
  }
  return v;
}

function showMessage(id, { message, level }) {
  const msg = $(`${id}-msg`);
  if (!msg) return;
  if (msg.textContent !== message) msg.textContent = message;
  msg.className = `msg${level === 'error' ? ' error' : ''}`;
  const input = $(id);
  input.closest('.input-wrap')?.classList.toggle('invalid', level === 'error');
  if (level === 'error') input.setAttribute('aria-invalid', 'true');
  else input.removeAttribute('aria-invalid');
}

function baseParams(v) {
  return {
    principal: v.principal,
    contribution: v.contribution,
    contribFreq: v.contribFreq,
    rate: v.rate,
    years: v.years,
    months: v.months,
    compoundFreq: v.compoundFreq,
    timing: v.timing,
    contribIncrease: v.contribIncrease,
    inflation: v.inflation,
    taxRate: v.taxRate,
  };
}

// ---------- Mode handling ----------
const tabs = [...document.querySelectorAll('#mode-tabs [role="tab"]')];

function setMode(next, focus = false) {
  mode = next;
  for (const t of tabs) {
    const on = t.dataset.mode === mode;
    t.setAttribute('aria-selected', String(on));
    t.tabIndex = on ? 0 : -1;
    if (on && focus) t.focus();
  }
  form.setAttribute('aria-labelledby', `tab-${mode}`);
  $('mode-desc').textContent = MODE_TEXT[mode];
  updateVisibility();
}

function updateVisibility() {
  const solveFor = radio('solveFor');
  for (const el of form.querySelectorAll('[data-modes]')) {
    el.hidden = !el.dataset.modes.split(' ').includes(mode);
  }
  for (const el of form.querySelectorAll('[data-hide-when]')) {
    const cond = el.dataset.hideWhen;
    el.hidden = mode === 'goal' && cond === `solve-${solveFor}`;
  }
  const basicsLegend = form.querySelector('[data-legend-compare]');
  basicsLegend.textContent = mode === 'compare' ? 'Scenario A' : 'The basics';

  const horizon = {
    retire: ['Years until you retire', "How long you'll keep saving before you start withdrawing."],
    compare: ['How long (A)', 'How long the money grows in scenario A.'],
    goal: ['Time to reach your goal', 'How long you have to reach your target.'],
  }[mode] ?? ['How long', "How long you'll let the money grow."];
  $('horizon-label').textContent = horizon[0];
  $('horizon-help').textContent = horizon[1];

  for (const el of document.querySelectorAll('[data-currency-symbol]')) {
    el.textContent = currencySymbol($('currency').value);
  }
}

tabs.forEach((tab, i) => {
  tab.addEventListener('click', () => {
    setMode(tab.dataset.mode);
    schedule();
  });
  tab.addEventListener('keydown', (e) => {
    const keys = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: tabs.length - 1 };
    if (!(e.key in keys)) return;
    e.preventDefault();
    const next = tabs[(keys[e.key] + tabs.length) % tabs.length];
    setMode(next.dataset.mode, true);
    schedule();
  });
});

// ---------- Compute per mode ----------
function horizonText(years, months) {
  return duration(years * 12 + months);
}

function rowsWithStart(view) {
  return [{ year: 0, contributions: view.principal, interest: 0, totalContributions: view.principal, totalInterest: 0, balance: view.principal }, ...view.rows];
}

function standardStats(view, cur) {
  return [
    ['Total contributed', money(view.contributions, cur)],
    ['Interest earned', money(view.interest, cur)],
    ['Growth multiple', multiple(view.multiple)],
  ];
}

function standardTable(view, cur) {
  return {
    headers: ['Year', 'Added', 'Interest', 'Balance'],
    csvHeaders: ['Year', `Contributions (${cur})`, `Interest (${cur})`, `Balance (${cur})`],
    rows: [
      ['Start', view.principal, 0, view.principal],
      ...view.rows.map((r) => [yearLabel(r.year), r.contributions, r.interest, r.balance]),
    ],
  };
}

function standardCharts(view, cur) {
  const rows = view.rows;
  const all = rowsWithStart(view);
  return {
    stack: {
      labels: rows.map((r) => yearLabel(r.year)),
      contributions: rows.map((r) => r.totalContributions),
      interest: rows.map((r) => Math.max(0, r.totalInterest)),
    },
    line: {
      labels: all.map((r) => yearLabel(r.year)),
      series: [
        { label: 'Money put in', data: all.map((r) => r.totalContributions), style: 'dashed' },
        { label: 'Balance', data: all.map((r) => r.balance), style: 'solid', fillTo: 0 },
      ],
    },
    donut: [
      { label: 'Money put in', value: view.contributions, color: WHITE },
      { label: 'Interest earned', value: view.interest, color: GRAY },
    ],
  };
}

function realNote(v) {
  return v.realDollars ? ` Shown in today's money (${number(v.inflation, 2)}% inflation).` : '';
}

function computeGrow(v) {
  const cur = v.currency;
  const view = pick(simulate(baseParams(v)), v.realDollars);
  const share = view.final > 0 ? Math.round((Math.max(0, view.interest) / view.final) * 100) : 0;
  return {
    headline: {
      label: `Your balance after ${horizonText(v.years, v.months)}`,
      value: money(view.final, cur),
      sub: `<strong>${money(view.interest, cur)}</strong> of that is interest, ${share}% of your final balance.${realNote(v)}`,
    },
    peek: ['Final balance', money(view.final, cur)],
    stats: standardStats(view, cur),
    charts: standardCharts(view, cur),
    table: standardTable(view, cur),
  };
}

function computeGoal(v) {
  const cur = v.currency;
  const p = baseParams(v);
  const target = v.target;
  let plan;
  let headline;

  if (v.solveFor === 'contribution') {
    const sol = solveContribution(p, target, v.realDollars);
    plan = { ...p, contribFreq: 'monthly', contribution: sol.contribution ?? 0 };
    const when = horizonText(v.years, v.months);
    if (!sol.possible) {
      headline = {
        label: `To reach ${money(target, cur)}`,
        value: '—',
        sub: 'Add some time under “Time to reach your goal” so we can work this out.',
      };
    } else if (sol.alreadyReached) {
      headline = {
        label: `To reach ${money(target, cur)} in ${when}, save`,
        value: `${money(0, cur)}<small> / month</small>`,
        sub: `Your starting amount gets there on its own.${realNote(v)}`,
      };
    } else {
      const c = sol.contribution;
      headline = {
        label: `To reach ${money(target, cur)} in ${when}, save`,
        value: `${money(c, cur, c < 100 ? 2 : 0)}<small> / month</small>`,
        sub: `Starting with ${money(v.principal, cur)} and earning ${number(v.rate, 2)}% a year.${v.contribIncrease ? ` Raised by ${number(v.contribIncrease, 2)}% each year.` : ''}${realNote(v)}`,
      };
    }
  } else {
    const sol = solveTime(p, target, v.realDollars);
    const months = sol.possible ? sol.months : 1200;
    const { years, months: m } = splitMonths(months);
    plan = { ...p, years, months: m };
    const saving = `${money(v.contribution, cur, v.contribution % 1 ? 2 : 0)} ${FREQ_TEXT[v.contribFreq]}`;
    if (!sol.possible) {
      headline = {
        label: `You'd reach ${money(target, cur)} in`,
        value: 'Over 100 years',
        sub: 'Try a bigger contribution or a higher interest rate.',
      };
    } else if (months === 0) {
      headline = {
        label: `You'd reach ${money(target, cur)} in`,
        value: 'No time at all',
        sub: `You're already there!${realNote(v)}`,
      };
    } else {
      const date = new Date();
      date.setMonth(date.getMonth() + months);
      const whenStr = date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
      headline = {
        label: `You'd reach ${money(target, cur)} in`,
        value: duration(months),
        sub: `Around <strong>${whenStr}</strong>, saving ${saving}.${realNote(v)}`,
      };
    }
  }

  const view = pick(simulate(plan), v.realDollars);
  return {
    headline,
    peek: v.solveFor === 'contribution' ? ['Save monthly', headline.value.replace(/<small>.*<\/small>/, '')] : ['Time needed', headline.value],
    stats: standardStats(view, cur),
    charts: standardCharts(view, cur),
    table: standardTable(view, cur),
  };
}

function computeCompare(v) {
  const cur = v.currency;
  const pA = baseParams(v);
  const pB = { ...pA, principal: v.bPrincipal, contribution: v.bContribution, rate: v.bRate, years: v.bYears };
  const a = pick(simulate(pA), v.realDollars);
  const b = pick(simulate(pB), v.realDollars);
  const diff = b.final - a.final;
  const absDiff = money(Math.abs(diff), cur);
  const verdict =
    Math.abs(diff) < 0.5
      ? 'Both plans end up in the same place.'
      : `Scenario ${diff > 0 ? 'B' : 'A'} ends with <strong>${absDiff} more</strong>.`;

  // Merge the year axes of both scenarios.
  const years = [...new Set([0, ...a.rows.map((r) => r.year), ...b.rows.map((r) => r.year)])].sort((x, y) => x - y);
  const byYear = (view) => {
    const m = new Map([[0, view.principal], ...view.rows.map((r) => [r.year, r.balance])]);
    return years.map((y) => (m.has(y) ? m.get(y) : null));
  };
  const aLine = byYear(a);
  const bLine = byYear(b);

  return {
    headline: {
      versus: [
        ['Scenario A', money(a.final, cur), `${horizonText(v.years, v.months)} at ${number(v.rate, 2)}%`],
        ['Scenario B', money(b.final, cur), `${horizonText(v.bYears, v.months)} at ${number(v.bRate, 2)}%`],
      ],
      sub: `${verdict}${realNote(v)}`,
    },
    peek: [diff >= 0 ? 'B vs A' : 'A vs B', `+${absDiff}`],
    stats: [
      ['Difference', `${diff >= 0 ? '+' : '−'}${absDiff}`],
      ['Interest A', money(a.interest, cur)],
      ['Interest B', money(b.interest, cur)],
    ],
    charts: {
      stack: {
        labels: ['Scenario A', 'Scenario B'],
        contributions: [a.contributions, b.contributions],
        interest: [Math.max(0, a.interest), Math.max(0, b.interest)],
        xTitle: '',
        titleFn: (items) => items[0]?.label ?? '',
      },
      line: {
        labels: years.map(yearLabel),
        series: [
          { label: 'Scenario A', data: aLine, style: 'solid' },
          { label: 'Scenario B', data: bLine, style: 'dashed' },
        ],
      },
    },
    table: {
      headers: ['Year', 'A', 'B', 'B − A'],
      csvHeaders: ['Year', `Scenario A balance (${cur})`, `Scenario B balance (${cur})`, `Difference (${cur})`],
      rows: years.map((y, i) => [
        y === 0 ? 'Start' : yearLabel(y),
        aLine[i],
        bLine[i],
        aLine[i] === null || bLine[i] === null ? null : bLine[i] - aLine[i],
      ]),
    },
  };
}

function computeRetire(v) {
  const cur = v.currency;
  const p = baseParams(v);
  const res = simulateRetirement(p, { withdrawal: v.withdrawal, raiseWithInflation: v.raiseWithdrawals });
  const acc = pick(res.accumulation, v.realDollars);
  const ret = res.retirementRows.map((r) => ({
    year: r.year,
    withdrawals: v.realDollars ? r.real.withdrawals : r.withdrawals,
    interest: v.realDollars ? r.real.interest : r.interest,
    balance: v.realDollars ? r.real.balance : r.balance,
  }));
  const atRetirement = acc.final;
  const withdrawn = v.realDollars ? res.realWithdrawn : res.totalWithdrawn;
  const saved = horizonText(v.years, v.months);

  let headline;
  if (res.depletedAfterMonths !== null) {
    headline = {
      label: 'After you retire, your money lasts',
      value: duration(res.depletedAfterMonths),
      sub: `You'd retire with <strong>${money(atRetirement, cur)}</strong> after ${saved}, then take out ${money(v.withdrawal, cur)} a month${v.raiseWithdrawals ? ', rising with inflation' : ''}.${realNote(v)}`,
    };
  } else {
    const left = ret.at(-1)?.balance ?? atRetirement;
    headline = {
      label: 'After you retire, your money lasts',
      value: `${res.maxYears}+ years`,
      sub: `You'd retire with <strong>${money(atRetirement, cur)}</strong>. Withdrawals never run it dry: ${money(left, cur)} would remain after ${res.maxYears} years.${realNote(v)}`,
    };
  }

  const accAll = rowsWithStart(acc);
  const retireIndex = accAll.length - 1;
  const labels = [...accAll.map((r) => yearLabel(r.year)), ...ret.map((r) => yearLabel(r.year))];
  const balance = [...accAll.map((r) => r.balance), ...ret.map((r) => r.balance)];
  const putIn = [...accAll.map((r) => r.totalContributions), ...ret.map(() => null)];

  return {
    headline,
    peek: ['Money lasts', headline.value],
    stats: [
      ['Balance at retirement', money(atRetirement, cur)],
      ['Total contributed', money(acc.contributions, cur)],
      ['Total withdrawn', money(withdrawn, cur)],
    ],
    charts: {
      stack: {
        labels: acc.rows.map((r) => yearLabel(r.year)),
        contributions: acc.rows.map((r) => r.totalContributions),
        interest: acc.rows.map((r) => Math.max(0, r.totalInterest)),
      },
      line: {
        labels,
        series: [
          { label: 'Money put in', data: putIn, style: 'dashed' },
          { label: 'Balance', data: balance, style: 'solid' },
        ],
        marker: { index: retireIndex, label: 'Retire' },
      },
      donut: [
        { label: 'Money put in', value: acc.contributions, color: WHITE },
        { label: 'Interest earned', value: acc.interest, color: GRAY },
      ],
    },
    table: {
      headers: ['Year', 'In / out', 'Interest', 'Balance'],
      csvHeaders: ['Year', `Added or withdrawn (${cur})`, `Interest (${cur})`, `Balance (${cur})`],
      breakAt: acc.rows.length + 1,
      rows: [
        ['Start', acc.principal, 0, acc.principal],
        ...acc.rows.map((r) => [yearLabel(r.year), r.contributions, r.interest, r.balance]),
        ...ret.map((r) => [yearLabel(r.year), -r.withdrawals, r.interest, r.balance]),
      ],
    },
  };
}

function computeSimple(v) {
  const cur = v.currency;
  const p = baseParams(v);
  const comp = pick(simulate(p), v.realDollars);
  const simp = pick(simulate({ ...p, simple: true }), v.realDollars);
  const extra = comp.final - simp.final;
  const all = rowsWithStart(comp);
  const allS = rowsWithStart(simp);

  return {
    headline: {
      label: `With compound interest, after ${horizonText(v.years, v.months)}`,
      value: money(comp.final, cur),
      sub: `Simple interest would give ${money(simp.final, cur)}. Compounding earns you <strong>${money(extra, cur)} more</strong>.${realNote(v)}`,
    },
    peek: ['Compounding adds', money(extra, cur)],
    stats: [
      ['Total contributed', money(comp.contributions, cur)],
      ['Simple interest', money(simp.interest, cur)],
      ['Compound interest', money(comp.interest, cur)],
    ],
    charts: {
      line: {
        labels: all.map((r) => yearLabel(r.year)),
        series: [
          { label: 'Simple interest', data: allS.map((r) => r.balance), style: 'dashed' },
          { label: 'Compound interest', data: all.map((r) => r.balance), style: 'solid', fillTo: 0 },
          { label: 'Money put in', data: all.map((r) => r.totalContributions), style: 'dotted' },
        ],
      },
      donut: [
        { label: 'Money put in', value: comp.contributions, color: WHITE },
        { label: 'Interest on your money', value: Math.max(0, Math.min(simp.interest, comp.interest)), color: LIGHT_GRAY },
        { label: 'Interest on your interest', value: Math.max(0, comp.interest - simp.interest), color: GRAY },
      ],
    },
    table: {
      headers: ['Year', 'Put in', 'Simple', 'Compound'],
      csvHeaders: ['Year', `Money put in (${cur})`, `Simple interest balance (${cur})`, `Compound interest balance (${cur})`],
      rows: all.map((r, i) => [i === 0 ? 'Start' : yearLabel(r.year), r.totalContributions, allS[i].balance, r.balance]),
    },
  };
}

const COMPUTE = { grow: computeGrow, goal: computeGoal, compare: computeCompare, retire: computeRetire, simple: computeSimple };

const CARD_TEXT = {
  grow: {
    stack: ['Balance over time', 'Each bar is your balance at the end of a year: what you put in, plus interest earned.'],
    line: ['Balance vs. money put in', 'The shaded gap is the interest you earned.'],
    donut: 'Where your final balance comes from',
  },
  goal: {
    stack: ['Your plan, year by year', 'Each bar is your balance at the end of a year: what you put in, plus interest earned.'],
    line: ['Balance vs. money put in', 'The shaded gap is the interest you earned.'],
    donut: 'Where your goal money comes from',
  },
  compare: {
    stack: ['Final balance, side by side', 'What you put in (white) and interest earned (gray) in each scenario.'],
    line: ['Both scenarios over time', 'Solid line is scenario A, dashed line is scenario B.'],
  },
  retire: {
    stack: ['Building up to retirement', 'Your balance at the end of each year before you retire.'],
    line: ['Your balance over your lifetime', 'It grows while you save, then shrinks as you withdraw. The dashed line marks when you retire.'],
    donut: 'What you retire with',
  },
  simple: {
    line: ['Simple vs. compound interest', 'Simple interest only pays on the money you put in. Compound interest also pays on past interest, so the shaded gap keeps widening.'],
    donut: 'Where the compound balance comes from',
  },
};

// ---------- Rendering ----------
function render() {
  updateVisibility();
  const v = readInputs();
  const cur = v.currency;
  const out = COMPUTE[mode](v);

  // Headline
  const h = out.headline;
  $('headline').innerHTML = h.versus
    ? `<div class="versus">${h.versus
        .map(([l, val, note]) => `<div><p class="headline-label">${l}</p><span class="headline-value">${val}</span><p class="headline-sub">${note}</p></div>`)
        .join('')}</div><p class="headline-sub">${h.sub}</p>`
    : `<p class="headline-label">${h.label}</p><span class="headline-value">${h.value}</span><p class="headline-sub">${h.sub}</p>`;

  $('stats').innerHTML = out.stats.map(([dt, dd]) => `<div class="stat"><dt>${dt}</dt><dd>${dd}</dd></div>`).join('');
  $('peek-label').textContent = out.peek[0];
  $('peek-value').innerHTML = out.peek[1];

  // Charts
  const text = CARD_TEXT[mode];
  const c = out.charts;
  toggleCard('card-stack', !!c.stack);
  toggleCard('card-line', !!c.line);
  toggleCard('card-donut', !!c.donut);
  if (c.stack) {
    $('stack-title').textContent = text.stack[0];
    $('stack-help').textContent = text.stack[1];
    drawStack('chart-stack', { ...c.stack, currency: cur });
  }
  if (c.line) {
    $('line-title').textContent = text.line[0];
    $('line-help').textContent = text.line[1];
    drawLines('chart-line', { ...c.line, currency: cur });
  }
  if (c.donut) {
    $('donut-title').textContent = text.donut;
    drawDonut('chart-donut', { parts: c.donut, currency: cur });
    const total = c.donut.reduce((s, p) => s + Math.max(0, p.value), 0);
    $('donut-legend').innerHTML = c.donut
      .map((p) => {
        const pct = total ? Math.round((Math.max(0, p.value) / total) * 100) : 0;
        return `<li><span class="swatch" style="background:${p.color};border-color:${p.color === GRAY ? GRAY : WHITE}"></span><span><span class="lg-value">${money(p.value, cur)}</span><span class="lg-label">${p.label} · ${pct}%</span></span></li>`;
      })
      .join('');
  }

  renderTable(out.table, cur);
  lastTable = out.table;
  scheduleSave();
}

function toggleCard(id, show) {
  $(id).hidden = !show;
}

function renderTable(t, cur) {
  const table = $('year-table');
  table.querySelector('thead').innerHTML = `<tr>${t.headers.map((h) => `<th scope="col">${h}</th>`).join('')}</tr>`;
  const cell = (x) => {
    if (x === null) return '—';
    if (typeof x === 'string') return x;
    return x < -0.005 ? `−${money(-x, cur)}` : money(x, cur);
  };
  table.querySelector('tbody').innerHTML = t.rows
    .map((row, i) => {
      const cls = t.breakAt === i ? ' class="phase-break"' : '';
      return `<tr${cls}>${row.map((x, j) => (j === 0 ? `<th scope="row">${x}</th>` : `<td>${cell(x)}</td>`)).join('')}</tr>`;
    })
    .join('');
  $('table-caption').textContent = `Year-by-year breakdown, amounts in ${cur}${$('realDollars').checked ? " (today's money)" : ''}`;
}

// ---------- CSV ----------
function exportCsv() {
  if (!lastTable) return;
  const esc = (x) => {
    const s = x === null ? '' : typeof x === 'number' ? x.toFixed(2) : String(x);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [lastTable.csvHeaders, ...lastTable.rows].map((r) => r.map(esc).join(','));
  const blob = new Blob([lines.join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `compound-interest-${mode}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------- Events ----------
let frame = 0;
function schedule() {
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(render);
}

let saveTimer = 0;
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveState, 250);
}

form.addEventListener('input', schedule);
form.addEventListener('change', schedule);
form.addEventListener('submit', (e) => e.preventDefault());

// Tidy money fields on blur: "10000" -> "10,000".
form.addEventListener(
  'blur',
  (e) => {
    const el = e.target;
    if (el.dataset?.kind !== 'money') return;
    const res = validateField(el.value, { max: NUMBER_FIELDS[el.id].max });
    if (res.level === '' && el.value.trim() !== '') el.value = number(res.value, 2);
  },
  true,
);

$('more-options').addEventListener('toggle', scheduleSave);
$('table-details').addEventListener('toggle', () => {
  $('table-hint').textContent = $('table-details').open ? 'Tap to collapse' : 'Tap to expand';
});
$('export-csv').addEventListener('click', exportCsv);
$('reset').addEventListener('click', () => {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
  applyState({ mode });
  schedule();
});

// Floating "final balance" pill on phones while the results are off-screen below.
const peek = $('peek');
peek.addEventListener('click', () => {
  $('results').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  $('results').focus({ preventScroll: true });
});
let peekFrame = 0;
function updatePeek() {
  peekFrame = 0;
  // Show only while the headline is still below the bottom of the screen.
  peek.hidden = $('headline').getBoundingClientRect().top < window.innerHeight - 40;
}
const queuePeek = () => {
  if (!peekFrame) peekFrame = requestAnimationFrame(updatePeek);
};
addEventListener('scroll', queuePeek, { passive: true });
addEventListener('resize', queuePeek);

// ---------- Start ----------
applyState(loadState());
render();
updatePeek();
