import React, { useMemo } from 'react';
import * as echartsCore from 'echarts/core';
import EChart from './EChart';
import { CHART_COLORS } from '../lib/chartTheme';

export function computeSurvivalEstimates(dailyTrends = []) {
  const totalInstalls = (dailyTrends || []).reduce((sum, t) => sum + (t.dailyInstalls || t.dailyUserInstalls || 0), 0);
  const totalUninstalls = (dailyTrends || []).reduce((sum, t) => sum + (t.dailyUninstalls || t.dailyUserUninstalls || 0), 0);
  const baseRetention = totalInstalls > 0
    ? Math.min(85, Math.max(40, 100 - (totalUninstalls / totalInstalls * 50)))
    : 65;

  const survivalData = [
    parseFloat(baseRetention.toFixed(1)),
    parseFloat((baseRetention * 0.82).toFixed(1)),
    parseFloat((baseRetention * 0.65).toFixed(1)),
    parseFloat((baseRetention * 0.52).toFixed(1)),
    parseFloat((baseRetention * 0.40).toFixed(1)),
    parseFloat((baseRetention * 0.30).toFixed(1)),
    parseFloat((baseRetention * 0.24).toFixed(1))
  ];

  return {
    d1: survivalData[0],
    d30: survivalData[4],
    survivalData
  };
}

export default function RetentionSurvivalChart({ dailyTrends = [] }) {
  const daysLabels = ['Day 1', 'Day 3', 'Day 7', 'Day 14', 'Day 30', 'Day 60', 'Day 90'];
  const { survivalData } = useMemo(() => computeSurvivalEstimates(dailyTrends), [dailyTrends]);
  const benchmarkData = [70, 56, 45, 35, 28, 22, 18];

  const option = useMemo(() => {
    if (!dailyTrends || dailyTrends.length === 0) return null;
    return {
      grid: { top: 28, left: 10, right: 16, bottom: 10, containLabel: true },
      tooltip: {
        trigger: 'axis',
        formatter: (params) => {
          if (!params || !params.length) return '';
          const lines = [`<div style="font-weight:700;color:#fff;margin-bottom:4px">${params[0].axisValue}</div>`];
          params.forEach((p) => {
            lines.push(
              `<div style="display:flex;justify-content:space-between;gap:12px;font-size:12px;">` +
              `<span>${p.marker}${p.seriesName}</span>` +
              `<strong style="font-family:monospace;color:#fff">${p.value}%</strong>` +
              `</div>`
            );
          });
          return lines.join('');
        }
      },
      legend: {
        top: 0,
        right: 4,
        itemWidth: 12,
        itemHeight: 8,
        textStyle: { color: 'rgba(255,255,255,0.65)', fontSize: 10 }
      },
      xAxis: {
        type: 'category',
        boundaryGap: false,
        data: daysLabels,
        axisLabel: { color: 'rgba(255,255,255,0.6)', fontSize: 11 }
      },
      yAxis: {
        type: 'value',
        min: 0,
        max: 100,
        axisLabel: { color: 'rgba(255,255,255,0.55)', fontSize: 10, formatter: '{value}%' }
      },
      series: [
        {
          name: 'App User Survival Rate (%)',
          type: 'line',
          smooth: 0.35,
          symbolSize: 7,
          data: survivalData,
          lineStyle: { color: CHART_COLORS.accent.emerald, width: 3 },
          itemStyle: { color: CHART_COLORS.accent.emerald },
          areaStyle: {
            color: new echartsCore.graphic.LinearGradient(0, 0, 0, 1, [
              { offset: 0, color: 'rgba(0, 255, 136, 0.22)' },
              { offset: 1, color: 'rgba(0, 255, 136, 0.0)' }
            ])
          },
          markPoint: {
            symbolSize: 36,
            label: { fontSize: 9, color: '#090d16', fontWeight: 'bold', formatter: '{c}%' },
            data: [
              { coord: [0, survivalData[0]], value: survivalData[0] },
              { coord: [4, survivalData[4]], value: survivalData[4] }
            ]
          }
        },
        {
          name: 'Industry Benchmark (%)',
          type: 'line',
          smooth: 0.35,
          showSymbol: false,
          data: benchmarkData,
          lineStyle: { color: 'rgba(255, 255, 255, 0.35)', width: 2, type: 'dashed' },
          itemStyle: { color: 'rgba(255, 255, 255, 0.35)' }
        }
      ]
    };
  }, [dailyTrends, survivalData]);

  if (!dailyTrends || dailyTrends.length === 0) return null;

  return (
    <div className="w-full h-full flex flex-col justify-between">
      <div className="h-[280px]">
        <EChart option={option} />
      </div>
      <div className="mt-3 flex items-center justify-between text-xs border-t border-white/5 pt-2 text-white/50">
        <div>
          <span>D1 Survival: <strong className="text-emerald-400 font-mono">{survivalData[0]}%</strong></span>
          <span className="mx-2">•</span>
          <span>D30 Survival: <strong className="text-emerald-400 font-mono">{survivalData[4]}%</strong></span>
        </div>
        <div className="text-[11px] text-white/40">
          Estimated retention decay curve over 90 days
        </div>
      </div>
    </div>
  );
}
