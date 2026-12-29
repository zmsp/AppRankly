import React, { useMemo } from 'react';
import PortfolioSmallMultiples from './PortfolioSmallMultiples';
import GitHubReposTracker from './GitHubReposTracker';
import MetricCard from './MetricCard';
import EChart from './EChart';
import { Download } from 'lucide-react';
import { PlayStoreIcon, AppleStoreIcon } from './icons/StoreIcons';
import { formatNumber, formatAsOfDate } from '../lib/format';
import { formatShortDate, normalizeDateStr } from '../lib/chartUtils';
import { groupProjectsByPair } from '../lib/projectUtils';
import { clsx } from 'clsx';

export function PlatformSplitCard({ projects = [], stats, platform = 'all' }) {
  const { appleShare, googleShare, platformSplitOption } = useMemo(() => {
    if (platform !== 'all' || !stats?.appTrends) {
      return { appleShare: '0%', googleShare: '0%', platformSplitOption: null };
    }

    const byDateGoogle = new Map();
    const byDateApple = new Map();
    const seenSig = new Set();

    projects.forEach((proj) => {
      const platKey = `${proj.platform}:${proj.packageName || proj.bundleId}`;
      const entry = stats.appTrends[platKey] || stats.appTrends[proj.packageName] || stats.appTrends[proj.bundleId] || stats.appTrends[proj.name];
      const trendData = entry?.dailyTrends || entry?.trends || (Array.isArray(entry) ? entry : []);
      if (!trendData.length) return;
      const sig = `${proj.platform}:${proj.packageName || proj.bundleId}`;
      if (seenSig.has(sig)) return;
      seenSig.add(sig);

      const targetMap = proj.platform === 'apple' ? byDateApple : byDateGoogle;
      trendData.forEach((d) => {
        const dt = normalizeDateStr(d.date);
        if (!dt) return;
        targetMap.set(dt, (targetMap.get(dt) || 0) + (d.dailyUserInstalls ?? d.dailyInstalls ?? 0));
      });
    });

    const dates = Array.from(new Set([...byDateGoogle.keys(), ...byDateApple.keys()])).sort();
    if (dates.length < 2) return { appleShare: '0%', googleShare: '0%', platformSplitOption: null };

    const gTotal = Array.from(byDateGoogle.values()).reduce((s, v) => s + v, 0);
    const aTotal = Array.from(byDateApple.values()).reduce((s, v) => s + v, 0);
    if (gTotal === 0 || aTotal === 0) return { appleShare: '0%', googleShare: '0%', platformSplitOption: null };

    const comb = gTotal + aTotal;
    const gShare = comb > 0 ? `${((gTotal / comb) * 100).toFixed(1)}%` : '0%';
    const aShare = comb > 0 ? `${((aTotal / comb) * 100).toFixed(1)}%` : '0%';

    return {
      appleShare: aShare,
      googleShare: gShare,
      platformSplitOption: {
        grid: { top: 26, left: 10, right: 14, bottom: 10, containLabel: true },
        tooltip: {
          trigger: 'axis',
          formatter: (params) => {
            if (!params || !params.length) return '';
            const rawDate = dates[params[0].dataIndex] || params[0].axisValue;
            const total = params.reduce((s, p) => s + (p.value || 0), 0);
            const lines = [`<div style="font-weight:700;color:#fff;margin-bottom:4px">${rawDate} (Total: ${formatNumber(total)})</div>`];
            params.forEach((p) => {
              const pct = total > 0 ? ((p.value / total) * 100).toFixed(0) : '0';
              lines.push(
                `<div style="display:flex;justify-content:space-between;gap:12px;font-size:12px;">` +
                `<span>${p.marker}${p.seriesName}</span><strong style="font-family:monospace;color:#fff">${formatNumber(p.value)} (${pct}%)</strong></div>`
              );
            });
            return lines.join('');
          }
        },
        legend: { top: 0, right: 6, textStyle: { color: 'rgba(255,255,255,0.65)', fontSize: 10 } },
        xAxis: {
          type: 'category',
          boundaryGap: false,
          data: dates.map((d) => formatShortDate(d)),
          axisLabel: { color: 'rgba(255,255,255,0.55)', fontSize: 10 }
        },
        yAxis: {
          type: 'value',
          axisLabel: { color: 'rgba(255,255,255,0.55)', fontSize: 10, formatter: (v) => formatNumber(v) }
        },
        series: [
          {
            name: 'Google Play',
            type: 'line',
            stack: 'platform',
            smooth: 0.35,
            showSymbol: false,
            areaStyle: { opacity: 0.35 },
            lineStyle: { color: '#34d399', width: 2 },
            itemStyle: { color: '#34d399' },
            data: dates.map((d) => byDateGoogle.get(d) || 0)
          },
          {
            name: 'Apple App Store',
            type: 'line',
            stack: 'platform',
            smooth: 0.35,
            showSymbol: false,
            areaStyle: { opacity: 0.35 },
            lineStyle: { color: '#38bdf8', width: 2 },
            itemStyle: { color: '#38bdf8' },
            data: dates.map((d) => byDateApple.get(d) || 0)
          }
        ]
      }
    };
  }, [platform, projects, stats?.appTrends]);

  if (!platformSplitOption) return null;

  return (
    <div className="glass-card p-5 border border-white/10">
      <div className="flex items-center justify-between mb-3">
        <div>
          <h3 className="text-sm font-bold text-white">Daily Platform Mix (iOS vs Android)</h3>
          <p className="text-xs text-slate-400">Stacked daily install contribution across stores</p>
        </div>
        <div className="text-xs font-mono text-slate-300">
          {appleShare} iOS • {googleShare} Android
        </div>
      </div>
      <div className="h-[200px]">
        <EChart option={platformSplitOption} />
      </div>
    </div>
  );
}

