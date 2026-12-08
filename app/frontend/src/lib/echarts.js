import * as echarts from 'echarts/core';
import {
  LineChart,
  BarChart,
  PieChart,
  FunnelChart,
  HeatmapChart,
  ScatterChart
} from 'echarts/charts';
import {
  GridComponent,
  TooltipComponent,
  LegendComponent,
  DataZoomComponent,
  MarkLineComponent,
  MarkPointComponent,
  MarkAreaComponent,
  VisualMapComponent,
  CalendarComponent,
  TitleComponent,
  ToolboxComponent
} from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import { CHART_COLORS, CATEGORICAL_PALETTE } from './chartTheme';

echarts.use([
  LineChart,
  BarChart,
  PieChart,
  FunnelChart,
  HeatmapChart,
  ScatterChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  DataZoomComponent,
  MarkLineComponent,
  MarkPointComponent,
  MarkAreaComponent,
  VisualMapComponent,
  CalendarComponent,
  TitleComponent,
  ToolboxComponent,
  CanvasRenderer
]);

const THEME_NAME = 'apprankly-dark';

echarts.registerTheme(THEME_NAME, {
  backgroundColor: 'transparent',
  color: CATEGORICAL_PALETTE,
  textStyle: {
    fontFamily: 'Inter, system-ui, -apple-system, sans-serif',
    color: CHART_COLORS.text.normal
  },
  title: {
    textStyle: { color: '#ffffff', fontSize: 13, fontWeight: 700 },
    subtextStyle: { color: CHART_COLORS.text.muted, fontSize: 11 }
  },
  tooltip: {
    backgroundColor: CHART_COLORS.tooltip.bg,
    borderColor: 'rgba(255, 255, 255, 0.15)',
    borderWidth: 1,
    padding: [10, 12],
    textStyle: {
      color: CHART_COLORS.text.normal,
      fontSize: 12
    },
    axisPointer: {
      type: 'line',
      lineStyle: {
        color: 'rgba(255, 255, 255, 0.25)',
        width: 1,
        type: 'dashed'
      }
    }
  },
  legend: {
    textStyle: {
      color: CHART_COLORS.text.muted,
      fontSize: 11
    },
    pageTextStyle: {
      color: CHART_COLORS.text.muted
    },
    pageIconColor: '#38bdf8',
    pageIconInactiveColor: 'rgba(255, 255, 255, 0.2)'
  },
  categoryAxis: {
    axisLine: { show: false },
    axisTick: { show: false },
    axisLabel: {
      color: CHART_COLORS.text.muted,
      fontSize: 11
    },
    splitLine: { show: false }
  },
  valueAxis: {
    axisLine: { show: false },
    axisTick: { show: false },
    axisLabel: {
      color: CHART_COLORS.text.muted,
      fontSize: 11
    },
    splitLine: {
      show: true,
      lineStyle: {
        color: CHART_COLORS.grid,
        type: 'solid'
      }
    }
  },
  logAxis: {
    axisLine: { show: false },
    axisTick: { show: false },
    axisLabel: {
      color: CHART_COLORS.text.muted,
      fontSize: 11
    },
    splitLine: {
      show: true,
      lineStyle: {
        color: CHART_COLORS.grid,
        type: 'solid'
      }
    }
  },
  dataZoom: {
    backgroundColor: 'rgba(15, 23, 42, 0.4)',
    borderColor: 'rgba(255, 255, 255, 0.08)',
    fillerColor: 'rgba(0, 210, 255, 0.16)',
    handleStyle: {
      color: '#00d2ff',
      borderColor: '#0f172a'
    },
    textStyle: {
      color: 'rgba(255, 255, 255, 0.5)',
      fontSize: 10
    }
  }
});

export { echarts, THEME_NAME };
export default echarts;
