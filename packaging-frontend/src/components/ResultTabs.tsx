import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

export type ResultTab = {
  id: string
  label: string
  content: ReactNode
  disabled?: boolean
}

type Props = {
  tabs: ResultTab[]
  ariaLabel?: string
  actions?: ReactNode
  activeTabId?: string
  onTabChange?: (id: string) => void
}

export function ResultTabs({ tabs, ariaLabel = '详细结果', actions, activeTabId, onTabChange }: Props) {
  const enabledTabs = tabs.filter((tab) => !tab.disabled)
  const [activeId, setActiveId] = useState(enabledTabs[0]?.id ?? '')
  const baseId = useId()
  const cardRef = useRef<HTMLElement>(null)
  const focusSelectedTab = useRef(false)
  const activeIndex = Math.max(0, enabledTabs.findIndex((tab) => tab.id === (activeTabId ?? activeId)))
  const activeTab = enabledTabs[activeIndex]

  useLayoutEffect(() => {
    if (cardRef.current) cardRef.current.scrollTop = 0
    if (focusSelectedTab.current && activeTab) {
      focusSelectedTab.current = false
      document.getElementById(`${baseId}-${activeTab.id}`)?.focus()
    }
  }, [activeTab?.id, baseId])

  if (!activeTab) return null

  const selectTab = (id: string, focus = false) => {
    if (id === activeTab.id) return
    focusSelectedTab.current = focus || cardRef.current?.contains(document.activeElement) === true
    if (activeTabId === undefined) setActiveId(id)
    onTabChange?.(id)
  }

  const selectByOffset = (offset: number) =>
    selectTab(enabledTabs[(activeIndex + offset + enabledTabs.length) % enabledTabs.length].id, true)

  return <section className="result-tabs-card" ref={cardRef}>
    <div className="result-tab-header">
      <div className="result-tabs" role="tablist" aria-label={ariaLabel}>
        {enabledTabs.map((tab) => {
          const selected = tab.id === activeTab.id
          return <button key={tab.id} id={`${baseId}-${tab.id}`} className="result-tab" type="button" role="tab" aria-selected={selected} aria-controls={`${baseId}-${tab.id}-panel`} tabIndex={selected ? 0 : -1} onClick={() => selectTab(tab.id)} onKeyDown={(event) => {
            if (event.key === 'ArrowRight' || event.key === 'ArrowDown') { event.preventDefault(); selectByOffset(1) }
            if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') { event.preventDefault(); selectByOffset(-1) }
            if (event.key === 'Home') { event.preventDefault(); selectTab(enabledTabs[0].id, true) }
            if (event.key === 'End') { event.preventDefault(); selectTab(enabledTabs[enabledTabs.length - 1].id, true) }
          }}>{tab.label}</button>
        })}
      </div>
      {actions && <div className="result-tab-actions" role="group" aria-label="结果操作">{actions}</div>}
    </div>
    <div id={`${baseId}-${activeTab.id}-panel`} className="result-tab-panel" role="tabpanel" tabIndex={0} aria-labelledby={`${baseId}-${activeTab.id}`}>{activeTab.content}</div>
  </section>
}
