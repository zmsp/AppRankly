import React, { useMemo } from 'react';
import { Star } from 'lucide-react';
import EChart from './EChart';
import { formatShortDate, normalizeDateStr } from '../lib/chartUtils';
import { formatNumber } from '../lib/format';

export default function RatingsTrendChart({
  dailyTrends = [],
  ratingsDistribution = null,
  averageRating = 0,
  releases = []
}) {
  const ratingPoints = useMemo(() => {
    return (dailyTrends || []).filter(
      (d) => (d.dailyAvgRating !== undefined && d.dailyAvgRating > 0) || (d.totalAvgRating !== undefined && d.totalAvgRating > 0)
    );
  }, [dailyTrends]);

  const effectiveDist = useMemo(() => {
    if (ratingsDistribution && Object.values(ratingsDistribution).some((v) => v > 0)) {
      return ratingsDistribution;
    }
    const lastWithDist = [...(dailyTrends || [])].reverse().find(
      (d) => d.ratingsDistribution && Object.values(d.ratingsDistribution).some((v) => v > 0)
    );
    return lastWithDist?.ratingsDistribution || null;
  }, [ratingsDistribution, dailyTrends]);

  const trendOption = useMemo(() => {
    if (!ratingPoints.length) return null;

    const rawDates = ratingPoints.map((d) => normalizeDateStr(d.date));
    const labels = ratingPoints.map((d) => formatShortDate(d.date));

    const releaseMarkers = [];
    (releases || []).forEach((r) => {
      const rDate = normalizeDateStr(r.releaseDate || r.date);
      const idx = rawDates.indexOf(rDate);
      if (idx !== -1) {
        const ver = r.version || 'Release';
        releaseMarkers.push({
          xAxis: idx,
          label: {
            formatter: ver.startsWith('v') ? ver : `v${ver}`,
            color: '#38bdf8',
            fontSize: 10,
            backgroundColor: 'rgba(15,23,42,0.9)',
            padding: [2, 5],
            borderRadius: 4
          },
          lineStyle: { color: '#38bdf8', type: 'dashed', width: 1.5 }
        });
      }
    });

    return {
      grid: { top: 28, left: 10, right: 14, bottom: 32, containLabel: true },
      tooltip: {
        trigger: 'axis',
        formatter: (params) => {
          if (!params || !params.length) return '';
          const idx = params[0].dataIndex;
          const lines = [`<div style="font-weight:700;color:#fff;margin-bottom:4px">${rawDates[idx] || params[0].axisValue}</div>`];
          params.forEach((p) => {
            if (p.value === null || p.value === undefined) return;
            lines.push(
              `<div style="display:flex;justify-content:space-between;gap:12px;font-size:12px;">` +
              `<span>${p.marker}${p.seriesName}</span><strong style="font-family:monospace;color:#fff">${Number(p.value).toFixed(2)}★</strong></div>`
            );
          });
          return lines.join('');
        }
      },
      legend: { top: 0, right: 8, textStyle: { color: 'rgba(255,255,255,0.65)', fontSize: 10 } },
      xAxis: {
        type: 'category',
        boundaryGap: false,
        data: labels,
        axisLabel: { color: 'rgba(255,255,255,0.55)', fontSize: 10 }
      },
      yAxis: {
        type: 'value',
        min: 1,
        max: 5,
        interval: 1,
        axisLabel: { color: 'rgba(255,255,255,0.55)', fontSize: 10, formatter: '{value}★' }
      },
      dataZoom: [{ type: 'inside' }],
      series: [
        {
          name: 'Cumulative Rating',
          type: 'line',
          smooth: 0.3,
          showSymbol: false,
          data: ratingPoints.map((d) => (d.totalAvgRating > 0 ? d.totalAvgRating : null)),
          lineStyle: { color: '#fbbf24', width: 2.5 },
          itemStyle: { color: '#fbbf24' },
          markLine: releaseMarkers.length > 0 ? { symbol: 'none', data: releaseMarkers } : undefined
        },
        {
          name: 'Daily Avg Rating',
          type: 'line',
          smooth: 0.3,
          showSymbol: true,
          symbolSize: 4,
          data: ratingPoints.map((d) => (d.dailyAvgRating > 0 ? d.dailyAvgRating : null)),
          lineStyle: { color: '#38bdf8', width: 1.5, type: 'dashed' },
          itemStyle: { color: '#38bdf8' }
        }
      ]
    };
  }, [ratingPoints, releases]);

  const starOption = useMemo(() => {
    if (!effectiveDist) return null;
    const stars = [1, 2, 3, 4, 5];
    const colors = ['#ff4d4d', '#f97316', '#fbbf24', '#14b8a6', '#00ff88'];
    const total = stars.reduce((s, k) => s + (effectiveDist[k] || 0), 0);

    return {
      grid: { top: 8, left: 6, right: 32, bottom: 6, containLabel: true },
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (params) => {
          const p = params[0];
          if (!p) return '';
          const pct = total > 0 ? ((p.value / total) * 100).toFixed(1) : '0.0';
          return `<div style="font-weight:700;color:#fff">${p.name}</div><div style="font-size:12px">${formatNumber(p.value)} ratings (${pct}%)</div>`;
        }
      },
      xAxis: {
        type: 'value',
        axisLabel: { color: 'rgba(255,255,255,0.45)', fontSize: 10, formatter: (v) => formatNumber(v) }
      },
      yAxis: {
        type: 'category',
        data: stars.map((s) => `${s} ★`),
        axisLabel: { color: 'rgba(255,255,255,0.8)', fontSize: 11, fontWeight: 'bold' }
      },
      series: [
        {
          type: 'bar',
          barMaxWidth: 16,
          label: {
            show: true,
            position: 'right',
            color: 'rgba(255,255,255,0.7)',
            fontSize: 10,
            formatter: (p) => (total > 0 ? `${((p.value / total) * 100).toFixed(0)}%` : '0%')
          },
          data: stars.map((s, idx) => ({
            value: effectiveDist[s] || 0,
            itemStyle: { color: colors[idx], borderRadius: [0, 6, 6, 0] }
          }))
        }
      ]
    };
  }, [effectiveDist]);

  if (!trendOption && !starOption) {
    return (
      <div className="glass-card p-6 border border-white/10 text-center space-y-2">
        <Star size={22} className="mx-auto text-slate-500" />
        <h4 className="text-sm font-bold text-white">No Daily Rating History Available</h4>
        <p className="text-xs text-slate-400 max-w-md mx-auto">
          Rating trends populate automatically from Google Play <code className="text-slate-300">ratings_overview</code> reports or SQLite <code className="text-slate-300">fact_rating_daily</code>.
        </p>
      </div>
    );
  }

  const totalStarCount = effectiveDist
    ? [1, 2, 3, 4, 5].reduce((s, k) => s + (effectiveDist[k] || 0), 0)
    : 0;
  const positivePct = totalStarCount > 0
    ? (((effectiveDist[4] || 0) + (effectiveDist[5] || 0)) / totalStarCount) * 100
    : 0;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <div className="lg:col-span-2 glass-card p-5 border border-white/10">
        <div className="flex items-center justify-between mb-3">
          <div>
            <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
              <Star size={15} className="text-amber-400 fill-amber-400" />
              <span>Rating Trajectory & Release Impact</span>
            </h3>
            <p className="text-xs text-slate-400">Daily average vs cumulative store rating</p>
          </div>
          {averageRating > 0 && (
            <span className="px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-300 text-xs font-mono font-bold">
              {Number(averageRating).toFixed(2)} ★
            </span>
          )}
        </div>
        <div className="h-[240px]">
          {trendOption ? (
            <EChart option={trendOption} />
          ) : (
            <div className="h-full flex items-center justify-center text-xs text-slate-500 italic">
              No daily rating time-series points in range.
            </div>
          )}
        </div>
      </div>

      <div className="glass-card p-5 border border-white/10">
        <div className="flex items-center justify-between mb-3">
          <div>
            <h3 className="text-sm font-bold text-white">Star Distribution</h3>
            <p className="text-xs text-slate-400">{formatNumber(totalStarCount)} total ratings</p>
          </div>
          {totalStarCount > 0 && (
            <span className="text-[11px] font-mono text-emerald-400 font-bold">
              {positivePct.toFixed(1)}% 4–5★
            </span>
          )}
        </div>
        <div className="h-[240px]">
          {starOption ? (
            <EChart option={starOption} />
          ) : (
            <div className="h-full flex items-center justify-center text-xs text-slate-500 italic">
              No star breakdown available.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
