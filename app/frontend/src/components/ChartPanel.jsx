import React, { useRef, useState } from 'react';
import { Download, FileSpreadsheet, Maximize2, X } from 'lucide-react';
import { formatNumber } from '../lib/format';
import { echarts } from '../lib/echarts';
import { exportChartCsv } from '../lib/chartUtils';

/**
 * Reusable glass-card panel that renders a chart with a title,
 * summary stats, optional header controls, CSV/PNG export, and fullscreen expand.
 */
export default function ChartPanel({
  title,
  total,
  avg,
  label1 = 'Total',
  label2 = 'Avg',
  controls = null,
  csvData = null,
  expandable = true,
  children,
  className = ''
}) {
  const containerRef = useRef(null);
  const [expanded, setExpanded] = useState(false);

  const handleExportPNG = () => {
    if (!containerRef.current) return;

    const canvases = containerRef.current.querySelectorAll('canvas');
    for (const c of canvases) {
      const parent = c.closest('div[_echarts_instance_]') || c.parentElement?.parentElement;
      const inst = parent ? echarts.getInstanceByDom(parent) : null;
      if (inst) {
        const url = inst.getDataURL({
          type: 'png',
          pixelRatio: 2,
          backgroundColor: '#090d16'
        });
        const link = document.createElement('a');
        link.download = `${(title || 'chart').toLowerCase().replace(/[^a-z0-9]/g, '_')}.png`;
        link.href = url;
        link.click();
        return;
      }
    }

    const canvas = containerRef.current.querySelector('canvas');
    if (!canvas) return;
    const exportCanvas = document.createElement('canvas');
    exportCanvas.width = canvas.width;
    exportCanvas.height = canvas.height;
    const ctx = exportCanvas.getContext('2d');
    ctx.fillStyle = '#090d16';
    ctx.fillRect(0, 0, exportCanvas.width, exportCanvas.height);
    ctx.drawImage(canvas, 0, 0);
    const link = document.createElement('a');
    link.download = `${(title || 'chart').toLowerCase().replace(/[^a-z0-9]/g, '_')}.png`;
    link.href = exportCanvas.toDataURL('image/png');
    link.click();
  };

  const handleExportCSV = () => {
    if (!csvData?.headers || !csvData?.rows) return;
    const filename = `${(title || 'chart').toLowerCase().replace(/[^a-z0-9]/g, '_')}.csv`;
    exportChartCsv(filename, csvData.headers, csvData.rows);
  };

  return (
    <>
      <div ref={containerRef} className={`glass-card p-4 sm:p-6 h-[340px] flex flex-col ${className}`}>
        <div className="flex items-center justify-between gap-2 mb-3">
          <h4 className="text-sm font-bold text-white truncate">{title}</h4>
          <div className="flex items-center gap-1 shrink-0">
            {controls}
            {csvData && (
              <button
                type="button"
                onClick={handleExportCSV}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-white/10 transition-colors flex items-center gap-1 text-[10px] font-semibold cursor-pointer"
                title="Export Chart Data as CSV"
              >
                <FileSpreadsheet size={13} />
                <span className="hidden sm:inline">CSV</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleExportPNG}
              className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-white/10 transition-colors flex items-center gap-1 text-[10px] font-semibold cursor-pointer"
              title="Export Chart as PNG Image"
            >
              <Download size={13} />
              <span className="hidden sm:inline">PNG</span>
            </button>
            {expandable && (
              <button
                type="button"
                onClick={() => setExpanded(true)}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-white/10 transition-colors cursor-pointer"
                title="Expand Chart"
              >
                <Maximize2 size={13} />
              </button>
            )}
          </div>
        </div>

        {(total !== undefined || avg !== undefined) && (
          <div className="flex items-center space-x-6 mb-3 bg-white/5 w-fit px-3 py-2 rounded-lg border border-white/10">
            {total !== undefined && (
              <div className="flex flex-col">
                <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider mb-0.5">{label1}</span>
                <span className="text-sm font-semibold text-white leading-none">{formatNumber(total)}</span>
              </div>
            )}
            {avg !== undefined && (
              <div className="flex flex-col">
                <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider mb-0.5">{label2}</span>
                <span className="text-sm font-semibold text-white leading-none">{formatNumber(avg)}</span>
              </div>
            )}
          </div>
        )}

        <div className="flex-1 min-h-0">
          {children}
        </div>
      </div>

      {expanded && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-8 bg-black/80 backdrop-blur-md"
          onClick={() => setExpanded(false)}
        >
          <div
            className="glass-card w-full max-w-6xl h-[80vh] flex flex-col p-6 rounded-2xl border border-white/15 bg-slate-950/95 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 mb-4 pb-3 border-b border-white/10">
              <div className="flex items-center gap-4">
                <h3 className="text-lg font-bold text-white">{title}</h3>
                {controls}
              </div>
              <button
                type="button"
                onClick={() => setExpanded(false)}
                className="p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 hover:text-white cursor-pointer"
                title="Close"
              >
                <X size={16} />
              </button>
            </div>
            <div className="flex-1 min-h-0">
              {children}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