export default function AllPlatformDashboard({
  projects = [],
  filteredProjects,
  stats,
  platform = 'all',
  setSelectedProjectIndex,
  setPlatform,
  setPlatformAndProject,
  pairings,
  authToken,
  isStaticMode,
  isDemoMode,
  showSplit = true,
  showPortfolioGrid = true,
  showGithub = true
}) {
  const displayProjects = useMemo(() => {
    if (platform === 'all') {
      return groupProjectsByPair(projects, pairings?.paired || pairings, pairings?.ignored);
    }
    return filteredProjects && filteredProjects.length > 0
      ? filteredProjects
      : projects.filter(p => p.platform === platform);
  }, [projects, filteredProjects, platform, pairings]);

  const { appleTotal, googleTotal, combinedTotal, appleCount, googleCount, appleLatestDate, googleLatestDate, combinedLatestDate } = useMemo(() => {
    let appleC = 0, googleC = 0;
    let appleLatest = null;
    let googleLatest = null;

    projects.forEach(proj => {
      if (proj.platform === 'apple') appleC++;
      else googleC++;
    });

    // Scan app trends for latest dates per store
    if (stats?.appTrends) {
      Object.entries(stats.appTrends).forEach(([key, entry]) => {
        const trendData = entry?.dailyTrends || entry?.trends || (Array.isArray(entry) ? entry : []);
        if (trendData.length > 0) {
          const lastPoint = trendData[trendData.length - 1];
          if (lastPoint?.date) {
            const isApple = entry?.platform === 'apple' || key.startsWith('apple:');
            if (isApple) {
              if (!appleLatest || lastPoint.date > appleLatest) appleLatest = lastPoint.date;
            } else {
              if (!googleLatest || lastPoint.date > googleLatest) googleLatest = lastPoint.date;
            }
          }
        }
      });
    }

    if (!appleLatest && stats?.dailyTrends?.length > 0) {
      appleLatest = stats.dailyTrends[stats.dailyTrends.length - 1]?.date || null;
    }
    if (!googleLatest && stats?.dailyTrends?.length > 0) {
      googleLatest = stats.dailyTrends[stats.dailyTrends.length - 1]?.date || null;
    }

    const combinedLatest = [appleLatest, googleLatest].filter(Boolean).sort().reverse()[0] || null;

    // Prefer server-computed platform totals (reliable, no key-matching fragility)
    if (stats?.platformTotals) {
      const googlePT = stats.platformTotals.google || {};
      const applePT = stats.platformTotals.apple || {};
      const googleT = googlePT.totalDailyUserInstalls || googlePT.totalInstalls || 0;
      const appleT = applePT.totalDailyUserInstalls || applePT.totalInstalls || 0;
      return {
        appleTotal: appleT,
        googleTotal: googleT,
        combinedTotal: appleT + googleT,
        appleCount: appleC,
        googleCount: googleC,
        appleLatestDate: appleLatest,
        googleLatestDate: googleLatest,
        combinedLatestDate: combinedLatest
      };
    }

    // Fallback: reconstruct from appTrends using platform-prefixed and exact packageName lookup
    let appleT = 0, googleT = 0;
    projects.forEach(proj => {
      const platKey = `${proj.platform}:${proj.packageName || proj.bundleId}`;
      const entry = stats?.appTrends?.[platKey] || stats?.appTrends?.[proj.packageName] || stats?.appTrends?.[proj.bundleId] || stats?.appTrends?.[proj.name];
      const trendData = entry?.dailyTrends || entry?.trends || (Array.isArray(entry) ? entry : []);
      const installs = trendData.reduce((sum, d) => sum + (d.dailyUserInstalls || d.dailyInstalls || 0), 0);
      
      if (proj.platform === 'apple') {
        appleT += installs;
      } else {
        googleT += installs;
      }
    });

    return {
      appleTotal: appleT,
      googleTotal: googleT,
      combinedTotal: appleT + googleT,
      appleCount: appleC,
      googleCount: googleC,
      appleLatestDate: appleLatest,
      googleLatestDate: googleLatest,
      combinedLatestDate: combinedLatest
    };
  }, [projects, stats]);

  const googleShare = combinedTotal > 0 ? ((googleTotal / combinedTotal) * 100).toFixed(1) + '%' : '0%';
  const appleShare = combinedTotal > 0 ? ((appleTotal / combinedTotal) * 100).toFixed(1) + '%' : '0%';

  const handleScopeClick = (targetPlatform) => {
    if (setPlatformAndProject) {
      setPlatformAndProject(targetPlatform, 'all');
    } else {
      if (setPlatform) setPlatform(targetPlatform);
      if (setSelectedProjectIndex) setSelectedProjectIndex('all');
    }
  };

  const topApp = useMemo(() => {
    let best = null;
    let maxInstalls = -1;
    displayProjects.forEach(proj => {
      const platKey = `${proj.platform}:${proj.packageName || proj.bundleId}`;
      const entry = stats?.appTrends?.[platKey] || stats?.appTrends?.[proj.packageName] || stats?.appTrends?.[proj.bundleId] || stats?.appTrends?.[proj.name];
      const trendData = entry?.dailyTrends || entry?.trends || (Array.isArray(entry) ? entry : []);
      const installs = trendData.reduce((sum, d) => sum + (d.dailyUserInstalls || d.dailyInstalls || 0), 0);
      if (installs > maxInstalls) {
        maxInstalls = installs;
        best = { name: proj.name, installs };
      }
    });
    return best && maxInstalls > 0 ? best : null;
  }, [displayProjects, stats]);

  // Daily iOS vs Android stacked split series for platform === 'all'
  const platformSplitOption = useMemo(() => {
    if (platform !== 'all' || !stats?.appTrends) return null;

    const byDateGoogle = new Map();
    const byDateApple = new Map();
    const seenSig = new Set();

    projects.forEach((proj) => {
      const platKey = `${proj.platform}:${proj.packageName || proj.bundleId}`;
      const entry = stats.appTrends[platKey] || stats.appTrends[proj.packageName] || stats.appTrends[proj.bundleId] || stats.appTrends[proj.name];
      const trendData = entry?.dailyTrends || entry?.trends || (Array.isArray(entry) ? entry : []);
      if (!trendData.length) return;
      const sig = `${proj.platform}:${proj.packageName || proj.bundleId}`;
      if (seenSig.has(sig)) return;
      seenSig.add(sig);

      const targetMap = proj.platform === 'apple' ? byDateApple : byDateGoogle;
      trendData.forEach((d) => {
        const dt = normalizeDateStr(d.date);
        if (!dt) return;
        targetMap.set(dt, (targetMap.get(dt) || 0) + (d.dailyUserInstalls ?? d.dailyInstalls ?? 0));
      });
    });

    const dates = Array.from(new Set([...byDateGoogle.keys(), ...byDateApple.keys()])).sort();
    if (dates.length < 2) return null;

    const gTotal = Array.from(byDateGoogle.values()).reduce((s, v) => s + v, 0);
    const aTotal = Array.from(byDateApple.values()).reduce((s, v) => s + v, 0);
    if (gTotal === 0 || aTotal === 0) return null;

    return {
      grid: { top: 26, left: 10, right: 14, bottom: 10, containLabel: true },
      tooltip: {
        trigger: 'axis',
        formatter: (params) => {
          if (!params || !params.length) return '';
          const rawDate = dates[params[0].dataIndex] || params[0].axisValue;
          const total = params.reduce((s, p) => s + (p.value || 0), 0);
          const lines = [`<div style="font-weight:700;color:#fff;margin-bottom:4px">${rawDate} (Total: ${formatNumber(total)})</div>`];
          params.forEach((p) => {
            const pct = total > 0 ? ((p.value / total) * 100).toFixed(0) : '0';
            lines.push(
              `<div style="display:flex;justify-content:space-between;gap:12px;font-size:12px;">` +
              `<span>${p.marker}${p.seriesName}</span><strong style="font-family:monospace;color:#fff">${formatNumber(p.value)} (${pct}%)</strong></div>`
            );
          });
          return lines.join('');
        }
      },
      legend: { top: 0, right: 6, textStyle: { color: 'rgba(255,255,255,0.65)', fontSize: 10 } },
      xAxis: {
        type: 'category',
        boundaryGap: false,
        data: dates.map((d) => formatShortDate(d)),
        axisLabel: { color: 'rgba(255,255,255,0.55)', fontSize: 10 }
      },
      yAxis: {
        type: 'value',
        axisLabel: { color: 'rgba(255,255,255,0.55)', fontSize: 10, formatter: (v) => formatNumber(v) }
      },
      series: [
        {
          name: 'Google Play',
          type: 'line',
          stack: 'platform',
          smooth: 0.35,
          showSymbol: false,
          areaStyle: { opacity: 0.35 },
          lineStyle: { color: '#34d399', width: 2 },
          itemStyle: { color: '#34d399' },
          data: dates.map((d) => byDateGoogle.get(d) || 0)
        },
        {
          name: 'Apple App Store',
          type: 'line',
          stack: 'platform',
          smooth: 0.35,
          showSymbol: false,
          areaStyle: { opacity: 0.35 },
          lineStyle: { color: '#38bdf8', width: 2 },
          itemStyle: { color: '#38bdf8' },
          data: dates.map((d) => byDateApple.get(d) || 0)
        }
      ]
    };
  }, [platform, projects, stats?.appTrends]);

  return (
    <div className="space-y-6">
      {/* Top Platform Overview Stat Cards */}
      {platform === 'all' ? (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* 1. Combined Installs (First) */}
          <div
            onClick={() => handleScopeClick('all')}
            className={clsx(
              "cursor-pointer transition-all duration-200 rounded-2xl group",
              platform === 'all'
                ? 'ring-2 ring-accent-blue/60 shadow-lg shadow-accent-blue/15 bg-accent-blue/5'
                : 'hover:scale-[1.015] hover:brightness-110 active:scale-[0.99]'
            )}
            title="Click to view Combined Multi-Platform Apps scope"
          >
            <MetricCard
              label="Combined Installs"
              value={formatNumber(combinedTotal)}
              sublabel={`${projects.length} Total ${projects.length === 1 ? 'App' : 'Apps'} Tracked • ${appleShare} iOS / ${googleShare} Android`}
              contextRange={combinedLatestDate ? formatAsOfDate(combinedLatestDate) : undefined}
              icon={Download}
              color="emerald"
            />
          </div>

          {/* 2. Apple Installs (Second) */}
          <div
            onClick={() => handleScopeClick('apple')}
            className="cursor-pointer transition-all duration-200 rounded-2xl group hover:scale-[1.015] hover:brightness-110 active:scale-[0.99]"
            title="Click to view Apple App Store apps scope"
          >
            <MetricCard
              label="Apple Installs"
              value={formatNumber(appleTotal)}
              sublabel={`${appleCount} App Store ${appleCount === 1 ? 'App' : 'Apps'} • ${appleShare} Share`}
              contextRange={appleLatestDate ? formatAsOfDate(appleLatestDate) : undefined}
              icon={AppleStoreIcon}
              color="amber"
            />
          </div>

          {/* 3. Google Installs (Third) */}
          <div
            onClick={() => handleScopeClick('google')}
            className="cursor-pointer transition-all duration-200 rounded-2xl group hover:scale-[1.015] hover:brightness-110 active:scale-[0.99]"
            title="Click to view Google Play Store apps scope"
          >
            <MetricCard
              label="Google Installs"
              value={formatNumber(googleTotal)}
              sublabel={`${googleCount} Google Play ${googleCount === 1 ? 'App' : 'Apps'} • ${googleShare} Share`}
              contextRange={googleLatestDate ? formatAsOfDate(googleLatestDate) : undefined}
              icon={PlayStoreIcon}
              color="blue"
            />
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* Scoped Installs Card */}
          <div className="rounded-2xl ring-2 ring-accent-blue/60 shadow-lg shadow-accent-blue/15 bg-accent-blue/5">
            <MetricCard
              label={platform === 'apple' ? "Apple Store Installs" : "Google Play Installs"}
              value={formatNumber(platform === 'apple' ? appleTotal : googleTotal)}
              sublabel={platform === 'apple' ? `${appleShare} Portfolio Share` : `${googleShare} Portfolio Share`}
              contextRange={formatAsOfDate(platform === 'apple' ? appleLatestDate : googleLatestDate)}
              icon={platform === 'apple' ? AppleStoreIcon : PlayStoreIcon}
              color={platform === 'apple' ? "amber" : "emerald"}
            />
          </div>

          {/* Scoped Apps Count Card */}
          <div className="rounded-2xl bg-white/5 border border-white/5">
            <MetricCard
              label={platform === 'apple' ? "Active iOS Apps" : "Active Android Apps"}
              value={formatNumber(platform === 'apple' ? appleCount : googleCount)}
              sublabel={`Across ${formatNumber(projects.length)} total portfolio apps`}
              icon={platform === 'apple' ? AppleStoreIcon : PlayStoreIcon}
              color="blue"
            />
          </div>

          {/* Top Performing App in Scope Card */}
          <div className="rounded-2xl bg-white/5 border border-white/5">
            <MetricCard
              label="Top Performing App"
              value={topApp ? formatNumber(topApp.installs) : '—'}
              sublabel={topApp ? `${topApp.name} (${topApp.installs} installs)` : "No installs recorded"}
              icon={Download}
              color="emerald"
            />
          </div>
        </div>
      )}
      
      {/* Platform Split Stacked Area Chart */}
      {showSplit && platformSplitOption && (
        <div className="glass-card p-5 border border-white/10">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h3 className="text-sm font-bold text-white">Daily Platform Mix (iOS vs Android)</h3>
              <p className="text-xs text-slate-400">Stacked daily install contribution across stores</p>
            </div>
            <div className="text-xs font-mono text-slate-300">
              {appleShare} iOS • {googleShare} Android
            </div>
          </div>
          <div className="h-[200px]">
            <EChart option={platformSplitOption} />
          </div>
        </div>
      )}

      {/* App Portfolio Grid with Mini Sparkline Graphs */}
      {showPortfolioGrid && (
        <div className="mt-8">
          <PortfolioSmallMultiples
            projects={displayProjects}
            rawAppCount={filteredProjects.length}
            appTrends={stats?.appTrends || {}}
            onSelectProject={setSelectedProjectIndex}
          />
        </div>
      )}

      {/* GitHub Repository Tracking (Stars & Package Downloads) */}
      {showGithub && (
        <GitHubReposTracker authToken={authToken} isStaticMode={isStaticMode || isDemoMode} />
      )}
    </div>
  );
}
