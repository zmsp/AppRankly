import React, { useState, useMemo } from 'react';
import { TrendingUp } from 'lucide-react';
import EChart from './EChart';
import { CATEGORICAL_PALETTE } from '../lib/chartTheme';
import { formatShortDate, normalizeDateStr } from '../lib/chartUtils';

/**
 * Renders inverted-Y ASO keyword rank trajectory (#1 at top) and rank distribution buckets.
 */
export default function KeywordRankHistoryChart({
  keywords = [],
  ranks = [],
  rankAlerts = [],
  competitorChangelog = []
}) {
  const [selectedTerms, setSelectedTerms] = useState([]);

  // Group historical rank rows by term + timestamp
  const { termsList, dates, seriesMap, bucketCounts } = useMemo(() => {
    const byTerm = new Map();
    const dateSet = new Set();

    (ranks || []).forEach((r) => {
      const term = r.term || keywords.find((k) => k.id === r.keyword_id)?.term;
      if (!term) return;
      const dateKey = normalizeDateStr(r.checked_at || r.date);
      if (!dateKey) return;
      dateSet.add(dateKey);
      if (!byTerm.has(term)) byTerm.set(term, new Map());
      // Keep best rank per term/day if multiple checks on same day
      const prev = byTerm.get(term).get(dateKey);
      if (r.rank && (!prev || r.rank < prev)) {
        byTerm.get(term).set(dateKey, r.rank);
      } else if (!byTerm.get(term).has(dateKey)) {
        byTerm.get(term).set(dateKey, r.rank || null);
      }
    });

    const sortedDates = Array.from(dateSet).sort();
    const terms = Array.from(byTerm.keys()).sort((a, b) => {
      const aLast = sortedDates.slice().reverse().map((d) => byTerm.get(a).get(d)).find(Boolean) ?? 999;
      const bLast = sortedDates.slice().reverse().map((d) => byTerm.get(b).get(d)).find(Boolean) ?? 999;
      return aLast - bLast;
    });

    // Latest rank distribution buckets across all keywords
    const buckets = { top3: 0, top10: 0, top30: 0, top50: 0, unranked: 0 };
    (keywords || []).forEach((kw) => {
      const matched = (ranks || []).find((r) => r.keyword_id === kw.id || r.term === kw.term);
      const rk = matched?.rank;
      if (!rk || rk > 50) buckets.unranked += 1;
      else if (rk <= 3) buckets.top3 += 1;
      else if (rk <= 10) buckets.top10 += 1;
      else if (rk <= 30) buckets.top30 += 1;
      else buckets.top50 += 1;
    });

    return { termsList: terms, dates: sortedDates, seriesMap: byTerm, bucketCounts: buckets };
  }, [keywords, ranks]);

  const activeTerms = useMemo(() => {
    if (selectedTerms.length > 0) {
      return selectedTerms.filter((t) => termsList.includes(t));
    }
    return termsList.slice(0, 5);
  }, [selectedTerms, termsList]);

  const toggleTerm = (term) => {
    setSelectedTerms((prev) => {
      const base = prev.length > 0 ? prev : termsList.slice(0, 5);
      if (base.includes(term)) {
        const next = base.filter((t) => t !== term);
        return next.length > 0 ? next : base;
      }
      return [...base, term].slice(0, 8);
    });
  };

  const rankOption = useMemo(() => {
    if (!dates.length || !activeTerms.length) return null;

    const changeMarkers = [];
    (competitorChangelog || []).slice(0, 5).forEach((c) => {
      const d = normalizeDateStr(c.detected_at);
      const idx = dates.indexOf(d);
      if (idx !== -1) {
        changeMarkers.push({
          xAxis: idx,
          lineStyle: { color: '#fbbf24', type: 'dotted', width: 1.5 },
          label: { formatter: 'Store Δ', color: '#fbbf24', fontSize: 9 }
        });
      }
    });

    return {
      grid: { top: 28, left: 10, right: 16, bottom: 16, containLabel: true },
      tooltip: {
        trigger: 'axis',
        formatter: (params) => {
          if (!params || !params.length) return '';
          const rawDate = dates[params[0].dataIndex] || params[0].axisValue;
          const lines = [`<div style="font-weight:700;color:#fff;margin-bottom:4px">${rawDate}</div>`];
          params.forEach((p) => {
            const val = p.value ? `#${p.value}` : '> 50 (Unranked)';
            lines.push(
              `<div style="display:flex;justify-content:space-between;gap:12px;font-size:12px;">` +
              `<span>${p.marker}${p.seriesName}</span><strong style="font-family:monospace;color:#fff">${val}</strong></div>`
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
        inverse: true,
        min: 1,
        max: 50,
        axisLabel: { color: 'rgba(255,255,255,0.55)', fontSize: 10, formatter: '#{value}' }
      },
      series: activeTerms.map((term, idx) => {
        const color = CATEGORICAL_PALETTE[idx % CATEGORICAL_PALETTE.length];
        const termMap = seriesMap.get(term);
        return {
          name: term,
          type: 'line',
          connectNulls: false,
          smooth: 0.2,
          symbolSize: 6,
          data: dates.map((d) => termMap?.get(d) ?? null),
          lineStyle: { color, width: 2.5 },
          itemStyle: { color },
          markLine: idx === 0 && changeMarkers.length > 0 ? { symbol: 'none', data: changeMarkers } : undefined
        };
      })
    };
  }, [dates, activeTerms, seriesMap, competitorChangelog]);

  const bucketOption = useMemo(() => {
    const total = Object.values(bucketCounts).reduce((s, v) => s + v, 0);
    if (total === 0) return null;

    const entries = [
      { name: 'Top 3', value: bucketCounts.top3, color: '#00ff88' },
      { name: '4–10', value: bucketCounts.top10, color: '#00d2ff' },
      { name: '11–30', value: bucketCounts.top30, color: '#fbbf24' },
      { name: '31–50', value: bucketCounts.top50, color: '#f97316' },
      { name: 'Unranked', value: bucketCounts.unranked, color: '#475569' }
    ];

    return {
      grid: { top: 10, left: 10, right: 24, bottom: 10, containLabel: true },
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (params) => {
          const p = params[0];
          if (!p) return '';
          return `<div style="font-weight:700;color:#fff">${p.name}</div><div style="font-size:12px">${p.value} keywords</div>`;
        }
      },
      xAxis: { type: 'value', minInterval: 1, axisLabel: { color: 'rgba(255,255,255,0.45)', fontSize: 10 } },
      yAxis: { type: 'category', data: entries.map((e) => e.name), axisLabel: { color: 'rgba(255,255,255,0.75)', fontSize: 11 } },
      series: [
        {
          type: 'bar',
          barMaxWidth: 16,
          data: entries.map((e) => ({
            value: e.value,
            itemStyle: { color: e.color, borderRadius: [0, 6, 6, 0] }
          }))
        }
      ]
    };
  }, [bucketCounts]);

  if (termsList.length === 0 && !bucketOption) return null;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <div className="lg:col-span-2 bg-slate-950/50 border border-white/10 rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold text-white">
            <TrendingUp size={14} className="text-accent-blue" />
            <span>Keyword Rank History (#1 = Top)</span>
          </div>
          {rankAlerts && rankAlerts.length > 0 && (
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300 font-mono">
              {rankAlerts.length} rank swing alerts
            </span>
          )}
        </div>

        {termsList.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {termsList.slice(0, 12).map((term) => {
              const active = activeTerms.includes(term);
              return (
                <button
                  key={term}
                  type="button"
                  onClick={() => toggleTerm(term)}
                  className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border transition-colors cursor-pointer ${
                    active
                      ? 'bg-accent-blue/20 border-accent-blue/40 text-accent-blue'
                      : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
                  }`}
                >
                  {term}
                </button>
              );
            })}
          </div>
        )}

        <div className="h-[220px]">
          {rankOption ? (
            <EChart option={rankOption} />
          ) : (
            <div className="h-full flex items-center justify-center text-xs text-slate-500 italic">
              Check keyword ranks across multiple days to plot rank trajectories.
            </div>
          )}
        </div>
      </div>

      <div className="bg-slate-950/50 border border-white/10 rounded-2xl p-4 space-y-2">
        <div className="text-xs font-bold text-white">Rank Tier Distribution</div>
        <p className="text-[11px] text-slate-400">Current tracked keyword positions</p>
        <div className="h-[235px]">
          {bucketOption ? (
            <EChart option={bucketOption} />
          ) : (
            <div className="h-full flex items-center justify-center text-xs text-slate-500 italic">
              No tracked keywords yet.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
