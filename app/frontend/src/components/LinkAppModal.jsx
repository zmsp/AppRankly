import React, { useState, useMemo } from 'react';
import { Link2, Unlink, X, Loader2 } from 'lucide-react';
import { PlayStoreIcon, AppleStoreIcon } from './icons/StoreIcons';
import AppIcon from './AppIcon';
import { apiFetch } from '../lib/api';

function getAppId(proj) {
  if (!proj) return '';
  if (proj.platform === 'apple') return proj.bundleId || proj.packageName || '';
  return proj.packageName || proj.bundleId || '';
}

function findCurrentPair(app, pairings) {
  const list = pairings?.paired || [];
  if (!app || !Array.isArray(list)) return null;

  if (app.isMerged) {
    const gId = String(app.googlePackageName || getAppId(app.googleApp) || '').toLowerCase();
    const aId = String(app.appleBundleId || getAppId(app.appleApp) || '').toLowerCase();
    return list.find(p => {
      const pG = String(getAppId(p.googleApp)).toLowerCase();
      const pA = String(getAppId(p.appleApp)).toLowerCase();
      return (gId && pG === gId) || (aId && pA === aId);
    }) || null;
  }

  const id = getAppId(app).toLowerCase();
  if (!id) return null;
  return list.find(p => {
    if (app.platform === 'google') return getAppId(p.googleApp).toLowerCase() === id;
    if (app.platform === 'apple') return getAppId(p.appleApp).toLowerCase() === id;
    return false;
  }) || null;
}

export default function LinkAppModal({
  app,
  projects = [],
  pairings = null,
  authToken,
  isStaticMode,
  isDemoMode,
  onClose,
  onSaved
}) {
  const isMerged = Boolean(app?.isMerged && app.googleApp && app.appleApp);
  const currentPair = useMemo(() => findCurrentPair(app, pairings), [app, pairings]);

  const baseApp = isMerged ? app.googleApp : app;
  const isGoogle = baseApp?.platform !== 'apple';
  const targetPlatform = isGoogle ? 'apple' : 'google';

  const currentCounterpart = useMemo(() => {
    if (isMerged) return app.appleApp;
    if (!currentPair) return null;
    return isGoogle ? currentPair.appleApp : currentPair.googleApp;
  }, [isMerged, app, currentPair, isGoogle]);

  const candidates = useMemo(() => (
    projects
      .filter(p => p && p.platform === targetPlatform && !p.isMerged)
      .sort((a, b) => (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base' }))
  ), [projects, targetPlatform]);

  const [selectedTargetId, setSelectedTargetId] = useState(() => getAppId(currentCounterpart));
  const [displayName, setDisplayName] = useState(() => currentPair?.name || (isMerged ? app.name : baseApp?.name) || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  if (!app) return null;

  const isReadOnly = isStaticMode || isDemoMode;
  const baseId = getAppId(baseApp);

  const handleSave = async () => {
    if (isReadOnly || !selectedTargetId) return;
    setSaving(true);
    setError(null);
    try {
      const payload = isGoogle
        ? { android: baseId, ios: selectedTargetId, name: displayName.trim() }
        : { android: selectedTargetId, ios: baseId, name: displayName.trim() };
      const res = await apiFetch('/api/pairings/link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      }, authToken, isStaticMode);
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to save link');
      }
      if (onSaved && data.pairings) onSaved(data.pairings);
      onClose();
    } catch (err) {
      setError(err.message || 'Failed to save link');
    } finally {
      setSaving(false);
    }
  };

  const handleUnlink = async () => {
    if (isReadOnly || !currentCounterpart) return;
    setSaving(true);
    setError(null);
    try {
      const targetId = getAppId(currentCounterpart);
      const payload = isGoogle
        ? { android: baseId, ios: targetId, unlink: true }
        : { android: targetId, ios: baseId, unlink: true };
      const res = await apiFetch('/api/pairings/link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      }, authToken, isStaticMode);
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to unlink apps');
      }
      if (onSaved && data.pairings) onSaved(data.pairings);
      onClose();
    } catch (err) {
      setError(err.message || 'Failed to unlink apps');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-slate-900 border border-white/15 rounded-2xl shadow-2xl p-5 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-accent-blue/15 border border-accent-blue/30 flex items-center justify-center text-accent-blue shrink-0">
              <Link2 size={18} />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-white truncate">
                {currentCounterpart ? 'Manage Linked App Stats' : `Link ${isGoogle ? 'iOS' : 'Android'} App`}
              </h3>
              <p className="text-[11px] text-slate-400">
                Optionally combine Android &amp; iOS stats into one entry
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        {/* Source app */}
        <div className="flex items-center gap-3 p-3 rounded-xl bg-white/5 border border-white/10">
          <AppIcon iconUrl={baseApp?.iconUrl} name={baseApp?.name} platform={baseApp?.platform} className="w-9 h-9 rounded-xl shrink-0" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              {isGoogle ? (
                <PlayStoreIcon size={12} className="text-emerald-400 shrink-0" />
              ) : (
                <AppleStoreIcon size={12} className="text-sky-300 shrink-0" />
              )}
              <span className="text-xs font-bold text-white truncate">{baseApp?.name}</span>
            </div>
            <p className="text-[10px] font-mono text-slate-400 truncate">{baseId}</p>
          </div>
          {currentCounterpart && (
            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-accent-blue/15 text-accent-blue border border-accent-blue/30 shrink-0">
              {currentPair?.isManual ? 'Linked' : 'Auto-matched'}
            </span>
          )}
        </div>

        {/* Target selector */}
        <div className="space-y-1.5">
          <label className="text-[11px] font-semibold text-slate-300 block">
            Pair with {isGoogle ? 'iOS (App Store)' : 'Android (Play Store)'} app
          </label>
          <select
            value={selectedTargetId}
            onChange={(e) => setSelectedTargetId(e.target.value)}
            disabled={isReadOnly || saving}
            className="w-full bg-slate-950 border border-white/15 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-accent-blue"
          >
            <option value="">None (Keep standalone)</option>
            {candidates.map((c) => {
              const cid = getAppId(c);
              return (
                <option key={cid} value={cid}>
                  {c.name} ({cid})
                </option>
              );
            })}
          </select>
        </div>

        {/* Optional custom name */}
        {selectedTargetId && (
          <div className="space-y-1.5">
            <label className="text-[11px] font-semibold text-slate-300 block">
              Combined display name (optional)
            </label>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              disabled={isReadOnly || saving}
              placeholder={baseApp?.name || 'Combined App'}
              className="w-full bg-slate-950 border border-white/15 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-accent-blue"
            />
          </div>
        )}

        {isReadOnly && (
          <p className="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-lg px-3 py-2">
            Linking is disabled in demo or static mode.
          </p>
        )}

        {error && (
          <p className="text-[11px] text-rose-300 bg-rose-500/10 border border-rose-500/20 rounded-lg px-3 py-2">
            {error}
          </p>
        )}

        <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/10">
          {currentCounterpart ? (
            <button
              type="button"
              onClick={handleUnlink}
              disabled={isReadOnly || saving}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-rose-300 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 transition-all cursor-pointer disabled:opacity-50"
            >
              <Unlink size={13} />
              <span>Unlink</span>
            </button>
          ) : (
            <div />
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-300 bg-white/5 hover:bg-white/10 border border-white/10 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={isReadOnly || saving || !selectedTargetId}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold bg-accent-blue text-slate-950 hover:bg-accent-blue/90 transition-all cursor-pointer disabled:opacity-50"
            >
              {saving && <Loader2 size={13} className="animate-spin" />}
              <span>Save Link</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
