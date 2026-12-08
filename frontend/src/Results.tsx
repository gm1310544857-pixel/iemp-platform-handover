import { lazy, Suspense } from 'react';
import { Activity, ArrowDownToLine, BarChart3, Gauge, Layers3, LayoutGrid, Users } from 'lucide-react';
import { useLanguage } from './i18n/Language';
import type { DecimalValue, Result, ResultSummary } from './types';
import { decimal, fixed, percent, Loading, Notice, PanelTitle, Empty } from './ui';

const Chart = lazy(() => import('./Charts'));

export function Metrics({ result, stationCount }: {result?: ResultSummary | null; stationCount?: number}) {
  const metrics = [
    { label: '整线 CT', value: decimal(result?.ct ?? null), unit: '秒 / 件', icon: Activity, color: 'blue' },
    { label: '整线 UPH', value: fixed(result?.uph ?? null), unit: '件 / 小时', icon: Gauge, color: 'cyan' },
    { label: '人工线平衡率', value: percent(result?.line_balance ?? null), unit: '', icon: Layers3, color: 'violet',
      hint: '（人工操作时间 + 人员走动时间）÷（参与人数 × 整线 CT）。相邻作业点往返计 4 秒。' },
    { label: '工位线平衡率', value: percent(result?.station_balance ?? null), unit: '', icon: BarChart3, color: 'cyan',
      hint: '各工位实际占用时间合计 ÷（工作站数 × 实际整线 CT）。同一工位的重叠作业时间只计一次。' },
    ...(stationCount == null ? [] : [{ label: '工作站数', value: stationCount, unit: '站', icon: LayoutGrid, color: 'blue' }]),
    { label: stationCount == null ? '参与操作人员' : '人员数量', value: result?.operator_count ?? '—', unit: '人', icon: Users, color: 'green' },
  ];
  return <div className={'metric-grid' + (stationCount == null ? '' : ' balance-metrics')}>
    {metrics.map(({ label, value, unit, icon: Icon, color, hint }) =>
      <div className="metric" key={label} title={hint} role={stationCount == null ? undefined : 'group'} aria-label={stationCount == null ? undefined : label}>
        <div className={'metric-icon ' + color}><Icon size={19}/></div>
        <div><div className="metric-label">{label}</div>
          <div className="metric-value">{value} <small>{value !== '—' && unit}</small></div></div>
      </div>)}
  </div>;
}

export function StationChart({ result }: {result: Result}) {
  return <div className="panel chart-panel"><PanelTitle title="工位节拍"
    actions={<span className="chart-key"><i/> 瓶颈工位</span>}/>
    {!result.stations.some(row => row.ct != null) ? <Empty>{result.message}</Empty> :
      <Suspense fallback={<Loading/>}><Chart label="工位节拍柱状图"
        items={result.stations.map(row => ({code: row.code, value: row.ct == null ? null : Number(row.ct), bottleneck: row.bottleneck}))}
        reference={Number(result.target_ct)} refLabel="目标 CT"/></Suspense>}
  </div>;
}

export function TargetPanel({ result }: {result: Result}) {
  const delta = result.target_delta;
  return <section className="panel target-panel">
    <PanelTitle title="目标达成" actions={result.target_met != null &&
      <span className={'pill ' + (result.target_met ? 'success' : 'warning')}>{result.target_met ? '初步达成' : '待改善'}</span>}/>
    <dl className="detail-list">
      <div><dt>目标 CT</dt><dd>{decimal(result.target_ct)} <small>秒</small></dd></div>
      <div><dt>实际与目标差值</dt><dd className={result.target_met ? 'text-green' : ''}>{delta != null && Number(delta) > 0 ? '+' : ''}{decimal(delta)} <small>秒</small></dd></div>
      <div><dt>目标 UPH</dt><dd>{fixed(result.target_uph)} <small>件 / 小时</small></dd></div>
    </dl>
    <div className="bottleneck-block"><span>瓶颈工位</span><strong>{result.bottleneck_stations.join('、') || '—'}</strong></div>
    <dl className="detail-list"><div><dt>最高负荷人员</dt><dd>{result.bottleneck_operators.join('、') || '—'}</dd></div>
      <div><dt>最高负荷机器</dt><dd>{result.bottleneck_machines?.join('、') || '—'}</dd></div></dl>
    {result.shared_constraint && <div className="target-note">跨工位共享资源约束 {result.shared_resources?.join('、')}</div>}
  </section>;
}

