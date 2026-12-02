import { createContext, type RefObject } from 'react'
import type { LoadedPlan, PlanSummary } from './planApi'

export type EditorHandle = {
  mayReplace: () => boolean
  sync: (record: PlanSummary) => void
  remove: (record: PlanSummary) => void
}

export const PlanSession = createContext<{ initial?: LoadedPlan; editor: RefObject<EditorHandle> } | undefined>(undefined)
