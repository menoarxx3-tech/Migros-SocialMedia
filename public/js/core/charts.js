// Chart.js wrapper: theme-aware colours, crosshair tooltips, and a table view for every chart.
import { $, fmt, html, put, t } from './core.js';
import { empty } from './ui.js';

const reg = new Map();
const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
export const color = (i) => css(i === 'muted' ? '--muted-series' : i === 'good' ? '--good' : i === 'bad' ? '--bad' : `--s${i}`);
const alpha = (c, a) => c + Math.round(a * 255).toString(16).padStart(2, '0');

const crosshair = { id: 'crosshair', afterDatasetsDraw(c) { const a = c.tooltip?.getActiveElements?.(); if (c.config.type !== 'line' || !a?.length) return; const { ctx, chartArea: r } = c; ctx.save(); ctx.strokeStyle = css('--ink-3'); ctx.lineWidth = 1; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(a[0].element.x, r.top); ctx.lineTo(a[0].element.x, r.bottom); ctx.stroke(); ctx.restore(); } };
const centre = { id: 'centre', afterDraw(c) { const x = c.options.plugins.centre; if (!x?.text) return; const { ctx, chartArea: r } = c; ctx.save(); ctx.textAlign = 'center'; ctx.fillStyle = css('--ink'); ctx.font = '680 19px Inter, sans-serif'; const mx = (r.left + r.right) / 2; const my = (r.top + r.bottom) / 2; ctx.fillText(x.text, mx, my + 2); ctx.fillStyle = css('--ink-2'); ctx.font = '500 11px Inter, sans-serif'; ctx.fillText(x.label || '', mx, my + 20); ctx.restore(); } };
window.Chart.register(crosshair, centre);
window.Chart.defaults.font.family = 'Inter, "Segoe UI", sans-serif'; window.Chart.defaults.font.size = 11.5; window.Chart.defaults.maintainAspectRatio = false;

/**
 * chart('id', { type:'line'|'bar'|'donut', labels, series:[{name,data,color,dash,fill,colors,hidden}], fmt, horizontal, stacked, centre, note })
 * One value axis only; measures with different units go in separate charts.
 */
