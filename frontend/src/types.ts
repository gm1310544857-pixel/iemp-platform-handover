export type ResourceType = 'OPERATOR' | 'MACHINE';
export const resourceNames: Record<ResourceType, string> = {
  OPERATOR: '人工', MACHINE: '机器',
};
export type ModuleKey = 'standard-time' | 'packaging' | 'training' | 'quotation';
export interface User { username: string; role: 'ADMIN' | 'READER'; login_required?: boolean; modules?: ModuleKey[] }
export interface Category { id: number; code: string; name: string; sort_order: number; active: boolean }
export interface Operation {
  id: number; category_id: number; category: string; category_name: string; category_active: boolean;
  code: string; name: string; name_zh: string; seconds: string | number;
  remark: string; active: boolean; version: number; created_at: string; updated_at: string;
}
export type DecimalValue = string | number | null;
export interface ResultSummary {
  ct: DecimalValue; uph: DecimalValue; line_balance: DecimalValue; operator_count: number | null;
  station_balance?: DecimalValue;
  bottleneck_stations: string[]; bottleneck_operators: string[];
  bottleneck_machines?: string[];
  message?: string | null;
}
export interface Result extends ResultSummary {
  station_count?: number;
  periodic_validated?: boolean;
  target_ct: DecimalValue; target_uph: DecimalValue; target_met: boolean | null; target_delta: DecimalValue;
  stations: {code: string; ct: DecimalValue; uph: DecimalValue; count: number; bottleneck: boolean; pending?: boolean; points?: string[]}[];
  operators: {code: string; workload: DecimalValue; walking_seconds?: DecimalValue; utilization: DecimalValue; count: number; bottleneck: boolean}[];
  machines: {code: string; workload: DecimalValue; count: number; utilization?: DecimalValue; bottleneck?: boolean}[];
  shared_constraint: boolean; errors: Record<string, string[]>; warnings?: Record<string, string[]>;
  shared_resources?: string[];
  model_version?: string;
  model_note: string; message: string | null;
}
export interface ProjectMeta { code: string; name: string; model: string; target_ct: string; remark: string }
export interface ProjectSummary extends ProjectMeta {
  id: number; revision: number; archived: boolean; created_at: string; updated_at: string; source_project_id: number | null;
  owner_username?: string;
  result: ResultSummary;
}
export interface Resource { code: string; resource_type: ResourceType }
export interface Assignment {
  phases?: {resource: string; seconds: string}[];
  id: number; station: string; resource: string; operation_id: number; sequence: number; category: string;
  code: string; name: string; seconds: string | number; operation_version: number; predecessors: number[] | null;
}
export interface Project extends ProjectSummary {
  stations: string[]; resources: Resource[]; assignments: Assignment[]; result: Result;
  periodic?: {
    station_groups: Record<string, string[]>;
  };
}
export interface CatalogPage { items: Operation[]; total: number }

