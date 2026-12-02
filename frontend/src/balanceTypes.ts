import type { Assignment, Project, ResourceType, Result } from './types';

export type Strategy = 'MIN_CHANGE' | 'MAX_BALANCE' | 'MIN_STAFF';
export const strategies: Record<Strategy, string> = {
  MIN_CHANGE: 'A 最小改动', MAX_BALANCE: 'B 平衡率优先', MIN_STAFF: 'C 人员精简',
};

export type StationMode = 'FIXED' | 'SELECTED' | 'ALL' | 'CAPABILITY';
export const stationModes: Record<StationMode, string> = {
  FIXED: '固定工位', SELECTED: '指定工位', ALL: '全部候选', CAPABILITY: '设备能力匹配',
};

export interface Constraint {
  predecessors: number[];
  mode: StationMode;
  stations: string[];
  capabilities: string[];
  locked: boolean;
  group: string | null;
  confirmed: boolean;
  time_kind: ResourceType | null;
  notes: string;
  required_qualifications?: string[];
  template_override?: boolean;
}

export interface Binding { station: string; capabilities: string[]; qualified_categories: string[] }
export interface Policy {
  operations: Record<number, Constraint>;
  resources: Record<string, Binding>;
  parallel_stations: string[];
}

export interface Issue { code: string; message: string; severity: 'ERROR' | 'WARNING'; operation_id: number | null }
export interface Eligibility {
  stations: string[];
  excluded: Record<string, string>;
  predecessors: number[];
  confirmed_predecessors: number[];
  ancestors: number[];
  movable: boolean;
}
export interface BalanceView {
  revision: number;
  policy: Policy;
  baseline: Result;
  issues: Issue[];
  eligibility: Record<number, Eligibility>;
  homes: Record<string, string>;
  staff_ready: boolean;
}

export interface SolveSettings {
  strategy: Strategy;
  target_ct: string | null;
  max_moves: number | null;
  allow_cross_station: boolean;
  allow_reassign: boolean;
  allow_groups: boolean;
  seed: number;
  periodic_mode?: PeriodicMode;
  target_stations?: number;
  target_staff?: number;
  max_labor_balance_pct?: string;
}

export type PeriodicRunTargets = Pick<SolveSettings, 'target_stations' | 'target_staff'> & {max_labor_balance_pct: string};

export type PeriodicMode = 'MIN_STATIONS' | 'MIN_STAFF' | 'STAFF_FIRST' | 'STATIONS_FIRST' | 'PARETO' | 'BOTTLENECK';
export type CombinedMode = Extract<PeriodicMode, 'STAFF_FIRST' | 'STATIONS_FIRST' | 'PARETO'>;
export const periodicModeNames: Record<PeriodicMode, string> = {
  MIN_STATIONS: '最少工作站优化', MIN_STAFF: '最少人员优化', STAFF_FIRST: '综合优化 · 人数优先',
  STATIONS_FIRST: '综合优化 · 站数优先', PARETO: '综合优化 · 多方案权衡', BOTTLENECK: '瓶颈工位优化',
};
export interface PeriodicView {
  revision: number;
  physical_points: string[];
  station_groups: Record<string, string[]>;
  issues: Issue[];
  baseline: Result;
  predecessors: Record<string, number[]>;
}
export interface ScheduledOperation {
  operation_id: number; code: string; point: string; station: string; resource: string; start: string; seconds: string;
}

export interface Change {
  operation_id: number; from_station: string; to_station: string;
  from_resource: string; to_resource: string; reason: string; group: string | null;
}