export function chart(id, o) {
  const box = document.getElementById(id); if (!box) return;
  reg.get(id)?.inst?.destroy(); reg.set(id, { o, table: reg.get(id)?.table || false, inst: null });
  draw(id);
}
function draw(id) {
  const r = reg.get(id); const { o } = r; const box = document.getElementById(id); r.inst?.destroy(); r.inst = null; box.classList.remove('chart-table');
  if (!o.labels.length || o.series.every((s) => s.data.every((v) => !v))) { put(box, empty('chart-column', t('No data in this period.'), o.emptyText || t('Choose another period or import data.'))); return; }
  if (r.table) { box.classList.add('chart-table'); put(box, html`<table class="table"><thead><tr><th></th>${o.series.filter((s) => !s.skipTable).map((s) => html`<th class="r">${s.name}</th>`)}</tr></thead><tbody>${o.labels.map((l, i) => html`<tr><td>${l}</td>${o.series.filter((s) => !s.skipTable).map((s) => html`<td class="r">${s.data[i] === null || s.data[i] === undefined ? '–' : fmt[o.fmt || 'num'](s.data[i])}</td>`)}</tr>`)}</tbody></table>`); return; }
  put(box, html`<canvas role="img" aria-label="${o.series.map((s) => s.name).join(', ')}"></canvas>`);
  const ink = css('--ink-2'); const grid = css('--grid'); const surf = css('--surface'); const f = fmt[o.fmt || 'num']; const line = o.type === 'line'; const donut = o.type === 'donut'; const few = o.labels.length < 3;
  const datasets = o.series.map((s, i) => {
    const c = color(s.color || i + 1);
    if (donut) return { label: s.name, data: s.data, backgroundColor: s.data.map((_, k) => (k > 5 ? color('muted') : color(k + 1))), borderColor: surf, borderWidth: 2, hoverOffset: 4 };
    if (line) return { label: s.name, data: s.data, borderColor: c, backgroundColor: (x) => { if (!s.fill || !x.chart.chartArea) return s.fill ? alpha(c, 0.12) : c; if (s.fill !== true) return alpha(c, 0.14); const g = x.chart.ctx.createLinearGradient(0, x.chart.chartArea.top, 0, x.chart.chartArea.bottom); g.addColorStop(0, alpha(c, 0.28)); g.addColorStop(1, alpha(c, 0)); return g; }, fill: s.fill || false, borderWidth: s.noLine ? 0 : 2, borderDash: s.dash ? [5, 4] : [], pointRadius: few ? 4 : 0, pointHoverRadius: 5, pointHoverBorderWidth: 2, pointHoverBorderColor: surf, pointBackgroundColor: c, tension: 0.3, spanGaps: true };
    return { label: s.name, data: s.data, backgroundColor: s.colors ? s.colors.map(color) : c, borderRadius: 4, borderSkipped: 'start', borderWidth: o.stacked ? { top: 2 } : 0, borderColor: surf, maxBarThickness: o.horizontal ? 18 : 26, categoryPercentage: 0.72, barPercentage: 0.9 };
  });
  const val = { beginAtZero: o.zero !== false, grid: { color: grid, drawTicks: false }, border: { display: false }, stacked: !!o.stacked, ticks: { color: ink, padding: 8, maxTicksLimit: 6, callback: (v) => (o.fmt === 'money' ? fmt.short(v) : o.fmt === 'pct' || o.fmt === 'share' ? `${fmt.short(v)}%` : fmt.short(v)) } };
  const cat = { grid: { display: false }, border: { color: grid }, stacked: !!o.stacked, ticks: { color: ink, maxRotation: 0, autoSkip: !o.horizontal, maxTicksLimit: o.horizontal ? 30 : 9, callback(v) { const l = String(this.getLabelForValue(v)); return o.horizontal && l.length > 22 ? `${l.slice(0, 21)}…` : l; } } };
  r.inst = new window.Chart($('canvas', box), {
    type: donut ? 'doughnut' : o.type, data: { labels: o.labels, datasets },
    options: {
      animation: { duration: 350 }, cutout: '70%', indexAxis: o.horizontal ? 'y' : 'x', interaction: { mode: donut ? 'nearest' : 'index', axis: o.horizontal ? 'y' : 'x', intersect: donut },
      scales: donut ? {} : { [o.horizontal ? 'x' : 'y']: val, [o.horizontal ? 'y' : 'x']: cat },
      plugins: {
        centre: o.centre || {}, legend: { display: donut || o.series.filter((s) => !s.skipLegend).length > 1, position: donut ? 'right' : 'top', align: donut ? 'center' : 'end', labels: { color: ink, usePointStyle: true, pointStyle: donut ? 'circle' : line ? 'line' : 'rectRounded', boxWidth: line ? 22 : 8, boxHeight: 8, padding: 12, filter: (l) => donut || !o.series[l.datasetIndex]?.skipLegend } },
        tooltip: { backgroundColor: css('--surface-3'), titleColor: css('--ink'), bodyColor: css('--ink'), borderColor: css('--border-strong'), borderWidth: 1, padding: 10, cornerRadius: 9, usePointStyle: true, boxPadding: 4, filter: (i) => !o.series[i.datasetIndex]?.skipLegend, callbacks: { label: (i) => { const v = donut ? i.parsed : o.horizontal ? i.parsed.x : i.parsed.y; const tot = donut && i.dataset.data.reduce((a, b) => a + b, 0); return ` ${donut ? i.label : i.dataset.label}: ${f(v)}${donut ? ` (${fmt.share((v / tot) * 100)})` : ''}`; }, afterBody: o.note ? (i) => o.note(i[0].dataIndex) : undefined } },
      },
    },
  });
}
document.addEventListener('click', (e) => { const b = e.target.closest('[data-chart-table]'); const r = b && reg.get(b.dataset.chartTable); if (!r) return; r.table = !r.table; b.classList.toggle('show', r.table); draw(b.dataset.chartTable); });
export const repaint = () => reg.forEach((_, id) => { if (document.getElementById(id)) draw(id); });
document.addEventListener('themechange', repaint);
