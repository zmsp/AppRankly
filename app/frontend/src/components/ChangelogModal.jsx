import React, { useState, useEffect, useMemo } from 'react';
import { X, Sparkles, RefreshCw, ExternalLink, Tag, Calendar, AlertCircle } from 'lucide-react';
import { clsx } from 'clsx';
import MarkdownViewer from './MarkdownViewer';

function normalizeVersion(v = '') {
  return String(v).trim().replace(/^v/i, '');
}

function formatDate(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return '';
  }
}

export default function ChangelogModal({
  isOpen,
  onClose,
  currentVersion = '',
  repoUrl = 'https://github.com/zmsp/AppRankly',
  releases = [],
  loading = false,
  error = null,
  onRefresh,
  isNewVersion = false,
}) {
  const [selectedId, setSelectedId] = useState(null);

  const normalizedCurrent = normalizeVersion(currentVersion);

  // Pick release matching currentVersion, or latest release
  const defaultRelease = useMemo(() => {
    if (!releases.length) return null;
    if (normalizedCurrent) {
      const match = releases.find(r => normalizeVersion(r.tag) === normalizedCurrent);
      if (match) return match;
    }
    return releases[0];
  }, [releases, normalizedCurrent]);

  useEffect(() => {
    if (isOpen) {
      setSelectedId(defaultRelease?.id ?? null);
    }
  }, [isOpen, defaultRelease?.id]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const selectedRelease = releases.find(r => r.id === selectedId) || defaultRelease;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="bg-slate-900 border border-white/10 rounded-2xl w-full max-w-4xl max-h-[88vh] flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 sm:px-6 border-b border-white/10 flex items-center justify-between gap-3 bg-slate-900/90 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-accent-blue/15 border border-accent-blue/30 flex items-center justify-center text-accent-blue shrink-0">
              <Sparkles size={17} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-semibold text-base text-white truncate">AppRankly Changelog</h3>
                {currentVersion && (
                  <span className="px-2 py-0.5 rounded-full bg-white/10 border border-white/10 text-[11px] font-mono text-slate-200">
                    v{normalizedCurrent}
                  </span>
                )}
                {isNewVersion && (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-[11px] font-semibold text-emerald-300">
                    New Version
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-400 truncate">
                Release notes pulled from GitHub ({repoUrl.replace('https://github.com/', '')})
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {onRefresh && (
              <button
                onClick={onRefresh}
                disabled={loading}
                className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors disabled:opacity-50"
                title="Refresh changelog from GitHub"
              >
                <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
              </button>
            )}
            <a
              href={`${repoUrl}/releases`}
              target="_blank"
              rel="noopener noreferrer"
              className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
              title="Open GitHub Releases"
            >
              <ExternalLink size={16} />
            </a>
            <button
              onClick={onClose}
              className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
              title="Close (Esc)"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Body */}
        {loading && releases.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center py-16 gap-3 text-slate-400">
            <div className="w-7 h-7 border-2 border-accent-blue border-t-transparent rounded-full animate-spin" />
            <span className="text-xs">Fetching release notes from GitHub...</span>
          </div>
        ) : error && releases.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center py-14 px-6 text-center gap-3">
            <AlertCircle size={28} className="text-amber-400" />
            <div className="text-sm font-medium text-white">Could not load changelog from GitHub</div>
            <div className="text-xs text-slate-400 max-w-md">{error}</div>
            <div className="flex items-center gap-2 mt-2">
              {onRefresh && (
                <button
                  onClick={onRefresh}
                  className="px-3 py-1.5 rounded-lg bg-accent-blue/20 border border-accent-blue/30 text-accent-blue hover:bg-accent-blue/30 text-xs font-medium transition-colors"
                >
                  Retry
                </button>
              )}
              <a
                href={`${repoUrl}/releases`}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1.5 rounded-lg bg-white/5 border border-white/10 text-slate-200 hover:bg-white/10 text-xs font-medium transition-colors"
              >
                View on GitHub
              </a>
            </div>
          </div>
        ) : releases.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center py-14 text-slate-400 text-xs">
            No GitHub releases found.
          </div>
        ) : (
          <div className="flex-1 min-h-0 flex flex-col md:flex-row">
            {/* Mobile Version Selector */}
            <div className="md:hidden flex items-center gap-1.5 px-4 py-2.5 border-b border-white/10 overflow-x-auto custom-scrollbar shrink-0 bg-slate-950/40">
              {releases.map((rel) => {
                const isSelected = selectedRelease?.id === rel.id;
                const isCurrent = normalizedCurrent && normalizeVersion(rel.tag) === normalizedCurrent;
                return (
                  <button
                    key={rel.id}
                    onClick={() => setSelectedId(rel.id)}
                    className={clsx(
                      'px-2.5 py-1 rounded-lg text-xs font-mono whitespace-nowrap border transition-colors flex items-center gap-1.5 shrink-0',
                      isSelected
                        ? 'bg-accent-blue/20 border-accent-blue/40 text-white'
                        : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
                    )}
                  >
                    <span>{rel.tag}</span>
                    {isCurrent && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />}
                  </button>
                );
              })}
            </div>

            {/* Desktop Sidebar */}
            <aside className="hidden md:flex md:w-64 flex-col border-r border-white/10 bg-slate-950/40 overflow-y-auto custom-scrollbar p-3 space-y-1.5 shrink-0">
              {releases.map((rel) => {
                const isSelected = selectedRelease?.id === rel.id;
                const isCurrent = normalizedCurrent && normalizeVersion(rel.tag) === normalizedCurrent;
                return (
                  <button
                    key={rel.id}
                    onClick={() => setSelectedId(rel.id)}
                    className={clsx(
                      'w-full text-left px-3 py-2.5 rounded-xl border transition-all',
                      isSelected
                        ? 'bg-accent-blue/15 border-accent-blue/35 text-white shadow-sm'
                        : 'bg-transparent border-transparent hover:bg-white/5 text-slate-400 hover:text-slate-200'
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold flex items-center gap-1.5">
                        <Tag size={12} className={isSelected ? 'text-accent-blue' : 'text-slate-500'} />
                        {rel.tag}
                      </span>
                      {isCurrent && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-sans font-semibold text-emerald-300">
                          Current
                        </span>
                      )}
                    </div>
                    {rel.publishedAt && (
                      <div className="text-[11px] text-slate-500 mt-1 flex items-center gap-1">
                        <Calendar size={10} />
                        {formatDate(rel.publishedAt)}
                      </div>
                    )}
                  </button>
                );
              })}
            </aside>

            {/* Selected Release Content */}
            <div className="flex-1 min-w-0 overflow-y-auto custom-scrollbar p-4 sm:p-6">
              {selectedRelease && (
                <div className="space-y-4">
                  <div className="pb-3 border-b border-white/10 flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h4 className="text-base sm:text-lg font-bold text-white">
                        {selectedRelease.name || selectedRelease.tag}
                      </h4>
                      <div className="flex items-center gap-3 mt-1 text-xs text-slate-400">
                        <span className="font-mono text-slate-300">{selectedRelease.tag}</span>
                        {selectedRelease.publishedAt && (
                          <span>Released {formatDate(selectedRelease.publishedAt)}</span>
                        )}
                        {selectedRelease.prerelease && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 text-[10px] font-semibold">
                            Pre-release
                          </span>
                        )}
                      </div>
                    </div>
                    <a
                      href={selectedRelease.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-300 hover:text-white transition-colors"
                    >
                      <span>GitHub Release</span>
                      <ExternalLink size={12} />
                    </a>
                  </div>

                  <MarkdownViewer content={selectedRelease.body || '_No release notes provided._'} />
                </div>
              )}
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="p-3 sm:px-6 border-t border-white/10 bg-slate-950/60 flex items-center justify-between gap-3 shrink-0">
          <span className="text-[11px] text-slate-400">
            Press <kbd className="px-1.5 py-0.5 bg-slate-800 rounded border border-white/10 text-[10px]">Esc</kbd> to close
          </span>
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-xl bg-accent-blue text-slate-950 font-semibold text-xs hover:opacity-90 transition-opacity"
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}
