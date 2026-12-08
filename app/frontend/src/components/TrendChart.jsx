import React, { useState, useMemo, useRef } from 'react';
import * as echartsCore from 'echarts/core';
import EChart from './EChart';
import { CHART_COLORS } from '../lib/chartTheme';
import { normalizeDateStr, formatShortDate, aggregateTrends, computeMovingAverage } from '../lib/chartUtils';
import { formatNumber } from '../lib/format';

export default function TrendChart({
  data = [],
  releases = [],
  platform = 'google',
  packageName,
  hasUninstallData,
  isLogarithmic = false,
  onSelectPoint,
  showZoomControls = true,
  forecast = null,
  anomalies = [],
  previousPeriodData = null,
  group
}) {
  const chartRef = useRef(null);
  const [granularity, setGranularity] = useState('day'); // 'day' | 'week' | 'month'
  const [showMA, setShowMA] = useState(true);
  const [showForecastToggle, setShowForecastToggle] = useState(true);
  const [showComparison, setShowComparison] = useState(false);
  const [zoomPreset, setZoomPreset] = useState('all'); // 7 | 14 | 30 | 'all'

  const aggregatedData = useMemo(() => aggregateTrends(data || [], granularity), [data, granularity]);

  const filteredReleases = useMemo(() => {
    return (releases || []).filter((r) => {
      if (!r) return false;
      if (packageName && packageName !== 'all') {
        const rPkg = r.packageName || r.bundleId || r.appId;
        if (!rPkg || rPkg === 'all') return false;
        const rPkgNorm = String(rPkg).trim().toLowerCase().replace(/[-_]/g, '');
        const targetPkgNorm = String(packageName).trim().toLowerCase().replace(/[-_]/g, '');
        if (rPkgNorm !== targetPkgNorm) return false;
      }
      if (!platform || platform === 'all' || platform === 'auto') return true;
      if (!r.platform || r.platform === 'all' || r.platform === 'both') return true;
      return r.platform === platform;
    });
  }, [releases, platform, packageName]);

  const showUninstalls = hasUninstallData !== undefined
    ? hasUninstallData
    : (platform !== 'apple' && platform !== 'appstore');

  const option = useMemo(() => {
    if (!aggregatedData || aggregatedData.length === 0) return null;

    const rawDates = aggregatedData.map((item) => normalizeDateStr(item.date));
    const labels = aggregatedData.map((item) => formatShortDate(item.date, granularity));
    const installsRaw = aggregatedData.map((item) => item.dailyUserInstalls ?? item.dailyInstalls ?? 0);
    const uninstallsRaw = aggregatedData.map((item) => item.dailyUserUninstalls ?? item.dailyUninstalls ?? 0);

    const totalInstalls = installsRaw.reduce((s, v) => s + (v || 0), 0);
    const canShowForecast = showForecastToggle && granularity === 'day' && aggregatedData.length >= 7 && totalInstalls >= 20;

    let forecastSeries = [];
    const extendedLabels = [...labels];
    const extendedRawDates = [...rawDates];

    if (canShowForecast) {
      let points = forecast?.points;
      if (!Array.isArray(points) || points.length === 0) {
        const n = installsRaw.length;
        let sumX = 0, sumY = 0, sumXY = 0, sumX2 = 0;
        for (let i = 0; i < n; i++) {
          sumX += i;
          sumY += installsRaw[i];
          sumXY += i * installsRaw[i];
          sumX2 += i * i;
        }
        const denom = n * sumX2 - sumX * sumX;
        const slope = denom !== 0 ? (n * sumXY - sumX * sumY) / denom : 0;
        const intercept = (sumY - slope * sumX) / n;
        points = Array.from({ length: 14 }, (_, i) => Math.max(0, Math.round(slope * (n + i) + intercept)));
      }

      forecastSeries = Array(aggregatedData.length).fill(null);
      forecastSeries[aggregatedData.length - 1] = installsRaw[aggregatedData.length - 1];

      const lastDateNorm = rawDates[rawDates.length - 1];
      const lastDateObj = lastDateNorm ? new Date(`${lastDateNorm}T00:00:00Z`) : new Date();
      for (let i = 0; i < points.length; i++) {
        const nextDate = new Date(lastDateObj);
        nextDate.setUTCDate(nextDate.getUTCDate() + i + 1);
        const iso = nextDate.toISOString().split('T')[0];
        extendedRawDates.push(iso);
        extendedLabels.push(formatShortDate(iso, 'day'));
        forecastSeries.push(Math.max(0, Math.round(points[i] || 0)));
      }
    }

    const padNulls = canShowForecast ? Array(forecastSeries.length - aggregatedData.length).fill(null) : [];
    const safeVal = (v) => (isLogarithmic ? (v > 0 ? v : null) : v);

    const installsData = [...installsRaw.map(safeVal), ...padNulls];
    const uninstallsData = [...uninstallsRaw.map(safeVal), ...padNulls];
    const maValues = showMA ? [...computeMovingAverage(installsRaw, granularity === 'day' ? 7 : 3).map((v) => (v === null ? null : safeVal(v))), ...padNulls] : null;

    let comparisonData = null;
    if (showComparison && previousPeriodData && previousPeriodData.length > 0) {
      const prevAgg = aggregateTrends(previousPeriodData, granularity);
      const aligned = aggregatedData.map((_, idx) => {
        const p = prevAgg[prevAgg.length - aggregatedData.length + idx];
        if (!p) return null;
        return safeVal(p.dailyUserInstalls ?? p.dailyInstalls ?? 0);
      });
      comparisonData = [...aligned, ...padNulls];
    }

    const releaseMap = new Map();
    filteredReleases.forEach((rel) => {
      const rDate = normalizeDateStr(rel.releaseDate || rel.date);
      if (!rDate) return;
      let idx = extendedRawDates.indexOf(rDate);
      if (idx === -1 && granularity !== 'day') {
        idx = extendedRawDates.findIndex((d, i) => {
          const nextD = extendedRawDates[i + 1];
          return rDate >= d && (!nextD || rDate < nextD);
        });
      }
      if (idx === -1) return;
      if (!releaseMap.has(idx)) releaseMap.set(idx, []);
      releaseMap.get(idx).push(rel);
    });

    const releaseMarkLines = Array.from(releaseMap.entries()).map(([idx, rels]) => {
      const versions = rels.map((r) => {
        const v = r.version || r.releaseName || 'Release';
        return v.startsWith('v') ? v : `v${v}`;
      });
      return {
        xAxis: idx,
        name: `🚀 ${versions.join(', ')}`,
        lineStyle: { color: '#38bdf8', type: 'dashed', width: 1.5 },
        label: {
          show: true,
          formatter: `🚀 ${versions.join(', ')}`,
          position: 'insideEndTop',
          color: '#38bdf8',
          backgroundColor: 'rgba(15, 23, 42, 0.92)',
          borderColor: 'rgba(56, 189, 248, 0.5)',
          borderWidth: 1,
          borderRadius: 4,
          padding: [2, 6],
          fontSize: 10,
          fontWeight: 'bold'
        }
      };
    });

    const anomalyPoints = [];
    if (granularity === 'day' && Array.isArray(anomalies) && anomalies.length > 0) {
      anomalies.forEach((anom) => {
        const aDate = anom.date ? normalizeDateStr(anom.date) : null;
        const idx = aDate ? rawDates.indexOf(aDate) : anom.index;
        if (idx !== undefined && idx >= 0 && idx < aggregatedData.length) {
          const targetSeries = showUninstalls ? uninstallsRaw : installsRaw;
          const yVal = safeVal(targetSeries[idx]);
          if (yVal !== null) {
            anomalyPoints.push({
              coord: [idx, yVal],
              value: anom.z ? `${Number(anom.z).toFixed(1)}σ` : 'Spike',
              itemStyle: { color: '#ff4d4d' }
            });
          }
        }
      });
    }

    let zoomStart = 0;
    if (zoomPreset !== 'all' && typeof zoomPreset === 'number' && extendedLabels.length > zoomPreset) {
      const dataLen = aggregatedData.length;
      const startIdx = Math.max(0, dataLen - zoomPreset);
      zoomStart = Math.round((startIdx / Math.max(1, extendedLabels.length - 1)) * 100);
    }

    const series = [
      {
        name: 'Daily Installs',
        type: 'line',
        smooth: 0.35,
        showSymbol: aggregatedData.length <= 35,
        symbolSize: 5,
        data: installsData,
        lineStyle: { color: CHART_COLORS.accent.blue, width: 3 },
        itemStyle: { color: CHART_COLORS.accent.blue },
        areaStyle: {
          color: new echartsCore.graphic.LinearGradient(0, 0, 0, 1, [
            { offset: 0, color: 'rgba(0, 210, 255, 0.25)' },
            { offset: 1, color: 'rgba(0, 210, 255, 0.0)' }
          ])
        },
        markLine: releaseMarkLines.length > 0 ? {
          symbol: ['none', 'circle'],
          symbolSize: 6,
          silent: false,
          data: releaseMarkLines
        } : undefined,
        markPoint: !showUninstalls && anomalyPoints.length > 0 ? {
          symbolSize: 34,
          label: { fontSize: 9, color: '#fff', fontWeight: 'bold' },
          data: anomalyPoints
        } : undefined
      }
    ];

    if (showUninstalls) {
      series.push({
        name: 'Daily Uninstalls',
        type: 'line',
        smooth: 0.35,
        showSymbol: aggregatedData.length <= 35,
        symbolSize: 4,
        data: uninstallsData,
        lineStyle: { color: CHART_COLORS.accent.rose, width: 2, type: 'dashed' },
        itemStyle: { color: CHART_COLORS.accent.rose },
        markPoint: anomalyPoints.length > 0 ? {
          symbolSize: 34,
          label: { fontSize: 9, color: '#fff', fontWeight: 'bold' },
          data: anomalyPoints
        } : undefined
      });
    }

    if (maValues) {
      series.push({
        name: granularity === 'day' ? '7d Moving Avg' : '3-Period MA',
        type: 'line',
        smooth: 0.35,
        showSymbol: false,
        data: maValues,
        lineStyle: { color: CHART_COLORS.accent.emerald, width: 1.8, type: 'dotted' },
        itemStyle: { color: CHART_COLORS.accent.emerald }
      });
    }

    if (canShowForecast) {
      series.push({
        name: '14-Day Forecast',
        type: 'line',
        smooth: 0.2,
        showSymbol: false,
        data: forecastSeries.map((v) => (v === null ? null : safeVal(v))),
        lineStyle: { color: CHART_COLORS.accent.purple, width: 2, type: 'dashed' },
        itemStyle: { color: CHART_COLORS.accent.purple }
      });
    }

    if (comparisonData) {
      series.push({
        name: 'Prior Period',
        type: 'line',
        smooth: 0.35,
        showSymbol: false,
        data: comparisonData,
        lineStyle: { color: CHART_COLORS.comparison, width: 1.5, type: 'dashed' },
        itemStyle: { color: CHART_COLORS.comparison }
      });
    }

    return {
      grid: {
        top: releaseMarkLines.length > 0 ? 34 : 24,
        left: 12,
        right: 16,
        bottom: showZoomControls ? 42 : 16,
        containLabel: true
      },
      tooltip: {
        trigger: 'axis',
        formatter: (params) => {
          if (!params || !params.length) return '';
          const idx = params[0].dataIndex;
          const rawDate = extendedRawDates[idx] || params[0].axisValue;
          const lines = [`<div style="font-weight:700;margin-bottom:4px;color:#fff">${rawDate}</div>`];
          params.forEach((p) => {
            if (p.value === null || p.value === undefined) return;
            lines.push(
              `<div style="display:flex;align-items:center;justify-content:space-between;gap:14px;font-size:12px;">` +
              `<span style="display:flex;align-items:center;gap:6px;">${p.marker}<span>${p.seriesName}</span></span>` +
              `<strong style="font-family:monospace;color:#fff">${formatNumber(p.value)}</strong>` +
              `</div>`
            );
          });
          const dayRels = releaseMap.get(idx);
          if (dayRels && dayRels.length > 0) {
            dayRels.forEach((r) => {
              const ver = r.version || r.releaseName || 'Release';
              const vLabel = ver.startsWith('v') ? ver : `v${ver}`;
              const pkg = r.packageName ? ` (${r.packageName})` : '';
              lines.push(`<div style="margin-top:6px;padding-top:4px;border-top:1px solid rgba(255,255,255,0.1);color:#38bdf8;font-size:11px;">🚀 Release ${vLabel}${pkg}</div>`);
            });
          }
          return lines.join('');
        }
      },
      legend: {
        show: true,
        top: 0,
        right: 8,
        itemWidth: 12,
        itemHeight: 8,
        textStyle: { fontSize: 10, color: 'rgba(255,255,255,0.65)' }
      },
      xAxis: {
        type: 'category',
        boundaryGap: false,
        data: extendedLabels,
        axisLabel: { color: 'rgba(255,255,255,0.55)', fontSize: 10 }
      },
      yAxis: {
        type: isLogarithmic ? 'log' : 'value',
        min: isLogarithmic ? 1 : 0,
        axisLabel: {
          color: 'rgba(255,255,255,0.55)',
          fontSize: 10,
          formatter: (val) => formatNumber(val)
        }
      },
      dataZoom: showZoomControls ? [
        { type: 'inside', start: zoomStart, end: 100 },
        { type: 'slider', height: 18, bottom: 4, start: zoomStart, end: 100, showDetail: false }
      ] : [{ type: 'inside', start: 0, end: 100 }],
      series
    };
  }, [
    aggregatedData,
    granularity,
    isLogarithmic,
    showUninstalls,
    showMA,
    showForecastToggle,
    showComparison,
    forecast,
    anomalies,
    previousPeriodData,
    filteredReleases,
    showZoomControls,
    zoomPreset
  ]);

  const onEvents = useMemo(() => {
    if (!onSelectPoint) return undefined;
    return {
      click: (params) => {
        if (params && typeof params.dataIndex === 'number' && aggregatedData[params.dataIndex]) {
          onSelectPoint(aggregatedData[params.dataIndex]);
        }
      }
    };
  }, [onSelectPoint, aggregatedData]);

  if (!data || data.length === 0) {
    return (
      <div className="h-full w-full flex items-center justify-center text-xs text-slate-400 italic p-6 text-center">
        No daily trend data available for selected platform scope.
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full w-full">
      {showZoomControls && (
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2 bg-slate-900/60 p-1.5 px-2.5 rounded-xl border border-white/10 text-[11px] shrink-0">
          <div className="flex items-center space-x-1 bg-white/5 p-0.5 rounded-lg border border-white/10">
            <span className="text-[10px] uppercase font-bold text-slate-400 px-1.5">Zoom:</span>
            {[7, 14, 30, 'all'].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setZoomPreset(preset)}
                className={`px-2 py-0.5 rounded font-semibold transition-colors cursor-pointer ${
                  zoomPreset === preset
                    ? 'bg-accent-blue text-slate-950 font-bold'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {preset === 'all' ? `All (${aggregatedData.length})` : `${preset}D`}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <div className="flex items-center bg-white/5 p-0.5 rounded-lg border border-white/10">
              {[{ id: 'day', label: 'D' }, { id: 'week', label: 'W' }, { id: 'month', label: 'M' }].map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setGranularity(g.id)}
                  className={`px-2 py-0.5 rounded font-bold transition-colors cursor-pointer ${
                    granularity === g.id ? 'bg-white/15 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                  title={`Group by ${g.id}`}
                >
                  {g.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setShowMA((v) => !v)}
              className={`px-2 py-1 rounded-lg border font-semibold transition-colors cursor-pointer ${
                showMA
                  ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                  : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
              }`}
              title="Toggle Moving Average Overlay"
            >
              7d MA
            </button>

            {granularity === 'day' && (
              <button
                type="button"
                onClick={() => setShowForecastToggle((v) => !v)}
                className={`px-2 py-1 rounded-lg border font-semibold transition-colors cursor-pointer ${
                  showForecastToggle
                    ? 'bg-purple-500/15 border-purple-500/30 text-purple-300'
                    : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
                }`}
                title="Toggle 14-Day Linear Forecast"
              >
                Forecast
              </button>
            )}

            {previousPeriodData && previousPeriodData.length > 0 && (
              <button
                type="button"
                onClick={() => setShowComparison((v) => !v)}
                className={`px-2 py-1 rounded-lg border font-semibold transition-colors cursor-pointer ${
                  showComparison
                    ? 'bg-white/15 border-white/30 text-white'
                    : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
                }`}
                title="Toggle Prior Period Overlay"
              >
                Prior
              </button>
            )}
          </div>
        </div>
      )}

      <div className="flex-1 w-full min-h-0 relative">
        <EChart
          ref={chartRef}
          option={option}
          group={group}
          onEvents={onEvents}
        />
      </div>
    </div>
  );
}
