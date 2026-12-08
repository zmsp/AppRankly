import React, { useState, useEffect, useMemo } from 'react';
import { DollarSign, ShoppingBag, Repeat, TrendingUp, Globe } from 'lucide-react';
import EChart from './EChart';
import { apiFetch } from '../lib/api';
import { generateDemoRevenue } from '../lib/mockData';
import { formatCountryLabel, formatShortDate } from '../lib/chartUtils';
import { formatNumber } from '../lib/format';
import { CATEGORICAL_PALETTE } from '../lib/chartTheme';

const PRODUCT_LABELS = {
  free_download: 'Free Installs',
  paid_download: 'Paid App',
  in_app_purchase: 'In-App Purchases',
  subscription: 'Subscriptions',
  non_renewing_subscription: 'Non-Renewing Sub',
  update_redownload: 'Updates / Redownloads',
  other: 'Other'
};

export default function RevenueTrackerPanel({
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
          const mock = generateDemoRevenue(dateRange?.start || '2026-10-01', dateRange?.end || '2026-10-30');
          if (active) setData(mock);
          return;
        }
        const params = new URLSearchParams();
        if (dateRange?.start) params.set('startDate', dateRange.start);
        if (dateRange?.end) params.set('endDate', dateRange.end);
        const res = await apiFetch(`/api/analytics/revenue?${params.toString()}`, {}, authToken, isStaticMode);
        if (res.ok) {
          const json = await res.json();
          if (active) setData(json);
        }
      } catch (err) {
        console.warn('[RevenueTrackerPanel] Failed to fetch revenue:', err.message);
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => { active = false; };
  }, [packageName, dateRange?.start, dateRange?.end, authToken, isStaticMode, isDemoMode]);

  const dailyOption = useMemo(() => {
    const daily = data?.dailyFinancials || [];
    if (!daily.length) return null;

    return {
      grid: { top: 28, left: 10, right: 14, bottom: 38, containLabel: true },
      tooltip: {
        trigger: 'axis',
        formatter: (params) => {
          if (!params || !params.length) return '';
          const rawDate = daily[params[0].dataIndex]?.date || params[0].axisValue;
          const lines = [`<div style="font-weight:700;color:#fff;margin-bottom:4px">${rawDate}</div>`];
          params.forEach((p) => {
            const val = p.seriesName === 'Proceeds' ? `$${Number(p.value || 0).toFixed(2)}` : formatNumber(p.value);
            lines.push(
              `<div style="display:flex;justify-content:space-between;gap:12px;font-size:12px;">` +
              `<span>${p.marker}${p.seriesName}</span><strong style="font-family:monospace;color:#fff">${val}</strong></div>`
            );
          });
          return lines.join('');
        }
      },
      legend: { top: 0, right: 8, textStyle: { color: 'rgba(255,255,255,0.65)', fontSize: 10 } },
      xAxis: {
        type: 'category',
        data: daily.map((d) => formatShortDate(d.date)),
        axisLabel: { color: 'rgba(255,255,255,0.55)', fontSize: 10 }
      },
      yAxis: [
        {
          type: 'value',
          min: 0,
          axisLabel: { color: 'rgba(255,255,255,0.55)', fontSize: 10, formatter: (v) => `$${formatNumber(v)}` }
        },
        {
          type: 'value',
          min: 0,
          splitLine: { show: false },
          axisLabel: { color: 'rgba(0, 210, 255, 0.7)', fontSize: 10, formatter: (v) => formatNumber(v) }
        }
      ],
      dataZoom: [
        { type: 'inside' },
        { type: 'slider', height: 16, bottom: 4, showDetail: false }
      ],
      series: [
        {
          name: 'Proceeds',
          type: 'bar',
          yAxisIndex: 0,
          barMaxWidth: 20,
          data: daily.map((d) => Math.round((d.proceeds || 0) * 100) / 100),
          itemStyle: { color: 'rgba(0, 255, 136, 0.65)', borderColor: '#00ff88', borderWidth: 1, borderRadius: [4, 4, 0, 0] }
        },
        {
          name: 'Units',
          type: 'line',
          yAxisIndex: 1,
          smooth: 0.35,
          showSymbol: false,
          data: daily.map((d) => d.units || 0),
          lineStyle: { color: '#00d2ff', width: 2.5 },
          itemStyle: { color: '#00d2ff' }
        }
      ]
    };
  }, [data]);

  const mixOption = useMemo(() => {
    const breakdown = data?.productTypeBreakdown || {};
    const entries = Object.entries(breakdown).filter(([, v]) => v > 0);
    if (!entries.length) return null;

    return {
      tooltip: {
        trigger: 'item',
        formatter: (p) => `<div style="font-weight:700;color:#fff">${p.name}</div><div style="font-size:12px">${formatNumber(p.value)} units (${p.percent}%)</div>`
      },
      legend: {
        type: 'scroll',
        orient: 'vertical',
        right: 4,
        top: 'middle',
        textStyle: { color: 'rgba(255,255,255,0.7)', fontSize: 10 }
      },
      series: [
        {
          type: 'pie',
          radius: ['46%', '74%'],
          center: ['34%', '50%'],
          label: { show: false },
          itemStyle: { borderColor: '#090d16', borderWidth: 2, borderRadius: 6 },
          data: entries.map(([key, val], idx) => ({
            name: PRODUCT_LABELS[key] || key,
            value: val,
            itemStyle: { color: CATEGORICAL_PALETTE[idx % CATEGORICAL_PALETTE.length] }
          }))
        }
      ]
    };
  }, [data]);

  const countryOption = useMemo(() => {
    const countries = Object.entries(data?.countryBreakdown || {})
      .map(([code, vals]) => ({ code, label: formatCountryLabel(code), proceeds: vals.proceeds || 0, units: vals.units || 0 }))
      .filter((c) => c.proceeds > 0 || c.units > 0)
      .sort((a, b) => (b.proceeds - a.proceeds) || (b.units - a.units))
      .slice(0, 8)
      .reverse();

    if (!countries.length) return null;

    const useProceeds = countries.some((c) => c.proceeds > 0);

    return {
      grid: { top: 8, left: 8, right: 20, bottom: 8, containLabel: true },
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (params) => {
          const item = countries[params[0]?.dataIndex];
          if (!item) return '';
          return `<div style="font-weight:700;color:#fff">${item.label}</div>` +
            `<div style="font-size:12px">Proceeds: <strong>$${item.proceeds.toFixed(2)}</strong> • Units: <strong>${formatNumber(item.units)}</strong></div>`;
        }
      },
      xAxis: {
        type: 'value',
        axisLabel: {
          color: 'rgba(255,255,255,0.5)',
          fontSize: 10,
          formatter: (v) => (useProceeds ? `$${formatNumber(v)}` : formatNumber(v))
        }
      },
      yAxis: {
        type: 'category',
        data: countries.map((c) => (c.label.length > 16 ? `${c.label.slice(0, 14)}…` : c.label)),
        axisLabel: { color: 'rgba(255,255,255,0.8)', fontSize: 11 }
      },
      series: [
        {
          type: 'bar',
          barMaxWidth: 14,
          data: countries.map((c) => (useProceeds ? Math.round(c.proceeds * 100) / 100 : c.units)),
          itemStyle: { color: '#38bdf8', borderRadius: [0, 6, 6, 0] }
        }
      ]
    };
  }, [data]);

  if (loading && !data) {
    return (
      <div className="glass-card p-6 border border-white/10 text-xs text-slate-400 animate-pulse">
        Loading Apple sales & monetization metrics...
      </div>
    );
  }

  const paidPlusIap = (data?.paidUnits || 0) + (data?.iapUnits || 0) + (data?.subscriptionUnits || 0);
  const totalDownloads = (data?.freeUnits || 0) + (data?.paidUnits || 0);
  const arpd = totalDownloads > 0 ? (data.totalProceeds / totalDownloads) : 0;
  const paidConversion = totalDownloads > 0 ? (paidPlusIap / totalDownloads) * 100 : 0;
  const hasAnyData = (data?.dailyFinancials?.length || 0) > 0 || (data?.totalUnits || 0) > 0;

  if (!hasAnyData) {
    return (
      <div className="glass-card p-8 border border-white/10 text-center space-y-2">
        <DollarSign size={24} className="mx-auto text-slate-500" />
        <h4 className="text-sm font-bold text-white">No Apple Sales / Revenue Reports Found</h4>
        <p className="text-xs text-slate-400 max-w-md mx-auto">
          Apple App Store Connect daily sales TSV reports (<code className="text-slate-300">sales_YYYY-MM-DD.txt</code>) populate proceeds, IAP, and subscription analytics automatically once synced.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="glass-card p-4 border border-white/10">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
            <span>Total Proceeds</span>
            <DollarSign size={14} className="text-emerald-400" />
          </div>
          <div className="text-2xl font-black text-emerald-400 font-mono">
            ${formatNumber(Math.round((data.totalProceeds || 0) * 100) / 100)}
          </div>
          <p className="text-[11px] text-white/40 mt-0.5">Developer net proceeds</p>
        </div>

        <div className="glass-card p-4 border border-white/10">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
            <span>Monetized Units</span>
            <ShoppingBag size={14} className="text-accent-blue" />
          </div>
          <div className="text-2xl font-black text-white font-mono">{formatNumber(paidPlusIap)}</div>
          <p className="text-[11px] text-white/40 mt-0.5">
            {formatNumber(data.subscriptionUnits || 0)} subs • {formatNumber(data.iapUnits || 0)} IAP
          </p>
        </div>

        <div className="glass-card p-4 border border-white/10">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
            <span>ARPD</span>
            <TrendingUp size={14} className="text-purple-400" />
          </div>
          <div className="text-2xl font-black text-purple-300 font-mono">${arpd.toFixed(2)}</div>
          <p className="text-[11px] text-white/40 mt-0.5">Avg proceeds / download</p>
        </div>

        <div className="glass-card p-4 border border-white/10">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
            <span>Paid / IAP Rate</span>
            <Repeat size={14} className="text-amber-400" />
          </div>
          <div className="text-2xl font-black text-amber-300 font-mono">{paidConversion.toFixed(1)}%</div>
          <p className="text-[11px] text-white/40 mt-0.5">Monetized vs first downloads</p>
        </div>
      </div>

      {/* Charts */}
      <div className="glass-card p-5 border border-white/10">
        <div className="flex items-center justify-between mb-3">
          <div>
            <h3 className="text-sm font-bold text-white">Daily Developer Proceeds & Units</h3>
            <p className="text-xs text-slate-400">Net revenue alongside transaction volume</p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(data.currencyBreakdown || {}).slice(0, 4).map(([curr, val]) => (
              <span key={curr} className="text-[10px] font-mono px-2 py-0.5 rounded bg-white/5 border border-white/10 text-slate-300">
                {curr}: {formatNumber(Math.round(val * 100) / 100)}
              </span>
            ))}
          </div>
        </div>
        <div className="h-[280px]">
          <EChart option={dailyOption} />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="glass-card p-5 border border-white/10">
          <h3 className="text-sm font-bold text-white mb-1">Monetization Mix</h3>
          <p className="text-xs text-slate-400 mb-3">Units split across Free, Paid, IAP, and Subscriptions</p>
          <div className="h-[240px]">
            {mixOption ? <EChart option={mixOption} /> : <div className="h-full flex items-center justify-center text-xs text-slate-500">No product type data</div>}
          </div>
        </div>

        <div className="glass-card p-5 border border-white/10">
          <h3 className="text-sm font-bold text-white mb-1 flex items-center gap-1.5">
            <Globe size={15} className="text-accent-blue" />
            <span>Top Markets by Proceeds</span>
          </h3>
          <p className="text-xs text-slate-400 mb-3">Highest-grossing App Store territories</p>
          <div className="h-[240px]">
            {countryOption ? <EChart option={countryOption} /> : <div className="h-full flex items-center justify-center text-xs text-slate-500">No territory revenue data</div>}
          </div>
        </div>
      </div>
    </div>
  );
}
