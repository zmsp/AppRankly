import { ISO_COUNTRY_MAP } from './constants';

const regionDisplayNames = typeof Intl !== 'undefined' && Intl.DisplayNames
  ? new Intl.DisplayNames(['en'], { type: 'region' })
  : null;

/**
 * Normalizes various date inputs into YYYY-MM-DD strings.
 */
export function normalizeDateStr(dateVal) {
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
}

/**
 * Formats a YYYY-MM-DD date string for concise axis labels.
 */
export function formatShortDate(dateVal, granularity = 'day') {
  const norm = normalizeDateStr(dateVal);
  if (!norm) return String(dateVal || '');
  const d = new Date(`${norm}T00:00:00Z`);
  if (isNaN(d.getTime())) return norm;
  if (granularity === 'month') {
    return d.toLocaleDateString('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' });
  }
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

/**
 * Rolls up dailyTrends by day, week (Sunday start), or month.
 * Additive counts are summed; snapshot metrics take the latest value in each bucket.
 */
export function aggregateTrends(dailyTrends = [], granularity = 'day') {
  if (!Array.isArray(dailyTrends) || dailyTrends.length === 0) return [];
  if (granularity === 'day') return dailyTrends;

  const buckets = new Map();

  for (const item of dailyTrends) {
    const norm = normalizeDateStr(item.date);
    if (!norm) continue;
    const d = new Date(`${norm}T00:00:00Z`);
    if (isNaN(d.getTime())) continue;

    let key = norm;
    if (granularity === 'week') {
      const ws = new Date(d);
      ws.setUTCDate(d.getUTCDate() - d.getUTCDay());
      key = ws.toISOString().split('T')[0];
    } else if (granularity === 'month') {
      key = norm.slice(0, 7) + '-01';
    }

    const installs = item.dailyUserInstalls ?? item.dailyInstalls ?? 0;
    const uninstalls = item.dailyUserUninstalls ?? item.dailyUninstalls ?? 0;
    const upgrades = item.upgrades ?? 0;
    const netGrowth = item.netGrowth ?? (installs - uninstalls);
    const active = item.activeDevices ?? 0;

    if (!buckets.has(key)) {
      buckets.set(key, {
        ...item,
        date: key,
        dailyInstalls: installs,
        dailyUserInstalls: installs,
        dailyUninstalls: uninstalls,
        dailyUserUninstalls: uninstalls,
        upgrades,
        netGrowth,
        activeDevices: active,
        _days: 1,
        _ratingSum: item.dailyAvgRating ? item.dailyAvgRating : 0,
        _ratingCount: item.dailyAvgRating ? 1 : 0
      });
    } else {
      const b = buckets.get(key);
      b.dailyInstalls += installs;
      b.dailyUserInstalls += installs;
      b.dailyUninstalls += uninstalls;
      b.dailyUserUninstalls += uninstalls;
      b.upgrades += upgrades;
      b.netGrowth += netGrowth;
      b.activeDevices = active || b.activeDevices;
      b._days += 1;
      if (item.dailyAvgRating) {
        b._ratingSum += item.dailyAvgRating;
        b._ratingCount += 1;
      }
      if (item.totalAvgRating) {
        b.totalAvgRating = item.totalAvgRating;
      }
      if (item.revenue !== undefined) {
        b.revenue = (b.revenue || 0) + (item.revenue || 0);
        b.netRevenue = b.revenue;
      }
    }
  }

  return Array.from(buckets.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .map(({ _days, _ratingSum, _ratingCount, ...rest }) => ({
      ...rest,
      dailyAvgRating: _ratingCount > 0 ? parseFloat((_ratingSum / _ratingCount).toFixed(2)) : rest.dailyAvgRating
    }));
}

/**
 * Computes a simple moving average over a numeric array.
 */
export function computeMovingAverage(series = [], windowSize = 7) {
  if (!Array.isArray(series) || series.length === 0 || windowSize <= 1) return series;
  return series.map((_, idx) => {
    if (idx < windowSize - 1) return null;
    let sum = 0;
    let count = 0;
    for (let i = idx - windowSize + 1; i <= idx; i++) {
      const v = series[i];
      if (v !== null && v !== undefined && !isNaN(v)) {
        sum += v;
        count += 1;
      }
    }
    return count > 0 ? Math.round((sum / count) * 10) / 10 : null;
  });
}

/**
 * Formats ISO 2-letter country codes into human-readable names.
 */
export function formatCountryLabel(code) {
  if (!code) return code;
  if (ISO_COUNTRY_MAP[code]) return ISO_COUNTRY_MAP[code];
  const upper = String(code).trim().toUpperCase();
  if (/^[A-Z]{2}$/.test(upper) && regionDisplayNames) {
    try {
      return regionDisplayNames.of(upper) || code;
    } catch {
      return code;
    }
  }
  return code;
}

/**
 * Triggers a browser CSV file download from headers and row arrays.
 */
export function exportChartCsv(filename, headers = [], rows = []) {
  const escape = (val) => {
    const str = val === null || val === undefined ? '' : String(val);
    return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
  };
  const lines = [
    headers.map(escape).join(','),
    ...rows.map((r) => r.map(escape).join(','))
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
