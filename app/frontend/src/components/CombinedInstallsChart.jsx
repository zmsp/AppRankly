import React, { useState, useMemo } from 'react';
import EChart from './EChart';
import { CATEGORICAL_PALETTE } from '../lib/chartTheme';
import { normalizeDateStr, formatShortDate, aggregateTrends } from '../lib/chartUtils';
import { formatNumber } from '../lib/format';

export default function CombinedInstallsChart({
  dailyTrends = [],
  appTrends = {},
  projects = [],
  isLogarithmic = true,
  showZoomControls = true
}) {
  const [chartMode, setChartMode] = useState('lines'); // 'lines' | 'stacked'
  const [granularity, setGranularity] = useState('day');
  const [zoomPreset, setZoomPreset] = useState('all');

  const aggregatedTotal = useMemo(() => aggregateTrends(dailyTrends || [], granularity), [dailyTrends, granularity]);

  const option = useMemo(() => {
    if (!aggregatedTotal || aggregatedTotal.length === 0) return null;

    const rawDates = aggregatedTotal.map((item) => normalizeDateStr(item.date));
    const labels = aggregatedTotal.map((item) => formatShortDate(item.date, granularity));
    const safeVal = (v) => (isLogarithmic ? (v > 0 ? v : null) : v);

    const seenLabels = new Set();
    const seenSeries = new Set();

    const resolveProjectMatch = (key, entry) => {
      const plat = entry?.platform || (key.startsWith('apple:') ? 'apple' : key.startsWith('google:') ? 'google' : '');
      const cleanKey = key.replace(/^(google|apple):/, '').trim().toLowerCase();
      return projects.find((p) => {
        if (plat && p.platform && p.platform !== plat) return false;
        return (
          (p.packageName && p.packageName.toLowerCase() === cleanKey) ||
          (p.bundleId && p.bundleId.toLowerCase() === cleanKey) ||
          (p.name && p.name.toLowerCase() === cleanKey) ||
          (p.index && String(p.index).toLowerCase() === cleanKey)
        );
      }) || null;
    };

    const sortedRawKeys = Object.keys(appTrends || {}).sort((a, b) => {
      const aClean = a.replace(/^(google|apple):/, '');
      const bClean = b.replace(/^(google|apple):/, '');
      const aIsPkg = /^[a-z0-9_-]+(\.[a-z0-9_-]+){2,}$/i.test(aClean);
      const bIsPkg = /^[a-z0-9_-]+(\.[a-z0-9_-]+){2,}$/i.test(bClean);
      if (aIsPkg !== bIsPkg) return aIsPkg ? 1 : -1;
      return a.startsWith('google:') || a.startsWith('apple:') ? -1 : 1;
    });

    const appKeys = sortedRawKeys.filter((key) => {
      const entry = appTrends[key];
      const plat = entry?.platform || (key.startsWith('apple:') ? 'apple' : key.startsWith('google:') ? 'google' : '');
      const cleanKey = key.replace(/^(google|apple):/, '');
      const matchedProj = resolveProjectMatch(key, entry);
      const resolvedName = entry?.displayName || entry?.name || matchedProj?.name || cleanKey;
      const dedupeKey = `${plat}:${resolvedName.toLowerCase()}`;
      if (seenLabels.has(dedupeKey)) return false;

      const trends = entry?.dailyTrends || entry?.trends || (Array.isArray(entry) ? entry : []);
      const nonZeroSum = trends.reduce((acc, t) => acc + (t.dailyUserInstalls || t.dailyInstalls || 0), 0);
      if (nonZeroSum > 0) {
        const seriesSig = `${plat}:${trends.map((t) => `${t.date}=${t.dailyUserInstalls || t.dailyInstalls || 0}`).join('|')}`;
        if (seenSeries.has(seriesSig)) return false;
        seenSeries.add(seriesSig);
      }

      seenLabels.add(dedupeKey);
      return true;
    });

    const isStacked = chartMode === 'stacked' && !isLogarithmic;
    const series = [];

    if (!isStacked) {
      series.push({
        name: 'Total Installs (All Apps)',
        type: 'line',
        smooth: 0.3,
        showSymbol: false,
        data: aggregatedTotal.map((item) => safeVal(item.dailyUserInstalls ?? item.dailyInstalls ?? 0)),
        lineStyle: { color: '#00d2ff', width: 3 },
        itemStyle: { color: '#00d2ff' }
      });
    }

    appKeys.forEach((appKey, index) => {
      const trendEntry = appTrends[appKey] || [];
      const rawTrends = trendEntry?.dailyTrends || trendEntry?.trends || (Array.isArray(trendEntry) ? trendEntry : []);
      const aggApp = aggregateTrends(rawTrends, granularity);
      const trendMap = new Map(aggApp.map((t) => [normalizeDateStr(t.date), t.dailyUserInstalls ?? t.dailyInstalls ?? 0]));

      const isApple = trendEntry?.platform === 'apple' || appKey.startsWith('apple:');
      const isGoogle = trendEntry?.platform === 'google' || appKey.startsWith('google:');
      const color = CATEGORICAL_PALETTE[index % CATEGORICAL_PALETTE.length];

      const matchedProj = resolveProjectMatch(appKey, trendEntry);
      const baseName = trendEntry?.displayName || trendEntry?.name || matchedProj?.name || appKey.replace(/^(google|apple):/, '');
      const platTag = isApple ? ' (iOS)' : isGoogle ? ' (Android)' : '';
      const fullName = (baseName.includes('(') || !platTag) ? baseName : `${baseName}${platTag}`;
      const displayName = fullName.length > 24 ? `${fullName.slice(0, 22)}…` : fullName;

      series.push({
        name: displayName,
        type: 'line',
        smooth: 0.3,
        showSymbol: false,
        stack: isStacked ? 'apps' : undefined,
        areaStyle: isStacked ? { opacity: 0.32 } : undefined,
        data: rawDates.map((d) => safeVal(trendMap.get(d) || 0)),
        lineStyle: {
          color,
          width: isStacked ? 1.5 : 2,
          type: isStacked ? 'solid' : 'dashed'
        },
        itemStyle: { color }
      });
    });

    let zoomStart = 0;
    if (zoomPreset !== 'all' && typeof zoomPreset === 'number' && labels.length > zoomPreset) {
      zoomStart = Math.round(((labels.length - zoomPreset) / Math.max(1, labels.length - 1)) * 100);
    }

    return {
      grid: {
        top: 34,
        left: 12,
        right: 16,
        bottom: showZoomControls ? 42 : 16,
        containLabel: true
      },
      tooltip: {
        trigger: 'axis',
        formatter: (params) => {
          if (!params || !params.length) return '';
          const rawDate = rawDates[params[0].dataIndex] || params[0].axisValue;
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
          return lines.join('');
        }
      },
      legend: {
        type: 'scroll',
        top: 0,
        left: 0,
        right: 0,
        itemWidth: 12,
        itemHeight: 8,
        textStyle: { fontSize: 10, color: 'rgba(255,255,255,0.7)' }
      },
      xAxis: {
        type: 'category',
        boundaryGap: false,
        data: labels,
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
  }, [aggregatedTotal, appTrends, projects, isLogarithmic, chartMode, granularity, showZoomControls, zoomPreset]);

  if (!dailyTrends || dailyTrends.length === 0) {
    return (
      <div className="h-full w-full flex items-center justify-center text-xs text-slate-400 italic p-6 text-center">
        No installation trend data available for selected platform scope or date range.
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full w-full">
      {showZoomControls && (
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2 bg-white/[0.03] p-1.5 px-2.5 rounded-xl border border-white/10 text-[11px] shrink-0">
          <div className="flex items-center space-x-1 bg-white/5 p-0.5 rounded-lg border border-white/10">
            {[7, 14, 30, 'all'].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setZoomPreset(preset)}
                className={`px-2 py-0.5 rounded-md font-semibold transition-all cursor-pointer ${
                  zoomPreset === preset
                    ? 'bg-accent-blue text-slate-950 font-bold shadow-sm'
                    : 'text-slate-400 hover:text-white hover:bg-white/5'
                }`}
              >
                {preset === 'all' ? 'All' : `${preset}D`}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <div className="flex items-center bg-white/5 p-0.5 rounded-lg border border-white/10">
              {[{ id: 'day', label: 'D' }, { id: 'week', label: 'W' }, { id: 'month', label: 'M' }].map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setGranularity(g.id)}
                  className={`px-2 py-0.5 rounded font-bold transition-colors cursor-pointer ${
                    granularity === g.id ? 'bg-white/15 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {g.label}
                </button>
              ))}
            </div>

            <div className="flex items-center bg-white/5 p-0.5 rounded-lg border border-white/10">
              <button
                type="button"
                onClick={() => setChartMode('lines')}
                className={`px-2 py-0.5 rounded font-semibold transition-colors cursor-pointer ${
                  chartMode === 'lines' ? 'bg-white/15 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                Lines
              </button>
              <button
                type="button"
                onClick={() => setChartMode('stacked')}
                disabled={isLogarithmic}
                className={`px-2 py-0.5 rounded font-semibold transition-colors cursor-pointer disabled:opacity-35 ${
                  chartMode === 'stacked' && !isLogarithmic ? 'bg-accent-blue text-slate-950 font-bold' : 'text-slate-400 hover:text-white'
                }`}
                title={isLogarithmic ? 'Disable Log Scale for Stacked Area' : 'Stacked Portfolio Area'}
              >
                Stacked
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="flex-1 w-full min-h-0 relative">
        <EChart option={option} />
      </div>
    </div>
  );
}
