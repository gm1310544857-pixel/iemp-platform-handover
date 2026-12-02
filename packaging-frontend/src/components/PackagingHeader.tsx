import { LanguageSwitcher } from '../i18n/LanguageProvider'
import type { PackagingModule } from '../plans/planApi'

export const platformLayout = import.meta.env.BASE_URL === '/assets/packaging/'
export type WorkspacePage = 'home' | 'plans' | PackagingModule

export const packagingLabels: Record<PackagingModule, string> = {
  shell: '壳体纸箱包装', assembly: '总成纸箱包装', 'board-box': '围板箱包装', rack: '料架包装',
}
export const packagingModules = Object.keys(packagingLabels) as PackagingModule[]

const paths: Record<WorkspacePage, string> = {
  home: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  plans: 'M3 7h7l2 2h9v11H3zM3 7V4h7l2 2h7v3',
  shell: 'm3 7 9-4 9 4-9 4-9-4Zm0 0v10l9 4 9-4V7M12 11v10',
  assembly: 'm3 7 9-4 9 4-9 4-9-4Zm0 0v10l9 4 9-4V7M12 11v10M7.5 5l9 4v4',
  'board-box': 'M3 5h18v13H3zM3 9h18M9 9v9m6-9v9M3 21h18M5 18v3m14-3v3',
  rack: 'M4 3v18M20 3v18M4 4h16M4 9h16M4 14h16M4 19h16',
}

export function PackagingIcon({ page }: { page: WorkspacePage }) {
  return <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor"
    strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={paths[page]} />
  </svg>
}

type Props = {
  active: WorkspacePage
  navigation: Partial<Record<WorkspacePage, () => void>>
  side?: boolean
  onToggleNavigation?: () => void
}

export function PackagingHeader({ active, navigation, side, onToggleNavigation }: Props) {
  function item(page: WorkspacePage, label: string) {
    return <button key={page} className={`module-button${page === active ? ' active-module' : ''}`}
      type="button" aria-current={page === active ? 'page' : undefined}
      disabled={page !== active && !navigation[page]} onClick={navigation[page]}>
      {platformLayout && <PackagingIcon page={page} />}{label}
    </button>
  }

  return <header className="app-header workbench-header">
    <h1>燃油箱通用包装方案设计系统</h1>
    <nav aria-label="包装模块">
      {platformLayout && <>
        <div className="packaging-nav-title"><span><PackagingIcon page="shell" /></span>包装方案设计</div>
        {item('home', '工作台')}
        {item('plans', '方案管理')}
        <p className="packaging-nav-group">包装类型</p>
      </>}
      {packagingModules.map(module => item(module, packagingLabels[module]))}
    </nav>
    {onToggleNavigation && <button type="button" className="navigation-layout-button" aria-pressed={side} onClick={onToggleNavigation}>
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor"
        strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16" />
      </svg>
      左侧导航
    </button>}
    <LanguageSwitcher />
  </header>
}
