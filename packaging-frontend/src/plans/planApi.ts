export type PackagingModule = 'shell' | 'assembly' | 'board-box' | 'rack'

export type PlanSnapshot = { schemaVersion: 1; request: object }

export type PlanSummary = {
  id: number
  module: PackagingModule
  name: string
  code: string
  archived: boolean
  revision: number
  version: number
  updated_at: string
  owner_username?: string
}

export type Revision = Pick<PlanSummary, 'revision' | 'name' | 'code'> & {
  modifier: string
  created_at: string
}

export type PlanList = { items: PlanSummary[]; writable: boolean }
export type SavedPlan = PlanSummary & { snapshot: unknown }
export type SavedRevision = Revision & { plan: PlanSummary; snapshot: unknown }
export type OpenPlan = { plan: PlanSummary; displayed: Pick<Revision, 'revision' | 'name' | 'code'> }
export type LoadedPlan = OpenPlan & { snapshot: PlanSnapshot }

export const planPath = (record: PlanSummary) => `/packaging-plans/${record.module}/${record.id}`
export const planOrder = (a: PlanSummary, b: PlanSummary) => b.updated_at.localeCompare(a.updated_at) || b.id - a.id

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

// A cleared assembly measurement is NaN in the form and must stay blank on reopen.
export function encodePlan(value: unknown, space?: number) {
  return JSON.stringify(value, (_, entry) => typeof entry === 'number' && !Number.isFinite(entry)
    ? { $packagingNumber: String(entry) } : entry, space)
}

export function readSnapshot(snapshot: unknown, module: PackagingModule): PlanSnapshot {
  if (!isRecord(snapshot) || snapshot.schemaVersion !== 1 || !isRecord(snapshot.request)) {
    throw new Error('包装方案数据格式不受支持')
  }
  const { request, config, result } = snapshot
  const fields: Record<PackagingModule, string[]> = {
    shell: ['product', 'gaps', 'constraints', 'cartonStructure', 'evaluationWeights'],
    assembly: [],
    'board-box': ['product', 'rules'],
    rack: ['product', 'limits', 'gaps', 'structure'],
  }
  const requiredArrays: Record<PackagingModule, string[]> = {
    shell: ['otherCandidates', 'rejectedSummary'], assembly: ['validationErrors'],
    'board-box': ['candidates', 'validationErrors', 'rejectedReasons'], rack: ['errors', 'candidates'],
  }
  const calculation = module === 'rack' && isRecord(result) ? result.result : result
  if (!fields[module].every(key => isRecord(request[key]))
    || (module === 'board-box' && !(isRecord(request.product) && isRecord(request.product.dimensions)))
    || (module === 'assembly' && !(isRecord(config) && isRecord(config.gaps) && isRecord(config.cartonStructure)))
    || (result !== undefined && !(isRecord(calculation) && requiredArrays[module].every(key => Array.isArray(calculation[key]))))
    || (module === 'shell' && isRecord(result) && !isRecord(result.inputSnapshot))
    || ((module === 'board-box' || module === 'rack') && isRecord(result) && !isRecord(result.request))) {
    throw new Error('包装方案数据格式不受支持')
  }
  return JSON.parse(JSON.stringify(snapshot), (_, value) => {
    switch (value?.$packagingNumber) {
      case 'NaN': return Number.NaN
      case 'Infinity': return Number.POSITIVE_INFINITY
      case '-Infinity': return Number.NEGATIVE_INFINITY
      default: return value
    }
  }) as PlanSnapshot
}

export async function fetchPlan(record: PlanSummary, revision?: number): Promise<LoadedPlan> {
  if (revision !== undefined) {
    const saved = await planRequest<SavedRevision>(`${planPath(record)}/versions/${revision}`)
    return { plan: saved.plan, displayed: saved, snapshot: readSnapshot(saved.snapshot, saved.plan.module) }
  }
  const { snapshot, ...saved } = await planRequest<SavedPlan>(planPath(record))
  return { plan: saved, displayed: saved, snapshot: readSnapshot(snapshot, saved.module) }
}

export function downloadPlan(record: SavedPlan) {
  const url = URL.createObjectURL(new Blob([encodePlan(record, 2)], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `${record.name.replace(/[<>:"/\\|?*]/g, '_')}.json`
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export async function planRequest<T>(path: string, method = 'GET', body?: object, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`/api${path}`, {
    method, signal,
    ...(body && { headers: { 'X-Standard-Time': '1', 'Content-Type': 'application/json' }, body: encodePlan(body) }),
  })
  if (!response.ok) {
    if (response.status === 401) throw new Error('请在标准工时工作区登录后重试。')
    const message = (await response.json().catch(() => null))?.detail
    throw new Error(typeof message === 'string' ? message : '操作失败，请重试。')
  }
  return response.status === 204 ? undefined as T : response.json()
}
