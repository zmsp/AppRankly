import React, { useState, useEffect, useMemo } from 'react';
import {
  Github,
  Star,
  Download,
  GitFork,
  AlertCircle,
  CheckCircle2,
  RefreshCw,
  ExternalLink,
  Tag,
  Package,
  GitCommit,
  GitPullRequest,
  Scale,
  Code2,
  HardDrive,
  TrendingUp,
  Plus,
  X
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatNumber } from '../lib/format';
import { CATEGORICAL_PALETTE } from '../lib/chartTheme';
import GitHubRepoModal from './GitHubRepoModal';
import Sparkline from './Sparkline';
import EChart from './EChart';

export default function GitHubReposTracker({ authToken, isStaticMode }) {
  const [repos, setRepos] = useState([]);
  const [selectedRepo, setSelectedRepo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [polling, setPolling] = useState(false);
  const [error, setError] = useState(null);
  const [showVelocityChart, setShowVelocityChart] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const [newRepoUrl, setNewRepoUrl] = useState('');
  const [adding, setAdding] = useState(false);
  const [removingUrl, setRemovingUrl] = useState(null);
  const [actionError, setActionError] = useState(null);

  const fetchRepos = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await apiFetch('/api/github/repos', {}, authToken, isStaticMode);
      const data = await res.json();
      if (data.success && Array.isArray(data.repos)) {
        setRepos(data.repos);
      }
    } catch (err) {
      console.warn('[GitHubReposTracker] Error fetching repos:', err.message);
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchRepos();
  }, [authToken]);

  const handlePollNow = async () => {
    if (polling) return;
    try {
      setPolling(true);
      const res = await apiFetch('/api/github/poll', {
        method: 'POST',
        body: JSON.stringify({ force: true })
      }, authToken, isStaticMode);
      await res.json();
      await fetchRepos();
    } catch (err) {
      console.error('[GitHubReposTracker] Poll failed:', err.message);
    } finally {
      setPolling(false);
    }
  };

  const handleAddRepo = async (e) => {
    e.preventDefault();
    const url = newRepoUrl.trim();
    if (!url || adding) return;
    try {
      setAdding(true);
      setActionError(null);
      const res = await apiFetch('/api/github/repos', {
        method: 'POST',
        body: JSON.stringify({ url })
      }, authToken, isStaticMode);
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to add repository');
      }
      setNewRepoUrl('');
      setShowAddForm(false);
      await fetchRepos();
    } catch (err) {
      setActionError(err.message);
    } finally {
      setAdding(false);
    }
  };

  const handleRemoveRepo = async (e, repoUrl) => {
    e.stopPropagation();
    if (!repoUrl || removingUrl) return;
    try {
      setRemovingUrl(repoUrl);
      setActionError(null);
      const res = await apiFetch('/api/github/repos', {
        method: 'DELETE',
        body: JSON.stringify({ url: repoUrl })
      }, authToken, isStaticMode);
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to remove repository');
      }
      if (selectedRepo?.url === repoUrl) {
        setSelectedRepo(null);
      }
      setRepos((prev) => prev.filter((item) => item.url !== repoUrl));
    } catch (err) {
      setActionError(err.message);
    } finally {
      setRemovingUrl(null);
    }
  };

  const portfolioVelocityOption = useMemo(() => {
    const withHist = (repos || []).filter((r) => Array.isArray(r.history) && r.history.length > 1);
    if (!withHist.length) return null;

    const allDates = Array.from(new Set(withHist.flatMap((r) => r.history.map((h) => h.date)))).sort();
    if (allDates.length < 2) return null;

    return {
      grid: { top: 28, left: 10, right: 14, bottom: 12, containLabel: true },
      tooltip: { trigger: 'axis' },
      legend: { type: 'scroll', top: 0, textStyle: { color: 'rgba(255,255,255,0.7)', fontSize: 10 } },
      xAxis: { type: 'category', boundaryGap: false, data: allDates, axisLabel: { color: 'rgba(255,255,255,0.5)', fontSize: 10 } },
      yAxis: { type: 'value', axisLabel: { color: 'rgba(255,255,255,0.5)', fontSize: 10, formatter: (v) => formatNumber(v) } },
      series: withHist.slice(0, 6).map((r, idx) => {
        const hMap = new Map(r.history.map((h) => [h.date, h.totalDownloads || h.stars || 0]));
        const color = CATEGORICAL_PALETTE[idx % CATEGORICAL_PALETTE.length];
        return {
          name: r.repo || r.packageName,
          type: 'line',
          smooth: 0.3,
          showSymbol: false,
          lineStyle: { color, width: 2 },
          itemStyle: { color },
          data: allDates.map((d) => hMap.get(d) ?? null)
        };
      })
    };
  }, [repos]);

  if (!loading && repos.length === 0 && isStaticMode) {
    return null;
  }

  const formatSize = (kb) => {
    if (!kb) return null;
    if (kb >= 1024) return `${(kb / 1024).toFixed(1)} MB`;
    return `${kb} KB`;
  };

  return (
    <div className="glass-card p-4 sm:p-6 mt-8 rounded-2xl border border-white/10 bg-white/[0.02]">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5 pb-4 border-b border-white/5">
        <div className="flex items-center space-x-3">
          <div className="w-9 h-9 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center">
            <Github size={18} className="text-white" />
          </div>
          <div>
            <h3 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
              GitHub Repositories
              <span className="text-xs px-2 py-0.5 rounded-full bg-white/10 text-white/70 font-mono">
                {repos.length} {repos.length === 1 ? 'repo tracked' : 'repos tracked'}
              </span>
            </h3>
            <p className="text-xs text-slate-400">
              Daily tracked star counts, package downloads, commit activity, and repo metrics via public GitHub API
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {portfolioVelocityOption && (
            <button
              type="button"
              onClick={() => setShowVelocityChart((v) => !v)}
              className={`inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                showVelocityChart
                  ? 'bg-accent-blue/20 border-accent-blue/40 text-accent-blue'
                  : 'bg-white/5 hover:bg-white/10 border-white/10 text-white/80 hover:text-white'
              }`}
            >
              <TrendingUp size={13} />
              <span>{showVelocityChart ? 'Hide Velocity' : 'OSS Velocity'}</span>
            </button>
          )}
          <button
            onClick={handlePollNow}
            disabled={polling || loading}
            className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-white/80 hover:text-white transition-colors disabled:opacity-50 cursor-pointer"
            title="Trigger immediate daily poll"
          >
            <RefreshCw size={13} className={polling ? "animate-spin text-accent-blue" : ""} />
            <span>{polling ? 'Polling GitHub...' : 'Poll Now'}</span>
          </button>
          {!isStaticMode && (
            <button
              type="button"
              onClick={() => {
                setShowAddForm((v) => !v);
                setActionError(null);
              }}
              className={`inline-flex items-center justify-center w-8 h-8 rounded-xl border transition-colors cursor-pointer ${
                showAddForm
                  ? 'bg-accent-blue/20 border-accent-blue/40 text-accent-blue'
                  : 'bg-white/5 hover:bg-white/10 border-white/10 text-white/80 hover:text-white'
              }`}
              title="Add GitHub repository"
              aria-label="Add GitHub repository"
            >
              <Plus size={14} />
            </button>
          )}
        </div>
      </div>

      {showAddForm && !isStaticMode && (
        <form onSubmit={handleAddRepo} className="mb-5 p-3 rounded-xl bg-black/25 border border-white/10 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <input
            type="text"
            value={newRepoUrl}
            onChange={(e) => setNewRepoUrl(e.target.value)}
            placeholder="https://github.com/owner/repo"
            autoFocus
            disabled={adding}
            className="flex-1 bg-white/5 border border-white/10 focus:border-accent-blue/50 rounded-lg px-3 py-1.5 text-xs text-white placeholder:text-white/35 outline-none"
          />
          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={adding || !newRepoUrl.trim()}
              className="px-3 py-1.5 rounded-lg bg-accent-blue hover:bg-accent-blue/90 text-slate-950 font-bold text-xs transition-colors disabled:opacity-50 cursor-pointer"
            >
              {adding ? 'Adding...' : 'Add Repo'}
            </button>
            <button
              type="button"
              onClick={() => {
                setShowAddForm(false);
                setNewRepoUrl('');
                setActionError(null);
              }}
              className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-white/70 hover:text-white transition-colors cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {actionError && (
        <div className="mb-4 p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 text-xs flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertCircle size={14} className="shrink-0" />
            <span>{actionError}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="text-red-300 hover:text-white cursor-pointer"
            aria-label="Dismiss error"
          >
            <X size={13} />
          </button>
        </div>
      )}

      {showVelocityChart && portfolioVelocityOption && (
        <div className="mb-5 p-4 rounded-xl bg-black/25 border border-white/10">
          <div className="text-xs font-bold text-white/80 mb-2">Combined Repo Downloads Trajectory</div>
          <div className="h-[190px]">
            <EChart option={portfolioVelocityOption} />
          </div>
        </div>
      )}

      {loading && repos.length === 0 ? (
        <div className="py-8 text-center text-xs text-slate-400 animate-pulse">
          Loading tracked GitHub repositories...
        </div>
      ) : error && repos.length === 0 ? (
        <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 text-xs flex items-center space-x-2">
          <AlertCircle size={15} />
          <span>Failed to load GitHub statistics: {error}</span>
        </div>
      ) : repos.length === 0 ? (
        <div className="py-8 text-center text-xs text-slate-400">
          No GitHub repositories tracked yet. Click <span className="text-white font-semibold">+</span> above to add one.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {repos.map((r, i) => {
            const hasDeltaDownloads = (r.dailyDownloads || 0) > 0;
            const hasDeltaStars = (r.dailyStars || 0) > 0;
            const sizeStr = formatSize(r.sizeKb);

            return (
              <div
                key={i}
                onClick={() => setSelectedRepo(r)}
                className="p-4 rounded-xl bg-white/5 border border-white/10 hover:border-accent-blue/50 hover:bg-white/[0.08] transition-all flex flex-col justify-between cursor-pointer group/card shadow-sm hover:shadow-lg hover:shadow-accent-blue/5"
                title="Click to view daily graphs and historical trends"
              >
                <div>
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div className="flex flex-col min-w-0">
                      <a
                        href={r.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="font-bold text-sm text-white hover:text-accent-blue transition-colors flex items-center gap-1.5 group min-w-0"
                      >
                        <span className="truncate">{r.isPackage && r.packageName ? `${r.owner}/${r.packageName}` : `${r.owner}/${r.repo}`}</span>
                        <ExternalLink size={12} className="opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                      </a>
                      {r.isPackage && (
                        <span className="inline-flex items-center gap-1 text-[10px] text-purple-300 font-mono mt-0.5">
                          <Package size={10} /> {r.packageType || 'package'}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {r.isPolledToday ? (
                        <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-400 bg-emerald-400/10 px-2 py-0.5 rounded-full shrink-0">
                          <CheckCircle2 size={10} /> Polled Today
                        </span>
                      ) : (
                        <span className="text-[10px] text-slate-500 shrink-0 font-mono">
                          {r.latestDate || 'Pending'}
                        </span>
                      )}
                      {!isStaticMode && (
                        <button
                          type="button"
                          onClick={(e) => handleRemoveRepo(e, r.url)}
                          disabled={removingUrl === r.url}
                          className="p-1 rounded-lg text-white/40 hover:text-red-400 hover:bg-red-500/10 transition-colors disabled:opacity-40 cursor-pointer"
                          title="Remove repository"
                          aria-label={`Remove ${r.owner}/${r.repo}`}
                        >
                          <X size={13} />
                        </button>
                      )}
                    </div>
                  </div>

                  {r.description && (
                    <p className="text-xs text-white/50 line-clamp-2 mb-3">
                      {r.description}
                    </p>
                  )}

                  {/* Primary KPIs: Stars & Downloads */}
                  <div className="grid grid-cols-2 gap-2 my-3">
                    {/* Stars */}
                    <div className="p-2.5 rounded-lg bg-black/20 border border-white/5">
                      <div className="flex items-center space-x-1.5 text-amber-400 text-xs font-semibold mb-1">
                        <Star size={13} className="fill-amber-400 text-amber-400" />
                        <span>Stars</span>
                      </div>
                      <div className="text-lg font-bold text-white tracking-tight">
                        {formatNumber(r.stars)}
                      </div>
                      {hasDeltaStars && (
                        <div className="text-[10px] text-emerald-400 font-mono mt-0.5">
                          +{formatNumber(r.dailyStars)} today
                        </div>
                      )}
                    </div>

                    {/* Downloads */}
                    <div className="p-2.5 rounded-lg bg-black/20 border border-white/5">
                      <div className="flex items-center space-x-1.5 text-accent-blue text-xs font-semibold mb-1">
                        <Download size={13} />
                        <span>Downloads</span>
                      </div>
                      <div className="text-lg font-bold text-white tracking-tight">
                        {formatNumber(r.totalDownloads)}
                      </div>
                      {hasDeltaDownloads ? (
                        <div className="text-[10px] text-emerald-400 font-mono mt-0.5">
                          +{formatNumber(r.dailyDownloads)} today
                        </div>
                      ) : r.packageDownloads > 0 && r.releaseDownloads > 0 ? (
                        <div className="text-[10px] text-white/40 font-mono mt-0.5">
                          {formatNumber(r.packageDownloads)} pkg • {formatNumber(r.releaseDownloads)} rel
                        </div>
                      ) : null}
                    </div>
                  </div>

                  {/* Inline 30d Star & Download Sparkline */}
                  {Array.isArray(r.history) && r.history.length > 1 && (
                    <div className="mb-3 px-2 py-1.5 rounded-lg bg-black/20 border border-white/5">
                      <div className="flex items-center justify-between text-[9px] text-white/40 font-mono mb-1">
                        <span>30d Trend</span>
                        <span className="text-amber-400">★ Stars • <span className="text-accent-blue">Downloads</span></span>
                      </div>
                      <Sparkline
                        height={28}
                        showGridLines={false}
                        lines={[
                          { data: r.history.slice(-30).map((h) => h.stars ?? 0), color: '#fbbf24', strokeWidth: 1.5 },
                          { data: r.history.slice(-30).map((h) => h.totalDownloads ?? 0), color: '#00d2ff', strokeWidth: 1.2, isDashed: true }
                        ]}
                      />
                    </div>
                  )}

                  {/* Secondary Metrics Grid: Commits, PRs, Issues, Forks */}
                  <div className="grid grid-cols-4 gap-1.5 py-2 px-2.5 mb-3 rounded-lg bg-white/[0.02] border border-white/5 text-[11px] text-white/70 text-center">
                    <div title="Total commits">
                      <div className="text-white/40 flex items-center justify-center gap-0.5 text-[10px]">
                        <GitCommit size={10} /> Commits
                      </div>
                      <span className="font-semibold">{r.totalCommits ? formatNumber(r.totalCommits) : '—'}</span>
                    </div>
                    <div title="Open Pull Requests">
                      <div className="text-white/40 flex items-center justify-center gap-0.5 text-[10px]">
                        <GitPullRequest size={10} /> PRs
                      </div>
                      <span className="font-semibold text-emerald-400/90">{formatNumber(r.openPullRequests || 0)}</span>
                    </div>
                    <div title="Open Issues">
                      <div className="text-white/40 flex items-center justify-center gap-0.5 text-[10px]">
                        <AlertCircle size={10} /> Issues
                      </div>
                      <span className="font-semibold text-amber-400/90">{formatNumber(r.openIssuesOnly ?? r.openIssues ?? 0)}</span>
                    </div>
                    <div title="Forks">
                      <div className="text-white/40 flex items-center justify-center gap-0.5 text-[10px]">
                        <GitFork size={10} /> Forks
                      </div>
                      <span className="font-semibold">{formatNumber(r.forks || 0)}</span>
                    </div>
                  </div>

                  {/* Topics Chips */}
                  {Array.isArray(r.topics) && r.topics.length > 0 && (
                    <div className="flex flex-wrap gap-1 mb-3">
                      {r.topics.slice(0, 4).map((topic, tidx) => (
                        <span key={tidx} className="text-[10px] px-1.5 py-0.2 rounded-md bg-white/5 text-white/50 border border-white/5">
                          #{topic}
                        </span>
                      ))}
                      {r.topics.length > 4 && (
                        <span className="text-[10px] px-1 text-white/30">+{r.topics.length - 4}</span>
                      )}
                    </div>
                  )}
                </div>

                {/* Footer tags: Language, Size, License, Latest Release */}
                <div className="pt-2.5 border-t border-white/5 flex flex-wrap items-center justify-between gap-1.5 text-[11px] text-white/40">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    {r.primaryLanguage && (
                      <span className="flex items-center gap-1 font-mono text-[10px] text-white/60">
                        <Code2 size={10} className="text-accent-blue" />
                        {r.primaryLanguage}
                        {r.languagePercentages?.[0] ? ` ${r.languagePercentages[0].percentage}%` : ''}
                      </span>
                    )}
                    {sizeStr && (
                      <span className="flex items-center gap-0.5 text-[10px] text-white/40" title="Repo size">
                        <HardDrive size={10} /> {sizeStr}
                      </span>
                    )}
                    {r.license && (
                      <span className="flex items-center gap-0.5 text-[10px] text-white/40" title="License">
                        <Scale size={10} /> {r.license}
                      </span>
                    )}
                  </div>

                  {r.latestReleaseTag && (
                    <span className="inline-flex items-center gap-1 font-mono text-[10px] text-accent-blue/80 bg-accent-blue/10 px-1.5 py-0.5 rounded shrink-0">
                      <Tag size={9} /> {r.latestReleaseTag}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {selectedRepo && (
        <GitHubRepoModal
          isOpen={Boolean(selectedRepo)}
          onClose={() => setSelectedRepo(null)}
          repo={selectedRepo}
          authToken={authToken}
          isStaticMode={isStaticMode}
        />
      )}
    </div>
  );
}
