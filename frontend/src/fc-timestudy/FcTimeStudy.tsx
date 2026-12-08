import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  BarChart3,
  CheckCircle2,
  ChevronRight,
  Copy,
  Cpu,
  Database,
  Download,
  FolderKanban,
  Gauge,
  LayoutDashboard,
  Play,
  Plus,
  Save,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Workflow,
  X,
} from 'lucide-react';
import { api, downloadFile, request } from '../api';
import { FcKpiCards, FcPlanDetailPanel, fmt1 } from './FcPlanViews';
import type {
  FcAuxParams,
  FcCandidatePlan,
  FcCatalogItem,
  FcCategory,
  FcFeedMode,
  FcLineType,
  FcOperationInput,
  FcPlanResult,
  FcProjectDetail,
  FcProjectSummary,
  FcSolveResponse,
  FcTemplate,
  FcTemplatesResponse,
} from './types';
import './fcTimeStudy.css';

type FcPage = 'dashboard' | 'catalog' | 'projects' | 'config' | 'analysis' | 'optimize';

const NAV_ITEMS = [
  { key: 'dashboard', title: '工作台', icon: LayoutDashboard, group: '概览' },
  { key: 'catalog', title: '标准工时库', icon: Database, group: '基础数据' },
  { key: 'projects', title: '项目管理', icon: FolderKanban, group: '项目作业' },
  { key: 'config', title: '工艺配置', icon: SlidersHorizontal },
  { key: 'analysis', title: '节拍分析', icon: BarChart3 },
  { key: 'optimize', title: '线平衡优化', icon: Workflow },
] as const;

const CATEGORY_LABEL: Record<FcCategory, string> = {
  cutting: '切孔 Cutting',
  cpw: '穿孔焊 CPW',
  npw: '表面焊 NPW',
  inset: '压装 Inset',
};

const FEED_LABEL: Record<FcFeedMode, string> = {
  none: '无零件',
  manual: '人工机内',
  external_nest: '机外 Nest',
  bowl_feeder: '振动盘自动',
};

function shortDate(iso?: string | null): string {
  if (!iso) return '—';
  return iso.replace('T', ' ').replace('Z', '').slice(0, 16);
}

