import React, { useState, useEffect, useMemo } from 'react';
import { Layers, BarChart2 } from 'lucide-react';
import EChart from './EChart';
import { apiFetch } from '../lib/api';
import { generateDemoDimensionSeries } from '../lib/mockData';
import { formatShortDate } from '../lib/chartUtils';
import { formatNumber } from '../lib/format';
import { CATEGORICAL_PALETTE } from '../lib/chartTheme';

/**
 * Renders 100% normalized / absolute Version Adoption Stacked Area chart
 * plus Pre vs Post Release 7-day impact bars.
 */
export default function VersionAdoptionChart({
  packageName,
  platform,
  dateRange,
  releases = [],
  authToken,
  isStaticMode,
  isDemoMode
}) {
  const [seriesData, setSeriesData] = useState(null);
  const [normalized, setNormalized] = useState(true);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let active = true;
    if (!packageName || packageName === 'all') {
      setSeriesData(null);
      return;
    }

    const load = async () => {
      setLoading(true);
      try {
        if (isDemoMode) {
          const mock = generateDemoDimensionSeries(dateRange?.start || '2026-10-01', dateRange?.end || '2026-10-30');
          if (active) setSeriesData(mock);
          return;
        }
        const params = new URLSearchParams({
          packageName,
          platform: platform || 'google',
          dimension: 'app_version',
          limit: '6'
        });
        if (dateRange?.start) params.set('startDate', dateRange.start);
        if (dateRange?.end) params.set('endDate', dateRange.end);
        const res = await apiFetch(`/api/analytics/dimension-series?${params.toString()}`, {}, authToken, isStaticMode);
        if (res.ok) {
          const json = await res.json();
          if (active) setSeriesData(json);
        }
      } catch (err) {
        console.warn('[VersionAdoptionChart] Failed to fetch version series:', err.message);
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => { active = false; };
  }, [packageName, platform, dateRange?.start, dateRange?.end, authToken, isStaticMode, isDemoMode]);

  const adoptionOption = useMemo(() => {
    const dates = seriesData?.dates || [];
    const series = seriesData?.series || [];
    if (!dates.length || !series.length) return null;

    const totalsPerDay = dates.map((_, idx) => series.reduce((s, row) => s + (row.values[idx] || 0), 0));

    return {
      grid: { top: 30, left: 10, right: 14, bottom: 16, containLabel: true },
      tooltip: {
        trigger: 'axis',
        formatter: (params) => {
          if (!params || !params.length) return '';
          const idx = params[0].dataIndex;
          const lines = [`<div style="font-weight:700;color:#fff;margin-bottom:4px">${dates[idx]}</div>`];
          params.forEach((p) => {
            const rawVal = series.find((s) => s.label === p.seriesName)?.values[idx] ?? 0;
            const labelVal = normalized ? `${p.value}% (${formatNumber(rawVal)})` : formatNumber(p.value);
            lines.push(
              `<div style="display:flex;justify-content:space-between;gap:12px;font-size:12px;">` +
              `<span>${p.marker}${p.seriesName}</span><strong style="font-family:monospace;color:#fff">${labelVal}</strong></div>`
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
        textStyle: { color: 'rgba(255,255,255,0.7)', fontSize: 10 }
      },
      xAxis: {
        type: 'category',
        boundaryGap: false,
        data: dates.map((d) => formatShortDate(d)),
        axisLabel: { color: 'rgba(255,255,255,0.55)', fontSize: 10 }
      },
      yAxis: {
        type: 'value',
        min: 0,
        max: normalized ? 100 : undefined,
        axisLabel: {
          color: 'rgba(255,255,255,0.55)',
          fontSize: 10,
          formatter: (v) => (normalized ? `${v}%` : formatNumber(v))
        }
      },
      series: series.map((row, idx) => {
        const color = CATEGORICAL_PALETTE[idx % CATEGORICAL_PALETTE.length];
        return {
          name: row.label,
          type: 'line',
          stack: 'versions',
          smooth: 0.3,
          showSymbol: false,
          areaStyle: { opacity: 0.45 },
          lineStyle: { color, width: 1.5 },
          itemStyle: { color },
          data: row.values.map((v, dIdx) => {
            if (!normalized) return v;
            const tot = totalsPerDay[dIdx] || 0;
            return tot > 0 ? parseFloat(((v / tot) * 100).toFixed(1)) : 0;
          })
        };
      })
    };
  }, [seriesData, normalized]);

  const impactOption = useMemo(() => {
    const withImpact = (releases || []).filter(
      (r) => r.impact && (r.impact.avgPreInstalls > 0 || r.impact.avgPostInstalls > 0 || r.impact.avgPreUninstalls > 0 || r.impact.avgPostUninstalls > 0)
    ).slice(0, 5);
    if (!withImpact.length) return null;

    const labels = withImpact.map((r) => (r.version?.startsWith('v') ? r.version : `v${r.version}`));

    return {
      grid: { top: 28, left: 10, right: 12, bottom: 12, containLabel: true },
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
      legend: { top: 0, right: 4, textStyle: { color: 'rgba(255,255,255,0.65)', fontSize: 10 } },
      xAxis: { type: 'category', data: labels, axisLabel: { color: 'rgba(255,255,255,0.75)', fontSize: 10 } },
      yAxis: { type: 'value', min: 0, axisLabel: { color: 'rgba(255,255,255,0.5)', fontSize: 10, formatter: (v) => formatNumber(v) } },
      series: [
        {
          name: 'Pre-Release Avg Installs',
          type: 'bar',
          barMaxWidth: 20,
          data: withImpact.map((r) => Math.round(r.impact.avgPreInstalls || 0)),
          itemStyle: { color: 'rgba(148, 163, 184, 0.55)', borderRadius: [4, 4, 0, 0] }
        },
        {
          name: 'Post-Release Avg Installs',
          type: 'bar',
          barMaxWidth: 20,
          data: withImpact.map((r) => Math.round(r.impact.avgPostInstalls || 0)),
          itemStyle: { color: '#00ff88', borderRadius: [4, 4, 0, 0] }
        }
      ]
    };
  }, [releases]);

  if (!adoptionOption && !impactOption && !loading) return null;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <div className="glass-card p-5 border border-white/10">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div>
            <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
              <Layers size={15} className="text-accent-blue" />
              <span>Version Adoption Over Time</span>
            </h3>
            <p className="text-xs text-slate-400">Daily rollout share across app versions</p>
          </div>
          <div className="flex items-center bg-white/5 p-0.5 rounded-lg border border-white/10 text-[10px]">
            <button
              type="button"
              onClick={() => setNormalized(true)}
              className={`px-2 py-0.5 rounded font-semibold cursor-pointer ${normalized ? 'bg-accent-blue text-slate-950 font-bold' : 'text-slate-400 hover:text-white'}`}
            >
              100%
            </button>
            <button
              type="button"
              onClick={() => setNormalized(false)}
              className={`px-2 py-0.5 rounded font-semibold cursor-pointer ${!normalized ? 'bg-accent-blue text-slate-950 font-bold' : 'text-slate-400 hover:text-white'}`}
            >
              Volume
            </button>
          </div>
        </div>
        <div className="h-[240px]">
          {loading ? (
            <div className="h-full flex items-center justify-center text-xs text-slate-400 animate-pulse">Loading version series...</div>
          ) : adoptionOption ? (
            <EChart option={adoptionOption} />
          ) : (
            <div className="h-full flex items-center justify-center text-xs text-slate-500 italic">
              Select a single app with cached <code className="mx-1 text-slate-400">app_version</code> reports to view rollout curves.
            </div>
          )}
        </div>
      </div>

      <div className="glass-card p-5 border border-white/10">
        <div className="mb-3">
          <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
            <BarChart2 size={15} className="text-emerald-400" />
            <span>Pre vs. Post Release Impact (7-Day Avg)</span>
          </h3>
          <p className="text-xs text-slate-400">Daily installs before vs after recent builds</p>
        </div>
        <div className="h-[240px]">
          {impactOption ? (
            <EChart option={impactOption} />
          ) : (
            <div className="h-full flex items-center justify-center text-xs text-slate-500 italic">
              Release impact correlations appear when releases fall within the active date range.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