export function Analysis({ result }: {result: Result}) {
  return <div className="stack">
    <Metrics result={result} stationCount={result.station_count ?? result.stations.length}/>
    {result.message && <Notice tone="warning">{result.message}</Notice>}
    <div className="analysis-grid">
      <StationChart result={result}/>
      <section className="panel chart-panel">
        <PanelTitle title="操作员负荷" actions={<span className="chart-key"><i/> 最高负荷</span>}/>
        {!result.operators.length ? <Empty>暂无人工负荷</Empty> : <Suspense fallback={<Loading/>}>
          <Chart label="操作员负荷图" items={result.operators.map(row => ({
            code: row.code, value: Number(row.workload), bottleneck: row.bottleneck,
          }))} reference={result.ct == null ? undefined : Number(result.ct)} refLabel="整线 CT"/>
        </Suspense>}
      </section>
    </div>
    <div className="analysis-grid">
      <section className="panel"><PanelTitle title="工位节拍明细"/>
        <div className="table-scroll"><table><thead><tr><th>工位</th><th className="numeric">CT（秒）</th><th className="numeric">UPH</th><th className="numeric">工序数</th></tr></thead>
          <tbody>{result.stations.map(row => <tr key={row.code}><td>{row.code} {row.bottleneck && <span className="pill warning">瓶颈</span>}
            {row.pending && <span className="pill warning">执行关系待确认</span>}</td><td className="numeric">{decimal(row.ct)}</td><td className="numeric">{fixed(row.uph)}</td><td className="numeric">{row.count}</td></tr>)}</tbody>
        </table>{!result.stations.length && <Empty>暂无有效工位节拍</Empty>}</div>
      </section>
      <section className="panel"><PanelTitle title="操作员负荷明细"/>
        <div className="table-scroll"><table><thead><tr><th>操作员</th><th className="numeric">工时（秒）</th><th className="numeric">利用率</th><th className="numeric">工序数</th></tr></thead>
          <tbody>{result.operators.map(row => <tr key={row.code}><td>{row.code} {row.bottleneck && <span className="pill warning">瓶颈</span>}</td>
            <td className="numeric">{decimal(row.workload)}
              {Number(row.walking_seconds) > 0 && <div className="small muted">含走动 {decimal(row.walking_seconds ?? null)} 秒</div>}
            </td><td className="numeric">{percent(row.utilization)}</td><td className="numeric">{row.count}</td></tr>)}</tbody>
        </table>{!result.operators.length && <Empty>暂无有效人工负荷</Empty>}</div>
      </section>
    </div>
    <div className="analysis-grid">
      <TargetPanel result={result}/>
      {result.machines.length > 0 && <section className="panel"><PanelTitle title="机器负荷"/>
        <div className="table-scroll"><table><thead><tr><th>机器</th><th className="numeric">工时（秒）</th><th className="numeric">利用率</th><th className="numeric">工序数</th></tr></thead>
          <tbody>{result.machines.map(row => <tr key={row.code}><td>{row.code} {row.bottleneck && <span className="pill warning">最高负荷</span>}</td>
            <td className="numeric">{decimal(row.workload)}</td><td className="numeric">{percent(row.utilization ?? null)}</td><td className="numeric">{row.count}</td></tr>)}</tbody>
        </table></div></section>}
    </div>
    <Notice>{result.model_note}</Notice>
  </div>;
}

type ComparisonValue = {code: string; value: DecimalValue; detail?: string; bottleneck?: boolean};

export function AnalysisComparison({ before, after }: {before: Result; after: Result}) {
  const stations = (result: Result) => result.stations.map(row => ({
    code: row.code, value: row.ct, bottleneck: row.bottleneck,
    detail: row.points && row.points.length > 1 ? row.points.join(' + ') : `${row.count} 道工序`,
  }));
  const resources = (rows: Result['operators']) => rows.map(row => ({
    code: row.code, value: row.workload, bottleneck: row.bottleneck,
    detail: [row.utilization == null ? null : `利用率 ${percent(row.utilization)}`,
      Number(row.walking_seconds) > 0 ? `含走动 ${decimal(row.walking_seconds ?? null)} 秒` : null].filter(Boolean).join(' · '),
  }));
  return <div className="analysis-grid">
    <AnalysisComparisonPanel title="工位节拍" axis="工作站" before={stations(before)} after={stations(after)}
      reference={after.target_ct == null ? undefined : Number(after.target_ct)}/>
    <AnalysisComparisonPanel title="操作员负荷" axis="操作员" before={resources(before.operators)} after={resources(after.operators)}/>
  </div>;
}

function AnalysisComparisonPanel({ title, axis, before, after, reference }: {
  title: string; axis: string; before: ComparisonValue[]; after: ComparisonValue[]; reference?: number;
}) {
  const previous = new Map(before.map(row => [row.code, row]));
  const current = new Map(after.map(row => [row.code, row]));
  const rows = [...new Set([...previous.keys(), ...current.keys()])].map(code => ({code, previous: previous.get(code), current: current.get(code)}));
  const format = (entry?: ComparisonValue) => <>
    {decimal(entry?.value ?? null)}
    {entry?.detail && <small>{entry.detail}</small>}
  </>;
  return <section className="panel analysis-comparison">
    <PanelTitle title={title} actions={rows.length > 0 && <div className="analysis-legend">
      <span className="chart-key previous"><i/>优化前</span><span className="chart-key current"><i/>优化后</span>
      <span className="chart-key"><i/>优化后最高负荷</span>
    </div>}/>
    {!rows.length ? <Empty>暂无{title}数据</Empty> : <>
      <Suspense fallback={<Loading/>}><Chart label={title + '优化前后对比'} reference={reference} refLabel="目标 CT"
        items={rows.map(row => ({code: row.code, previous: row.previous?.value == null ? null : Number(row.previous.value),
          value: row.current?.value == null ? null : Number(row.current.value), bottleneck: Boolean(row.current?.bottleneck)}))}/></Suspense>
      <div className="table-scroll"><table aria-label={title + '明细'}>
        <thead><tr><th scope="col">{axis}</th><th scope="col" className="numeric">优化前（秒）</th>
          <th scope="col" className="numeric">优化后（秒）</th></tr></thead>
        <tbody>{rows.map(row => <tr key={row.code}><th scope="row">{row.code}</th>
          <td className="numeric">{format(row.previous)}</td><td className="numeric">{format(row.current)}</td></tr>)}</tbody>
      </table></div>
    </>}
  </section>;
}

export function ReportLink({ id, revision }: {id: number; revision: number}) {
  const { language } = useLanguage();
  const suffix = language === 'en' ? '&lang=en' : '';
  return <a className="button secondary" href={'/api/projects/' + id + '/export?revision=' + revision + suffix}><ArrowDownToLine size={16}/> 导出 Excel</a>;
}

