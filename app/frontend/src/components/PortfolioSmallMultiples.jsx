import React, { useState, useMemo } from 'react';
import EChart from './EChart';
import { Layers, ArrowUpDown, ArrowUpRight, TrendingUp, BarChart3, Link2 } from 'lucide-react';
import { PlayStoreIcon, AppleStoreIcon } from './icons/StoreIcons';
import { formatNumber, formatCompactNumber, formatAsOfDate } from '../lib/format';
import AppIcon from './AppIcon';
import { getProjectUrlSegment } from '../lib/projectUtils';
import { clsx } from 'clsx';
import LinkAppModal from './LinkAppModal';

function MiniAppChart({
  dates,
  points,
  applePoints,
  googlePoints,
  showBreakdown,
  chartType,
  metricLabel
}) {
  const option = useMemo(() => {
    const xLabels = dates.length === points.length && dates.length > 0
      ? dates
      : points.map((_, idx) => `Day ${idx + 1}`);

    const isBar = chartType === 'bar';

    const series = isBar
      ? (showBreakdown
          ? [
              {
                name: 'Apple',
                type: 'bar',
                stack: 'total',
                data: applePoints,
                barMaxWidth: 8,
                itemStyle: { color: '#38bdf8', borderRadius: [0, 0, 0, 0] }
              },
              {
                name: 'Android',
                type: 'bar',
                stack: 'total',
                data: googlePoints,
                barMaxWidth: 8,
                itemStyle: { color: '#34d399', borderRadius: [2, 2, 0, 0] }
              }
            ]
          : [
              {
                name: metricLabel,
                type: 'bar',
                data: points,
                barMaxWidth: 8,
                itemStyle: {
                  color: '#00d2ff',
                  borderRadius: [2, 2, 0, 0]
                }
              }
            ])
      : [
          {
            name: showBreakdown ? 'Combined' : metricLabel,
            type: 'line',
            data: points,
            smooth: 0.35,
            showSymbol: false,
            symbol: 'circle',
            symbolSize: 5,
            lineStyle: { width: 2, color: '#00d2ff' },
            itemStyle: { color: '#00d2ff' },
            areaStyle: {
              color: {
                type: 'linear',
                x: 0,
                y: 0,
                x2: 0,
                y2: 1,
                colorStops: [
                  { offset: 0, color: 'rgba(0, 210, 255, 0.28)' },
                  { offset: 1, color: 'rgba(0, 210, 255, 0.0)' }
                ]
              }
            }
          },
          ...(showBreakdown
            ? [
                {
                  name: 'Apple',
                  type: 'line',
                  data: applePoints,
                  smooth: 0.35,
                  showSymbol: false,
                  symbol: 'circle',
                  symbolSize: 4,
                  lineStyle: { width: 1.25, color: '#ffffff', type: 'dashed' },
                  itemStyle: { color: '#ffffff' }
                },
                {
                  name: 'Android',
                  type: 'line',
                  data: googlePoints,
                  smooth: 0.35,
                  showSymbol: false,
                  symbol: 'circle',
                  symbolSize: 4,
                  lineStyle: { width: 1.25, color: '#34d399', type: 'dashed' },
                  itemStyle: { color: '#34d399' }
                }
              ]
            : [])
        ];

    return {
      animationDuration: 300,
      grid: { left: 4, right: 4, top: 8, bottom: 4, containLabel: false },
      tooltip: {
        trigger: 'axis',
        confine: true,
        backgroundColor: 'rgba(11, 19, 38, 0.96)',
        borderColor: 'rgba(255, 255, 255, 0.15)',
        borderWidth: 1,
        padding: [6, 10],
        textStyle: { color: '#f8fafc', fontSize: 11 },
        axisPointer: {
          type: isBar ? 'shadow' : 'line',
          lineStyle: { color: 'rgba(0, 210, 255, 0.55)', width: 1, type: 'dashed' },
          shadowStyle: { color: 'rgba(255, 255, 255, 0.04)' }
        },
        formatter: (params) => {
          if (!Array.isArray(params) || params.length === 0) return '';
          const label = params[0].axisValueLabel || '';
          const rows = params
            .map((p) => {
              const val = typeof p.value === 'number' ? formatNumber(p.value) : p.value;
              return `<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:2px;">
                <span style="display:flex;align-items:center;gap:5px;color:#cbd5e1;">
                  <span style="width:6px;height:6px;border-radius:9999px;background:${p.color};display:inline-block;"></span>
                  ${p.seriesName}
                </span>
                <span style="font-weight:700;font-family:monospace;color:#ffffff;">${val}</span>
              </div>`;
            })
            .join('');
          return `<div style="font-size:10px;font-weight:700;color:#94a3b8;margin-bottom:2px;">${label}</div>${rows}`;
        }
      },
      xAxis: {
        type: 'category',
        data: xLabels,
        show: false,
        boundaryGap: isBar
      },
      yAxis: {
        type: 'value',
        show: false,
        splitNumber: 2,
        axisLabel: { formatter: (v) => formatCompactNumber(v) },
        splitLine: {
          show: true,
          lineStyle: { color: 'rgba(255, 255, 255, 0.06)', type: 'dashed' }
        }
      },
      series
    };
  }, [dates, points, applePoints, googlePoints, showBreakdown, chartType, metricLabel]);

  return <EChart option={option} className="w-full h-full" />;
}

