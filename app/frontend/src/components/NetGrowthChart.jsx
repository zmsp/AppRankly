import React, { useMemo } from 'react';
import EChart from './EChart';
import { formatShortDate, normalizeDateStr, computeMovingAverage } from '../lib/chartUtils';
import { formatNumber } from '../lib/format';

export default function NetGrowthChart({ data = [], group = 'dashboard-grid', showCumulative = true }) {
  const option = useMemo(() => {
    if (!data || data.length === 0) return null;

    const rawDates = data.map((d) => normalizeDateStr(d.date));
    const labels = data.map((d) => formatShortDate(d.date));
    const values = data.map((d) => d.netGrowth ?? ((d.dailyUserInstalls ?? d.dailyInstalls ?? 0) - (d.dailyUserUninstalls ?? d.dailyUninstalls ?? 0)));

    let running = 0;
    const cumulative = values.map((v) => {
      running += v || 0;
      return running;
    });
    const ma7 = computeMovingAverage(values, 7);

    const series = [
      {
        name: 'Net Growth',
        type: 'bar',
        yAxisIndex: 0,
        data: values.map((v) => ({
          value: v,
          itemStyle: {
            color: v >= 0 ? 'rgba(0, 255, 136, 0.55)' : 'rgba(255, 77, 77, 0.55)',
            borderColor: v >= 0 ? '#00ff88' : '#ff4d4d',
            borderWidth: 1,
            borderRadius: v >= 0 ? [3, 3, 0, 0] : [0, 0, 3, 3]
          }
        })),
        markLine: {
          silent: true,
          symbol: 'none',
          lineStyle: { color: 'rgba(255,255,255,0.25)', width: 1 },
          label: { show: false },
          data: [{ yAxis: 0 }]
        }
      },
      {
        name: '7d Avg',
        type: 'line',
        yAxisIndex: 0,
        smooth: 0.35,
        showSymbol: false,
        data: ma7,
        lineStyle: { color: '#38bdf8', width: 1.6, type: 'dotted' },
        itemStyle: { color: '#38bdf8' }
      }
    ];

    if (showCumulative) {
      series.push({
        name: 'Cumulative',
        type: 'line',
        yAxisIndex: 1,
        smooth: 0.35,
        showSymbol: false,
        data: cumulative,
        lineStyle: { color: '#fbbf24', width: 2 },
        itemStyle: { color: '#fbbf24' }
      });
    }

    return {
      grid: { top: 24, left: 8, right: showCumulative ? 12 : 8, bottom: 8, containLabel: true },
      tooltip: {
        trigger: 'axis',
        formatter: (params) => {
          if (!params || !params.length) return '';
          const idx = params[0].dataIndex;
          const lines = [`<div style="font-weight:700;margin-bottom:4px;color:#fff">${rawDates[idx] || params[0].axisValue}</div>`];
          params.forEach((p) => {
            if (p.value === null || p.value === undefined) return;
            const prefix = p.seriesName === 'Net Growth' && p.value > 0 ? '+' : '';
            lines.push(
              `<div style="display:flex;justify-content:space-between;gap:12px;font-size:12px;">` +
              `<span>${p.marker}${p.seriesName}</span>` +
              `<strong style="font-family:monospace;color:#fff">${prefix}${formatNumber(p.value)}</strong>` +
              `</div>`
            );
          });
          return lines.join('');
        }
      },
      legend: {
        top: 0,
        right: 4,
        itemWidth: 10,
        itemHeight: 7,
        textStyle: { fontSize: 10, color: 'rgba(255,255,255,0.6)' }
      },
      xAxis: {
        type: 'category',
        data: labels,
        axisLabel: { color: 'rgba(255,255,255,0.5)', fontSize: 10 }
      },
      yAxis: [
        {
          type: 'value',
          axisLabel: { color: 'rgba(255,255,255,0.5)', fontSize: 10, formatter: (v) => formatNumber(v) }
        },
        ...(showCumulative ? [{
          type: 'value',
          splitLine: { show: false },
          axisLabel: { color: 'rgba(251, 191, 36, 0.7)', fontSize: 10, formatter: (v) => formatNumber(v) }
        }] : [])
      ],
      dataZoom: [{ type: 'inside' }],
      series
    };
  }, [data, showCumulative]);

  if (!data || data.length === 0) return null;

  return <EChart option={option} group={group} />;
}
