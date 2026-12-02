import { useRef, useState } from 'react'
import { AssemblyPackagingPage } from './modules/assembly/components/AssemblyPackagingPage'
import { BoardBoxPackagingPage } from './modules/board-box/components/BoardBoxPackagingPage'
import { RackPackagingPage } from './modules/rack/RackPackagingPage'
import { ShellPackagingPage } from './modules/shell/components/ShellPackagingPage'
import { LanguageProvider } from './i18n/LanguageProvider'
import { PackagingHeader, platformLayout, type WorkspacePage } from './components/PackagingHeader'
import { PackagingDashboard } from './plans/PackagingDashboard'
import { PlanManager } from './plans/PlanManager'
import { PlanSession, type EditorHandle } from './plans/PlanSession'
import type { LoadedPlan, PackagingModule } from './plans/planApi'

function DesignEditor({ module, onSelect }: { module: PackagingModule; onSelect: (module: PackagingModule) => void }) {
  const selectShell = () => onSelect('shell')
  const selectAssembly = () => onSelect('assembly')
  const selectBoardBox = () => onSelect('board-box')
  const selectRack = () => onSelect('rack')

  return module === 'shell'
    ? <ShellPackagingPage onSelectAssembly={selectAssembly} onSelectBoardBox={selectBoardBox} onSelectRack={selectRack} />
    : module === 'assembly'
      ? <AssemblyPackagingPage onSelectShell={selectShell} onSelectBoardBox={selectBoardBox} onSelectRack={selectRack} />
      : module === 'board-box'
        ? <BoardBoxPackagingPage onSelectShell={selectShell} onSelectAssembly={selectAssembly} onSelectRack={selectRack} />
        : <RackPackagingPage onSelectShell={selectShell} onSelectAssembly={selectAssembly} onSelectBoardBox={selectBoardBox} />
}

function Standalone() {
  const [module, setModule] = useState<PackagingModule>('shell')
  return <DesignEditor module={module} onSelect={setModule} />
}

function PlatformPackaging() {
  const [page, setPage] = useState<WorkspacePage>('home')
  const activePage = useRef<WorkspacePage>('home')
  const [side, setSide] = useState(() => sessionStorage.getItem('packaging-navigation') !== 'top')
  const [design, setDesign] = useState<{ module: PackagingModule; key: number; opening?: LoadedPlan }>()
  const editor = useRef<EditorHandle>(null)

  function navigate(next: WorkspacePage) {
    activePage.current = next
    setPage(next)
  }

  function selectDesign(module: PackagingModule) {
    if (design?.module !== module) {
      if (editor.current && !editor.current.mayReplace()) return
      setDesign({ module, key: (design?.key ?? 0) + 1 })
    }
    navigate(module)
  }

  function openPlan(origin: WorkspacePage, plan: LoadedPlan) {
    if (activePage.current !== origin || (editor.current && !editor.current.mayReplace())) return
    setDesign({ module: plan.plan.module, key: (design?.key ?? 0) + 1, opening: plan })
    navigate(plan.plan.module)
  }

  return <main className="shell-page platform-workbench" data-navigation={side ? 'side' : 'top'}>
    <PackagingHeader active={page} side={side} onToggleNavigation={() => {
      sessionStorage.setItem('packaging-navigation', side ? 'top' : 'side')
      setSide(!side)
    }} navigation={{ home: () => navigate('home'), plans: () => navigate('plans'),
      shell: () => selectDesign('shell'), assembly: () => selectDesign('assembly'),
      'board-box': () => selectDesign('board-box'), rack: () => selectDesign('rack') }} />
    {page === 'home' && <PackagingDashboard onDesign={selectDesign} onManage={() => navigate('plans')}
      onOpen={plan => openPlan('home', plan)} />}
    {page === 'plans' && <PlanManager onOpen={plan => openPlan('plans', plan)}
      onArchive={record => editor.current?.sync(record)} onDelete={record => editor.current?.remove(record)} />}
    {design && <div className="packaging-editor" hidden={page !== design.module}>
      <PlanSession.Provider value={{ initial: design.opening, editor }}>
        <DesignEditor key={design.key} module={design.module} onSelect={selectDesign} />
      </PlanSession.Provider>
    </div>}
  </main>
}

export default function App() {
  return <LanguageProvider>{platformLayout ? <PlatformPackaging /> : <Standalone />}</LanguageProvider>
}
