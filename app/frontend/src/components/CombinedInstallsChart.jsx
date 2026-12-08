import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  LogarithmicScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
} from 'chart.js';
import { Line } from 'react-chartjs-2';
import { ZoomIn, ZoomOut, RotateCcw, ChevronLeft, ChevronRight } from 'lucide-react';

ChartJS.register(
  CategoryScale,
  LinearScale,
  LogarithmicScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend
);

const COLOR_PALETTE = [
  '#00ff88',
  '#ff9f43',
  '#a55eea',
  '#ff5252',
  '#48dbfb',
  '#fabca1',
  '#1dd1a1'
];

const normalizeDateStr = (dateVal) => {
  if (!dateVal) return '';
  if (typeof dateVal === 'string') {
    const trimmed = dateVal.trim();
    const match = trimmed.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
    if (match) {
      return `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`;
    }
  }
  const d = new Date(dateVal);
  if (!isNaN(d.getTime())) {
    return d.toISOString().split('T')[0];
  }
  return String(dateVal).trim().substring(0, 10);
};

export default function CombinedInstallsChart({
  dailyTrends = [],
  appTrends = {},
  isLogarithmic = true,
  showZoomControls = true
}) {
  const [startIndex, setStartIndex] = useState(0);
  const [endIndex, setEndIndex] = useState(() => (dailyTrends && dailyTrends.length > 0 ? dailyTrends.length - 1 : 0));
  const [hiddenIndices, setHiddenIndices] = useState(() => new Set());

  const toggleDataset = useCallback((idx) => {
    setHiddenIndices(prev => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  }, []);

  // Sync zoom range when dataset length changes
  useEffect(() => {
    if (dailyTrends && dailyTrends.length > 0) {
      setStartIndex(0);
      setEndIndex(dailyTrends.length - 1);
    }
  }, [dailyTrends?.length]);

  const totalPoints = dailyTrends ? dailyTrends.length : 0;
  const isZoomed = startIndex > 0 || (totalPoints > 0 && endIndex < totalPoints - 1);
  const visibleCount = Math.max(0, endIndex - startIndex + 1);

  // Zoom & Pan Handlers
  const handleZoomIn = useCallback(() => {
    if (visibleCount <= 4) return;
    const currentRange = endIndex - startIndex + 1;
    const newRangeSize = Math.max(4, Math.floor(currentRange * 0.7));
    const delta = currentRange - newRangeSize;
    const trimLeft = Math.floor(delta / 2);
    const trimRight = delta - trimLeft;

    const newStart = Math.min(endIndex - 3, startIndex + trimLeft);
    const newEnd = Math.max(newStart + 3, endIndex - trimRight);

    setStartIndex(newStart);
    setEndIndex(newEnd);
  }, [startIndex, endIndex, visibleCount]);

  const handleZoomOut = useCallback(() => {
    if (!dailyTrends || dailyTrends.length === 0) return;
    const currentRange = endIndex - startIndex + 1;
    if (currentRange >= dailyTrends.length) {
      setStartIndex(0);
      setEndIndex(dailyTrends.length - 1);
      return;
    }
    const newRangeSize = Math.min(dailyTrends.length, Math.ceil(currentRange * 1.4));
    const delta = newRangeSize - currentRange;
    const expandLeft = Math.floor(delta / 2);
    const expandRight = delta - expandLeft;

    let newStart = Math.max(0, startIndex - expandLeft);
    let newEnd = Math.min(dailyTrends.length - 1, endIndex + expandRight);

    if (newStart === 0) {
      newEnd = Math.min(dailyTrends.length - 1, newStart + newRangeSize - 1);
    }
    if (newEnd === dailyTrends.length - 1) {
      newStart = Math.max(0, newEnd - newRangeSize + 1);
    }

    setStartIndex(newStart);
    setEndIndex(newEnd);
  }, [dailyTrends, startIndex, endIndex]);

  const handleResetZoom = useCallback(() => {
    if (dailyTrends && dailyTrends.length > 0) {
      setStartIndex(0);
      setEndIndex(dailyTrends.length - 1);
    }
  }, [dailyTrends]);

  const handlePanLeft = useCallback(() => {
    if (startIndex <= 0) return;
    const currentRange = endIndex - startIndex + 1;
    const shift = Math.max(1, Math.floor(currentRange * 0.25));
    const actualShift = Math.min(shift, startIndex);
    setStartIndex(startIndex - actualShift);
    setEndIndex(endIndex - actualShift);
  }, [startIndex, endIndex]);

  const handlePanRight = useCallback(() => {
    if (!dailyTrends || endIndex >= dailyTrends.length - 1) return;
    const currentRange = endIndex - startIndex + 1;
    const shift = Math.max(1, Math.floor(currentRange * 0.25));
    const actualShift = Math.min(shift, dailyTrends.length - 1 - endIndex);
    setStartIndex(startIndex + actualShift);
    setEndIndex(endIndex + actualShift);
  }, [dailyTrends, startIndex, endIndex]);

  const handlePresetDays = useCallback((days) => {
    if (!dailyTrends || dailyTrends.length === 0) return;
    if (days >= dailyTrends.length) {
      setStartIndex(0);
      setEndIndex(dailyTrends.length - 1);
    } else {
      setEndIndex(dailyTrends.length - 1);
      setStartIndex(Math.max(0, dailyTrends.length - days));
    }
  }, [dailyTrends]);

  if (!dailyTrends || dailyTrends.length === 0) {
    return (
      <div className="h-full w-full flex items-center justify-center text-xs text-slate-400 italic p-6 text-center">
        No installation trend data available for selected platform scope or date range.
      </div>
    );
  }

  // Slice dailyTrends according to active zoom range
  const slicedTrends = dailyTrends.slice(startIndex, endIndex + 1);

  const labels = slicedTrends.map(item => {
    const date = new Date(item.date);
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  });

  const seenLabels = new Set();
  const seenSeries = new Set();
  // Prefer human-readable display names over raw package/bundle IDs
  const sortedRawKeys = Object.keys(appTrends).sort((a, b) => {
    const aClean = a.replace(/^(google|apple):/, '');
    const bClean = b.replace(/^(google|apple):/, '');
    const aIsPkg = /^[a-z0-9_]+(\.[a-z0-9_]+){2,}$/i.test(aClean);
    const bIsPkg = /^[a-z0-9_]+(\.[a-z0-9_]+){2,}$/i.test(bClean);
    if (aIsPkg !== bIsPkg) return aIsPkg ? 1 : -1;
    return a.startsWith('google:') || a.startsWith('apple:') ? -1 : 1;
  });

  const appKeys = sortedRawKeys.filter(key => {
    const entry = appTrends[key];
    const plat = entry?.platform || (key.startsWith('apple:') ? 'apple' : key.startsWith('google:') ? 'google' : '');
    const cleanKey = key.replace(/^(google|apple):/, '');
    const dedupeKey = `${plat}:${(entry?.displayName || cleanKey).toLowerCase()}`;
    if (seenLabels.has(dedupeKey)) return false;

    const trends = entry?.dailyTrends || entry?.trends || (Array.isArray(entry) ? entry : []);
    const nonZeroSum = trends.reduce((acc, t) => acc + (t.dailyUserInstalls || t.dailyInstalls || 0), 0);
    if (nonZeroSum > 0) {
      const seriesSig = `${plat}:${trends.map(t => `${t.date}=${t.dailyUserInstalls || t.dailyInstalls || 0}`).join('|')}`;
      if (seenSeries.has(seriesSig)) return false;
      seenSeries.add(seriesSig);
    }

    seenLabels.add(dedupeKey);
    return true;
  });

  const datasets = [
    {
      label: 'Total Installs (All Apps)',
      fullName: 'Total Installs (All Apps)',
      data: slicedTrends.map(item => {
        const val = item.dailyUserInstalls || item.dailyInstalls || 0;
        return isLogarithmic ? Math.max(val, 1) : val;
      }),
      borderColor: '#00d2ff',
      backgroundColor: 'rgba(0, 210, 255, 0.15)',
      borderWidth: 3.5,
      pointRadius: 0,
      pointHoverRadius: 6,
      fill: false,
      tension: 0.3,
      hidden: hiddenIndices.has(0)
    },
    ...appKeys.map((appKey, index) => {
      const trendEntry = appTrends[appKey] || [];
      const trends = trendEntry?.dailyTrends || trendEntry?.trends || (Array.isArray(trendEntry) ? trendEntry : []);
      const trendMap = new Map(trends.map(t => [t.date, t.dailyUserInstalls || t.dailyInstalls || 0]));

      const isApple = trendEntry?.platform === 'apple' || appKey.startsWith('apple:');
      const isGoogle = trendEntry?.platform === 'google' || appKey.startsWith('google:');

      const color = isApple ? '#ffffff' : isGoogle ? '#34d399' : COLOR_PALETTE[index % COLOR_PALETTE.length];

      const baseName = trendEntry?.displayName || appKey.replace(/^(google|apple):/, '');
      const platTag = isApple ? ' (iOS)' : isGoogle ? ' (Android)' : '';
      const rawName = (baseName.includes('(') || !platTag) ? baseName : `${baseName}${platTag}`;
      // Truncate long display names for concise legend presentation
      const displayName = rawName.length > 24 ? `${rawName.slice(0, 22)}…` : rawName;

      return {
        label: displayName,
        fullName: rawName,
        data: slicedTrends.map(item => {
          const val = trendMap.get(item.date) || 0;
          return isLogarithmic ? Math.max(val, 1) : val;
        }),
        borderColor: color,
        borderWidth: isApple || isGoogle ? 1.8 : 2,
        borderDash: [4, 4],
        pointRadius: 0,
        pointHoverRadius: 5,
        fill: false,
        tension: 0.3,
        hidden: hiddenIndices.has(index + 1)
      };
    })
  ];

  const chartData = { labels, datasets };

  const options = {
    responsive: true,
    maintainAspectRatio: false,
    interaction: {
      intersect: false,
      mode: 'index',
    },
    plugins: {
      legend: {
        display: false
      },
      tooltip: {
        backgroundColor: 'rgba(11, 19, 38, 0.95)',
        titleFont: { family: 'Inter', size: 12, weight: '600' },
        bodyFont: { family: 'Inter', size: 12 },
        padding: 12,
        cornerRadius: 12,
        borderColor: 'rgba(255, 255, 255, 0.1)',
        borderWidth: 1,
        displayColors: true,
        callbacks: {
          label: function(context) {
            let label = context.dataset.fullName || context.dataset.label || '';
            if (label) label += ': ';
            if (context.parsed.y !== null) {
              label += new Intl.NumberFormat().format(context.parsed.y);
            }
            return label;
          }
        }
      }
    },
    scales: {
      x: {
        grid: { display: false },
        ticks: { color: 'rgba(255, 255, 255, 0.35)', font: { size: 10 } }
      },
      y: {
        type: isLogarithmic ? 'logarithmic' : 'linear',
        grid: { color: 'rgba(255, 255, 255, 0.05)' },
        ticks: {
          color: 'rgba(255, 255, 255, 0.35)',
          font: { size: 10 },
          callback: (value) => new Intl.NumberFormat().format(value)
        }
      }
    }
  };

  const startDateLabel = dailyTrends[startIndex]?.date ? normalizeDateStr(dailyTrends[startIndex].date) : '';
  const endDateLabel = dailyTrends[endIndex]?.date ? normalizeDateStr(dailyTrends[endIndex].date) : '';

  const canPanLeft = startIndex > 0;
  const canPanRight = endIndex < dailyTrends.length - 1;
  const canZoomIn = visibleCount > 4;

  return (
    <div className="flex flex-col h-full w-full">
      {showZoomControls && (
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3 bg-white/[0.03] p-1.5 px-3 rounded-xl border border-white/10 text-xs shrink-0">
          {/* Quick Presets */}
          <div className="flex items-center space-x-1 bg-white/5 p-0.5 rounded-lg border border-white/10 text-[11px]">
            {[7, 14, 30].map(days => (
              <button
                key={days}
                type="button"
                onClick={() => handlePresetDays(days)}
                className={`px-2 py-0.5 rounded-md font-semibold transition-all cursor-pointer ${
                  visibleCount === days && endIndex === dailyTrends.length - 1
                    ? 'bg-accent-blue text-white shadow-sm'
                    : 'text-slate-400 hover:text-white hover:bg-white/5'
                }`}
              >
                {days}D
              </button>
            ))}
            <button
              type="button"
              onClick={handleResetZoom}
              className={`px-2 py-0.5 rounded-md font-semibold transition-all cursor-pointer ${
                !isZoomed
                  ? 'bg-accent-blue text-white shadow-sm'
                  : 'text-slate-400 hover:text-white hover:bg-white/5'
              }`}
            >
              All
            </button>
          </div>

          {/* Active Date Range Indicator */}
          <div className="text-[11px] font-medium text-slate-300 flex items-center space-x-1.5">
            <span>{startDateLabel}</span>
            <span className="text-slate-500">→</span>
            <span>{endDateLabel}</span>
            {isZoomed && (
              <span className="text-[10px] text-accent-blue font-semibold bg-accent-blue/10 px-1.5 py-0.5 rounded border border-accent-blue/20">
                {visibleCount} days
              </span>
            )}
          </div>

          {/* Compact Zoom & Pan Control Cluster */}
          <div className="flex items-center space-x-1.5">
            <div className="flex items-center space-x-0.5 bg-white/5 p-0.5 rounded-lg border border-white/10">
              <button
                type="button"
                onClick={handlePanLeft}
                disabled={!canPanLeft}
                className="p-1 text-slate-300 hover:text-white hover:bg-white/10 rounded disabled:opacity-20 transition-all cursor-pointer"
                title="Pan Left (Earlier dates)"
              >
                <ChevronLeft size={13} />
              </button>
              <button
                type="button"
                onClick={handlePanRight}
                disabled={!canPanRight}
                className="p-1 text-slate-300 hover:text-white hover:bg-white/10 rounded disabled:opacity-20 transition-all cursor-pointer"
                title="Pan Right (Later dates)"
              >
                <ChevronRight size={13} />
              </button>
              <span className="w-px h-3.5 bg-white/10 my-auto mx-0.5" />
              <button
                type="button"
                onClick={handleZoomOut}
                disabled={!isZoomed}
                className="p-1 text-slate-300 hover:text-white hover:bg-white/10 rounded disabled:opacity-20 transition-all cursor-pointer"
                title="Zoom Out"
              >
                <ZoomOut size={13} />
              </button>
              <button
                type="button"
                onClick={handleZoomIn}
                disabled={!canZoomIn}
                className="p-1 text-slate-300 hover:text-white hover:bg-white/10 rounded disabled:opacity-20 transition-all cursor-pointer"
                title="Zoom In"
              >
                <ZoomIn size={13} />
              </button>
            </div>

            {isZoomed && (
              <button
                type="button"
                onClick={handleResetZoom}
                className="flex items-center space-x-1 px-2 py-1 bg-accent-blue/20 hover:bg-accent-blue/30 text-accent-blue rounded-lg border border-accent-blue/30 text-[11px] font-semibold transition-all cursor-pointer"
                title="Reset Zoom"
              >
                <RotateCcw size={11} />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Scrollable HTML Legend */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 max-h-16 overflow-y-auto custom-scrollbar mb-2 px-1 shrink-0">
        {datasets.map((ds, idx) => {
          const isHidden = hiddenIndices.has(idx);
          return (
            <button
              key={idx}
              type="button"
              onClick={() => toggleDataset(idx)}
              className={`flex items-center space-x-1.5 text-[11px] font-medium transition-opacity cursor-pointer ${
                isHidden ? 'opacity-35 line-through' : 'opacity-90 hover:opacity-100'
              }`}
              title={ds.fullName || ds.label}
            >
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: ds.borderColor }}
              />
              <span className="text-slate-300 truncate max-w-[160px]">{ds.label}</span>
            </button>
          );
        })}
      </div>

      <div className="flex-1 w-full min-h-0 relative">
        <Line data={chartData} options={options} />
      </div>
    </div>
  );
}

