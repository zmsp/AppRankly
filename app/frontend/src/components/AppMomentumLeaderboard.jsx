import React, { useState, useMemo } from 'react';
import { Award } from 'lucide-react';
import EChart from './EChart';
import { formatNumber } from '../lib/format';
import { getProjectUrlSegment } from '../lib/projectUtils';

export default function AppMomentumLeaderboard({ appTrends = {}, projects = [], onSelectProject }) {
  const [sortBy, setSortBy] = useState('recent'); // 'recent' | 'wow'

  const rows = useMemo(() => {
    if (!appTrends || Object.keys(appTrends).length === 0) return [];

    const seenNames = new Set();
    const seenPackages = new Set();
    const seenSeries = new Set();
    const list = [];

    const keys = Object.keys(appTrends).sort((a, b) => {
      const aPref = a.startsWith('google:') || a.startsWith('apple:');
      const bPref = b.startsWith('google:') || b.startsWith('apple:');
      if (aPref !== bPref) return aPref ? -1 : 1;
      const aClean = a.replace(/^(google|apple):/, '');
      const bClean = b.replace(/^(google|apple):/, '');
      const aIsPkg = /^[a-z0-9_-]+(\.[a-z0-9_-]+){2,}$/i.test(aClean);
      const bIsPkg = /^[a-z0-9_-]+(\.[a-z0-9_-]+){2,}$/i.test(bClean);
      return aIsPkg === bIsPkg ? 0 : (aIsPkg ? -1 : 1);
    });

    for (const key of keys) {
      const entry = appTrends[key];
      const trends = entry?.dailyTrends || entry?.trends || (Array.isArray(entry) ? entry : []);
      if (!Array.isArray(trends) || trends.length === 0) continue;

      const plat = entry?.platform || (key.startsWith('apple:') ? 'apple' : key.startsWith('google:') ? 'google' : '');
      const clean = key.replace(/^(google|apple):/, '').trim();
      const matched = projects.find((p) => {
        if (plat && p.platform && p.platform !== plat) return false;
        const cLow = clean.toLowerCase();
        return (
          p.packageName?.toLowerCase() === cLow ||
          p.bundleId?.toLowerCase() === cLow ||
          p.name?.toLowerCase() === cLow
        );
      });

      const canonicalPkg = (matched?.packageName || matched?.bundleId || entry?.packageName || '').toLowerCase().trim();
      if (canonicalPkg) {
        const pkgKey = `${plat}:${canonicalPkg}`;
        if (seenPackages.has(pkgKey)) continue;
        seenPackages.add(pkgKey);
      }

      const displayName = entry?.displayName || entry?.name || matched?.name || clean;
      const nameKey = `${plat}:${displayName.toLowerCase()}`;
      if (seenNames.has(nameKey)) continue;

      const total = trends.reduce((s, d) => s + (d.dailyUserInstalls ?? d.dailyInstalls ?? 0), 0);
      if (total > 0) {
        const seriesSig = `${plat}:${trends.map((t) => `${t.date}=${t.dailyUserInstalls ?? t.dailyInstalls ?? 0}`).join('|')}`;
        if (seenSeries.has(seriesSig)) continue;
        seenSeries.add(seriesSig);
      }

      seenNames.add(nameKey);

      const last7 = trends.slice(-7).reduce((s, d) => s + (d.dailyUserInstalls ?? d.dailyInstalls ?? 0), 0);
      const prev7 = trends.slice(-14, -7).reduce((s, d) => s + (d.dailyUserInstalls ?? d.dailyInstalls ?? 0), 0);
      const wowPct = prev7 > 0 ? ((last7 - prev7) / prev7) * 100 : (last7 > 0 ? 100 : 0);

      const platTag = plat === 'apple' ? 'iOS' : plat === 'google' ? 'Play' : '';
      const label = platTag && !displayName.includes('(') ? `${displayName} (${platTag})` : displayName;

      list.push({
        label,
        total,
        recent7: last7,
        prev7,
        wowPct: parseFloat(wowPct.toFixed(1)),
        projectSegment: matched ? getProjectUrlSegment(matched) : null
      });
    }

    const sorted = [...list].sort((a, b) => {
      if (sortBy === 'wow') return b.wowPct - a.wowPct;
      return b.recent7 - a.recent7 || b.total - a.total;
    });

    return sorted.slice(0, 8);
  }, [appTrends, projects, sortBy]);

  const option = useMemo(() => {
    if (!rows.length) return null;
    const reversed = [...rows].reverse();

    return {
      grid: { top: 8, left: 8, right: 64, bottom: 6, containLabel: true },
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (params) => {
          const item = reversed[params[0]?.dataIndex];
          if (!item) return '';
          const wowSign = item.wowPct > 0 ? '+' : '';
          return `<div style="font-weight:700;color:#fff;margin-bottom:3px">${item.label}</div>` +
            `<div style="font-size:12px">Last 7d: <strong>${formatNumber(item.recent7)}</strong> • Range Total: <strong>${formatNumber(item.total)}</strong></div>` +
            `<div style="font-size:11px;color:${item.wowPct >= 0 ? '#00ff88' : '#ff4d4d'}">WoW Change: ${wowSign}${item.wowPct}%</div>`;
        }
      },
      xAxis: {
        type: 'value',
        min: 0,
        axisLabel: { color: 'rgba(255,255,255,0.45)', fontSize: 10, formatter: (v) => formatNumber(v) }
      },
      yAxis: {
        type: 'category',
        data: reversed.map((r) => (r.label.length > 20 ? `${r.label.slice(0, 18)}…` : r.label)),
        axisLabel: { color: 'rgba(255,255,255,0.85)', fontSize: 11 }
      },
      series: [
        {
          type: 'bar',
          barMaxWidth: 16,
          label: {
            show: true,
            position: 'right',
            fontSize: 10,
            fontFamily: 'monospace',
            formatter: (p) => {
              const item = reversed[p.dataIndex];
              if (!item) return '';
              const sign = item.wowPct > 0 ? '+' : '';
              return `${formatNumber(item.recent7)} (${sign}${item.wowPct}%)`;
            },
            color: (p) => {
              const item = reversed[p.dataIndex];
              if (!item) return '#94a3b8';
              return item.wowPct > 5 ? '#00ff88' : item.wowPct < -5 ? '#ff4d4d' : '#94a3b8';
            }
          },
          data: reversed.map((r) => ({
            value: r.recent7,
            itemStyle: {
              borderRadius: [0, 6, 6, 0],
              color: r.wowPct > 5 ? '#00ff88' : r.wowPct < -5 ? '#ff4d4d' : '#00d2ff'
            }
          }))
        }
      ]
    };
  }, [rows]);

  const onEvents = useMemo(() => {
    if (!onSelectProject) return undefined;
    const reversed = [...rows].reverse();
    return {
      click: (params) => {
        const item = reversed[params?.dataIndex];
        if (item?.projectSegment) onSelectProject(item.projectSegment);
      }
    };
  }, [rows, onSelectProject]);

  if (!option) return null;

  return (
    <div className="glass-card p-5 sm:p-6 border border-white/10 flex flex-col justify-between h-full">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div>
          <h3 className="text-base font-bold text-white flex items-center gap-2">
            <Award size={17} className="text-amber-400" />
            <span>App Momentum Leaderboard (7d)</span>
          </h3>
          <p className="text-xs text-slate-400">7-day installs & week-over-week velocity (click bar to inspect)</p>
        </div>

        <div className="flex items-center bg-white/5 p-0.5 rounded-lg border border-white/10 text-[10px]">
          <button
            type="button"
            onClick={() => setSortBy('recent')}
            className={`px-2 py-0.5 rounded font-semibold cursor-pointer ${sortBy === 'recent' ? 'bg-accent-blue text-slate-950 font-bold' : 'text-slate-400 hover:text-white'}`}
          >
            Top Volume
          </button>
          <button
            type="button"
            onClick={() => setSortBy('wow')}
            className={`px-2 py-0.5 rounded font-semibold cursor-pointer ${sortBy === 'wow' ? 'bg-accent-blue text-slate-950 font-bold' : 'text-slate-400 hover:text-white'}`}
          >
            Fastest %
          </button>
        </div>
      </div>

      <div className="h-[210px] w-full">
        <EChart option={option} onEvents={onEvents} />
      </div>
    </div>
  );
}
