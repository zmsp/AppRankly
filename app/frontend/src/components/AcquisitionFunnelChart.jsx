import React, { useState, useEffect, useMemo } from 'react';
import { Filter, Compass } from 'lucide-react';
import EChart from './EChart';
import { apiFetch } from '../lib/api';
import { generateDemoFunnel } from '../lib/mockData';
import { formatShortDate } from '../lib/chartUtils';
import { formatNumber } from '../lib/format';
import { CATEGORICAL_PALETTE } from '../lib/chartTheme';

export default function AcquisitionFunnelChart({
  packageName,
  dateRange,
  authToken,
  isStaticMode,
  isDemoMode
}) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      try {
        if (isDemoMode) {
          const mock = generateDemoFunnel(dateRange?.start || '2026-10-01', dateRange?.end || '2026-10-30');
          if (active) setData(mock);
          return;
        }
        const params = new URLSearchParams();
        if (packageName && packageName !== 'all') params.set('packageName', packageName);
        if (dateRange?.start) params.set('startDate', dateRange.start);
        if (dateRange?.end) params.set('endDate', dateRange.end);
        const res = await apiFetch(`/api/analytics/funnel?${params.toString()}`, {}, authToken, isStaticMode);
        if (res.ok) {
          const json = await res.json();
          if (active) setData(json);
        }
      } catch (err) {
        console.warn('[AcquisitionFunnelChart] Failed to fetch funnel:', err.message);
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => { active = false; };
  }, [packageName, dateRange?.start, dateRange?.end, authToken, isStaticMode, isDemoMode]);

  const funnelOption = useMemo(() => {
    const t = data?.totals;
    if (!t || (!t.impressions && !t.pageViews && !t.installs)) return null;

    const stages = [
      { name: 'Impressions', value: t.impressions || 0, itemStyle: { color: '#00d2ff' } },
      { name: 'Page Views', value: t.pageViews || 0, itemStyle: { color: '#6366f1' } },
      { name: 'Installs', value: t.installs || 0, itemStyle: { color: '#00ff88' } }
    ].filter((s) => s.value > 0);

    return {
      tooltip: {
        trigger: 'item',
        formatter: (p) => `<div style="font-weight:700;color:#fff">${p.name}</div><div style="font-size:12px">${formatNumber(p.value)}</div>`
      },
      series: [
        {
          name: 'Store Funnel',
          type: 'funnel',
          left: '10%',
          top: 16,
          bottom: 16,
          width: '80%',
          sort: 'descending',
          gap: 4,
          label: {
            show: true,
            position: 'inside',
            color: '#090d16',
            fontWeight: 'bold',
            fontSize: 11,
            formatter: (p) => `${p.name}: ${formatNumber(p.value)}`
          },
          itemStyle: { borderColor: '#090d16', borderWidth: 2 },
          data: stages
        }
      ]
    };
  }, [data]);

  const sourcesOption = useMemo(() => {
    const daily = data?.daily || [];
    if (!daily.length) return null;

    const sourceNames = Array.from(
      new Set(daily.flatMap((d) => Object.keys(d.sources || {})))
    ).slice(0, 6);

    if (!sourceNames.length) return null;

    return {
      grid: { top: 30, left: 10, right: 14, bottom: 12, containLabel: true },
      tooltip: { trigger: 'axis' },
      legend: {
        type: 'scroll',
        top: 0,
        left: 0,
        right: 0,
        textStyle: { color: 'rgba(255,255,255,0.65)', fontSize: 10 }
      },
      xAxis: {
        type: 'category',
        boundaryGap: false,
        data: daily.map((d) => formatShortDate(d.date)),
        axisLabel: { color: 'rgba(255,255,255,0.55)', fontSize: 10 }
      },
      yAxis: {
        type: 'value',
        axisLabel: { color: 'rgba(255,255,255,0.55)', fontSize: 10, formatter: (v) => formatNumber(v) }
      },
      series: sourceNames.map((src, idx) => {
        const color = CATEGORICAL_PALETTE[idx % CATEGORICAL_PALETTE.length];
        return {
          name: src,
          type: 'line',
          stack: 'sources',
          smooth: 0.3,
          showSymbol: false,
          areaStyle: { opacity: 0.35 },
          lineStyle: { color, width: 1.5 },
          itemStyle: { color },
          data: daily.map((d) => d.sources?.[src] || 0)
        };
      })
    };
  }, [data]);

  if (loading && !data) {
    return (
      <div className="glass-card p-6 border border-white/10 text-xs text-slate-400 animate-pulse">
        Loading App Store engagement funnel...
      </div>
    );
  }

  if (!funnelOption) {
    return (
      <div className="glass-card p-8 border border-white/10 text-center space-y-2">
        <Filter size={22} className="mx-auto text-slate-500" />
        <h4 className="text-sm font-bold text-white">No Engagement Funnel Data Yet</h4>
        <p className="text-xs text-slate-400 max-w-md mx-auto">
          Apple App Store engagement metrics (<code className="text-slate-300">fact_apple_engagement</code>) power Impressions → Page Views → Installs conversion and Search/Browse source breakdowns when populated.
        </p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <div className="glass-card p-5 border border-white/10">
        <div className="flex items-center justify-between mb-3">
          <div>
            <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
              <Filter size={15} className="text-accent-blue" />
              <span>Store Listing Funnel</span>
            </h3>
            <p className="text-xs text-slate-400">Impressions → Page Views → Installs</p>
          </div>
          <div className="flex items-center gap-2 text-[11px] font-mono">
            <span className="px-2 py-0.5 rounded bg-indigo-500/15 border border-indigo-500/30 text-indigo-300">
              TTR {data.totals.tapThroughRate}%
            </span>
            <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300">
              CVR {data.totals.conversionRate}%
            </span>
          </div>
        </div>
        <div className="h-[240px]">
          <EChart option={funnelOption} />
        </div>
      </div>

      <div className="glass-card p-5 border border-white/10">
        <div className="mb-3">
          <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
            <Compass size={15} className="text-purple-400" />
            <span>Acquisition Traffic Sources</span>
          </h3>
          <p className="text-xs text-slate-400">Search, Browse, App Referrer, and Web Referrer volume</p>
        </div>
        <div className="h-[240px]">
          {sourcesOption ? (
            <EChart option={sourcesOption} />
          ) : (
            <div className="h-full flex items-center justify-center text-xs text-slate-500">No daily source series</div>
          )}
        </div>
      </div>
    </div>
  );
}
