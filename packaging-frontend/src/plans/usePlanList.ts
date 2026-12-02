import { useEffect, useState } from 'react'
import { packagingModules } from '../components/PackagingHeader'
import { planOrder, planRequest, type PlanList, type PlanSummary } from './planApi'

export function usePlanList(archived = false) {
  const [result, setResult] = useState<{ archived: boolean; data?: PlanList; error?: string }>()
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setResult(undefined)
    void Promise.all(packagingModules.map(module => planRequest<PlanList>(`/packaging-plans/${module}?archived=${archived}`,
      'GET', undefined, controller.signal))).then(lists => {
      if (!controller.signal.aborted) setResult({ archived, data: {
        items: lists.flatMap(list => list.items).sort(planOrder), writable: lists.every(list => list.writable),
      } })
    }).catch(failure => {
      if (!controller.signal.aborted) setResult({ archived, error: failure instanceof Error ? failure.message : '操作失败，请重试。' })
    })
    return () => controller.abort()
  }, [archived, attempt])

  const current = result?.archived === archived ? result : undefined
  return {
    records: current?.data?.items, error: current?.error, writable: current?.data?.writable ?? false,
    retry: () => setAttempt(value => value + 1),
    update: (edit: (items: PlanSummary[]) => PlanSummary[]) => setResult(previous => previous?.data
      ? { ...previous, data: { ...previous.data, items: edit(previous.data.items) } } : previous),
  }
}
