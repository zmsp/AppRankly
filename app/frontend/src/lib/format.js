/**
 * Formatting utilities for Store Stat Viewer UI
 */

/**
 * Formats a number with compact notation (e.g. 1.2K, 3.4M)
 */
export function formatCompactNumber(value) {
  if (value === null || value === undefined || value === 'N/A' || value === 'NaN' || isNaN(Number(value)) || !isFinite(Number(value))) return '—';
  return new Intl.NumberFormat('en-US', {
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(Number(value));
}

/**
 * Standard integer / number formatting with commas
 */
export function formatNumber(value) {
  if (value === null || value === undefined || value === 'N/A' || value === 'NaN' || isNaN(Number(value)) || !isFinite(Number(value))) return '—';
  return new Intl.NumberFormat('en-US').format(Number(value));
}

/**
 * Formats a delta value (percentage or absolute difference) with explicit + / − signs
 */
export function formatDelta(value, isPercentage = true) {
  if (value === null || value === undefined || value === 'N/A' || value === 'NaN' || isNaN(Number(value)) || !isFinite(Number(value))) return '—';
  const num = Number(value);
  if (num === 0) return '0%';

  const sign = num > 0 ? '+' : '−';
  const absVal = Math.abs(num);
  const formatted = isPercentage
    ? `${absVal.toFixed(1)}%`
    : formatCompactNumber(absVal);

  return `${sign}${formatted}`;
}

/**
 * Formats a rate as a percentage (e.g. 85.4%)
 */
export function formatRate(value, decimals = 1) {
  if (value === null || value === undefined || value === 'N/A' || value === 'NaN' || isNaN(Number(value)) || !isFinite(Number(value))) return '—';
  const num = Number(value);
  const pct = Math.abs(num) <= 1 ? num * 100 : num;
  return `${pct.toFixed(decimals)}%`;
}

/**
 * Returns formatted value or em-dash '—' if value is missing/zero-rating
 */
export function formatValueOrDash(value, formatter = formatNumber) {
  if (value === null || value === undefined || value === 'N/A' || value === 'NaN' || value === '' || isNaN(Number(value)) || !isFinite(Number(value))) {
    return '—';
  }
  return formatter(value);
}

/**
 * Formats a clean date label for latest available data point (e.g. "As of Nov 2")
 */
export function formatAsOfDate(dateInput) {
  if (!dateInput) return null;
  const d = new Date(dateInput);
  if (isNaN(d.getTime())) return `As of ${dateInput}`;
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  // Use UTC values if date string is YYYY-MM-DD format to avoid off-by-one day timezone shifts
  const isDateOnly = typeof dateInput === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateInput);
  const month = isDateOnly ? monthNames[d.getUTCMonth()] : monthNames[d.getMonth()];
  const day = isDateOnly ? d.getUTCDate() : d.getDate();
  return `As of ${month} ${day}`;
}

/**
 * Calculates and formats data freshness statement from last recorded date string or timestamp
 */
export function formatDataFreshness(lastDateInput) {
  if (!lastDateInput) return 'Data status unknown';
  
  const lastDate = new Date(lastDateInput);
  if (isNaN(lastDate.getTime())) return `Data through ${lastDateInput}`;

  const isDateOnly = typeof lastDateInput === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(lastDateInput);
  const lastUtcDay = isDateOnly
    ? Date.UTC(lastDate.getUTCFullYear(), lastDate.getUTCMonth(), lastDate.getUTCDate())
    : Date.UTC(lastDate.getFullYear(), lastDate.getMonth(), lastDate.getDate());
  const now = new Date();
  const todayUtcDay = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const diffDays = Math.max(0, Math.round((todayUtcDay - lastUtcDay) / (1000 * 60 * 60 * 24)));

  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const month = isDateOnly ? monthNames[lastDate.getUTCMonth()] : monthNames[lastDate.getMonth()];
  const day = isDateOnly ? lastDate.getUTCDate() : lastDate.getDate();
  const formattedDate = `${month} ${day}`;

  if (diffDays === 0) return `Data through ${formattedDate}`;
  if (diffDays === 1) return `Data through ${formattedDate} · 1 day lag`;
  return `Data through ${formattedDate} · ${diffDays} days lag`;
}

/**
 * Decodes common HTML entities (&amp;, &quot;, &#39;, &lt;, &gt;, &nbsp;, numeric) in scraped store strings
 */
export function decodeHtmlEntities(str) {
  if (!str || typeof str !== 'string') return str || '';
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}
