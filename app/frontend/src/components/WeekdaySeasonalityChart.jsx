import React, { useMemo } from 'react';
import { Calendar } from 'lucide-react';
import EChart from './EChart';
import { formatNumber } from '../lib/format';

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export default function WeekdaySeasonalityChart({ weekdayAverages, weekdayUninstallAverages }) {
  const { option, peakDay, weeklyMean } = useMemo(() => {
    if (!weekdayAverages) return { option: null, peakDay: null, weeklyMean: 0 };

    const installVals = DAY_NAMES.map((_, i) => Math.round(weekdayAverages[i] ?? weekdayAverages[String(i)] ?? 0));
    const uninstallVals = weekdayUninstallAverages
      ? DAY_NAMES.map((_, i) => Math.round(weekdayUninstallAverages[i] ?? weekdayUninstallAverages[String(i)] ?? 0))
      : null;

    const maxVal = Math.max(...installVals, 0);
    if (maxVal === 0) return { option: null, peakDay: null, weeklyMean: 0 };

    const peakIdx = installVals.indexOf(maxVal);
    const minVal = Math.min(...installVals);
    const mean = Math.round(installVals.reduce((s, v) => s + v, 0) / 7);

    const opt = {
      grid: { top: 26, left: 10, right: 12, bottom: 10, containLabel: true },
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (params) => {
          if (!params || !params.length) return '';
          const idx = params[0].dataIndex;
          const deltaPct = mean > 0 ? (((installVals[idx] - mean) / mean) * 100).toFixed(1) : '0.0';
          const lines = [
            `<div style="font-weight:700;color:#fff;margin-bottom:3px">${DAY_NAMES[idx]} (${Number(deltaPct) >= 0 ? '+' : ''}${deltaPct}% vs avg)</div>`
          ];
          params.forEach((p) => {
            lines.push(
              `<div style="display:flex;justify-content:space-between;gap:12px;font-size:12px;">` +
              `<span>${p.marker}${p.seriesName}</span><strong style="font-family:monospace;color:#fff">${formatNumber(p.value)}</strong></div>`
            );
          });
          return lines.join('');
        }
      },
      legend: { top: 0, right: 6, textStyle: { color: 'rgba(255,255,255,0.6)', fontSize: 10 } },
      xAxis: {
        type: 'category',
        data: DAY_NAMES,
        axisLabel: { color: 'rgba(255,255,255,0.75)', fontSize: 11, fontWeight: 'bold' }
      },
      yAxis: {
        type: 'value',
        min: 0,
        axisLabel: { color: 'rgba(255,255,255,0.5)', fontSize: 10, formatter: (v) => formatNumber(v) }
      },
      series: [
        {
          name: 'Avg Installs',
          type: 'bar',
          barMaxWidth: 26,
          data: installVals.map((v, i) => ({
            value: v,
            itemStyle: {
              borderRadius: [6, 6, 0, 0],
              color: i === peakIdx
                ? '#00ff88'
                : v === minVal
                  ? 'rgba(148, 163, 184, 0.45)'
                  : 'rgba(0, 210, 255, 0.7)'
            }
          }))
        },
        ...(uninstallVals && uninstallVals.some((v) => v > 0)
          ? [{
              name: 'Avg Uninstalls',
              type: 'bar',
              barMaxWidth: 26,
              data: uninstallVals,
              itemStyle: { color: 'rgba(255, 77, 77, 0.55)', borderRadius: [6, 6, 0, 0] }
            }]
          : [])
      ]
    };

    return { option: opt, peakDay: DAY_NAMES[peakIdx], weeklyMean: mean };
  }, [weekdayAverages, weekdayUninstallAverages]);

  if (!option) return null;

  return (
    <div className="glass-card p-5 border border-white/10">
      <div className="flex items-center justify-between mb-3">
        <div>
          <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
            <Calendar size={15} className="text-emerald-400" />
            <span>Day-of-Week Seasonality</span>
          </h3>
          <p className="text-xs text-slate-400">Average daily volume by weekday (weekly avg: {formatNumber(weeklyMean)}/day)</p>
        </div>
        {peakDay && (
          <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-bold">
            Peak: {peakDay}
          </span>
        )}
      </div>
      <div className="h-[240px]">
        <EChart option={option} />
      </div>
    </div>
  );
}
