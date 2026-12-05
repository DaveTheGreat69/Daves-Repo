// Chart.js, styled strictly black and white.
import {
  Chart,
  BarController,
  BarElement,
  LineController,
  LineElement,
  PointElement,
  DoughnutController,
  ArcElement,
  CategoryScale,
  LinearScale,
  Tooltip,
  Legend,
  Filler,
} from 'chart.js';
import { money, moneyCompact } from './format.js';

Chart.register(
  BarController,
  BarElement,
  LineController,
  LineElement,
  PointElement,
  DoughnutController,
  ArcElement,
  CategoryScale,
  LinearScale,
  Tooltip,
  Legend,
  Filler,
);

export const WHITE = '#ffffff';
export const GRAY = '#6b6b6b';
export const DARK = '#3a3a3a';
const MUTED = '#a3a3a3';
const GRID = '#1f1f1f';
const SHADE = 'rgba(255, 255, 255, 0.12)';

Chart.defaults.color = MUTED;
Chart.defaults.borderColor = GRID;
Chart.defaults.font.family = getComputedStyle(document.documentElement).getPropertyValue('--font') || 'system-ui, sans-serif';
Chart.defaults.font.size = 12;
Chart.defaults.animation = false;
Chart.defaults.maintainAspectRatio = false;
Chart.defaults.responsive = true;

// Dashed vertical line, e.g. "you retire here".
const markerPlugin = {
  id: 'marker',
  afterDatasetsDraw(chart, _args, opts) {
    if (opts?.index === undefined || opts.index === null) return;
    const x = chart.scales.x.getPixelForValue(opts.index);
    const { top, bottom } = chart.chartArea;
    const { ctx } = chart;
    ctx.save();
    ctx.strokeStyle = MUTED;
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, top);
    ctx.lineTo(x, bottom);
    ctx.stroke();
    if (opts.label) {
      ctx.setLineDash([]);
      ctx.fillStyle = WHITE;
      ctx.font = `600 11px ${Chart.defaults.font.family}`;
      const w = ctx.measureText(opts.label).width;
      const left = x + 6 + w > chart.chartArea.right ? x - 6 - w : x + 6;
      ctx.fillText(opts.label, left, top + 12);
    }
    ctx.restore();
  },
};
Chart.register(markerPlugin);

const instances = new Map();

function draw(canvasId, config) {
  const existing = instances.get(canvasId);
  if (existing && existing.config.type === config.type) {
    existing.data = config.data;
    existing.options = config.options;
    existing.update();
    return existing;
  }
  existing?.destroy();
  const chart = new Chart(document.getElementById(canvasId), config);
  instances.set(canvasId, chart);
  return chart;
}

function tooltip(currency, extra = {}) {
  return {
    backgroundColor: '#000',
    borderColor: WHITE,
    borderWidth: 1,
    titleColor: WHITE,
    bodyColor: WHITE,
    footerColor: WHITE,
    padding: 12,
    cornerRadius: 6,
    boxPadding: 4,
    usePointStyle: true,
    titleFont: { weight: '600' },
    footerFont: { weight: '600' },
    callbacks: {
      title: (items) => (items[0] ? `Year ${items[0].label}` : ''),
      label: (item) => (item.raw === null ? null : ` ${item.dataset.label}: ${money(item.raw, currency, 2)}`),
      labelColor: (item) => ({
        borderColor: item.dataset.borderColor === 'transparent' ? WHITE : item.dataset.borderColor || WHITE,
        backgroundColor: item.dataset.legendFill || item.dataset.backgroundColor || WHITE,
      }),
      ...extra,
    },
  };
}

function scales(currency, { stacked = false, xTitle = 'Year' } = {}) {
  return {
    x: {
      stacked,
      grid: { display: false },
      border: { color: '#5c5c5c' },
      title: { display: !!xTitle, text: xTitle, color: MUTED },
      ticks: { maxRotation: 0, autoSkip: true, autoSkipPadding: 12 },
    },
    y: {
      stacked,
      beginAtZero: true,
      border: { display: false },
      grid: { color: GRID },
      ticks: { callback: (v) => moneyCompact(v, currency), maxTicksLimit: 6 },
    },
  };
}

