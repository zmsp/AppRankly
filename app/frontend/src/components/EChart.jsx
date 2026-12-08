import React, { useEffect, useRef, useImperativeHandle, forwardRef } from 'react';
import { echarts, THEME_NAME } from '../lib/echarts';

/**
 * Lightweight, React 18 StrictMode-safe Apache ECharts wrapper.
 */
const EChart = forwardRef(function EChart(
  {
    option,
    className = 'w-full h-full',
    style,
    group,
    onEvents,
    notMerge = true,
    loading = false
  },
  ref
) {
  const containerRef = useRef(null);
  const instanceRef = useRef(null);
  const eventsRef = useRef(onEvents);
  eventsRef.current = onEvents;

  useImperativeHandle(ref, () => ({
    getInstance: () => instanceRef.current,
    getDataURL: (opts = {}) => {
      if (!instanceRef.current) return null;
      return instanceRef.current.getDataURL({
        type: 'png',
        pixelRatio: 2,
        backgroundColor: '#090d16',
        ...opts
      });
    }
  }), []);

  // Initialize instance once and keep it resized
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let chart = echarts.getInstanceByDom(el);
    if (!chart) {
      chart = echarts.init(el, THEME_NAME, { renderer: 'canvas' });
    }
    instanceRef.current = chart;

    if (group) {
      chart.group = group;
      echarts.connect(group);
    }

    const observer = new ResizeObserver(() => {
      if (instanceRef.current && !instanceRef.current.isDisposed()) {
        instanceRef.current.resize();
      }
    });
    observer.observe(el);

    return () => {
      observer.disconnect();
      if (instanceRef.current && !instanceRef.current.isDisposed()) {
        instanceRef.current.dispose();
      }
      instanceRef.current = null;
    };
  }, [group]);

  // Apply chart options
  useEffect(() => {
    const chart = instanceRef.current;
    if (!chart || chart.isDisposed() || !option) return;
    chart.setOption(option, { notMerge, lazyUpdate: true });
  }, [option, notMerge]);

  // Manage loading overlay
  useEffect(() => {
    const chart = instanceRef.current;
    if (!chart || chart.isDisposed()) return;
    if (loading) {
      chart.showLoading('default', {
        text: '',
        color: '#00d2ff',
        maskColor: 'rgba(9, 13, 22, 0.45)'
      });
    } else {
      chart.hideLoading();
    }
  }, [loading]);

  // Bind event handlers cleanly
  useEffect(() => {
    const chart = instanceRef.current;
    if (!chart || chart.isDisposed()) return;
    const bound = [];
    const handlers = eventsRef.current || {};
    Object.keys(handlers).forEach((eventName) => {
      const fn = (params) => eventsRef.current?.[eventName]?.(params);
      chart.on(eventName, fn);
      bound.push([eventName, fn]);
    });
    return () => {
      if (!chart.isDisposed()) {
        bound.forEach(([eventName, fn]) => chart.off(eventName, fn));
      }
    };
  }, [onEvents]);

  return <div ref={containerRef} className={className} style={style} />;
});

export default EChart;
