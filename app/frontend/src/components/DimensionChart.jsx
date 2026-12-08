import React, { useState, useMemo } from 'react';
import * as echartsCore from 'echarts/core';
import { Search, ArrowUpDown, FileSpreadsheet } from 'lucide-react';
import EChart from './EChart';
import { CATEGORICAL_PALETTE } from '../lib/chartTheme';
import { formatCountryLabel, exportChartCsv } from '../lib/chartUtils';
import { formatNumber } from '../lib/format';

const METRICS = [
  { id: 'activeDevices', label: 'Active' },
  { id: 'totalInstalls', label: 'Installs' },
  { id: 'dailyUserUninstalls', label: 'Uninstalls' },
  { id: 'netUserGrowth', label: 'Net' }
];

function getMetricValue(row, metric) {
  if (metric === 'activeDevices') return row.activeDevices ?? row.active_devices ?? 0;
  if (metric === 'totalInstalls') return row.totalInstalls ?? row.installs ?? 0;
  if (metric === 'dailyUserUninstalls') return row.dailyUserUninstalls ?? row.uninstalls ?? 0;
  if (metric === 'netUserGrowth') {
    return row.netUserGrowth ?? row.netGrowth ?? ((row.dailyUserInstalls || 0) - (row.dailyUserUninstalls || 0));
  }
  return 0;
}