export default function PortfolioSmallMultiples({
  projects = [],
  allProjects = [],
  rawAppCount = null,
  appTrends = {},
  onSelectProject,
  pairings = null,
  authToken,
  isStaticMode,
  isDemoMode,
  onPairingsUpdated
}) {
  const [sortMode, setSortMode] = useState('installs'); // 'installs', 'decliners', 'default'
  const [sparkMetric, setSparkMetric] = useState('installs'); // 'installs' | 'netGrowth' | 'activeDevices'
  const [chartType, setChartType] = useState('area'); // 'area' | 'bar'
  const [linkingApp, setLinkingApp] = useState(null);

  if (!projects || projects.length === 0) {
    return (
      <div className="glass-card p-6 border border-white/10 text-center space-y-2">
        <p className="text-xs font-bold text-slate-300">No Apps Available for Selected Scope</p>
        <p className="text-[11px] text-slate-400 max-w-md mx-auto">
          No apps match the selected platform filter. Ensure credentials for Apple App Store Connect or Google Play Console are configured in the Config page.
        </p>
      </div>
    );
  }

  // Enhance each project with momentum & quiet stats
  const enhancedProjects = projects.map((proj) => {
    let points = [];
    let googlePoints = [];
    let applePoints = [];
    let googleInstalls = 0;
    let appleInstalls = 0;

    const getTrendArray = (platFilter, ...keys) => {
      for (const k of keys) {
        if (!k) continue;
        const normalizedK = String(k).trim();
        if (!normalizedK) continue;

        // 1. Try platform-prefixed key
        if (platFilter && platFilter !== 'all') {
          const prefKey = `${platFilter}:${normalizedK}`;
          if (appTrends[prefKey]) {
            const entry = appTrends[prefKey];
            const data = entry?.dailyTrends || entry?.trends || (Array.isArray(entry) ? entry : []);
            if (data.length > 0) return data;
          }
        }

        // 2. Try exact bare key
        if (appTrends[normalizedK]) {
          const entry = appTrends[normalizedK];
          if (!platFilter || platFilter === 'all' || entry?.platform === platFilter || !entry?.platform) {
            const data = entry?.dailyTrends || entry?.trends || (Array.isArray(entry) ? entry : []);
            if (data.length > 0) return data;
          }
        }

        // 3. Fallback: check google / apple prefix if platFilter is unknown or 'all'
        if (!platFilter || platFilter === 'all' || platFilter === 'google') {
          const gKey = `google:${normalizedK}`;
          if (appTrends[gKey]) {
            const entry = appTrends[gKey];
            const data = entry?.dailyTrends || entry?.trends || (Array.isArray(entry) ? entry : []);
            if (data.length > 0) return data;
          }
        }
        if (!platFilter || platFilter === 'all' || platFilter === 'apple') {
          const aKey = `apple:${normalizedK}`;
          if (appTrends[aKey]) {
            const entry = appTrends[aKey];
            const data = entry?.dailyTrends || entry?.trends || (Array.isArray(entry) ? entry : []);
            if (data.length > 0) return data;
          }
        }
      }
      return [];
    };

    let gEntry = [];
    let aEntry = [];

    if (proj.isMerged) {
      gEntry = getTrendArray('google',
        proj.googlePackageName,
        proj.googleApp?.packageName,
        proj.googleApp?.name,
        proj.packageName,
        proj.name
      );
      aEntry = getTrendArray('apple',
        proj.appleBundleId,
        proj.appleApp?.bundleId,
        proj.appleApp?.packageName,
        proj.appleApp?.name,
        proj.bundleId,
        proj.packageName,
        proj.name
      );
    } else {
      const trendData = getTrendArray(proj.platform, proj.packageName, proj.bundleId, proj.name, proj.displayName);
      if (proj.platform === 'apple') {
        aEntry = trendData;
      } else if (proj.platform === 'google') {
        gEntry = trendData;
      } else {
        gEntry = getTrendArray('google', proj.packageName, proj.name);
        aEntry = getTrendArray('apple', proj.bundleId, proj.packageName, proj.name);
      }
    }

    googleInstalls = gEntry.reduce((sum, d) => sum + (d.dailyUserInstalls || d.dailyInstalls || 0), 0);
    appleInstalls = aEntry.reduce((sum, d) => sum + (d.dailyUserInstalls || d.dailyInstalls || 0), 0);

    const allDates = Array.from(new Set([
      ...gEntry.map(d => d.date),
      ...aEntry.map(d => d.date)
    ])).filter(Boolean).sort();

    const readMetric = (d) => {
      if (!d) return 0;
      if (sparkMetric === 'netGrowth') return d.netGrowth ?? ((d.dailyUserInstalls || d.dailyInstalls || 0) - (d.dailyUserUninstalls || d.dailyUninstalls || 0));
      if (sparkMetric === 'activeDevices') return d.activeDevices || 0;
      return d.dailyUserInstalls || d.dailyInstalls || 0;
    };

    if (allDates.length > 0) {
      const gMap = new Map(gEntry.map(d => [d.date, readMetric(d)]));
      const aMap = new Map(aEntry.map(d => [d.date, readMetric(d)]));

      allDates.forEach(date => {
        const gVal = gMap.get(date) || 0;
        const aVal = aMap.get(date) || 0;
        googlePoints.push(gVal);
        applePoints.push(aVal);
        points.push(gVal + aVal);
      });
    } else {
      const maxLen = Math.max(gEntry.length, aEntry.length);
      points = new Array(maxLen).fill(0);
      googlePoints = new Array(maxLen).fill(0);
      applePoints = new Array(maxLen).fill(0);
      for (let i = 0; i < maxLen; i++) {
        const gVal = readMetric(gEntry[i]);
        const aVal = readMetric(aEntry[i]);
        googlePoints[i] = gVal;
        applePoints[i] = aVal;
        points[i] = gVal + aVal;
      }
    }

    const totalInstalls = points.reduce((sum, v) => sum + v, 0);

    // 1. Fixed Last 7 Days vs Prior 7 Days Momentum (independent of selected date range filter)
    let momentumPct = 0;
    let momentumStr = '0%';
    let momentumType = 'neutral'; // 'positive', 'negative', 'neutral', 'quiet'

    const len = points.length;
    const last7Points = points.slice(Math.max(0, len - 7));
    const prior7Points = points.slice(Math.max(0, len - 14), Math.max(0, len - 7));

    const last7Sum = last7Points.reduce((a, b) => a + b, 0);
    const prior7Sum = prior7Points.reduce((a, b) => a + b, 0);

    // Check for "quiet app" state (no installs in 5+ consecutive days)
    let zeroCountAtEnd = 0;
    for (let i = points.length - 1; i >= 0; i--) {
      if (points[i] === 0) zeroCountAtEnd++;
      else break;
    }
    const isQuiet = zeroCountAtEnd >= 5;

    if (isQuiet && totalInstalls < 3) {
      momentumStr = '😶 No activity';
      momentumType = 'quiet';
      momentumPct = -999;
    } else if (prior7Sum === 0 && last7Sum === 0) {
      momentumStr = '0%';
      momentumType = 'neutral';
      momentumPct = 0;
    } else if (prior7Sum === 0 && last7Sum > 0) {
      momentumStr = '+100%';
      momentumType = 'positive';
      momentumPct = 100;
    } else if (prior7Sum > 0 && last7Sum === 0) {
      momentumStr = '-100%';
      momentumType = 'negative';
      momentumPct = -100;
    } else {
      const change = ((last7Sum - prior7Sum) / prior7Sum) * 100;
      momentumPct = change;
      if (change > 0) {
        momentumStr = `+${change.toFixed(0)}%`;
        momentumType = 'positive';
      } else if (change < 0) {
        momentumStr = `${change.toFixed(0)}%`;
        momentumType = 'negative';
      } else {
        momentumStr = '0%';
        momentumType = 'neutral';
      }
    }

    const latestDate = allDates.length > 0 ? allDates[allDates.length - 1] : null;

    return {
      proj,
      totalInstalls,
      googleInstalls,
      appleInstalls,
      dates: allDates,
      points,
      googlePoints,
      applePoints,
      momentumPct,
      momentumStr,
      momentumType,
      isQuiet,
      latestDate,
      asoScore: proj.asoScore || proj.aso
    };
  });

  // Sort grid according to user preference
  const sorted = [...enhancedProjects].sort((a, b) => {
    if (sortMode === 'decliners') {
      return a.momentumPct - b.momentumPct; // Decliners first (most negative first)
    }
    if (sortMode === 'installs') {
      return b.totalInstalls - a.totalInstalls;
    }
    return 0; // Default order
  });

  // Compute section-level latest data date across all cards
  const sectionLatestDate = enhancedProjects.reduce((maxDate, item) => {
    if (!item.latestDate) return maxDate;
    return (!maxDate || item.latestDate > maxDate) ? item.latestDate : maxDate;
  }, null);

  return (
    <div className="glass-card p-5 sm:p-6 border border-white/10 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-white/5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center space-x-2">
            <Layers size={18} className="text-accent-blue" />
            <h3 className="text-sm font-bold text-slate-200">Portfolio Performance Grid</h3>
            <span
              className="text-xs text-slate-400 font-semibold bg-white/5 px-2 py-0.5 rounded-full border border-white/10"
              title={rawAppCount && rawAppCount > projects.length ? `${rawAppCount} store listings grouped into ${projects.length} cross-platform apps` : undefined}
            >
              {projects.length} {projects.length === 1 ? 'App' : 'Apps'}
              {rawAppCount && rawAppCount > projects.length ? ` (${rawAppCount} Store Listings)` : ''}
            </span>
            {sectionLatestDate && (
              <span className="text-[11px] font-semibold text-slate-400 bg-white/5 border border-white/10 px-2 py-0.5 rounded-full font-mono">
                {formatAsOfDate(sectionLatestDate)}
              </span>
            )}
          </div>
          
          {/* Multi-Line Legend (only shown when multiple platforms exist) */}
          {projects.some(p => p.platform === 'apple') && projects.some(p => p.platform === 'google') && (
            <div className="flex items-center space-x-3 text-xs font-semibold text-slate-300 bg-slate-950/40 px-3 py-1 rounded-xl border border-white/10">
              <span className="flex items-center gap-1.5" title="Combined Multi-Platform Installs (Solid Blue)">
                <span className="w-3 h-1 bg-[#00d2ff] rounded-full inline-block shadow-sm shadow-[#00d2ff]/50" />
                Combined
              </span>
              <span className="flex items-center gap-1.5" title="Google Play Store Installs (Dotted Green)">
                <span className="w-3 h-1 border-b-2 border-dashed border-[#34d399] inline-block shadow-sm shadow-[#34d399]/50" />
                Android
              </span>
              <span className="flex items-center gap-1.5" title="Apple App Store Installs (Dotted White)">
                <span className="w-3 h-1 border-b-2 border-dashed border-white inline-block shadow-sm shadow-white/50" />
                Apple
              </span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Chart Type Toggle (Area vs Bar) */}
          <div className="flex items-center space-x-1 bg-white/5 p-1 rounded-xl border border-white/10 text-xs">
            <button
              type="button"
              onClick={() => setChartType('area')}
              title="Smooth Area Chart"
              className={clsx(
                "flex items-center gap-1 px-2 py-1 rounded-lg font-semibold transition-all cursor-pointer",
                chartType === 'area' ? 'bg-accent-blue text-slate-950 font-bold shadow-sm' : 'text-slate-400 hover:text-white'
              )}
            >
              <TrendingUp size={13} />
              <span>Area</span>
            </button>
            <button
              type="button"
              onClick={() => setChartType('bar')}
              title="Daily Bar Chart"
              className={clsx(
                "flex items-center gap-1 px-2 py-1 rounded-lg font-semibold transition-all cursor-pointer",
                chartType === 'bar' ? 'bg-accent-blue text-slate-950 font-bold shadow-sm' : 'text-slate-400 hover:text-white'
              )}
            >
              <BarChart3 size={13} />
              <span>Bar</span>
            </button>
          </div>

          {/* Sparkline Metric Selector */}
          <div className="flex items-center space-x-1 bg-white/5 p-1 rounded-xl border border-white/10 text-xs">
            {[
              { id: 'installs', label: 'Installs' },
              { id: 'netGrowth', label: 'Net' },
              { id: 'activeDevices', label: 'Active' }
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setSparkMetric(m.id)}
                className={clsx(
                  "px-2 py-1 rounded-lg font-semibold transition-all cursor-pointer",
                  sparkMetric === m.id ? 'bg-accent-blue text-slate-950 font-bold shadow-sm' : 'text-slate-400 hover:text-white'
                )}
              >
                {m.label}
              </button>
            ))}
          </div>

          {/* Sorting Toggle */}
          <div className="flex items-center space-x-1 bg-white/5 p-1 rounded-xl border border-white/10 text-xs">
            <ArrowUpDown size={13} className="text-slate-400 ml-1.5 mr-0.5" />
            <button
              onClick={() => setSortMode('installs')}
              className={clsx(
                "px-2.5 py-1 rounded-lg font-semibold transition-all cursor-pointer",
                sortMode === 'installs' ? 'bg-indigo-600 text-white shadow-md' : 'text-slate-400 hover:text-white'
              )}
            >
              Top Installs
            </button>
            <button
              onClick={() => setSortMode('decliners')}
              className={clsx(
                "px-2.5 py-1 rounded-lg font-semibold transition-all cursor-pointer",
                sortMode === 'decliners' ? 'bg-indigo-600 text-white shadow-md' : 'text-slate-400 hover:text-white'
              )}
            >
              Decliners First
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
        {sorted.map(({ proj, totalInstalls, googleInstalls, appleInstalls, dates, points, googlePoints, applePoints, momentumStr, momentumType, asoScore, latestDate }) => {
          const hasTrends = points.length > 0 && points.some(v => v !== 0);
          const isPairedMerged = proj.isMerged && proj.googleApp && proj.appleApp;
          const showBreakdown = isPairedMerged || (appleInstalls > 0 && googleInstalls > 0);
          const metricLabel = sparkMetric === 'netGrowth' ? 'Net Growth' : sparkMetric === 'activeDevices' ? 'Active Devices' : 'Installs';
          const peakVal = points.length > 0 ? Math.max(...points, 0) : 0;
          const avgVal = points.length > 0 ? (points.reduce((a, b) => a + b, 0) / points.length).toFixed(1) : '0';

          return (
            <div
              key={proj.index || proj.packageName}
              className={clsx(
                "bg-slate-900/60 hover:bg-slate-900/85 border border-white/10 hover:border-white/25 p-4 sm:p-5 rounded-2xl transition-all flex flex-col justify-between space-y-3 group min-h-[210px] shadow-lg hover:shadow-xl",
                momentumType === 'quiet' && "opacity-75 hover:opacity-100"
              )}
            >
              <div className="space-y-3">
                {/* Header: Icon, Platform Store Icons, App Title, ASO Score */}
                <div className="flex items-center justify-between gap-2 min-w-0">
                  <div className="flex items-center space-x-2.5 min-w-0 flex-1">
                    <AppIcon iconUrl={proj.iconUrl} name={proj.name} platform={proj.platform} className="w-7 h-7 rounded-xl shadow-md shrink-0 border border-white/10" />
                    <div className="flex items-center space-x-1.5 min-w-0 flex-1">
                      {isPairedMerged ? (
                        <div className="flex items-center space-x-0.5 shrink-0 bg-white/5 px-1 py-0.5 rounded border border-white/10" title="Available on Apple App Store & Google Play Store">
                          <AppleStoreIcon size={12} className="text-sky-300 shrink-0" />
                          <PlayStoreIcon size={12} className="text-emerald-400 shrink-0" />
                        </div>
                      ) : proj.platform === 'apple' ? (
                        <AppleStoreIcon size={12} className="text-sky-300/80 shrink-0" />
                      ) : (
                        <PlayStoreIcon size={12} className="text-emerald-400/80 shrink-0" />
                      )}
                      <span
                        className="text-xs sm:text-sm font-extrabold text-white truncate leading-tight"
                        title={proj.name}
                      >
                        {proj.name}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {asoScore != null && asoScore > 0 && (
                      <span
                        className="text-[10px] font-bold px-2 py-0.5 rounded-lg bg-white/5 border border-white/10 text-slate-300 font-mono"
                        title={`ASO Score: ${asoScore}`}
                      >
                        ASO {asoScore}
                      </span>
                    )}
                  </div>
                </div>

                {/* Period Installs & Platform Breakdown Pill */}
                <div className="flex items-end justify-between gap-2 pt-1">
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Period Installs</span>
                    <div className="flex items-center space-x-2 mt-0.5">
                      <p className="text-xl sm:text-2xl font-black text-white tracking-tight">{formatNumber(totalInstalls)}</p>
                      <span
                        className={clsx(
                          "text-[10px] font-extrabold px-2 py-0.5 rounded-md font-mono border whitespace-nowrap shadow-sm",
                          momentumType === 'positive'
                            ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                            : momentumType === 'negative'
                            ? "bg-rose-500/15 text-rose-400 border-rose-500/30"
                            : momentumType === 'quiet'
                            ? "bg-slate-800 text-slate-400 border-slate-700"
                            : "bg-white/5 text-slate-400 border-white/10"
                        )}
                        title="7d vs prior 7d momentum"
                      >
                        {momentumStr}
                      </span>
                    </div>
                  </div>

                  {/* Store Platform Breakdown Pill or Peak/Avg */}
                  {showBreakdown ? (
                    <div className="flex items-center space-x-1.5 text-[10px] font-semibold bg-slate-950/60 px-2.5 py-1 rounded-xl border border-white/10 shrink-0 font-mono shadow-inner">
                      <span className="text-sky-300 flex items-center gap-1">
                        <AppleStoreIcon size={10} /> {formatNumber(appleInstalls)}
                      </span>
                      <span className="text-slate-600 font-bold">•</span>
                      <span className="text-emerald-400 flex items-center gap-1">
                        <PlayStoreIcon size={10} /> {formatNumber(googleInstalls)}
                      </span>
                    </div>
                  ) : (
                    <div className="text-[11px] font-mono text-slate-400 font-medium bg-white/5 px-2 py-0.5 rounded-lg border border-white/5 shrink-0" title={`Peak daily ${metricLabel.toLowerCase()}: ${peakVal} • Daily average: ${avgVal}`}>
                      peak {peakVal} • {avgVal}/d
                    </div>
                  )}
                </div>
              </div>

              {/* Interactive Mini EChart Container */}
              <div className="h-20 w-full bg-slate-950/50 rounded-xl px-2 py-1.5 border border-white/5 group-hover:border-white/15 transition-all">
                {hasTrends ? (
                  <MiniAppChart
                    dates={dates}
                    points={points}
                    applePoints={applePoints}
                    googlePoints={googlePoints}
                    showBreakdown={showBreakdown}
                    chartType={chartType}
                    metricLabel={metricLabel}
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-[11px] text-slate-500 font-mono">
                    No trend data in range
                  </div>
                )}
              </div>

              {/* Card Footer: Peak/Avg or As-of + Open Detail Button */}
              <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/5">
                <span className="text-[10px] font-mono text-slate-400 truncate">
                  {showBreakdown
                    ? `peak ${peakVal} • ${avgVal}/d`
                    : (latestDate ? formatAsOfDate(latestDate) : 'Interactive trend')}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  {onPairingsUpdated && (
                    <button
                      type="button"
                      onClick={() => setLinkingApp(proj)}
                      title={isPairedMerged ? 'Manage linked iOS & Android stats' : 'Link stats with counterpart platform'}
                      className={clsx(
                        "inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-semibold transition-all cursor-pointer",
                        isPairedMerged
                          ? "bg-accent-blue/10 text-accent-blue border-accent-blue/30 hover:bg-accent-blue/20"
                          : "bg-white/5 text-slate-400 hover:text-white border-white/10 hover:bg-white/10"
                      )}
                    >
                      <Link2 size={12} />
                      <span>{isPairedMerged ? 'Linked' : 'Link'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onSelectProject && onSelectProject(getProjectUrlSegment(proj))}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/5 hover:bg-accent-blue text-slate-200 hover:text-slate-950 border border-white/10 hover:border-accent-blue text-[11px] font-bold transition-all cursor-pointer shrink-0"
                  >
                    <span>Open Details</span>
                    <ArrowUpRight size={13} />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {linkingApp && (
        <LinkAppModal
          app={linkingApp}
          projects={allProjects.length > 0 ? allProjects : projects}
          pairings={pairings}
          authToken={authToken}
          isStaticMode={isStaticMode}
          isDemoMode={isDemoMode}
          onClose={() => setLinkingApp(null)}
          onSaved={onPairingsUpdated}
        />
      )}
    </div>
  );
}
