import React, { useMemo } from 'react';
import * as echartsCore from 'echarts/core';
import EChart from './EChart';
import { CHART_COLORS } from '../lib/chartTheme';
import { formatShortDate, normalizeDateStr, computeMovingAverage } from '../lib/chartUtils';
import { formatNumber } from '../lib/format';

export default function ActiveDevicesChart({ data = [], group = 'dashboard-grid' }) {
  const option = useMemo(() => {
    if (!data || data.length === 0) return null;

    const rawDates = data.map((d) => normalizeDateStr(d.date));
    const labels = data.map((d) => formatShortDate(d.date));
    const values = data.map((d) => d.activeDevices ?? 0);
    const ma7 = computeMovingAverage(values, 7);

    return {
      grid: { top: 24, left: 8, right: 12, bottom: 8, containLabel: true },
      tooltip: {
        trigger: 'axis',
        formatter: (params) => {
          if (!params || !params.length) return '';
          const idx = params[0].dataIndex;
          const lines = [`<div style="font-weight:700;margin-bottom:4px;color:#fff">${rawDates[idx] || params[0].axisValue}</div>`];
          params.forEach((p) => {
            if (p.value === null || p.value === undefined) return;
            lines.push(
              `<div style="display:flex;justify-content:space-between;gap:12px;font-size:12px;">` +
              `<span>${p.marker}${p.seriesName}</span>` +
              `<strong style="font-family:monospace;color:#fff">${formatNumber(p.value)}</strong>` +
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
        boundaryGap: false,
        data: labels,
        axisLabel: { color: 'rgba(255,255,255,0.5)', fontSize: 10 }
      },
      yAxis: {
        type: 'value',
        min: 0,
        axisLabel: { color: 'rgba(255,255,255,0.5)', fontSize: 10, formatter: (v) => formatNumber(v) }
      },
      dataZoom: [{ type: 'inside' }],
      series: [
        {
          name: 'Active Devices',
          type: 'line',
          smooth: 0.4,
          showSymbol: false,
          data: values,
          lineStyle: { color: CHART_COLORS.accent.purple, width: 3 },
          itemStyle: { color: CHART_COLORS.accent.purple },
          areaStyle: {
            color: new echartsCore.graphic.LinearGradient(0, 0, 0, 1, [
              { offset: 0, color: 'rgba(168, 85, 247, 0.28)' },
              { offset: 1, color: 'rgba(168, 85, 247, 0.0)' }
            ])
          }
        },
        {
          name: '7d Avg',
          type: 'line',
          smooth: 0.4,
          showSymbol: false,
          data: ma7,
          lineStyle: { color: 'rgba(255,255,255,0.45)', width: 1.5, type: 'dotted' },
          itemStyle: { color: 'rgba(255,255,255,0.45)' }
        }
      ]
    };
  }, [data]);

  if (!data || data.length === 0) return null;

  return <EChart option={option} group={group} />;
}