export default function DimensionChart({ data = [], dimension, isLogarithmic = true }) {
  const [metric, setMetric] = useState('activeDevices');
  const [viewMode, setViewMode] = useState('bar'); // 'bar' | 'donut' | 'table'
  const [showAllBars, setShowAllBars] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [tableSort, setTableSort] = useState({ field: 'metric', asc: false });

  const { allRows, chartItems, totalSum } = useMemo(() => {
    if (!Array.isArray(data) || data.length === 0) {
      return { allRows: [], chartItems: [], totalSum: 0 };
    }

    const mapped = data.map((row) => {
      const rawCode = row.label || row.key || 'Unknown';
      const displayLabel = dimension === 'country' ? formatCountryLabel(rawCode) : rawCode;
      const active = row.activeDevices ?? row.active_devices ?? 0;
      const installs = row.totalInstalls ?? row.installs ?? 0;
      const uninstalls = row.dailyUserUninstalls ?? row.uninstalls ?? 0;
      const net = row.netUserGrowth ?? row.netGrowth ?? ((row.dailyUserInstalls || 0) - (row.dailyUserUninstalls || 0));
      return {
        rawCode,
        label: displayLabel,
        value: getMetricValue(row, metric),
        active,
        installs,
        uninstalls,
        net,
        raw: row
      };
    });

    const sorted = [...mapped].sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
    const sum = sorted.reduce((s, r) => s + Math.max(0, r.value), 0);

    const MAX_TOP = 10;
    let itemsForChart;
    if ((viewMode === 'bar' && showAllBars) || sorted.length <= MAX_TOP) {
      itemsForChart = sorted;
    } else {
      const top = sorted.slice(0, MAX_TOP);
      const rest = sorted.slice(MAX_TOP);
      const otherSum = rest.reduce((s, r) => s + r.value, 0);
      if (otherSum !== 0) {
        top.push({
          label: `Other (${rest.length})`,
          value: otherSum,
          isOther: true
        });
      }
      itemsForChart = top;
    }

    return { allRows: sorted, chartItems: itemsForChart, totalSum: sum };
  }, [data, dimension, metric, viewMode, showAllBars]);

  const filteredTableRows = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const list = q
      ? allRows.filter((r) => r.label.toLowerCase().includes(q) || String(r.rawCode).toLowerCase().includes(q))
      : allRows;

    return [...list].sort((a, b) => {
      const field = tableSort.field;
      if (field === 'label') {
        return tableSort.asc ? a.label.localeCompare(b.label) : b.label.localeCompare(a.label);
      }
      const valA = field === 'metric' ? a.value : (a[field] ?? 0);
      const valB = field === 'metric' ? b.value : (b[field] ?? 0);
      return tableSort.asc ? valA - valB : valB - valA;
    });
  }, [allRows, searchTerm, tableSort]);

  const toggleSort = (field) => {
    setTableSort((prev) => (prev.field === field ? { field, asc: !prev.asc } : { field, asc: false }));
  };

  const handleExportCsv = () => {
    exportChartCsv(
      `dimension_${dimension || 'breakdown'}`,
      ['Label', 'Code', 'Active Devices', 'Installs', 'Uninstalls', 'Net Growth', 'Share %'],
      allRows.map((r) => [
        r.label,
        r.rawCode,
        r.active,
        r.installs,
        r.uninstalls,
        r.net,
        totalSum > 0 && r.value > 0 ? ((r.value / totalSum) * 100).toFixed(2) : '0'
      ])
    );
  };

  const option = useMemo(() => {
    if (!chartItems || chartItems.length === 0 || viewMode === 'table') return null;

    if (viewMode === 'donut') {
      const positiveItems = chartItems.filter((i) => i.value > 0);
      return {
        tooltip: {
          trigger: 'item',
          formatter: (p) => {
            const pct = totalSum > 0 ? ((p.value / totalSum) * 100).toFixed(1) : '0.0';
            return `<div style="font-weight:700;color:#fff;margin-bottom:2px">${p.name}</div>` +
              `<div style="font-size:12px">${formatNumber(p.value)} (${pct}%)</div>`;
          }
        },
        legend: {
          type: 'scroll',
          orient: 'vertical',
          right: 4,
          top: 'middle',
          itemWidth: 10,
          itemHeight: 8,
          textStyle: { color: 'rgba(255,255,255,0.75)', fontSize: 10 }
        },
        series: [
          {
            name: METRICS.find((m) => m.id === metric)?.label || 'Metric',
            type: 'pie',
            radius: ['46%', '74%'],
            center: ['34%', '52%'],
            avoidLabelOverlap: true,
            itemStyle: {
              borderRadius: 6,
              borderColor: '#090d16',
              borderWidth: 2
            },
            label: { show: false },
            data: positiveItems.map((it, idx) => ({
              name: it.label,
              value: it.value,
              itemStyle: { color: CATEGORICAL_PALETTE[idx % CATEGORICAL_PALETTE.length] }
            }))
          }
        ]
      };
    }

    // Horizontal Bar view (top item at top)
    const reversed = [...chartItems].reverse();
    const hasNegatives = reversed.some((i) => i.value < 0);
    const useLog = isLogarithmic && !hasNegatives && reversed.some((i) => i.value > 0);

    return {
      grid: { top: 6, left: 6, right: 20, bottom: 4, containLabel: true },
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (params) => {
          if (!params || !params.length) return '';
          const idx = params[0].dataIndex;
          const item = reversed[idx];
          const val = item?.value ?? 0;
          const pct = totalSum > 0 && val > 0 ? ` (${((val / totalSum) * 100).toFixed(1)}%)` : '';
          return `<div style="font-weight:700;color:#fff;margin-bottom:2px">${item?.label}</div>` +
            `<div style="font-size:12px">${METRICS.find((m) => m.id === metric)?.label}: <strong style="font-family:monospace;color:#fff">${formatNumber(val)}</strong>${pct}</div>`;
        }
      },
      xAxis: {
        type: useLog ? 'log' : 'value',
        min: useLog ? 1 : (hasNegatives ? undefined : 0),
        axisLabel: {
          color: 'rgba(255,255,255,0.45)',
          fontSize: 10,
          formatter: (val) => formatNumber(val)
        }
      },
      yAxis: {
        type: 'category',
        data: reversed.map((i) => (i.label.length > 18 ? `${i.label.slice(0, 16)}…` : i.label)),
        axisLabel: { color: 'rgba(255,255,255,0.8)', fontSize: 11 }
      },
      series: [
        {
          type: 'bar',
          barMaxWidth: 14,
          data: reversed.map((it) => {
            const rawVal = it.value;
            const plotVal = useLog ? (rawVal > 0 ? rawVal : null) : rawVal;
            return {
              value: plotVal,
              itemStyle: {
                borderRadius: rawVal >= 0 ? [0, 6, 6, 0] : [6, 0, 0, 6],
                color: it.isOther
                  ? 'rgba(148, 163, 184, 0.5)'
                  : rawVal < 0
                    ? '#ff4d4d'
                    : new echartsCore.graphic.LinearGradient(0, 0, 1, 0, [
                        { offset: 0, color: '#00d2ff' },
                        { offset: 1, color: '#00ff88' }
                      ])
              }
            };
          })
        }
      ]
    };
  }, [chartItems, totalSum, viewMode, isLogarithmic, metric]);

  if (!data || data.length === 0) {
    return (
      <div className="h-full w-full flex items-center justify-center text-xs text-slate-400 italic p-6 text-center">
        No dimension data available for selected scope.
      </div>
    );
  }

  const metricLabel = METRICS.find((m) => m.id === metric)?.label || 'Value';
  const scrollBarHeight = showAllBars && viewMode === 'bar' ? Math.max(240, chartItems.length * 24) : null;

  return (
    <div className="flex flex-col h-full w-full">
      <div className="flex flex-wrap items-center justify-between gap-1.5 mb-2 shrink-0">
        <div className="flex items-center bg-white/5 p-0.5 rounded-lg border border-white/10 text-[10px]">
          {METRICS.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setMetric(m.id)}
              className={`px-1.5 sm:px-2 py-0.5 rounded font-semibold transition-colors cursor-pointer ${
                metric === m.id ? 'bg-white/15 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1">
          {viewMode === 'bar' && allRows.length > 10 && (
            <button
              type="button"
              onClick={() => setShowAllBars((v) => !v)}
              className={`px-2 py-0.5 rounded-lg border text-[10px] font-semibold transition-colors cursor-pointer ${
                showAllBars
                  ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                  : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
              }`}
              title="Toggle between Top 10 and all items"
            >
              {showAllBars ? `All (${allRows.length})` : 'Top 10'}
            </button>
          )}

          <div className="flex items-center bg-white/5 p-0.5 rounded-lg border border-white/10 text-[10px]">
            {[
              { id: 'bar', label: 'Bar' },
              { id: 'donut', label: 'Donut' },
              { id: 'table', label: 'Table' }
            ].map((v) => (
              <button
                key={v.id}
                type="button"
                onClick={() => setViewMode(v.id)}
                className={`px-2 py-0.5 rounded font-semibold transition-colors cursor-pointer ${
                  viewMode === v.id ? 'bg-accent-blue text-slate-950 font-bold' : 'text-slate-400 hover:text-white'
                }`}
              >
                {v.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            className="p-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-400 hover:text-white transition-colors cursor-pointer"
            title="Export full breakdown as CSV"
          >
            <FileSpreadsheet size={12} />
          </button>
        </div>
      </div>

      {viewMode === 'table' ? (
        <div className="flex-1 min-h-0 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2 shrink-0">
            <div className="relative flex-1">
              <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={`Filter ${dimension?.replace('_', ' ') || 'items'}...`}
                className="w-full bg-white/5 border border-white/10 rounded-lg pl-7 pr-2 py-1 text-[11px] text-white placeholder-slate-500 focus:outline-none focus:border-accent-blue/50"
              />
            </div>
            <span className="text-[10px] font-mono text-slate-400 shrink-0">
              {filteredTableRows.length} / {allRows.length}
            </span>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar rounded-xl border border-white/10 bg-slate-950/50">
            <table className="w-full text-left border-collapse text-[11px]">
              <thead className="sticky top-0 bg-slate-900/95 backdrop-blur-md border-b border-white/10 text-[10px] uppercase text-slate-400 z-10">
                <tr>
                  <th className="py-2 px-2.5 cursor-pointer hover:text-white" onClick={() => toggleSort('label')}>
                    <span className="inline-flex items-center gap-1">
                      <span>{dimension === 'country' ? 'Country' : 'Segment'}</span>
                      <ArrowUpDown size={10} />
                    </span>
                  </th>
                  <th className="py-2 px-2 text-right cursor-pointer hover:text-white" onClick={() => toggleSort('metric')}>
                    <span className="inline-flex items-center justify-end gap-1">
                      <span>{metricLabel}</span>
                      <ArrowUpDown size={10} />
                    </span>
                  </th>
                  <th className="py-2 px-2.5 text-right">Share</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {filteredTableRows.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="py-6 text-center text-slate-500 italic">
                      No matching entries.
                    </td>
                  </tr>
                ) : (
                  filteredTableRows.map((row, idx) => {
                    const share = totalSum > 0 && row.value > 0 ? ((row.value / totalSum) * 100).toFixed(1) : '0.0';
                    const showCode = dimension === 'country' && row.rawCode && row.rawCode !== row.label;
                    return (
                      <tr key={`${row.rawCode}-${idx}`} className="hover:bg-white/[0.04] transition-colors">
                        <td className="py-1.5 px-2.5 text-white/90 font-medium truncate max-w-[160px]" title={row.label}>
                          <span>{row.label}</span>
                          {showCode && (
                            <span className="ml-1.5 text-[9px] font-mono text-slate-500 uppercase">{row.rawCode}</span>
                          )}
                        </td>
                        <td className={`py-1.5 px-2 text-right font-mono font-semibold ${row.value < 0 ? 'text-rose-400' : 'text-white'}`}>
                          {row.value > 0 && metric === 'netUserGrowth' ? '+' : ''}{formatNumber(row.value)}
                        </td>
                        <td className="py-1.5 px-2.5 text-right font-mono text-slate-400">
                          {share}%
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className={`flex-1 min-h-0 ${scrollBarHeight ? 'overflow-y-auto custom-scrollbar pr-1' : ''}`}>
          <div style={scrollBarHeight ? { height: `${scrollBarHeight}px` } : { height: '100%' }}>
            <EChart option={option} />
          </div>
        </div>
      )}
    </div>
  );
}