export interface Candidate {
  id: number; strategies: Strategy[]; result: Result; assignments: Assignment[];
  diffs: Change[]; label?: string; station_codes?: string[]; closed_stations?: string[]; engineering?: string[]; resource_stations?: Record<string, string>; reordered_stations?: string[]; validation_status: 'PASSED' | 'PENDING'; warnings: Issue[];
  station_groups?: Record<string, string[]>;
  schedule?: ScheduledOperation[];
  proof?: 'OPTIMAL' | 'FEASIBLE';
  periodic_validated?: boolean;
}
export interface Draft {
  id: number; candidate_id: number; name: string; applied_revision: number | null; timestamp: string;
}
export type RunStatus = 'RUNNING' | 'COMPLETED' | 'BLOCKED' | 'INFEASIBLE' | 'NO_IMPROVEMENT' | 'TIME_LIMIT' | 'CANCELLED' | 'FAILED';
export const runStatuses: Record<RunStatus, string> = {
  RUNNING: '正在求解', COMPLETED: '已找到可行候选', BLOCKED: '工序或资源配置需要调整',
  INFEASIBLE: '未找到满足约束的可行方案', NO_IMPROVEMENT: '未找到更优可行方案',
  TIME_LIMIT: '搜索到时限，尚未找到可行候选',
  CANCELLED: '已取消求解', FAILED: '求解失败',
};
export interface RunSummary {
  id: string; source_revision: number; source_hash: string; status: RunStatus; mode: 'QUICK' | 'ADVANCED' | 'BOTTLENECK' | 'STATIONS' | 'BOARD' | 'PERIODIC'; requires_review?: boolean;
  started_at: string; completed_at: string | null; modifier: string; settings: SolveSettings;
}
export interface Run extends RunSummary {
  snapshot: Omit<Project, 'result'> & {balance?: Policy; quick?: TemplateContext; template_context?: TemplateContext;
    standard_route_edges?: [number, number][]};
  template_stale?: boolean;
  output: {
    pending_count?: number;
    baseline?: Result; station_attempts?: {count: number; reasons: string[]}[]; candidates: Candidate[]; issues: Issue[];
    solver_info?: {evaluations: number; elapsed_ms: number; stop: 'LIMIT' | 'CANCELLED' | null; seed: number};
  } | null;
  drafts: Draft[];
}
export interface SavedVersion { revision: number; timestamp: string; modifier: string; result: Result }


export interface QuickView {
  revision: number;
  issues: Issue[];
  inherited_count: number;
  pending_count: number;
  movable_count: number;
  inherited: Record<number, {category: string; revision: number}>;
  operations: Record<number, Constraint>;
  staff_ready: boolean;
  eligibility: Record<number, Eligibility>;
}

export interface TemplateRule {
  operation_version: number;
  predecessor_operation_ids: number[];
  mode: StationMode;
  stations: string[];
  capabilities: string[];
  required_qualifications: string[];
  allow_move: boolean;
  group: string | null;
  time_kind: ResourceType | null;
  parallel_allowed: boolean | null;
  confirmed: boolean;
  notes: string;
}
export interface TemplateEntry {
  id: number; code: string; name: string; operation_version: number;
  rule: TemplateRule | null; suggestion: TemplateRule;
}
export interface CategoryTemplate {
  id: number; code: string; name: string; revision: number; operations: TemplateEntry[];
}


interface TemplateContext {
  templates: Record<string, number>;
  inherited: Record<number, {category: string; revision: number}>;
}
export interface BoardAssignment { id: number; station: string; resource: string }
export interface StationLayout {
  name: string; physical_location: string; active: boolean; order: number;
  operators: string[]; machines: string[]; capabilities: string[];
}
export interface LayoutSearch {
  mode: 'AUTO' | 'KEEP' | 'EXACT'; objective: 'BALANCE' | 'STATIONS' | 'COMBINED';
  count: number | null; minimum: number | null; maximum: number | null;
  allow_merge: boolean; allow_reassign: boolean; allow_add: boolean; allow_machine_move: boolean;
  close?: string;
}
export interface Workbench {
  revision: number; kinds: Record<string, ResourceType>; layout: Record<string, StationLayout>;
  station_groups?: Record<string, string[]>; machine_points?: string[];
  reopenable_points?: string[];
  options: Record<number, {station: string; resource: string}[]>;
  groups: Record<string, number[]>; locked: number[]; pending: number[];
  issues: Issue[]; eligibility: Record<number, Eligibility>;
  bottlenecks: {
    target_delta: string | number | null; critical_stations: string[];
    stations: {code: string; ct: string | number | null; human: string; machine: string;
      resources: Record<string, string>; flow_wait: boolean; precedence_count: number; critical_resources: string[]}[];
  };
}
