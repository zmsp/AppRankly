import React, { useMemo } from 'react';
import { ShieldCheck } from 'lucide-react';
import EChart from './EChart';
import { formatShortDate, normalizeDateStr } from '../lib/chartUtils';

export default function VitalsStabilityChart({ dailyTrends = [] }) {
  const vitalsPoints = useMemo(() => {
    return (dailyTrends || []).filter(
      (d) => (d.crashRate !== undefined && d.crashRate !== null) || (d.anrRate !== undefined && d.anrRate !== null)
    );
  }, [dailyTrends]);

  const option = useMemo(() => {
    if (!vitalsPoints.length) return null;

    const rawDates = vitalsPoints.map((d) => normalizeDateStr(d.date));
    return {
      grid: { top: 28, left: 10, right: 14, bottom: 12, containLabel: true },
      tooltip: {
        trigger: 'axis',
        formatter: (params) => {
          if (!params || !params.length) return '';
          const idx = params[0].dataIndex;
          const lines = [`<div style="font-weight:700;color:#fff;margin-bottom:3px">${rawDates[idx] || params[0].axisValue}</div>`];
          params.forEach((p) => {
            if (p.value === null || p.value === undefined) return;
            lines.push(
              `<div style="display:flex;justify-content:space-between;gap:12px;font-size:12px;">` +
              `<span>${p.marker}${p.seriesName}</span><strong style="font-family:monospace;color:#fff">${Number(p.value).toFixed(2)}%</strong></div>`
            );
          });
          return lines.join('');
        }
      },
      legend: { top: 0, right: 6, textStyle: { color: 'rgba(255,255,255,0.65)', fontSize: 10 } },
      xAxis: {
        type: 'category',
        boundaryGap: false,
        data: vitalsPoints.map((d) => formatShortDate(d.date)),
        axisLabel: { color: 'rgba(255,255,255,0.55)', fontSize: 10 }
      },
      yAxis: {
        type: 'value',
        min: 0,
        axisLabel: { color: 'rgba(255,255,255,0.55)', fontSize: 10, formatter: '{value}%' }
      },
      dataZoom: [{ type: 'inside' }],
      series: [
        {
          name: 'Crash Rate',
          type: 'line',
          smooth: 0.3,
          showSymbol: false,
          data: vitalsPoints.map((d) => d.crashRate ?? null),
          lineStyle: { color: '#ff4d4d', width: 2.5 },
          itemStyle: { color: '#ff4d4d' }
        },
        {
          name: 'ANR Rate',
          type: 'line',
          smooth: 0.3,
          showSymbol: false,
          data: vitalsPoints.map((d) => d.anrRate ?? null),
          lineStyle: { color: '#fbbf24', width: 2, type: 'dashed' },
          itemStyle: { color: '#fbbf24' }
        }
      ]
    };
  }, [vitalsPoints]);

  if (!option) return null;

  return (
    <div className="glass-card p-5 border border-white/10">
      <div className="mb-3">
        <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
          <ShieldCheck size={15} className="text-rose-400" />
          <span>Android Vitals (Crash & ANR Rate)</span>
        </h3>
        <p className="text-xs text-slate-400">Daily crash and ANR percentages from Play vitals reports</p>
      </div>
      <div className="h-[240px]">
        <EChart option={option} />
      </div>
    </div>
  );
}
