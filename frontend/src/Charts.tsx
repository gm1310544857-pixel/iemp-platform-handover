import { useEffect, useRef } from 'react';
import * as echarts from 'echarts/core';
import { translateCopy, useLanguage } from './i18n/Language';
import { BarChart, type BarSeriesOption } from 'echarts/charts';
import { GridComponent, TooltipComponent, MarkLineComponent, DataZoomComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';

echarts.use([BarChart, GridComponent, TooltipComponent, MarkLineComponent, DataZoomComponent, CanvasRenderer]);

export interface ChartItem {code: string; value: number | null; previous?: number | null; bottleneck: boolean}

export default function Charts({ items, reference, label, refLabel }: {
  items: ChartItem[]; reference?: number; label: string; refLabel?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const {language} = useLanguage();
  useEffect(() => {
    if (!ref.current) return;
    const chart = echarts.init(ref.current, undefined, { renderer: 'canvas' });
    const maxVisible = 12;
    const comparing = items.some(item => 'previous' in item);
    const previous: BarSeriesOption = {
      type: 'bar', name: translateCopy('优化前', language), barMaxWidth: 30,
      data: items.map(item => item.previous ?? null),
      itemStyle: { color: '#9aabc1', borderRadius: [5, 5, 0, 0] },
    };
    chart.setOption({
      textStyle: { fontFamily: 'Microsoft YaHei, sans-serif', fontSize: 11 },
      animationDuration: 300,
      grid: { top: 24, bottom: items.length > maxVisible ? 65 : 30, left: 43, right: 17 },
      xAxis: {
        type: 'category', data: items.map(item => item.code),
        axisTick: { show: false }, axisLine: { lineStyle: { color: '#dde5f0' } },
        axisLabel: { color: '#516783', interval: 0, overflow: 'truncate', width: 68 },
      },
      yAxis: {
        type: 'value', min: 0, max: reference ? (range: {max: number}) => Math.max(range.max, reference) * 1.14 : undefined,
        axisLabel: { color: '#718198' }, splitLine: { lineStyle: { color: '#eaf0f7' } },
      },
      tooltip: { trigger: 'axis', renderMode: 'richText', valueFormatter: (value: unknown) => value == null ? '—' : Number(value).toLocaleString(language) + (language === 'en' ? ' s' : ' 秒') },
      dataZoom: items.length > maxVisible ? [
        { type: 'slider', startValue: 0, endValue: maxVisible - 1, height: 18, bottom: 13, brushSelect: false },
        { type: 'inside', zoomOnMouseWheel: 'ctrl', moveOnMouseWheel: false },
      ] : [],
      series: [...(comparing ? [previous] : []), {
        type: 'bar', name: translateCopy(comparing ? '优化后' : label, language), barMaxWidth: comparing ? 30 : 40,
        data: items.map(item => ({ value: item.value, itemStyle: {
          color: item.bottleneck ? '#e98b38' : '#3477ed', borderRadius: [5, 5, 0, 0],
        }})),
        label: { show: !comparing, position: 'top', color: '#3c5476', formatter: (item: {value: number | null}) =>
          item.value == null ? '—' : String(item.value) },
        markLine: reference ? {
          symbol: 'none', lineStyle: { color: '#7190b5', type: 'dashed', width: 1.5 },
          data: [{ yAxis: reference }],
          label: { show: true, position: 'insideEndTop', formatter: translateCopy(refLabel || '', language) + ' ' + reference + (language === 'en' ? ' s' : ' 秒'), color: '#516783' },
        } : undefined,
      }],
    });
    const observer = new ResizeObserver(() => chart.resize());
    observer.observe(ref.current);
    return () => { observer.disconnect(); chart.dispose(); };
  }, [items, reference, label, refLabel, language]);
  return <div ref={ref} className="chart" role="img" aria-label={label}/>;
}