export function FcTimeStudy() {
  const [page, setPage] = useState<FcPage>('dashboard');
  const [projects, setProjects] = useState<FcProjectSummary[]>([]);
  const [templates, setTemplates] = useState<FcTemplate[]>([]);
  const [catalog, setCatalog] = useState<FcCatalogItem[]>([]);

  const [currentId, setCurrentId] = useState<number | null>(null);
  const [project, setProject] = useState<FcProjectDetail | null>(null);

  // 工艺配置草稿状态
  const [draft, setDraft] = useState<FcProjectDetail | null>(null);
  const [dirty, setDirty] = useState<boolean>(false);
  const [showAux, setShowAux] = useState<boolean>(false);
  const [showCatalogPicker, setShowCatalogPicker] = useState<boolean>(false);

  // 线平衡优化候选方案状态
  const [optCandidates, setOptCandidates] = useState<FcCandidatePlan[]>([]);
  const [selectedCandKey, setSelectedCandKey] = useState<string>('');

  // 新建项目弹窗 & 标准库弹窗
  const [showNewDialog, setShowNewDialog] = useState<boolean>(false);
  const [catalogSearch, setCatalogSearch] = useState<string>('');
  const [editingCatalog, setEditingCatalog] = useState<Partial<FcCatalogItem> | null>(null);

  const [busy, setBusy] = useState<boolean>(false);
  const [exporting, setExporting] = useState<boolean>(false);
  const [error, setError] = useState<string>('');
  const [toast, setToast] = useState<string>('');

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(''), 3200);
    return () => window.clearTimeout(t);
  }, [toast]);

  const refreshAll = useCallback(async (preferProjectId?: number) => {
    try {
      const [projList, tplRes] = await Promise.all([
        api<FcProjectSummary[]>('/fc-timestudy/projects'),
        api<FcTemplatesResponse>('/fc-timestudy/templates'),
      ]);
      setProjects(projList);
      setTemplates(tplRes.templates);
      setCatalog(tplRes.standard_operations);
      setCurrentId((prev) => {
        if (preferProjectId && projList.some((p) => p.id === preferProjectId)) return preferProjectId;
        if (prev && projList.some((p) => p.id === prev)) return prev;
        return projList[0]?.id ?? null;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载数据失败');
    }
  }, []);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  useEffect(() => {
    if (!currentId) {
      setProject(null);
      setDraft(null);
      setDirty(false);
      setOptCandidates([]);
      return;
    }
    let cancelled = false;
    api<FcProjectDetail>(`/fc-timestudy/projects/${currentId}`)
      .then((detail) => {
        if (cancelled) return;
        setProject(detail);
        setDraft(JSON.parse(JSON.stringify(detail)));
        setDirty(false);
        setOptCandidates([]);
        setSelectedCandKey('');
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : '读取项目详情失败');
      });
    return () => {
      cancelled = true;
    };
  }, [currentId]);

  const activeNavTitle = NAV_ITEMS.find((n) => n.key === page)?.title ?? '工作台';

  function switchProject(nextId: number) {
    if (dirty && !window.confirm('当前工艺配置有未保存修改，确定切换项目？')) return;
    setCurrentId(nextId);
  }

  function goPage(next: FcPage) {
    if (next === page) return;
    if (dirty && page === 'config' && (next === 'optimize' || next === 'analysis')) {
      setToast('工艺配置有未保存的修改，请先点击「保存并更新方案」。');
      return;
    }
    setPage(next);
    window.scrollTo({ top: 0 });
  }

  // 保存工艺配置，并按底层标准最优自动刷新当前项目方案
  async function saveDraftAndRecalc(recalc = true) {
    if (!draft) return;
    setBusy(true);
    setError('');
    try {
      let appliedPlan = draft.applied_plan;
      if (recalc && draft.operations.length > 0) {
        const solved = await api<FcSolveResponse>(
          '/fc-timestudy/solve',
          request('POST', {
            project_name: draft.name,
            plant: draft.plant,
            line_type: draft.line_type,
            target_ct: draft.target_ct,
            max_operators: draft.max_operators,
            max_workload_pct: draft.max_workload_pct,
            target_add_value_pct: draft.target_add_value_pct,
            max_stations: draft.max_stations,
            operations: draft.operations,
            aux: draft.aux,
            opt_flags: {
              allow_mirror_station: true,
              parallel_scan_with_clamp: false,
              bowl_pre_pick: false,
              external_nest_for_small: false,
              reduce_qc_with_inline_check: false,
              merge_fsu_notching: false,
              prefer_group_by_category: true,
            },
          }),
        );
        appliedPlan = solved.primary;
      } else if (draft.operations.length === 0) {
        appliedPlan = null;
      }

      const saved = await api<FcProjectDetail>(
        `/fc-timestudy/projects/${draft.id}`,
        request('PUT', {
          code: draft.code,
          name: draft.name,
          plant: draft.plant,
          line_type: draft.line_type,
          target_ct: draft.target_ct,
          max_operators: draft.max_operators,
          max_workload_pct: draft.max_workload_pct,
          target_add_value_pct: draft.target_add_value_pct,
          max_stations: draft.max_stations,
          operations: draft.operations,
          aux: draft.aux,
          applied_plan: appliedPlan,
        }),
      );
      setProject(saved);
      setDraft(JSON.parse(JSON.stringify(saved)));
      setDirty(false);
      await refreshAll(saved.id);
      setToast(recalc ? '项目已保存并自动重算最优方案' : '项目配置已保存');
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setBusy(false);
    }
  }

  // 运行底层多策略自动优化
  async function runOptimization() {
    if (!project) return;
    if (project.operations.length === 0) {
      setToast('请先在「工艺配置」中添加工艺特征');
      setPage('config');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await api<FcSolveResponse>(
        `/fc-timestudy/projects/${project.id}/optimize`,
        request('POST'),
      );
      setOptCandidates(res.alternatives);
      const rec = res.alternatives.find((c) => c.recommended) ?? res.alternatives[0];
      setSelectedCandKey(rec?.key ?? '');
      setToast(`底层优化完成，已生成 ${res.alternatives.length} 套候选方案`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '优化求解失败');
    } finally {
      setBusy(false);
    }
  }

  async function applyPlanToProject(plan: FcPlanResult) {
    if (!project) return;
    setBusy(true);
    setError('');
    try {
      const saved = await api<FcProjectDetail>(
        `/fc-timestudy/projects/${project.id}/apply-plan`,
        request('POST', { plan }),
      );
      setProject(saved);
      setDraft(JSON.parse(JSON.stringify(saved)));
      setDirty(false);
      await refreshAll(saved.id);
      setToast(`方案已应用并保存为 V${saved.revision}`);
      setPage('analysis');
    } catch (err) {
      setError(err instanceof Error ? err.message : '应用方案失败');
    } finally {
      setBusy(false);
    }
  }

  // 节拍分析页手工微调宏观矩阵并实时保存
  async function handleManualMatrixAdjust(
    updater: (
      list: {
        station_index: number;
        name: string;
        mirror_count: number;
        operator_id: number;
        op_assignments: { op_id: number; batch: number }[];
      }[],
    ) => void,
  ) {
    if (!project || !project.applied_plan) return;
    const plan = project.applied_plan;
    const stationsDraft = plan.stations.map((st) => ({
      station_index: st.station_index,
      name: st.name,
      mirror_count: st.mirror_count,
      operator_id: st.operator_id,
      op_assignments: st.operations.map((o) => ({ op_id: o.op_id, batch: o.batch })),
    }));
    updater(stationsDraft);

    setBusy(true);
    setError('');
    try {
      const evaluated = await api<FcPlanResult>(
        '/fc-timestudy/evaluate',
        request('POST', {
          base: {
            project_name: project.name,
            plant: project.plant,
            line_type: project.line_type,
            target_ct: project.target_ct,
            max_operators: project.max_operators,
            max_workload_pct: project.max_workload_pct,
            target_add_value_pct: project.target_add_value_pct,
            max_stations: project.max_stations,
            operations: project.operations,
            aux: project.aux,
            opt_flags: plan.opt_flags,
          },
          stations: stationsDraft,
        }),
      );
      const saved = await api<FcProjectDetail>(
        `/fc-timestudy/projects/${project.id}/apply-plan`,
        request('POST', { plan: evaluated }),
      );
      setProject(saved);
      setDraft(JSON.parse(JSON.stringify(saved)));
      await refreshAll(saved.id);
      setToast('已按手工微调重算并保存');
    } catch (err) {
      setError(err instanceof Error ? err.message : '微调重算失败');
    } finally {
      setBusy(false);
    }
  }

  async function handleExportExcel(plan: FcPlanResult) {
    setExporting(true);
    try {
      await downloadFile('/fc-timestudy/export', `${plan.project_name || 'FC'}_TimeStudy.xlsx`, request('POST', plan));
      setToast('Excel 报表已开始下载（含 Summary、表1矩阵、表2彩色甘特图）');
    } catch (err) {
      setError(err instanceof Error ? err.message : '导出失败');
    } finally {
      setExporting(false);
    }
  }

  async function handleDuplicateProject(id: number) {
    setBusy(true);
    try {
      const dup = await api<FcProjectDetail>(`/fc-timestudy/projects/${id}/duplicate`, request('POST'));
      await refreshAll(dup.id);
      setToast(`已复制项目：${dup.name}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '复制失败');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteProject(proj: FcProjectSummary) {
    if (!window.confirm(`确认删除项目「${proj.name}」？此操作不可恢复。`)) return;
    setBusy(true);
    try {
      await api(`/fc-timestudy/projects/${proj.id}`, request('DELETE'));
      await refreshAll();
      setToast('项目已删除');
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除失败');
    } finally {
      setBusy(false);
    }
  }

  // 工艺配置编辑辅助函数
  function updateDraftField<K extends keyof FcProjectDetail>(key: K, value: FcProjectDetail[K]) {
    setDraft((prev) => (prev ? { ...prev, [key]: value } : prev));
    setDirty(true);
  }

  function updateDraftAux<K extends keyof FcAuxParams>(key: K, value: number) {
    setDraft((prev) => (prev ? { ...prev, aux: { ...prev.aux, [key]: value } } : prev));
    setDirty(true);
  }

  function updateDraftOp(idx: number, patch: Partial<FcOperationInput>) {
    setDraft((prev) => {
      if (!prev) return prev;
      const operations = prev.operations.map((o, i) => (i === idx ? { ...o, ...patch } : o));
      return { ...prev, operations };
    });
    setDirty(true);
  }

  function addOpToDraft(prefill?: Partial<FcOperationInput>) {
    setDraft((prev) => {
      if (!prev) return prev;
      const maxId = prev.operations.reduce((m, o) => Math.max(m, o.id), 0);
      const next: FcOperationInput = {
        id: maxId + 1,
        name: prefill?.name ?? `新增工艺 ${maxId + 1}#`,
        category: prefill?.category ?? 'npw',
        unit_type: prefill?.unit_type ?? 'NPW-SC',
        side: prefill?.side ?? 'Top',
        process_time: prefill?.process_time ?? 25,
        load_time: prefill?.load_time ?? 3,
        feed_mode: prefill?.feed_mode ?? 'manual',
        predecessors: prefill?.predecessors ?? [],
        slider_group: prefill?.slider_group ?? null,
        conflict_group: prefill?.conflict_group ?? null,
        slider_in_time: prefill?.slider_in_time ?? 0,
        slider_out_time: prefill?.slider_out_time ?? 0,
      };
      return { ...prev, operations: [...prev.operations, next] };
    });
    setDirty(true);
  }

  function removeDraftOp(id: number) {
    setDraft((prev) => {
      if (!prev) return prev;
      const operations = prev.operations
        .filter((o) => o.id !== id)
        .map((o) => ({ ...o, predecessors: o.predecessors.filter((p) => p !== id) }));
      return { ...prev, operations };
    });
    setDirty(true);
  }

  // 标准工时库增删改
  async function saveCatalogItem(event: FormEvent) {
    event.preventDefault();
    if (!editingCatalog) return;
    setBusy(true);
    setError('');
    try {
      const body = {
        code: editingCatalog.code || '',
        group_name: editingCatalog.group_name || '焊接加工',
        station: editingCatalog.station || 'Finishing Machine',
        name: editingCatalog.name || '',
        cn_name: editingCatalog.cn_name || '',
        category: editingCatalog.category || 'npw',
        unit_type: editingCatalog.unit_type || 'Standard',
        time_s: Number(editingCatalog.time_s) || 10,
        default_load_s: Number(editingCatalog.default_load_s) || 0,
        default_feed_mode: editingCatalog.default_feed_mode || 'none',
        comments: editingCatalog.comments || '',
      };
      if (editingCatalog.id) {
        await api(`/fc-timestudy/catalog/${editingCatalog.id}`, request('PUT', body));
        setToast('标准工序已更新');
      } else {
        await api('/fc-timestudy/catalog', request('POST', body));
        setToast('已新增标准工序');
      }
      setEditingCatalog(null);
      await refreshAll(currentId ?? undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存标准工序失败');
    } finally {
      setBusy(false);
    }
  }

  async function deleteCatalogItem(item: FcCatalogItem) {
    if (!window.confirm(`确认删除标准工序「${item.cn_name}」？`)) return;
    try {
      await api(`/fc-timestudy/catalog/${item.id}`, request('DELETE'));
      await refreshAll(currentId ?? undefined);
      setToast('标准工序已删除');
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除失败');
    }
  }

  const filteredCatalog = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    if (!q) return catalog;
    return catalog.filter(
      (c) =>
        c.code.toLowerCase().includes(q) ||
        c.cn_name.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q) ||
        c.group_name.toLowerCase().includes(q),
    );
  }, [catalog, catalogSearch]);

  const selectedCandidate = useMemo(
    () => optCandidates.find((c) => c.key === selectedCandKey) ?? optCandidates[0] ?? null,
    [optCandidates, selectedCandKey],
  );

  return (
    <div className="app-shell">
      {/* 左侧深蓝固定导航（完全复用标准工时样式） */}
      <aside className="sidebar" aria-label="FC 精加工导航">
        <a
          className="brand"
          href="#fc-dashboard"
          onClick={(e) => {
            e.preventDefault();
            goPage('dashboard');
          }}
        >
          <div className="brand-icon">
            <Cpu size={21} />
          </div>
          <div>
            <strong>FC 精加工 Time Study</strong>
            <small>精加工排程系统 V1.0</small>
          </div>
        </a>

        <nav>
          {NAV_ITEMS.map((item) => (
            <div key={item.key}>
              {'group' in item && <div className="nav-group">{item.group}</div>}
              <a
                href={`#fc-${item.key}`}
                onClick={(e) => {
                  e.preventDefault();
                  goPage(item.key);
                }}
                className={'nav-link ' + (page === item.key ? 'selected' : '')}
                aria-current={page === item.key ? 'page' : undefined}
              >
                <item.icon size={17} />
                <span>{item.title}</span>
              </a>
            </div>
          ))}
        </nav>

        <div className="sidebar-footer local-workspace-footer">
          <Gauge size={19} />
          <div>
            <strong>本地工作区</strong>
            <small>直接使用</small>
          </div>
        </div>
      </aside>

      {/* 右侧主工作区 */}
      <div className="workspace">
        <header className="topbar">
          <div className="breadcrumb">
            <span>FC 精加工 Time Study</span>
            <ChevronRight size={15} />
            <strong>{activeNavTitle}</strong>
            {project && page !== 'catalog' && page !== 'projects' && (
              <span className="muted" style={{ marginLeft: 6 }}>
                · {project.name} (V{project.revision})
              </span>
            )}
          </div>

          <div className="top-actions">
            <label className="project-picker">
              <FolderKanban size={16} />
              <span>当前项目</span>
              <select
                value={currentId ?? ''}
                onChange={(e) => switchProject(Number(e.target.value))}
                disabled={projects.length === 0}
              >
                {projects.length === 0 && <option value="">暂无项目</option>}
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className="button primary" onClick={() => setShowNewDialog(true)}>
              <Plus size={16} /> 新建项目
            </button>
          </div>
        </header>

        <main className="content">
          <div className="stack">
            {error && (
              <div className="fc-diag-item error">
                <span>{error}</span>
                <button type="button" className="text-button" onClick={() => setError('')}>
                  关闭
                </button>
              </div>
            )}
            {toast && (
              <div className="fc-diag-item success">
                <span>{toast}</span>
              </div>
            )}

            {/* ===================== 1. 工作台 Dashboard ===================== */}
            {page === 'dashboard' && (
              <div className="stack">
                <div className="page-heading">
                  <div>
                    <h1>FC 精加工工作台</h1>
                    <p className="muted" style={{ marginTop: 4 }}>
                      维护精加工标准定额、配置新项目工艺与目标节拍，由底层引擎自动生成工位分配与秒级人机甘特图。
                    </p>
                  </div>
                  <div className="actions">
                    <button type="button" className="button secondary" onClick={() => setPage('config')} disabled={!project}>
                      <SlidersHorizontal size={16} /> 进入工艺配置
                    </button>
                    <button type="button" className="button primary" onClick={() => setShowNewDialog(true)}>
                      <Plus size={16} /> 新建项目
                    </button>
                  </div>
                </div>

                {/* 概览卡片 */}
                <section className="fc-kpi-grid">
                  <div className="fc-kpi-card pass" style={{ borderLeftColor: '#2563eb' }}>
                    <div className="fc-kpi-label"><span>FC 标准定额库</span></div>
                    <div className="fc-kpi-value">{catalog.length} <span style={{ fontSize: 14, fontWeight: 500 }}>条</span></div>
                    <div className="fc-kpi-sub">含切孔、CPW/NPW 焊接、滑台与上下料标准工时</div>
                  </div>
                  <div className="fc-kpi-card pass" style={{ borderLeftColor: '#0ea5e9' }}>
                    <div className="fc-kpi-label"><span>已建 FC 项目</span></div>
                    <div className="fc-kpi-value">{projects.length} <span style={{ fontSize: 14, fontWeight: 500 }}>个</span></div>
                    <div className="fc-kpi-sub">内置 {templates.length} 套参考模板，支持空白新建或按数量生成</div>
                  </div>
                  {project?.applied_plan && (
                    <>
                      <div className={'fc-kpi-card ' + (project.applied_plan.summary.kr3_pass ? 'pass' : 'fail')}>
                        <div className="fc-kpi-label">
                          <span>当前项目整线节拍</span>
                          <span className={'fc-badge ' + (project.applied_plan.summary.kr3_pass ? 'pass' : 'fail')}>
                            {project.applied_plan.summary.kr3_pass ? '达标' : '超拍'}
                          </span>
                        </div>
                        <div className="fc-kpi-value">
                          {fmt1(project.applied_plan.summary.line_actual_ct_s)}s
                          <span style={{ fontSize: 14, color: '#2563eb', marginLeft: 8 }}>
                            {fmt1(project.applied_plan.summary.actual_uph)} P/H
                          </span>
                        </div>
                        <div className="fc-kpi-sub">
                          目标 ≤ {fmt1(project.target_ct)}s · {project.applied_plan.summary.physical_station_count} 工位
                        </div>
                      </div>
                      <div className={'fc-kpi-card ' + (project.applied_plan.summary.kr1_pass ? 'pass' : 'fail')}>
                        <div className="fc-kpi-label">
                          <span>当前项目人数与最高负荷</span>
                          <span className={'fc-badge ' + (project.applied_plan.summary.kr1_pass ? 'pass' : 'fail')}>
                            {project.applied_plan.summary.kr1_pass ? '达标' : '超载'}
                          </span>
                        </div>
                        <div className="fc-kpi-value">
                          {project.applied_plan.summary.actual_operators} 人
                          <span style={{ fontSize: 14, marginLeft: 8 }}>
                            {fmt1(project.applied_plan.summary.max_workload_pct)}%
                          </span>
                        </div>
                        <div className="fc-kpi-sub">负荷上限 ≤ {fmt1(project.max_workload_pct)}%</div>
                      </div>
                    </>
                  )}
                </section>

                {/* 最近项目列表 */}
                <section className="fc-panel">
                  <div className="fc-panel-header">
                    <h2>最近修改项目</h2>
                    <button type="button" className="text-button" onClick={() => setPage('projects')}>
                      全部项目 →
                    </button>
                  </div>
                  <div className="fc-table-wrap">
                    <table className="fc-table">
                      <thead>
                        <tr>
                          <th style={{ textAlign: 'left' }}>项目名称 / 编号</th>
                          <th>线型</th>
                          <th>目标 CT / 人数</th>
                          <th>工艺项数</th>
                          <th>实际 CT / UPH</th>
                          <th>最高人员负荷</th>
                          <th>更新时间</th>
                          <th>快捷进入</th>
                        </tr>
                      </thead>
                      <tbody>
                        {projects.length === 0 ? (
                          <tr>
                            <td colSpan={8} style={{ textAlign: 'center', padding: 28, color: '#64748b' }}>
                              暂无项目，请点击右上角「新建项目」开始。
                            </td>
                          </tr>
                        ) : (
                          projects.slice(0, 6).map((p) => (
                            <tr key={p.id}>
                              <td>
                                <strong>{p.name}</strong>
                                {p.code && <span className="muted" style={{ marginLeft: 8 }}>{p.code}</span>}
                              </td>
                              <td style={{ textAlign: 'center' }}>{p.line_type === 'linear' ? '线性专机' : '机器人线'}</td>
                              <td style={{ textAlign: 'center' }}>{fmt1(p.target_ct)}s / ≤{p.max_operators}人</td>
                              <td style={{ textAlign: 'center' }}>{p.operation_count} 项</td>
                              <td style={{ textAlign: 'center', fontWeight: 700 }}>
                                {p.line_actual_ct_s != null ? `${fmt1(p.line_actual_ct_s)}s (${fmt1(p.actual_uph ?? 0)} P/H)` : '未求解'}
                              </td>
                              <td style={{ textAlign: 'center' }}>
                                {p.max_workload_pct_actual != null ? (
                                  <span className={'fc-badge ' + (p.overall_feasible ? 'pass' : 'fail')}>
                                    {fmt1(p.max_workload_pct_actual)}%
                                  </span>
                                ) : '—'}
                              </td>
                              <td style={{ textAlign: 'center', color: '#64748b' }}>{shortDate(p.updated_at)}</td>
                              <td style={{ textAlign: 'center' }}>
                                <div style={{ display: 'inline-flex', gap: 10 }}>
                                  <button type="button" className="text-button" onClick={() => { setCurrentId(p.id); setPage('config'); }}>
                                    配置
                                  </button>
                                  <button type="button" className="text-button" onClick={() => { setCurrentId(p.id); setPage('analysis'); }}>
                                    节拍
                                  </button>
                                  <button type="button" className="text-button" onClick={() => { setCurrentId(p.id); setPage('optimize'); }}>
                                    优化
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </section>
              </div>
            )}

            {/* ===================== 2. 标准工时库 Catalog ===================== */}
            {page === 'catalog' && (
              <div className="stack">
                <div className="page-heading">
                  <div>
                    <h1>FC 精加工标准工时库</h1>
                    <p className="muted" style={{ marginTop: 4 }}>
                      维护切孔、CPW/NPW 焊接、滑台与上下料标准定额，新建项目与工艺配置可直接引用。
                    </p>
                  </div>
                  <button
                    type="button"
                    className="button primary"
                    onClick={() =>
                      setEditingCatalog({
                        code: `OP-${catalog.length + 1}`,
                        group_name: '焊接加工',
                        station: 'Finishing Machine',
                        name: '',
                        cn_name: '',
                        category: 'npw',
                        unit_type: 'NPW-SC',
                        time_s: 25,
                        default_load_s: 3,
                        default_feed_mode: 'manual',
                        comments: '',
                      })
                    }
                  >
                    <Plus size={16} /> 新增标准工序
                  </button>
                </div>

                <section className="fc-panel">
                  <div className="fc-panel-header">
                    <input
                      style={{ width: 320 }}
                      placeholder="按编号、中文/英文名、分类筛选…"
                      value={catalogSearch}
                      onChange={(e) => setCatalogSearch(e.target.value)}
                    />
                    <span className="muted small">共 {filteredCatalog.length} 条标准定额</span>
                  </div>
                  <div className="fc-table-wrap">
                    <table className="fc-table">
                      <thead>
                        <tr>
                          <th>编号</th>
                          <th>分类</th>
                          <th style={{ textAlign: 'left' }}>中文工艺名称</th>
                          <th style={{ textAlign: 'left' }}>英文标准描述</th>
                          <th>标准工时 (s)</th>
                          <th>默认上料 (s)</th>
                          <th>默认供料</th>
                          <th style={{ textAlign: 'left' }}>备注说明</th>
                          <th>操作</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredCatalog.map((c) => (
                          <tr key={c.id}>
                            <td style={{ textAlign: 'center', fontWeight: 700 }}>{c.code}</td>
                            <td style={{ textAlign: 'center' }}>{c.group_name}</td>
                            <td style={{ fontWeight: 600 }}>{c.cn_name}</td>
                            <td style={{ color: '#475569' }}>{c.name}</td>
                            <td style={{ textAlign: 'right', fontWeight: 700 }}>{fmt1(c.time_s)}</td>
                            <td style={{ textAlign: 'right' }}>{fmt1(c.default_load_s)}</td>
                            <td style={{ textAlign: 'center' }}>{FEED_LABEL[c.default_feed_mode] ?? c.default_feed_mode}</td>
                            <td style={{ color: '#64748b' }}>{c.comments}</td>
                            <td style={{ textAlign: 'center' }}>
                              <div style={{ display: 'inline-flex', gap: 10 }}>
                                <button type="button" className="text-button" onClick={() => setEditingCatalog({ ...c })}>
                                  编辑
                                </button>
                                <button type="button" className="text-button" style={{ color: '#dc2626' }} onClick={() => void deleteCatalogItem(c)}>
                                  删除
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              </div>
            )}

            {/* ===================== 3. 项目管理 Projects ===================== */}
            {page === 'projects' && (
              <div className="stack">
                <div className="page-heading">
                  <div>
                    <h1>项目管理</h1>
                    <p className="muted" style={{ marginTop: 4 }}>
                      管理全部 FC 精加工项目；支持从空白项目、数量快速向导或内置参考模板新建。
                    </p>
                  </div>
                  <button type="button" className="button primary" onClick={() => setShowNewDialog(true)}>
                    <Plus size={16} /> 新建项目
                  </button>
                </div>

                {/* 内置模板展示区 */}
                <section className="fc-panel">
                  <div className="fc-panel-header">
                    <h2>内置参考模板（可直接基于模板创建新项目）</h2>
                  </div>
                  <div className="fc-panel-body" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 12 }}>
                    {templates.map((tpl) => (
                      <div key={tpl.key} className="fc-op-card" style={{ padding: 14 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                          <div>
                            <strong style={{ fontSize: 14.5, color: '#0d2238' }}>{tpl.title}</strong>
                            <p className="muted small" style={{ marginTop: 4 }}>{tpl.subtitle}</p>
                          </div>
                          <span className="fc-badge info">{tpl.payload.operations.length} 项工艺</span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
                          <span className="small muted">
                            目标 {tpl.payload.target_ct}s · 上限 {tpl.payload.max_operators} 人
                          </span>
                          <button
                            type="button"
                            className="button secondary"
                            style={{ minHeight: 30, padding: '4px 10px', fontSize: 12 }}
                            onClick={async () => {
                              setBusy(true);
                              try {
                                const created = await api<FcProjectDetail>(
                                  '/fc-timestudy/projects',
                                  request('POST', {
                                    name: `${tpl.payload.project_name} - 新方案`,
                                    code: `FC-${Date.now().toString().slice(-4)}`,
                                    plant: tpl.payload.plant,
                                    line_type: tpl.payload.line_type,
                                    target_ct: tpl.payload.target_ct,
                                    max_operators: tpl.payload.max_operators,
                                    template_key: tpl.key,
                                  }),
                                );
                                await refreshAll(created.id);
                                setPage('config');
                                setToast('已从模板创建新项目');
                              } catch (err) {
                                setError(err instanceof Error ? err.message : '创建失败');
                              } finally {
                                setBusy(false);
                              }
                            }}
                          >
                            <Plus size={14} /> 用此模板建项
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>

                {/* 已有项目清单 */}
                <section className="fc-panel">
                  <div className="fc-panel-header">
                    <h2>我的 FC 项目 ({projects.length})</h2>
                  </div>
                  <div className="fc-table-wrap">
                    <table className="fc-table">
                      <thead>
                        <tr>
                          <th style={{ textAlign: 'left' }}>项目名称</th>
                          <th>编号</th>
                          <th>工厂 / 线型</th>
                          <th>目标 CT / 人数</th>
                          <th>工艺项</th>
                          <th>方案版本</th>
                          <th>实际 CT / UPH</th>
                          <th>更新时间</th>
                          <th>操作</th>
                        </tr>
                      </thead>
                      <tbody>
                        {projects.map((p) => (
                          <tr key={p.id} style={{ background: p.id === currentId ? '#f0f7ff' : undefined }}>
                            <td><strong>{p.name}</strong></td>
                            <td style={{ textAlign: 'center' }}>{p.code || '—'}</td>
                            <td style={{ textAlign: 'center' }}>{p.plant} / {p.line_type === 'linear' ? '线性' : '机器人'}</td>
                            <td style={{ textAlign: 'center' }}>{fmt1(p.target_ct)}s / ≤{p.max_operators}人</td>
                            <td style={{ textAlign: 'center' }}>{p.operation_count}</td>
                            <td style={{ textAlign: 'center' }}>V{p.revision}</td>
                            <td style={{ textAlign: 'center', fontWeight: 700 }}>
                              {p.line_actual_ct_s != null ? `${fmt1(p.line_actual_ct_s)}s / ${fmt1(p.actual_uph ?? 0)} P/H` : '待优化'}
                            </td>
                            <td style={{ textAlign: 'center', color: '#64748b' }}>{shortDate(p.updated_at)}</td>
                            <td style={{ textAlign: 'center' }}>
                              <div style={{ display: 'inline-flex', gap: 10 }}>
                                <button type="button" className="text-button" onClick={() => { setCurrentId(p.id); setPage('config'); }}>
                                  配置
                                </button>
                                <button type="button" className="text-button" onClick={() => { setCurrentId(p.id); setPage('analysis'); }}>
                                  节拍
                                </button>
                                <button type="button" className="text-button" onClick={() => void handleDuplicateProject(p.id)}>
                                  <Copy size={13} /> 复制
                                </button>
                                <button type="button" className="text-button" style={{ color: '#dc2626' }} onClick={() => void handleDeleteProject(p)}>
                                  删除
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              </div>
            )}

            {/* ===================== 4. 工艺配置 Configuration ===================== */}
            {page === 'config' && (
              !draft ? (
                <section className="fc-panel" style={{ padding: 40, textAlign: 'center' }}>
                  <p className="muted">请先新建或选择一个项目。</p>
                </section>
              ) : (
                <div className="stack">
                  <div className="page-heading">
                    <div>
                      <h1>工艺配置 · {draft.name}</h1>
                      <p className="muted" style={{ marginTop: 4 }}>
                        配置目标节拍、人员要求与本项目的全部加工特征；保存后自动由底层引擎更新排程方案。
                      </p>
                    </div>
                    <div className="actions">
                      <button type="button" className="button secondary" onClick={() => setShowAux((v) => !v)}>
                        <Settings2 size={16} /> {showAux ? '收起辅助参数' : '辅助工时参数'}
                      </button>
                      <button type="button" className="button secondary" onClick={() => setShowCatalogPicker((v) => !v)}>
                        <Database size={16} /> 从标准库添加
                      </button>
                      <button type="button" className="button primary" disabled={busy} onClick={() => void saveDraftAndRecalc(true)}>
                        <Save size={16} /> {busy ? '正在保存…' : dirty ? '保存并更新方案 *' : '保存并更新方案'}
                      </button>
                    </div>
                  </div>

                  {/* 目标与产线基础参数 */}
                  <section className="fc-control-grid">
                    <div className="fc-field">
                      <label>项目名称</label>
                      <input value={draft.name} onChange={(e) => updateDraftField('name', e.target.value)} />
                    </div>
                    <div className="fc-field">
                      <label>项目编号</label>
                      <input value={draft.code} onChange={(e) => updateDraftField('code', e.target.value)} />
                    </div>
                    <div className="fc-field">
                      <label>产线类型</label>
                      <select value={draft.line_type} onChange={(e) => updateDraftField('line_type', e.target.value as FcLineType)}>
                        <option value="linear">线性专机线 (Linear FC)</option>
                        <option value="robotic">机器人柔性线 (Robotic)</option>
                      </select>
                    </div>
                    <div className="fc-field">
                      <label>
                        <span>目标节拍 CT (s)</span>
                        <span style={{ color: '#2563eb' }}>≈ {(3600 / Math.max(1, draft.target_ct)).toFixed(1)} P/H</span>
                      </label>
                      <input
                        type="number"
                        min={15}
                        max={240}
                        value={draft.target_ct}
                        onChange={(e) => updateDraftField('target_ct', Math.max(15, Number(e.target.value) || 60))}
                      />
                    </div>
                    <div className="fc-field">
                      <label>操作工人数上限 (人)</label>
                      <input
                        type="number"
                        min={1}
                        max={10}
                        value={draft.max_operators}
                        onChange={(e) => updateDraftField('max_operators', Math.max(1, Number(e.target.value) || 1))}
                      />
                    </div>
                    <div className="fc-field">
                      <label>人员负荷红线 (%)</label>
                      <input
                        type="number"
                        min={60}
                        max={100}
                        step={5}
                        value={draft.max_workload_pct}
                        onChange={(e) => updateDraftField('max_workload_pct', Math.min(100, Math.max(60, Number(e.target.value) || 90)))}
                      />
                    </div>
                    <div className="fc-field">
                      <label>最大逻辑工位数</label>
                      <input
                        type="number"
                        min={2}
                        max={10}
                        value={draft.max_stations}
                        onChange={(e) => updateDraftField('max_stations', Math.min(10, Math.max(2, Number(e.target.value) || 6)))}
                      />
                    </div>
                  </section>

                  {/* 辅助参数展开区 */}
                  {showAux && (
                    <section className="fc-panel">
                      <div className="fc-panel-header">
                        <h2>机台辅助动作与线边外业标准时间（秒）</h2>
                      </div>
                      <div className="fc-control-grid" style={{ border: 0 }}>
                        {(
                          [
                            ['unload_tank_s', '常规站卸箱 (s)'],
                            ['load_tank_s', '常规站装箱 (s)'],
                            ['unload_tank_heavy_s', 'CPW 大件站卸箱 (s)'],
                            ['load_tank_heavy_s', 'CPW 大件站装箱 (s)'],
                            ['push_start_s', '出光栅按启动 (s)'],
                            ['clamp_s', 'JIG 夹紧 (s)'],
                            ['unclamp_s', 'JIG 松开 (s)'],
                            ['scan_s', '自动扫码 (s)'],
                            ['bowl_pick_s', '振动盘取料 (s)'],
                            ['walk_between_stations_s', '工位间行走 (s)'],
                            ['wip_load_s', '首站输送线取箱 (s)'],
                            ['quality_check_s', '单箱成品全检 (s)'],
                            ['wip_unload_s', '成品放 WIP 架 (s)'],
                            ['buffer_transfer_s', '推至质检缓冲台 (s)'],
                          ] as [keyof FcAuxParams, string][]
                        ).map(([k, lbl]) => (
                          <div className="fc-field" key={k}>
                            <label>{lbl}</label>
                            <input
                              type="number"
                              min={0}
                              max={120}
                              step={0.5}
                              value={draft.aux[k]}
                              onChange={(e) => updateDraftAux(k, Math.max(0, Number(e.target.value) || 0))}
                            />
                          </div>
                        ))}
                      </div>
                    </section>
                  )}

                  {/* 从标准库挑选抽屉 */}
                  {showCatalogPicker && (
                    <section className="fc-panel">
                      <div className="fc-panel-header">
                        <h2>点击下方标准工序即可快速加入当前项目</h2>
                        <button type="button" className="text-button" onClick={() => setShowCatalogPicker(false)}>
                          收起
                        </button>
                      </div>
                      <div className="fc-panel-body" style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                        {catalog
                          .filter((c) => c.group_name === '切孔加工' || c.group_name === '焊接加工')
                          .map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              className="fc-chip-toggle"
                              onClick={() => {
                                addOpToDraft({
                                  name: c.cn_name,
                                  category: c.category,
                                  unit_type: c.unit_type,
                                  process_time: c.time_s,
                                  load_time: c.default_load_s,
                                  feed_mode: c.default_feed_mode,
                                  slider_in_time: c.category === 'cutting' ? 4 : 0,
                                  slider_out_time: c.category === 'cutting' ? 4 : 0,
                                });
                                setToast(`已添加：${c.cn_name}`);
                              }}
                            >
                              <Plus size={13} /> {c.cn_name} ({fmt1(c.time_s)}s)
                            </button>
                          ))}
                      </div>
                    </section>
                  )}

                  {/* 全宽工艺清单表 */}
                  <section className="fc-panel">
                    <div className="fc-panel-header">
                      <h2>本项目工艺特征明细 ({draft.operations.length} 项)</h2>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <button type="button" className="button secondary" style={{ minHeight: 32, padding: '4px 10px' }} onClick={() => addOpToDraft()}>
                          <Plus size={14} /> 新增空白行
                        </button>
                      </div>
                    </div>
                    <div className="fc-table-wrap">
                      <table className="fc-table">
                        <thead>
                          <tr>
                            <th style={{ width: 48 }}>ID</th>
                            <th style={{ minWidth: 210, textAlign: 'left' }}>工艺名称</th>
                            <th style={{ width: 120 }}>类别</th>
                            <th style={{ width: 88 }}>加工面</th>
                            <th style={{ width: 86 }}>加工时间(s)</th>
                            <th style={{ width: 118 }}>供料方式</th>
                            <th style={{ width: 86 }}>人工上料(s)</th>
                            <th style={{ width: 110 }}>前置工序 ID</th>
                            <th style={{ width: 76 }}>滑台进(s)</th>
                            <th style={{ width: 76 }}>滑台退(s)</th>
                            <th style={{ width: 54 }}>删除</th>
                          </tr>
                        </thead>
                        <tbody>
                          {draft.operations.length === 0 ? (
                            <tr>
                              <td colSpan={11} style={{ textAlign: 'center', padding: 32, color: '#64748b' }}>
                                当前项目为空白清单，请点击上方「从标准库添加」或「新增空白行」录入工艺。
                              </td>
                            </tr>
                          ) : (
                            draft.operations.map((op, idx) => (
                              <tr key={op.id}>
                                <td style={{ textAlign: 'center', fontWeight: 700 }}>{op.id}</td>
                                <td>
                                  <input
                                    className="fc-mini-input"
                                    style={{ width: '100%' }}
                                    value={op.name}
                                    onChange={(e) => updateDraftOp(idx, { name: e.target.value })}
                                  />
                                </td>
                                <td>
                                  <select
                                    className="fc-mini-input"
                                    style={{ width: '100%' }}
                                    value={op.category}
                                    onChange={(e) => updateDraftOp(idx, { category: e.target.value as FcCategory })}
                                  >
                                    {(Object.entries(CATEGORY_LABEL) as [FcCategory, string][]).map(([k, lbl]) => (
                                      <option key={k} value={k}>{lbl}</option>
                                    ))}
                                  </select>
                                </td>
                                <td>
                                  <select
                                    className="fc-mini-input"
                                    style={{ width: '100%' }}
                                    value={op.side}
                                    onChange={(e) => updateDraftOp(idx, { side: e.target.value as 'Top' | 'Bottom' })}
                                  >
                                    <option value="Top">Top</option>
                                    <option value="Bottom">Bottom</option>
                                  </select>
                                </td>
                                <td>
                                  <input
                                    className="fc-mini-input"
                                    style={{ width: '100%' }}
                                    type="number"
                                    min={1}
                                    max={300}
                                    value={op.process_time}
                                    onChange={(e) => updateDraftOp(idx, { process_time: Math.max(1, Number(e.target.value) || 1) })}
                                  />
                                </td>
                                <td>
                                  <select
                                    className="fc-mini-input"
                                    style={{ width: '100%' }}
                                    value={op.feed_mode}
                                    onChange={(e) => updateDraftOp(idx, { feed_mode: e.target.value as FcFeedMode })}
                                  >
                                    {(Object.entries(FEED_LABEL) as [FcFeedMode, string][]).map(([k, lbl]) => (
                                      <option key={k} value={k}>{lbl}</option>
                                    ))}
                                  </select>
                                </td>
                                <td>
                                  <input
                                    className="fc-mini-input"
                                    style={{ width: '100%' }}
                                    type="number"
                                    min={0}
                                    max={60}
                                    value={op.load_time}
                                    onChange={(e) => updateDraftOp(idx, { load_time: Math.max(0, Number(e.target.value) || 0) })}
                                  />
                                </td>
                                <td>
                                  <input
                                    className="fc-mini-input"
                                    style={{ width: '100%' }}
                                    placeholder="如 3,4"
                                    value={op.predecessors.join(',')}
                                    onChange={(e) => {
                                      const preds = e.target.value
                                        .split(/[,，\s]+/)
                                        .map((s) => Number(s.trim()))
                                        .filter((n) => Number.isInteger(n) && n > 0 && n !== op.id);
                                      updateDraftOp(idx, { predecessors: preds });
                                    }}
                                  />
                                </td>
                                <td>
                                  <input
                                    className="fc-mini-input"
                                    style={{ width: '100%' }}
                                    type="number"
                                    min={0}
                                    max={30}
                                    value={op.slider_in_time}
                                    onChange={(e) => updateDraftOp(idx, { slider_in_time: Math.max(0, Number(e.target.value) || 0) })}
                                  />
                                </td>
                                <td>
                                  <input
                                    className="fc-mini-input"
                                    style={{ width: '100%' }}
                                    type="number"
                                    min={0}
                                    max={30}
                                    value={op.slider_out_time}
                                    onChange={(e) => updateDraftOp(idx, { slider_out_time: Math.max(0, Number(e.target.value) || 0) })}
                                  />
                                </td>
                                <td style={{ textAlign: 'center' }}>
                                  <button type="button" className="icon-button" onClick={() => removeDraftOp(op.id)} title="删除行">
                                    <Trash2 size={14} />
                                  </button>
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </section>
                </div>
              )
            )}

            {/* ===================== 5. 节拍分析 Analysis ===================== */}
            {page === 'analysis' && (
              !project ? (
                <section className="fc-panel" style={{ padding: 40, textAlign: 'center' }}>
                  <p className="muted">请先选择或新建一个项目。</p>
                </section>
              ) : !project.applied_plan ? (
                <section className="fc-panel" style={{ padding: 40, textAlign: 'center' }}>
                  <p className="muted" style={{ marginBottom: 14 }}>当前项目尚未生成排程方案。</p>
                  <button type="button" className="button primary" onClick={() => setPage('optimize')}>
                    <Workflow size={16} /> 前往线平衡优化生成方案
                  </button>
                </section>
              ) : (
                <div className="stack">
                  <div className="page-heading">
                    <div>
                      <h1>节拍分析 · {project.name}</h1>
                      <p className="muted" style={{ marginTop: 4 }}>
                        当前应用版本 V{project.revision} · 支持直接查看甘特图、手工微调宏观矩阵并导出标准 Excel 报表。
                      </p>
                    </div>
                    <div className="actions">
                      <button type="button" className="button secondary" onClick={() => setPage('optimize')}>
                        <Workflow size={16} /> 重新寻优对比
                      </button>
                      <button
                        type="button"
                        className="button primary"
                        disabled={exporting}
                        onClick={() => void handleExportExcel(project.applied_plan!)}
                      >
                        <Download size={16} /> {exporting ? '正在导出…' : '导出 Excel (表1+表2)'}
                      </button>
                    </div>
                  </div>

                  <FcKpiCards plan={project.applied_plan} />

                  <FcPlanDetailPanel
                    plan={project.applied_plan}
                    maxOperators={project.max_operators}
                    editable
                    onManualAdjust={(u) => void handleManualMatrixAdjust(u)}
                  />
                </div>
              )
            )}

            {/* ===================== 6. 线平衡优化 Optimize（底层自动寻优，无开关芯片） ===================== */}
            {page === 'optimize' && (
              !project ? (
                <section className="fc-panel" style={{ padding: 40, textAlign: 'center' }}>
                  <p className="muted">请先选择或新建一个项目。</p>
                </section>
              ) : (
                <div className="stack">
                  <div className="page-heading">
                    <div>
                      <h1>线平衡与排程自动优化 · {project.name}</h1>
                      <p className="muted" style={{ marginTop: 4 }}>
                        所有工位平衡、镜像并联、PLC 并行与人机解耦逻辑均由底层求解器自动寻优，一键输出多套候选方案供横向对比。
                      </p>
                    </div>
                    <div className="actions">
                      <button type="button" className="button secondary" onClick={() => setPage('config')}>
                        <SlidersHorizontal size={16} /> 修改目标与工艺
                      </button>
                      <button type="button" className="button primary" disabled={busy} onClick={() => void runOptimization()}>
                        <Play size={16} /> {busy ? '底层求解器正在寻优…' : '开始自动优化'}
                      </button>
                    </div>
                  </div>

                  {/* 当前约束摘要 */}
                  <section className="fc-panel">
                    <div className="fc-panel-body" style={{ display: 'flex', flexWrap: 'wrap', gap: 22, alignItems: 'center', fontSize: 13.5 }}>
                      <span>目标节拍：<strong>{fmt1(project.target_ct)}s（{(3600 / project.target_ct).toFixed(1)} P/H）</strong></span>
                      <span>操作工上限：<strong>≤ {project.max_operators} 人</strong></span>
                      <span>单人负荷红线：<strong>≤ {fmt1(project.max_workload_pct)}%</strong></span>
                      <span>设备增值率目标：<strong>≥ {fmt1(project.target_add_value_pct)}%</strong></span>
                      <span>工艺特征数：<strong>{project.operations.length} 项</strong></span>
                    </div>
                  </section>

                  {optCandidates.length === 0 ? (
                    <section className="fc-panel" style={{ padding: 46, textAlign: 'center' }}>
                      <Sparkles size={34} style={{ color: '#2563eb', marginBottom: 10 }} />
                      <h2 style={{ marginBottom: 6 }}>准备就绪，点击「开始自动优化」</h2>
                      <p className="muted" style={{ maxWidth: 520, margin: '0 auto 18px' }}>
                        底层 CP-SAT 求解器将结合工艺先后约束、空间互斥与人员负荷红线，自动生成标准最优解、PLC 协同提效解与人机解耦高效解供您对比拍板。
                      </p>
                      <button type="button" className="button primary" disabled={busy} onClick={() => void runOptimization()}>
                        <Play size={16} /> 立即运行自动优化
                      </button>
                    </section>
                  ) : (
                    <>
                      {/* 候选方案横向对比卡片 */}
                      <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 14 }}>
                        {optCandidates.map((cand) => {
                          const s = cand.plan.summary;
                          const active = selectedCandidate?.key === cand.key;
                          return (
                            <div
                              key={cand.key}
                              className="fc-panel"
                              onClick={() => setSelectedCandKey(cand.key)}
                              style={{
                                cursor: 'pointer',
                                borderColor: active ? '#2563eb' : '#dce6f1',
                                boxShadow: active ? '0 0 0 2px #bfdbfe' : undefined,
                              }}
                            >
                              <div className="fc-panel-body" style={{ display: 'grid', gap: 10 }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                                  <strong style={{ fontSize: 15, color: '#0d2238' }}>{cand.label}</strong>
                                  <span className={'fc-badge ' + (cand.recommended ? 'pass' : 'info')}>
                                    {cand.recommended ? '推荐应用' : cand.badge}
                                  </span>
                                </div>
                                {cand.subtitle && <p className="muted small">{cand.subtitle}</p>}
                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8, fontSize: 12.5, background: '#f8fbff', padding: 10, borderRadius: 8 }}>
                                  <div>整线节拍：<strong>{fmt1(s.line_actual_ct_s)}s ({fmt1(s.actual_uph)} P/H)</strong></div>
                                  <div>工位规模：<strong>{s.physical_station_count} 站 {s.mirror_pair_count > 0 ? `(含${s.mirror_pair_count}镜像)` : ''}</strong></div>
                                  <div>人员负荷：<strong>{s.actual_operators} 人 / 最高 {fmt1(s.max_workload_pct)}%</strong></div>
                                  <div>设备增值率：<strong>最高 {fmt1(s.max_machine_add_value_pct)}% (均 {fmt1(s.avg_machine_add_value_pct)}%)</strong></div>
                                </div>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                  <span className={'fc-badge ' + (s.overall_feasible ? 'pass' : 'fail')}>
                                    {s.overall_feasible ? '节拍与负荷全面达标' : '存在超标项，请查看详情'}
                                  </span>
                                  <button
                                    type="button"
                                    className="button primary"
                                    style={{ minHeight: 32, padding: '4px 12px', fontSize: 12.5 }}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      void applyPlanToProject(cand.plan);
                                    }}
                                  >
                                    <CheckCircle2 size={14} /> 应用此方案
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </section>

                      {/* 当前选中候选方案的完整预览 */}
                      {selectedCandidate && (
                        <div className="stack">
                          <div className="fc-panel-header" style={{ background: '#fff', border: '1px solid #dce6f1', borderRadius: 12 }}>
                            <h2>预览：{selectedCandidate.label}</h2>
                            <div className="actions">
                              <button
                                type="button"
                                className="button secondary"
                                disabled={exporting}
                                onClick={() => void handleExportExcel(selectedCandidate.plan)}
                              >
                                <Download size={15} /> 导出此方案 Excel
                              </button>
                              <button
                                type="button"
                                className="button primary"
                                disabled={busy}
                                onClick={() => void applyPlanToProject(selectedCandidate.plan)}
                              >
                                <CheckCircle2 size={15} /> 应用并保存到项目
                              </button>
                            </div>
                          </div>
                          <FcKpiCards plan={selectedCandidate.plan} />
                          <FcPlanDetailPanel plan={selectedCandidate.plan} maxOperators={project.max_operators} />
                        </div>
                      )}
                    </>
                  )}
                </div>
              )
            )}
          </div>
        </main>
      </div>

      {/* ===================== 新建项目弹窗（支持数量快速生成 / 空白 / 参考模板） ===================== */}
      {showNewDialog && (
        <NewProjectModal
          templates={templates}
          onClose={() => setShowNewDialog(false)}
          onCreated={async (created) => {
            setShowNewDialog(false);
            await refreshAll(created.id);
            setPage(created.operations.length > 0 ? 'analysis' : 'config');
            setToast(`项目「${created.name}」已创建`);
          }}
        />
      )}

      {/* ===================== 标准工序编辑弹窗 ===================== */}
      {editingCatalog && (
        <div className="fc-modal-backdrop" role="dialog" aria-modal="true">
          <form className="fc-modal" onSubmit={saveCatalogItem}>
            <div className="fc-modal-head">
              <h2>{editingCatalog.id ? '编辑标准工序' : '新增标准工序'}</h2>
              <button type="button" className="icon-button" onClick={() => setEditingCatalog(null)}>
                <X size={18} />
              </button>
            </div>
            <div className="fc-modal-body">
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div className="fc-field">
                  <label>编号 *</label>
                  <input required value={editingCatalog.code ?? ''} onChange={(e) => setEditingCatalog({ ...editingCatalog, code: e.target.value })} />
                </div>
                <div className="fc-field">
                  <label>分组 *</label>
                  <select value={editingCatalog.group_name ?? '焊接加工'} onChange={(e) => setEditingCatalog({ ...editingCatalog, group_name: e.target.value })}>
                    <option value="切孔加工">切孔加工</option>
                    <option value="焊接加工">焊接加工</option>
                    <option value="人工上料">人工上料</option>
                    <option value="人工上下料">人工上下料</option>
                    <option value="滑台动作">滑台动作</option>
                    <option value="辅助动作">辅助动作</option>
                  </select>
                </div>
                <div className="fc-field">
                  <label>中文工艺名称 *</label>
                  <input required value={editingCatalog.cn_name ?? ''} onChange={(e) => setEditingCatalog({ ...editingCatalog, cn_name: e.target.value })} />
                </div>
                <div className="fc-field">
                  <label>英文标准描述 *</label>
                  <input required value={editingCatalog.name ?? ''} onChange={(e) => setEditingCatalog({ ...editingCatalog, name: e.target.value })} />
                </div>
                <div className="fc-field">
                  <label>标准工时 (s) *</label>
                  <input type="number" required min={0.5} max={300} step={0.5} value={editingCatalog.time_s ?? 10} onChange={(e) => setEditingCatalog({ ...editingCatalog, time_s: Number(e.target.value) })} />
                </div>
                <div className="fc-field">
                  <label>默认人工上料 (s)</label>
                  <input type="number" min={0} max={60} step={0.5} value={editingCatalog.default_load_s ?? 0} onChange={(e) => setEditingCatalog({ ...editingCatalog, default_load_s: Number(e.target.value) })} />
                </div>
                <div className="fc-field">
                  <label>工艺类别</label>
                  <select value={editingCatalog.category ?? 'npw'} onChange={(e) => setEditingCatalog({ ...editingCatalog, category: e.target.value as FcCategory })}>
                    {(Object.entries(CATEGORY_LABEL) as [FcCategory, string][]).map(([k, lbl]) => (
                      <option key={k} value={k}>{lbl}</option>
                    ))}
                  </select>
                </div>
                <div className="fc-field">
                  <label>默认供料方式</label>
                  <select value={editingCatalog.default_feed_mode ?? 'manual'} onChange={(e) => setEditingCatalog({ ...editingCatalog, default_feed_mode: e.target.value as FcFeedMode })}>
                    {(Object.entries(FEED_LABEL) as [FcFeedMode, string][]).map(([k, lbl]) => (
                      <option key={k} value={k}>{lbl}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="fc-field" style={{ marginTop: 10 }}>
                <label>备注说明</label>
                <input value={editingCatalog.comments ?? ''} onChange={(e) => setEditingCatalog({ ...editingCatalog, comments: e.target.value })} />
              </div>
            </div>
            <div className="fc-modal-foot">
              <button type="button" className="button secondary" onClick={() => setEditingCatalog(null)}>取消</button>
              <button type="submit" className="button primary" disabled={busy}>保存</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

function NewProjectModal({
  templates,
  onClose,
  onCreated,
}: {
  templates: FcTemplate[];
  onClose: () => void;
  onCreated: (created: FcProjectDetail) => void;
}) {
  const [mode, setMode] = useState<'wizard' | 'blank' | 'template'>('wizard');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [plant, setPlant] = useState('Ranipet');
  const [lineType, setLineType] = useState<FcLineType>('linear');
  const [targetCt, setTargetCt] = useState(60);
  const [maxOps, setMaxOps] = useState(2);
  const [templateKey, setTemplateKey] = useState(templates[0]?.key ?? 'ai4i_linear_60');
  const [counts, setCounts] = useState({
    fsu: 1,
    notching: 1,
    cpw_manual_pairs: 2,
    cpw_bowl_pairs: 2,
    npw_small: 4,
    inset: 4,
  });
  const [submitting, setSubmitting] = useState(false);
  const [err, setErr] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) {
      setErr('请输入项目名称');
      return;
    }
    setSubmitting(true);
    setErr('');
    try {
      const payload: Record<string, unknown> = {
        name: name.trim(),
        code: code.trim(),
        plant: plant.trim() || 'Ranipet',
        line_type: lineType,
        target_ct: targetCt,
        max_operators: maxOps,
      };
      if (mode === 'template') payload.template_key = templateKey;
      else if (mode === 'wizard') payload.wizard_counts = counts;
      else payload.template_key = 'blank';

      const created = await api<FcProjectDetail>('/fc-timestudy/projects', request('POST', payload));
      onCreated(created);
    } catch (e) {
      setErr(e instanceof Error ? e.message : '创建项目失败');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fc-modal-backdrop" role="dialog" aria-modal="true">
      <form className="fc-modal" style={{ maxWidth: 640 }} onSubmit={submit}>
        <div className="fc-modal-head">
          <h2>新建 FC 精加工项目</h2>
          <button type="button" className="icon-button" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="fc-modal-body" style={{ display: 'grid', gap: 14 }}>
          {/* 创建方式切换 */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
            {(
              [
                ['wizard', '按数量快速生成', '填特征数自动连好先切后焊'],
                ['blank', '空白项目', '从零配置工艺特征清单'],
                ['template', '从参考模板创建', '复用 AI4I 线性/机器人模板'],
              ] as const
            ).map(([k, t, sub]) => (
              <button
                key={k}
                type="button"
                onClick={() => setMode(k)}
                style={{
                  textAlign: 'left',
                  padding: '10px 12px',
                  borderRadius: 10,
                  border: mode === k ? '2px solid #2563eb' : '1px solid #d8e2ef',
                  background: mode === k ? '#eff6ff' : '#fff',
                }}
              >
                <div style={{ fontWeight: 700, fontSize: 13, color: '#0d2238' }}>{t}</div>
                <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 2 }}>{sub}</div>
              </button>
            ))}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div className="fc-field">
              <label>项目名称 *</label>
              <input autoFocus required placeholder="如：新车型油箱 FC 线" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="fc-field">
              <label>项目编号</label>
              <input placeholder="如：PROJ-2026-01" value={code} onChange={(e) => setCode(e.target.value)} />
            </div>
            <div className="fc-field">
              <label>工厂</label>
              <input value={plant} onChange={(e) => setPlant(e.target.value)} />
            </div>
            <div className="fc-field">
              <label>产线类型</label>
              <select value={lineType} onChange={(e) => setLineType(e.target.value as FcLineType)}>
                <option value="linear">线性专机线 (Linear FC)</option>
                <option value="robotic">机器人柔性线 (Robotic)</option>
              </select>
            </div>
            <div className="fc-field">
              <label>
                <span>目标节拍 CT (s) *</span>
                <span style={{ color: '#2563eb' }}>≈ {(3600 / Math.max(15, targetCt)).toFixed(1)} P/H</span>
              </label>
              <input type="number" min={15} max={240} value={targetCt} onChange={(e) => setTargetCt(Math.max(15, Number(e.target.value) || 60))} />
            </div>
            <div className="fc-field">
              <label>操作工人数上限 (人) *</label>
              <input type="number" min={1} max={10} value={maxOps} onChange={(e) => setMaxOps(Math.max(1, Number(e.target.value) || 2))} />
            </div>
          </div>

          {mode === 'wizard' && (
            <div style={{ background: '#f8fbff', border: '1px solid #dce6f1', borderRadius: 10, padding: 12 }}>
              <div style={{ fontWeight: 700, fontSize: 12.5, color: '#1e3a5f', marginBottom: 10 }}>
                填写新项目各类特征数量（系统将自动生成清单并绑定“先切孔后焊接”前置关系）：
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
                {(
                  [
                    ['fsu', 'FSU 油泵大口 (个)'],
                    ['notching', 'Notching 缺口 (个)'],
                    ['cpw_manual_pairs', '人工上料 CPW 组(孔+焊)'],
                    ['cpw_bowl_pairs', '振动盘 CPW 组(孔+焊)'],
                    ['npw_small', 'NPW 表面小件焊 (个)'],
                    ['inset', '金属嵌件压装 (个)'],
                  ] as const
                ).map(([k, lbl]) => (
                  <div className="fc-field" key={k}>
                    <label>{lbl}</label>
                    <input
                      type="number"
                      min={0}
                      max={12}
                      value={counts[k]}
                      onChange={(e) => setCounts({ ...counts, [k]: Math.max(0, Number(e.target.value) || 0) })}
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {mode === 'template' && (
            <div className="fc-field">
              <label>选择参考模板</label>
              <select value={templateKey} onChange={(e) => setTemplateKey(e.target.value)}>
                {templates.map((t) => (
                  <option key={t.key} value={t.key}>
                    {t.title}（{t.payload.operations.length} 项工艺）
                  </option>
                ))}
              </select>
            </div>
          )}

          {err && <div className="fc-diag-item error">{err}</div>}
        </div>

        <div className="fc-modal-foot">
          <button type="button" className="button secondary" onClick={onClose}>取消</button>
          <button type="submit" className="button primary" disabled={submitting}>
            {submitting ? '正在创建并求解…' : '创建项目'}
          </button>
        </div>
      </form>
    </div>
  );
}
