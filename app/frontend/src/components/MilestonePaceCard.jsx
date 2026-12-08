import React, { useState, useMemo } from 'react';
import { Target, TrendingUp } from 'lucide-react';
import EChart from './EChart';
import { formatNumber } from '../lib/format';

const MILESTONE_STEPS = [
  100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000,
  100000, 250000, 500000, 1000000, 2500000, 5000000, 10000000
];

function getNextMilestone(value) {
  for (const step of MILESTONE_STEPS) {
    if (step > value) return step;
  }
  const mag = Math.pow(10, Math.floor(Math.log10(Math.max(1, value))));
  return Math.ceil((value + 1) / mag) * mag;
}

export default function MilestonePaceCard({ stats }) {
  const [mode, setMode] = useState('installs'); // 'installs' | 'active'

  const { currentVal, targetVal, pct, runRate7d, wowPct, etaDays, option } = useMemo(() => {
    const trends = stats?.dailyTrends || [];
    const periodInstalls = trends.reduce((s, d) => s + (d.dailyUserInstalls ?? d.dailyInstalls ?? 0), 0);
    const totalLifetime = Math.max(stats?.totalInstallCountByUser || 0, periodInstalls);
    const currentActive = stats?.currentlyActiveDevices || (trends[trends.length - 1]?.activeDevices || 0);

    const cur = mode === 'active' ? currentActive : totalLifetime;
    const target = getNextMilestone(cur);
    const prevStep = [...MILESTONE_STEPS].reverse().find((s) => s <= cur) || 0;
    const span = Math.max(1, target - prevStep);
    const rawPct = target > 0 ? Math.min(99.9, Math.max(0, (cur / target) * 100)) : 0;
    const displayPct = parseFloat(rawPct.toFixed(1));

    // 7-day run rate & WoW pace
    const recent7 = trends.slice(-7);
    const prior7 = trends.slice(-14, -7);
    const rate7 = recent7.length > 0
      ? recent7.reduce((s, d) => s + (mode === 'active'
          ? (d.netGrowth ?? ((d.dailyUserInstalls ?? d.dailyInstalls ?? 0) - (d.dailyUserUninstalls ?? d.dailyUninstalls ?? 0)))
          : (d.dailyUserInstalls ?? d.dailyInstalls ?? 0)), 0) / recent7.length
      : 0;
    const priorRate = prior7.length > 0
      ? prior7.reduce((s, d) => s + (d.dailyUserInstalls ?? d.dailyInstalls ?? 0), 0) / prior7.length
      : 0;
    const wow = priorRate > 0 ? (((recent7.reduce((s, d) => s + (d.dailyUserInstalls ?? d.dailyInstalls ?? 0), 0) / recent7.length) - priorRate) / priorRate) * 100 : null;

    const forecastSlope = stats?.linearForecast?.slope;
    const effectiveRate = rate7 > 0 ? rate7 : (forecastSlope > 0 ? forecastSlope : 0);
    const remaining = Math.max(0, target - cur);
    const eta = effectiveRate > 0.1 ? Math.ceil(remaining / effectiveRate) : null;

    const opt = {
      series: [
        {
          type: 'pie',
          radius: ['72%', '90%'],
          center: ['50%', '50%'],
          startAngle: 90,
          silent: true,
          label: {
            show: true,
            position: 'center',
            formatter: `{pct|${displayPct}%}\n{sub|to ${formatNumber(target)}}`,
            rich: {
              pct: { fontSize: 22, fontWeight: 900, color: '#ffffff', lineHeight: 28, fontFamily: 'monospace' },
              sub: { fontSize: 10, color: '#94a3b8', lineHeight: 16 }
            }
          },
          data: [
            {
              value: Math.max(0.1, rawPct),
              itemStyle: {
                color: mode === 'active' ? '#a855f7' : '#00ff88',
                borderRadius: 6
              }
            },
            {
              value: Math.max(0.1, 100 - rawPct),
              itemStyle: { color: 'rgba(255, 255, 255, 0.08)' }
            }
          ]
        }
      ]
    };

    return {
      currentVal: cur,
      targetVal: target,
      pct: displayPct,
      runRate7d: Math.round(rate7),
      wowPct: wow !== null && isFinite(wow) ? parseFloat(wow.toFixed(1)) : null,
      etaDays: eta,
      option: opt,
      span
    };
  }, [stats, mode]);

  if (!stats) return null;

  return (
    <div className="glass-card p-5 sm:p-6 border border-white/10 flex flex-col justify-between h-full">
      <div className="flex items-center justify-between gap-2 mb-3">
        <div>
          <h3 className="text-base font-bold text-white flex items-center gap-2">
            <Target size={17} className="text-emerald-400" />
            <span>Next Milestone & Pace</span>
          </h3>
          <p className="text-xs text-slate-400">Auto-targeted goal & run-rate ETA</p>
        </div>

        <div className="flex items-center bg-white/5 p-0.5 rounded-lg border border-white/10 text-[10px]">
          <button
            type="button"
            onClick={() => setMode('installs')}
            className={`px-2 py-0.5 rounded font-semibold cursor-pointer ${mode === 'installs' ? 'bg-emerald-500/20 text-emerald-300' : 'text-slate-400 hover:text-white'}`}
          >
            Installs
          </button>
          <button
            type="button"
            onClick={() => setMode('active')}
            className={`px-2 py-0.5 rounded font-semibold cursor-pointer ${mode === 'active' ? 'bg-purple-500/20 text-purple-300' : 'text-slate-400 hover:text-white'}`}
          >
            Active
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 items-center gap-4 my-auto">
        <div className="h-[165px] w-full">
          <EChart option={option} />
        </div>

        <div className="space-y-2.5 text-xs">
          <div className="p-2.5 rounded-xl bg-white/5 border border-white/10">
            <div className="text-[10px] uppercase font-bold text-slate-400">Current / Target</div>
            <div className="text-sm font-extrabold text-white font-mono mt-0.5">
              {formatNumber(currentVal)} <span className="text-slate-500">/</span> {formatNumber(targetVal)}
            </div>
          </div>

          <div className="p-2.5 rounded-xl bg-white/5 border border-white/10 flex items-center justify-between">
            <div>
              <div className="text-[10px] uppercase font-bold text-slate-400">7d Run Rate</div>
              <div className="text-sm font-bold text-white font-mono">
                {runRate7d >= 0 ? '+' : ''}{formatNumber(runRate7d)}/day
              </div>
            </div>
            {wowPct !== null && (
              <span className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold ${
                wowPct >= 0 ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/15 text-rose-300'
              }`}>
                <TrendingUp size={10} />
                {wowPct >= 0 ? '+' : ''}{wowPct}%
              </span>
            )}
          </div>

          <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20">
            <div className="text-[10px] uppercase font-bold text-emerald-300/80">Projected ETA</div>
            <div className="text-sm font-extrabold text-emerald-300 font-mono mt-0.5">
              {etaDays ? `~${etaDays} ${etaDays === 1 ? 'day' : 'days'} (${pct}%)` : 'Steady / Flat'}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