const legend = {
  position: 'bottom',
  align: 'start',
  labels: {
    color: WHITE,
    boxWidth: 12,
    boxHeight: 12,
    padding: 16,
    usePointStyle: false,
    generateLabels(chart) {
      return chart.data.datasets.map((ds, i) => ({
        text: ds.label,
        fillStyle: ds.legendFill ?? ds.backgroundColor,
        strokeStyle: ds.borderColor === 'transparent' ? ds.backgroundColor : ds.borderColor,
        lineWidth: 1,
        lineDash: ds.borderDash,
        hidden: !chart.isDatasetVisible(i),
        datasetIndex: i,
        fontColor: WHITE,
      }));
    },
  },
};

const interaction = { mode: 'index', intersect: false };

/** Stacked bars: money put in (white) and interest (gray) per label. */
export function drawStack(canvasId, { labels, contributions, interest, currency, xTitle = 'Year', titleFn }) {
  return draw(canvasId, {
    type: 'bar',
    data: {
      labels,
      datasets: [
        { label: 'Money put in', data: contributions, backgroundColor: WHITE, borderColor: WHITE, borderWidth: 0 },
        { label: 'Interest earned', data: interest, backgroundColor: GRAY, borderColor: GRAY, borderWidth: 0 },
      ],
    },
    options: {
      interaction,
      datasets: { bar: { categoryPercentage: 0.8, barPercentage: 0.9, maxBarThickness: 48 } },
      scales: scales(currency, { stacked: true, xTitle }),
      plugins: {
        legend,
        tooltip: tooltip(currency, {
          ...(titleFn ? { title: titleFn } : {}),
          footer: (items) => `Balance: ${money(items.reduce((s, i) => s + (i.raw ?? 0), 0), currency, 2)}`,
        }),
      },
    },
  });
}

/**
 * Lines. series: [{ label, data, style: 'solid'|'dashed'|'dotted'|'faint', fillTo? }]
 * fillTo: index of another series to shade the gap against.
 */
export function drawLines(canvasId, { labels, series, currency, marker }) {
  const styles = {
    solid: { borderColor: WHITE, borderWidth: 2.5 },
    dashed: { borderColor: MUTED, borderWidth: 2, borderDash: [6, 4] },
    dotted: { borderColor: GRAY, borderWidth: 2, borderDash: [2, 3] },
  };
  return draw(canvasId, {
    type: 'line',
    data: {
      labels,
      datasets: series.map((s) => ({
        label: s.label,
        data: s.data,
        ...styles[s.style || 'solid'],
        backgroundColor: s.fillTo !== undefined ? SHADE : 'transparent',
        legendFill: s.fillTo !== undefined ? SHADE : '#000',
        fill: s.fillTo !== undefined ? { target: s.fillTo } : false,
        pointRadius: 0,
        pointHoverRadius: 5,
        pointHitRadius: 12,
        pointHoverBackgroundColor: '#000',
        pointHoverBorderColor: WHITE,
        pointHoverBorderWidth: 2,
        tension: 0,
        spanGaps: false,
      })),
    },
    options: {
      interaction,
      scales: scales(currency),
      plugins: { legend, tooltip: tooltip(currency), marker: marker ?? {} },
    },
  });
}

/** Donut. parts: [{ label, value, color }] */
export function drawDonut(canvasId, { parts, currency }) {
  return draw(canvasId, {
    type: 'doughnut',
    data: {
      labels: parts.map((p) => p.label),
      datasets: [
        {
          label: 'Share',
          data: parts.map((p) => Math.max(0, p.value)),
          backgroundColor: parts.map((p) => p.color),
          borderColor: '#000',
          borderWidth: 2,
          hoverOffset: 4,
        },
      ],
    },
    options: {
      cutout: '62%',
      plugins: {
        legend: { display: false },
        tooltip: tooltip(currency, {
          title: () => '',
          label: (item) => {
            const total = item.dataset.data.reduce((s, v) => s + v, 0);
            const pct = total ? Math.round((item.raw / total) * 100) : 0;
            return ` ${item.label}: ${money(item.raw, currency, 2)} (${pct}%)`;
          },
          labelColor: (item) => ({ borderColor: WHITE, backgroundColor: item.dataset.backgroundColor[item.dataIndex] }),
        }),
      },
    },
  });
}
