import React, { useState, useMemo } from 'react';
import { Flame } from 'lucide-react';
import EChart from './EChart';
import { normalizeDateStr } from '../lib/chartUtils';
import { formatNumber } from '../lib/format';

const METRICS = [
  { id: 'installs', label: 'Installs' },
  { id: 'netGrowth', label: 'Net Growth' },
  { id: 'activeDevices', label: 'Active' }
];

export default function ActivityHeatmapCard({ dailyTrends = [] }) {
  const [metric, setMetric] = useState('installs');

  const { option, bestDay, dailyAvg, streakDays, rangeLabel } = useMemo(() => {
    if (!Array.isArray(dailyTrends) || dailyTrends.length === 0) {
      return { option: null, bestDay: null, dailyAvg: 0, streakDays: 0, rangeLabel: '' };
    }

    const sorted = [...dailyTrends]
      .map((d) => ({ ...d, normDate: normalizeDateStr(d.date) }))
      .filter((d) => d.normDate)
      .sort((a, b) => a.normDate.localeCompare(b.normDate));

    if (sorted.length === 0) {
      return { option: null, bestDay: null, dailyAvg: 0, streakDays: 0, rangeLabel: '' };
    }

    const getVal = (d) => {
      if (metric === 'netGrowth') {
        return d.netGrowth ?? ((d.dailyUserInstalls ?? d.dailyInstalls ?? 0) - (d.dailyUserUninstalls ?? d.dailyUninstalls ?? 0));
      }
      if (metric === 'activeDevices') return d.activeDevices ?? 0;
      return d.dailyUserInstalls ?? d.dailyInstalls ?? 0;
    };

    const points = sorted.map((d) => [d.normDate, getVal(d)]);
    const values = points.map((p) => p[1]);
    const minVal = Math.min(...values, 0);
    const maxVal = Math.max(...values, 1);
    const sum = values.reduce((s, v) => s + v, 0);
    const avg = Math.round(sum / values.length);

    let best = points[0];
    for (const p of points) {
      if (p[1] > best[1]) best = p;
    }

    // Current trailing positive/active streak
    let streak = 0;
    for (let i = points.length - 1; i >= 0; i--) {
      if (points[i][1] > 0) streak += 1;
      else break;
    }

    const startDate = sorted[0].normDate;
    const endDate = sorted[sorted.length - 1].normDate;

    // Pad calendar range to at least ~12 weeks when date range is short so grid looks balanced
    const endObj = new Date(`${endDate}T00:00:00Z`);
    const startObj = new Date(`${startDate}T00:00:00Z`);
    const spanDays = Math.round((endObj - startObj) / 86400000);
    let calStart = startDate;
    if (spanDays < 84) {
      const padded = new Date(endObj);
      padded.setUTCDate(padded.getUTCDate() - 84);
      calStart = padded.toISOString().split('T')[0];
    }

    const isDiverging = metric === 'netGrowth' && minVal < 0;
    const colors = isDiverging
      ? ['#ef4444', '#7f1d1d', '#1e293b', '#0284c7', '#00ff88']
      : ['#0f172a', '#0369a1', '#00d2ff', '#00ff88'];

    const opt = {
      tooltip: {
        position: 'top',
        formatter: (p) => {
          const [dt, val] = p.data || [];
          const label = METRICS.find((m) => m.id === metric)?.label || 'Value';
          const prefix = metric === 'netGrowth' && val > 0 ? '+' : '';
          return `<div style="font-weight:700;color:#fff;margin-bottom:2px">${dt}</div>` +
            `<div style="font-size:12px">${label}: <strong style="font-family:monospace;color:#fff">${prefix}${formatNumber(val)}</strong></div>`;
        }
      },
      visualMap: {
        min: isDiverging ? minVal : 0,
        max: maxVal,
        calculable: false,
        orient: 'horizontal',
        right: 12,
        top: 0,
        itemWidth: 10,
        itemHeight: 80,
        text: ['High', 'Low'],
        textStyle: { color: 'rgba(255,255,255,0.45)', fontSize: 10 },
        inRange: { color: colors }
      },
      calendar: {
        top: 34,
        left: 34,
        right: 16,
        bottom: 10,
        cellSize: ['auto', 15],
        range: [calStart, endDate],
        itemStyle: {
          color: 'rgba(255, 255, 255, 0.03)',
          borderWidth: 2,
          borderColor: '#0b1120',
          borderRadius: 3
        },
        splitLine: {
          show: true,
          lineStyle: { color: 'rgba(255,255,255,0.08)', width: 1 }
        },
        yearLabel: { show: false },
        monthLabel: { color: 'rgba(255,255,255,0.55)', fontSize: 10 },
        dayLabel: { color: 'rgba(255,255,255,0.4)', fontSize: 9, firstDay: 0 }
      },
      series: [
        {
          type: 'heatmap',
          coordinateSystem: 'calendar',
          data: points
        }
      ]
    };

    return {
      option: opt,
      bestDay: { date: best[0], value: best[1] },
      dailyAvg: avg,
      streakDays: streak,
      rangeLabel: `${startDate} → ${endDate}`
    };
  }, [dailyTrends, metric]);

  if (!option) return null;

  return (
    <div className="glass-card p-5 sm:p-6 border border-white/10 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
            <Flame size={18} className="text-emerald-400" />
            <span>Daily Activity Heatmap</span>
            <span className="text-[11px] font-mono font-normal text-slate-400 hidden md:inline">
              {rangeLabel}
            </span>
          </h3>
          <p className="text-xs text-slate-400">
            Calendar intensity across days — spot launch spikes, weekend rhythms, and streaks
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-3 bg-white/5 px-3 py-1.5 rounded-xl border border-white/10 text-[11px]">
            <span>
              <span className="text-slate-400">Best: </span>
              <strong className="text-emerald-400 font-mono">{formatNumber(bestDay?.value || 0)}</strong>
              <span className="text-slate-500 ml-1 hidden sm:inline">({bestDay?.date})</span>
            </span>
            <span className="text-white/10">|</span>
            <span>
              <span className="text-slate-400">Avg: </span>
              <strong className="text-white font-mono">{formatNumber(dailyAvg)}</strong>
            </span>
            <span className="text-white/10">|</span>
            <span>
              <span className="text-slate-400">Streak: </span>
              <strong className="text-accent-blue font-mono">{streakDays}d</strong>
            </span>
          </div>

          <div className="flex items-center bg-white/5 p-0.5 rounded-xl border border-white/10 text-[11px]">
            {METRICS.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setMetric(m.id)}
                className={`px-2.5 py-1 rounded-lg font-semibold transition-colors cursor-pointer ${
                  metric === m.id ? 'bg-accent-blue text-slate-950 font-bold' : 'text-slate-400 hover:text-white'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="h-[165px] w-full">
        <EChart option={option} />
      </div>
    </div>
  );
}
