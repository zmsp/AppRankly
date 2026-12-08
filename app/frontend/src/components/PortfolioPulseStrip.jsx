import React, { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Star, DollarSign, ArrowRight } from 'lucide-react';
import Sparkline from './Sparkline';
import { apiFetch } from '../lib/api';
import { generateDemoRevenue } from '../lib/mockData';
import { formatNumber } from '../lib/format';

/**
 * Compact Overview pulse strip showing Portfolio Store Ratings and Apple Revenue
 * whenever either dataset has data (auto-hides if empty).
 */
export default function PortfolioPulseStrip({
  stats,
  dateRange,
  authToken,
  isStaticMode,
  isDemoMode,
  platform = 'all',
  selectedProjectIndex = 'all'
}) {
  const [revenue, setRevenue] = useState(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        if (isDemoMode) {
          if (active) setRevenue(generateDemoRevenue(dateRange?.start || '2026-10-01', dateRange?.end || '2026-10-30'));
          return;
        }
        const params = new URLSearchParams();
        if (dateRange?.start) params.set('startDate', dateRange.start);
        if (dateRange?.end) params.set('endDate', dateRange.end);
        const res = await apiFetch(`/api/analytics/revenue?${params.toString()}`, {}, authToken, isStaticMode);
        if (res.ok) {
          const json = await res.json();
          if (active) setRevenue(json);
        }
      } catch { /* ignore */ }
    };
    load();
    return () => { active = false; };
  }, [dateRange?.start, dateRange?.end, authToken, isStaticMode, isDemoMode]);

  const ratingInfo = useMemo(() => {
    const avg = stats?.averageRating || 0;
    const dist = stats?.ratingsDistribution || {};
    const total = [1, 2, 3, 4, 5].reduce((s, k) => s + (dist[k] || 0), 0);
    if (!avg && total === 0) return null;
    const posPct = total > 0 ? (((dist[4] || 0) + (dist[5] || 0)) / total) * 100 : 0;
    return { avg, dist, total, posPct };
  }, [stats?.averageRating, stats?.ratingsDistribution]);

  const hasRevenue = Boolean(revenue && (revenue.totalProceeds > 0 || (revenue.dailyFinancials || []).length > 0));
  if (!ratingInfo && !hasRevenue) return null;

  const platSegment = platform === 'google' ? 'android' : platform === 'apple' ? 'apple' : 'all';
  const retentionLink = `/retention/${platSegment}/${selectedProjectIndex || 'all'}`;

  return (
    <div className={`grid grid-cols-1 ${ratingInfo && hasRevenue ? 'lg:grid-cols-2' : ''} gap-6`}>
      {ratingInfo && (
        <div className="glass-card p-5 border border-white/10 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Star size={16} className="text-amber-400 fill-amber-400" />
              <h4 className="text-sm font-bold text-white">Store Rating & Sentiment Pulse</h4>
            </div>
            <Link to={retentionLink} className="text-[11px] text-accent-blue hover:underline inline-flex items-center gap-1 font-semibold">
              <span>Full Ratings</span>
              <ArrowRight size={12} />
            </Link>
          </div>

          <div className="flex items-center gap-5">
            <div>
              <div className="text-3xl font-black text-amber-300 font-mono">
                {ratingInfo.avg > 0 ? ratingInfo.avg.toFixed(2) : '—'}<span className="text-base ml-0.5">★</span>
              </div>
              <div className="text-[11px] text-slate-400">
                {formatNumber(ratingInfo.total)} ratings • <span className="text-emerald-400 font-semibold">{ratingInfo.posPct.toFixed(0)}% 4–5★</span>
              </div>
            </div>

            <div className="flex-1 space-y-1">
              {[5, 4, 3, 2, 1].map((star) => {
                const cnt = ratingInfo.dist[star] || 0;
                const pct = ratingInfo.total > 0 ? (cnt / ratingInfo.total) * 100 : 0;
                const barColor = star >= 4 ? 'bg-emerald-400' : star === 3 ? 'bg-amber-400' : 'bg-rose-400';
                return (
                  <div key={star} className="flex items-center gap-2 text-[10px]">
                    <span className="w-5 text-slate-400 font-mono">{star}★</span>
                    <div className="flex-1 h-1.5 bg-white/10 rounded-full overflow-hidden">
                      <div className={`h-full ${barColor}`} style={{ width: `${pct}%` }} />
                    </div>
                    <span className="w-9 text-right text-slate-400 font-mono">{pct.toFixed(0)}%</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {hasRevenue && (
        <div className="glass-card p-5 border border-white/10 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <DollarSign size={16} className="text-emerald-400" />
              <h4 className="text-sm font-bold text-white">App Store Revenue Pulse</h4>
            </div>
            <Link to={retentionLink} className="text-[11px] text-accent-blue hover:underline inline-flex items-center gap-1 font-semibold">
              <span>Monetization</span>
              <ArrowRight size={12} />
            </Link>
          </div>

          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="text-3xl font-black text-emerald-400 font-mono">
                ${formatNumber(Math.round((revenue.totalProceeds || 0) * 100) / 100)}
              </div>
              <div className="text-[11px] text-slate-400">
                {formatNumber(revenue.subscriptionUnits || 0)} subs • {formatNumber(revenue.iapUnits || 0)} IAP • {formatNumber(revenue.paidUnits || 0)} paid
              </div>
            </div>

            {Array.isArray(revenue.dailyFinancials) && revenue.dailyFinancials.length > 1 && (
              <div className="w-36 shrink-0">
                <Sparkline
                  height={44}
                  showGridLines={false}
                  lines={[{ data: revenue.dailyFinancials.map((d) => d.proceeds || 0), color: '#00ff88', strokeWidth: 1.8, showFill: true, fillGradientId: 'android-gradient' }]}
                />
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
