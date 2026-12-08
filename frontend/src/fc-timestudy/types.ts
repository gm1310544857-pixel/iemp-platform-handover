export type FcCategory = 'cutting' | 'cpw' | 'npw' | 'inset';
export type FcFeedMode = 'none' | 'manual' | 'external_nest' | 'bowl_feeder';
export type FcLineType = 'linear' | 'robotic';

export interface FcCatalogItem {
  id: number;
  code: string;
  group_name: string;
  station: string;
  name: string;
  cn_name: string;
  category: FcCategory;
  unit_type: string;
  time_s: number;
  default_load_s: number;
  default_feed_mode: FcFeedMode;
  comments: string;
  updated_at?: string;
}

export interface FcOperationInput {
  id: number;
  name: string;
  category: FcCategory;
  unit_type: string;
  side: 'Top' | 'Bottom';
  process_time: number;
  load_time: number;
  feed_mode: FcFeedMode;
  predecessors: number[];
  slider_group: string | null;
  conflict_group: string | null;
  slider_in_time: number;
  slider_out_time: number;
  fixed_station?: number | null;
  fixed_batch?: number | null;
}

export interface FcAuxParams {
  unload_tank_s: number;
  unload_tank_heavy_s: number;
  load_tank_s: number;
  load_tank_heavy_s: number;
  push_start_s: number;
  clamp_s: number;
  unclamp_s: number;
  scan_s: number;
  bowl_pick_s: number;
  walk_between_stations_s: number;
  wip_load_s: number;
  wip_unload_s: number;
  buffer_transfer_s: number;
  quality_check_s: number;
  qc_walk_s: number;
}

export interface FcOptimizationFlags {
  allow_mirror_station: boolean;
  parallel_scan_with_clamp: boolean;
  bowl_pre_pick: boolean;
  external_nest_for_small: boolean;
  reduce_qc_with_inline_check: boolean;
  merge_fsu_notching: boolean;
  prefer_group_by_category: boolean;
}

export interface FcSolveRequest {
  project_name: string;
  plant: string;
  line_type: FcLineType;
  target_ct: number;
  max_operators: number;
  max_workload_pct: number;
  target_add_value_pct: number;
  max_stations: number;
  operations: FcOperationInput[];
  aux: FcAuxParams;
  opt_flags: FcOptimizationFlags;
}

export interface FcTemplate {
  key: string;
  title: string;
  subtitle: string;
  payload: FcSolveRequest;
}

export interface FcTemplatesResponse {
  templates: FcTemplate[];
  standard_operations: FcCatalogItem[];
}

export interface FcStep {
  step_id: string;
  actor: 'OP' | 'Machine';
  operator_label: string;
  operator_id: number | null;
  name: string;
  op_time_1: number;
  op_time_2: number;
  machine_time: number;
  cycle_time: number;
  start: number;
  stop: number;
  predecessor_ids: string[];
  is_value_added: boolean;
  is_critical: boolean;
  batch: number | null;
  op_id: number | null;
  phase: 'op_in' | 'op_out' | 'machine_aux' | 'value_added' | 'machine';
}

export interface FcStationOpSummary {
  op_id: number;
  name: string;
  category: FcCategory;
  unit_type: string;
  side: 'Top' | 'Bottom';
  process_time: number;
  feed_mode: FcFeedMode;
  batch: number;
}

export interface FcStationResult {
  station_index: number;
  name: string;
  mirror_count: number;
  mirror_role: 'single' | 'primary' | 'mirror';
  operator_id: number;
  operator_label: string;
  operations: FcStationOpSummary[];
  batch_max: Record<string, number>;
  sub_total_process_s: number;
  op_in_station_s: number;
  op_out_station_s: number;
  operator_total_s: number;
  machine_auto_window_s: number;
  station_ct_s: number;
  effective_ct_s: number;
  station_uph: number;
  all_timeline_end_s: number;
  value_added_s: number;
  machine_add_value_pct: number;
  steps: FcStep[];
}

export interface FcPatrolSegment {
  cycle: number;
  station_name: string;
  step_name: string;
  phase: string;
  start: number;
  stop: number;
  duration: number;
}

export interface FcOperatorSummary {
  operator_id: number;
  label: string;
  stations: string[];
  station_indices: number[];
  cycle_base_s: number;
  total_time_in_cycle_s: number;
  per_part_time_s: number;
  limit_s: number;
  workload_pct: number;
  status: 'ok' | 'overload';
  patrol_segments: FcPatrolSegment[];
}

export interface FcDiagnostic {
  severity: 'error' | 'warning' | 'info' | 'success';
  code: string;
  title: string;
  detail: string;
  action_label: string | null;
  action_patch: Record<string, unknown> | null;
}

export interface FcPlanSummary {
  target_ct_s: number;
  target_uph: number;
  line_actual_ct_s: number;
  actual_uph: number;
  bottleneck_station: string;
  physical_station_count: number;
  mirror_pair_count: number;
  max_operators: number;
  actual_operators: number;
  per_part_operator_s: number;
  max_workload_pct: number;
  avg_workload_pct: number;
  max_workload_limit_pct: number;
  max_machine_add_value_pct: number;
  avg_machine_add_value_pct: number;
  target_add_value_pct: number;
  kr1_pass: boolean;
  kr2_pass: boolean;
  kr3_pass: boolean;
  overall_feasible: boolean;
}

export interface FcPlanResult {
  project_name: string;
  plant: string;
  line_type: FcLineType;
  summary: FcPlanSummary;
  stations: FcStationResult[];
  operators: FcOperatorSummary[];
  diagnostics: FcDiagnostic[];
  effective_operations: FcOperationInput[];
  opt_flags: FcOptimizationFlags;
}

export interface FcCandidatePlan {
  key: string;
  label: string;
  subtitle?: string;
  badge: string;
  recommended?: boolean;
  plan: FcPlanResult;
}

export interface FcSolveResponse {
  primary: FcPlanResult;
  alternatives: FcCandidatePlan[];
}

export interface FcProjectSummary {
  id: number;
  code: string;
  name: string;
  plant: string;
  line_type: FcLineType;
  target_ct: number;
  max_operators: number;
  max_workload_pct: number;
  target_add_value_pct: number;
  max_stations: number;
  operation_count: number;
  revision: number;
  updated_at: string;
  created_at: string;
  has_plan: boolean;
  line_actual_ct_s: number | null;
  actual_uph: number | null;
  actual_operators: number | null;
  physical_station_count: number | null;
  max_workload_pct_actual: number | null;
  overall_feasible: boolean | null;
}

export interface FcProjectDetail extends FcProjectSummary {
  operations: FcOperationInput[];
  aux: FcAuxParams;
  applied_plan: FcPlanResult | null;
}
