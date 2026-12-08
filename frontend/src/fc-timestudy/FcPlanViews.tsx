import { useState } from 'react';
import { BarChart3, Table2, Users } from 'lucide-react';
import type { FcPlanResult } from './types';

export type PlanSubTab = 'gantt' | 'macro' | 'operators';

export function fmt1(v: number): string {
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

export function FcKpiCards({ plan }: { plan: FcPlanResult }) {
  const s = plan.summary;
  return (
    <section className="fc-kpi-grid" aria-label="方案关键指标">
      <div className={'fc-kpi-card ' + (s.kr3_pass ? 'pass' : 'fail')}>
        <div className="fc-kpi-label">
          <span>整线节拍 / 产能 (KR 3#)</span>
          <span className={'fc-badge ' + (s.kr3_pass ? 'pass' : 'fail')}>
            {s.kr3_pass ? 'PASS 达标' : 'NG 超拍'}
          </span>
        </div>
        <div className="fc-kpi-value">
          {fmt1(s.line_actual_ct_s)}s
          <span style={{ fontSize: 15, fontWeight: 650, color: '#2563eb', marginLeft: 8 }}>
            {fmt1(s.actual_uph)} P/H
          </span>
        </div>
        <div className="fc-kpi-sub">
          目标 ≤ {fmt1(s.target_ct_s)}s（{fmt1(s.target_uph)} P/H） · 瓶颈：{s.bottleneck_station}
        </div>
      </div>

      <div className={'fc-kpi-card ' + (s.kr1_pass ? 'pass' : 'fail')}>
        <div className="fc-kpi-label">
          <span>操作工编制与最高负荷 (KR 1#)</span>
          <span className={'fc-badge ' + (s.kr1_pass ? 'pass' : 'fail')}>
            {s.kr1_pass ? 'PASS 达标' : 'NG 超载'}
          </span>
        </div>
        <div className="fc-kpi-value">
          {s.actual_operators} 人
          <span
            style={{
              fontSize: 15,
              fontWeight: 650,
              marginLeft: 8,
              color: s.max_workload_pct > s.max_workload_limit_pct ? '#dc2626' : '#15803d',
            }}
          >
            最高 {fmt1(s.max_workload_pct)}%
          </span>
        </div>
        <div className="fc-kpi-sub">
          人数上限 {s.max_operators} 人 · 红线 ≤ {fmt1(s.max_workload_limit_pct)}% · 平均 {fmt1(s.avg_workload_pct)}%
        </div>
      </div>

      <div className={'fc-kpi-card ' + (s.kr2_pass ? 'pass' : 'warn')}>
        <div className="fc-kpi-label">
          <span>设备增值率 (KR 2#)</span>
          <span className={'fc-badge ' + (s.kr2_pass ? 'pass' : 'warn')}>
            {s.kr2_pass ? 'PASS 达标' : '可提升'}
          </span>
        </div>
        <div className="fc-kpi-value">
          {fmt1(s.max_machine_add_value_pct)}%
          <span style={{ fontSize: 14, fontWeight: 600, color: '#64748b', marginLeft: 8 }}>
            均 {fmt1(s.avg_machine_add_value_pct)}%
          </span>
        </div>
        <div className="fc-kpi-sub">
          目标 ≥ {fmt1(s.target_add_value_pct)}%（纯加工 ÷ 工位总节拍）
        </div>
      </div>

      <div className="fc-kpi-card pass" style={{ borderLeftColor: '#2563eb' }}>
        <div className="fc-kpi-label">
          <span>产线工位规模与单件人工</span>
          <span className="fc-badge info">
            {s.mirror_pair_count > 0 ? `含 ${s.mirror_pair_count} 对镜像站` : '纯串联线'}
          </span>
        </div>
        <div className="fc-kpi-value">
          {s.physical_station_count} 工位
          <span style={{ fontSize: 14, fontWeight: 600, color: '#475569', marginLeft: 8 }}>
            {fmt1(s.per_part_operator_s)}s / 件
          </span>
        </div>
        <div className="fc-kpi-sub">单件等效总人工时间（含行走、质检与 WIP）</div>
      </div>
    </section>
  );
}

export function FcPlanDetailPanel({
  plan,
  maxOperators,
  editable = false,
  onManualAdjust,
}: {
  plan: FcPlanResult;
  maxOperators: number;
  editable?: boolean;
  onManualAdjust?: (
    updater: (
      draft: {
        station_index: number;
        name: string;
        mirror_count: number;
        operator_id: number;
        op_assignments: { op_id: number; batch: number }[];
      }[],
    ) => void,
  ) => void;
}) {
  const [tab, setTab] = useState<PlanSubTab>('gantt');

  return (
    <section className="fc-panel">
      <div className="fc-tabs" role="tablist">
        <button type="button" className={'fc-tab ' + (tab === 'gantt' ? 'active' : '')} onClick={() => setTab('gantt')}>
          <BarChart3 size={15} /> 秒级人机交互与甘特图 (表 2)
        </button>
        <button type="button" className={'fc-tab ' + (tab === 'macro' ? 'active' : '')} onClick={() => setTab('macro')}>
          <Table2 size={15} /> 宏观工位分配矩阵 (表 1{editable ? ' · 可微调' : ''})
        </button>
        <button type="button" className={'fc-tab ' + (tab === 'operators' ? 'active' : '')} onClick={() => setTab('operators')}>
          <Users size={15} /> 操作工巡回与负荷全景
        </button>
      </div>

      <div className="fc-panel-body">
        {tab === 'gantt' && (
          <div>
            <div className="fc-gantt-legend">
              <span><i className="fc-legend-dot" style={{ background: '#16a34a' }} /> 人工机内 (OP Time 1 · 占设备节拍)</span>
              <span><i className="fc-legend-dot" style={{ background: '#0891b2' }} /> 人工机外并行 (OP Time 2 / Nest)</span>
              <span><i className="fc-legend-dot" style={{ background: '#64748b' }} /> 设备辅助 (夹紧/扫码/滑台/取料)</span>
              <span><i className="fc-legend-dot" style={{ background: '#2563eb' }} /> 核心增值加工 (切孔/焊接/压装)</span>
              <span><i className="fc-legend-dot" style={{ background: '#fff', border: '2px solid #dc2626' }} /> 关键路径</span>
              <span><i className="fc-legend-dot" style={{ background: '#dc2626', width: 3 }} /> 单站目标 CT 红线</span>
            </div>

            {plan.stations.map((st) => {
              const stTarget = plan.summary.target_ct_s * st.mirror_count;
              const maxAxis = Math.max(stTarget * 1.12, st.all_timeline_end_s + 4, 60);
              const targetPct = Math.min(100, (stTarget / maxAxis) * 100);
              const ticks = [0, 0.2, 0.4, 0.6, 0.8, 1.0].map((r) => Math.round(maxAxis * r));

              return (
                <div className="fc-gantt-station" key={st.station_index}>
                  <div className="fc-gantt-station-head">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: 15, color: '#0d2238' }}>{st.name}</strong>
                      <span className="fc-badge info">{st.operator_label} 负责</span>
                      {st.mirror_count > 1 && (
                        <span className="fc-badge warn">并联镜像 ×{st.mirror_count}（单站上限 {fmt1(stTarget)}s）</span>
                      )}
                      <span className={'fc-badge ' + (st.station_ct_s <= stTarget + 0.05 ? 'pass' : 'fail')}>
                        单站 CT: {fmt1(st.station_ct_s)}s（等效 {fmt1(st.effective_ct_s)}s）
                      </span>
                    </div>
                    <div style={{ fontSize: 12.5, color: '#475569', display: 'flex', gap: 14, flexWrap: 'wrap' }}>
                      <span>人工机内: <strong>{fmt1(st.op_in_station_s)}s</strong></span>
                      <span>人工机外: <strong>{fmt1(st.op_out_station_s)}s</strong></span>
                      <span>设备自动窗: <strong>{fmt1(st.machine_auto_window_s)}s</strong></span>
                      <span>增值率: <strong>{fmt1(st.machine_add_value_pct)}%</strong></span>
                    </div>
                  </div>

                  <div className="fc-table-wrap">
                    <table className="fc-gantt-grid">
                      <thead>
                        <tr>
                          <th style={{ width: 68 }}>执行者</th>
                          <th style={{ minWidth: 230, textAlign: 'left' }}>动作名称 / Operation</th>
                          <th style={{ width: 52 }}>OP1</th>
                          <th style={{ width: 52 }}>OP2</th>
                          <th style={{ width: 56 }}>Mach</th>
                          <th style={{ width: 50 }}>Start</th>
                          <th style={{ width: 50 }}>Stop</th>
                          <th style={{ minWidth: 450, padding: '5px 10px' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10.5, color: '#64748b' }}>
                              {ticks.map((t, ti) => (
                                <span key={ti}>{t}s</span>
                              ))}
                            </div>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {st.steps.map((step) => {
                          const leftPct = (step.start / maxAxis) * 100;
                          const widthPct = Math.max(0.8, (step.cycle_time / maxAxis) * 100);
                          return (
                            <tr key={step.step_id}>
                              <td style={{ textAlign: 'center' }}>
                                <span className={'fc-badge ' + (step.actor === 'OP' ? 'pass' : 'info')} style={{ fontSize: 10.5 }}>
                                  {step.operator_label}
                                </span>
                              </td>
                              <td style={{ fontWeight: step.is_critical ? 700 : 500 }}>
                                {step.is_critical && <span style={{ color: '#dc2626', marginRight: 4 }}>★</span>}
                                {step.name}
                              </td>
                              <td style={{ textAlign: 'center', color: '#15803d', fontWeight: 600 }}>
                                {step.op_time_1 > 0 ? fmt1(step.op_time_1) : ''}
                              </td>
                              <td style={{ textAlign: 'center', color: '#0e7490', fontWeight: 600 }}>
                                {step.op_time_2 > 0 ? fmt1(step.op_time_2) : ''}
                              </td>
                              <td style={{ textAlign: 'center', color: '#1d4ed8', fontWeight: 600 }}>
                                {step.machine_time > 0 ? fmt1(step.machine_time) : ''}
                              </td>
                              <td style={{ textAlign: 'center', color: '#64748b' }}>{fmt1(step.start)}</td>
                              <td style={{ textAlign: 'center', fontWeight: 700 }}>{fmt1(step.stop)}</td>
                              <td style={{ padding: '3px 10px' }}>
                                <div className="fc-gantt-track">
                                  <div
                                    className="fc-target-line"
                                    style={{ left: `${targetPct}%` }}
                                    title={`工位目标 CT: ${fmt1(stTarget)}s`}
                                  />
                                  <div
                                    className={`fc-gantt-bar ${step.phase} ${step.is_critical ? 'critical' : ''}`}
                                    style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                                    title={`${step.name}\n起止: ${fmt1(step.start)}s → ${fmt1(step.stop)}s (耗时 ${fmt1(step.cycle_time)}s)${step.is_critical ? '\n[关键路径]' : ''}`}
                                  >
                                    {widthPct > 4 ? `${fmt1(step.cycle_time)}s` : ''}
                                  </div>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {tab === 'macro' && (
          <div>
            {editable && (
              <p style={{ fontSize: 12.5, color: '#526782', marginBottom: 10 }}>
                提示：可直接下拉改派任意工艺的归属工位或 <code>X1 / X2</code> 串行批次，或在表头重新指派操作工，系统会实时重算秒级甘特图与人员负荷。
              </p>
            )}
            <div className="fc-table-wrap">
              <table className="fc-table">
                <thead>
                  <tr>
                    <th rowSpan={2}>ID</th>
                    <th rowSpan={2} style={{ textAlign: 'left' }}>OP 工艺名称</th>
                    <th rowSpan={2}>类别</th>
                    <th rowSpan={2}>加工面</th>
                    <th rowSpan={2}>标准时间(s)</th>
                    {plan.stations.map((st) => (
                      <th key={st.station_index} colSpan={2}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'center' }}>
                          <span>{st.name}</span>
                          {editable && onManualAdjust ? (
                            <select
                              className="fc-mini-input"
                              style={{ width: 76, height: 24, fontSize: 11 }}
                              value={st.operator_id}
                              onChange={(e) => {
                                const newOpId = Number(e.target.value);
                                onManualAdjust((draft) => {
                                  const target = draft.find((d) => d.station_index === st.station_index);
                                  if (target) target.operator_id = newOpId;
                                });
                              }}
                            >
                              {Array.from(
                                { length: Math.max(maxOperators, plan.summary.actual_operators) + 1 },
                                (_, k) => k + 1,
                              ).map((oid) => (
                                <option key={oid} value={oid}>
                                  OP{oid}#
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="fc-badge info">{st.operator_label}</span>
                          )}
                        </div>
                      </th>
                    ))}
                  </tr>
                  <tr>
                    {plan.stations.map((st) => (
                      <th key={`${st.station_index}-sub`} colSpan={2} style={{ fontSize: 11, color: '#64748b' }}>
                        批次 / 耗时
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {plan.effective_operations.map((op) => (
                    <tr key={op.id}>
                      <td style={{ textAlign: 'center', fontWeight: 700 }}>{op.id}</td>
                      <td style={{ fontWeight: 600 }}>{op.name}</td>
                      <td style={{ textAlign: 'center' }}>{op.category.toUpperCase()}</td>
                      <td style={{ textAlign: 'center' }}>{op.side}</td>
                      <td style={{ textAlign: 'right', fontWeight: 700 }}>{fmt1(op.process_time)}</td>
                      {plan.stations.map((st) => {
                        const assigned = st.operations.find((o) => o.op_id === op.id);
                        return (
                          <td
                            key={`${op.id}-${st.station_index}`}
                            colSpan={2}
                            style={{ textAlign: 'center', background: assigned ? '#eff6ff' : undefined }}
                          >
                            {editable && onManualAdjust ? (
                              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                                <select
                                  className="fc-mini-input"
                                  style={{ width: 62, height: 24, fontSize: 11.5 }}
                                  value={assigned ? `X${assigned.batch}` : ''}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    onManualAdjust((draft) => {
                                      const cur = draft.find((d) => d.station_index === st.station_index);
                                      if (!cur) return;
                                      const targetStations = new Set<number>([st.station_index]);
                                      if (st.mirror_role === 'primary') targetStations.add(st.station_index + 1);
                                      if (st.mirror_role === 'mirror') targetStations.add(st.station_index - 1);
                                      if (val) {
                                        const batchNum = Number(val.replace('X', ''));
                                        for (const d of draft) {
                                          d.op_assignments = d.op_assignments.filter((a) => a.op_id !== op.id);
                                          if (targetStations.has(d.station_index)) {
                                            d.op_assignments.push({ op_id: op.id, batch: batchNum });
                                          }
                                        }
                                      } else {
                                        for (const d of draft) {
                                          if (targetStations.has(d.station_index)) {
                                            d.op_assignments = d.op_assignments.filter((a) => a.op_id !== op.id);
                                          }
                                        }
                                      }
                                    });
                                  }}
                                >
                                  <option value="">—</option>
                                  <option value="X1">X1</option>
                                  <option value="X2">X2</option>
                                </select>
                                {assigned && <strong style={{ color: '#1d4ed8', fontSize: 12 }}>{fmt1(assigned.process_time)}s</strong>}
                              </div>
                            ) : assigned ? (
                              <strong style={{ color: '#1d4ed8' }}>
                                X{assigned.batch} ({fmt1(assigned.process_time)}s)
                              </strong>
                            ) : (
                              <span style={{ color: '#cbd5e1' }}>—</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={5}>T#1 Max / T#2 Max (s)</td>
                    {plan.stations.map((st) => (
                      <td key={`bm-${st.station_index}`} colSpan={2} style={{ textAlign: 'center' }}>
                        {fmt1(st.batch_max['T#1'])}s / {fmt1(st.batch_max['T#2'])}s
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td colSpan={5}>Sub-Total 纯加工时间 (s)</td>
                    {plan.stations.map((st) => (
                      <td key={`sub-${st.station_index}`} colSpan={2} style={{ textAlign: 'center' }}>
                        {fmt1(st.sub_total_process_s)}s
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td colSpan={5}>人工机内 / 机外时间 (s)</td>
                    {plan.stations.map((st) => (
                      <td key={`op-${st.station_index}`} colSpan={2} style={{ textAlign: 'center' }}>
                        {fmt1(st.op_in_station_s)}s / {fmt1(st.op_out_station_s)}s
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td colSpan={5}>单站总节拍 Station CT (s)</td>
                    {plan.stations.map((st) => (
                      <td key={`ct-${st.station_index}`} colSpan={2} style={{ textAlign: 'center', color: '#1d4ed8' }}>
                        {fmt1(st.station_ct_s)}s
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td colSpan={5}>等效产线节拍 / UPH</td>
                    {plan.stations.map((st) => (
                      <td key={`eff-${st.station_index}`} colSpan={2} style={{ textAlign: 'center' }}>
                        {fmt1(st.effective_ct_s)}s ({fmt1(st.station_uph)} P/H)
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td colSpan={5}>设备增值率 Machine Add Value %</td>
                    {plan.stations.map((st) => (
                      <td key={`av-${st.station_index}`} colSpan={2} style={{ textAlign: 'center' }}>
                        {fmt1(st.machine_add_value_pct)}%
                      </td>
                    ))}
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        )}

        {tab === 'operators' && (
          <div className="fc-op-cards">
            {plan.operators.map((op) => {
              const barStatus =
                op.workload_pct > plan.summary.max_workload_limit_pct
                  ? 'overload'
                  : op.workload_pct > 80
                    ? 'warn'
                    : 'ok';
              const twoCycleAxis = Math.max(op.cycle_base_s * 2, ...op.patrol_segments.map((s) => s.stop), 60);

              return (
                <div className="fc-op-card" key={op.operator_id}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <strong style={{ fontSize: 16, color: '#0d2238' }}>{op.label}</strong>
                      <span className="fc-badge info">负责：{op.stations.join(' + ')}</span>
                      <span className={'fc-badge ' + (op.status === 'ok' ? 'pass' : 'fail')}>
                        负荷率 {fmt1(op.workload_pct)}%
                      </span>
                    </div>
                    <div style={{ fontSize: 12.5, color: '#475569', display: 'flex', gap: 16 }}>
                      <span>周期内工时：<strong>{fmt1(op.total_time_in_cycle_s)}s / {fmt1(op.cycle_base_s)}s</strong></span>
                      <span>允许上限：<strong>{fmt1(op.limit_s)}s</strong></span>
                      <span>折算单件：<strong>{fmt1(op.per_part_time_s)}s / 件</strong></span>
                    </div>
                  </div>

                  <div className="fc-progress-bg">
                    <div className={`fc-progress-fill ${barStatus}`} style={{ width: `${Math.min(100, op.workload_pct)}%` }} />
                  </div>

                  <div>
                    <div style={{ fontSize: 12, fontWeight: 650, color: '#475569', marginBottom: 6, display: 'flex', justifyContent: 'space-between' }}>
                      <span>连续双周期巡回时间轴</span>
                      <span>周期 1: 0~{fmt1(op.cycle_base_s)}s | 周期 2: {fmt1(op.cycle_base_s)}~{fmt1(op.cycle_base_s * 2)}s</span>
                    </div>
                    <div className="fc-gantt-track" style={{ height: 34, minWidth: 0 }}>
                      <div
                        className="fc-target-line"
                        style={{ left: `${(op.cycle_base_s / twoCycleAxis) * 100}%`, background: '#0f172a' }}
                        title="第 1 周期结束分界线"
                      />
                      {op.patrol_segments.map((seg, si) => {
                        const leftPct = (seg.start / twoCycleAxis) * 100;
                        const widthPct = Math.max(0.6, (seg.duration / twoCycleAxis) * 100);
                        return (
                          <div
                            key={si}
                            className={`fc-gantt-bar ${seg.phase === 'op_out' ? 'op_out' : 'op_in'}`}
                            style={{ left: `${leftPct}%`, width: `${widthPct}%`, top: 6, height: 22 }}
                            title={`[周期${seg.cycle}] ${seg.station_name} - ${seg.step_name}\n${fmt1(seg.start)}s → ${fmt1(seg.stop)}s (${fmt1(seg.duration)}s)`}
                          >
                            {widthPct > 4 ? `${seg.station_name.split(' ')[0]} ${fmt1(seg.duration)}s` : ''}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
