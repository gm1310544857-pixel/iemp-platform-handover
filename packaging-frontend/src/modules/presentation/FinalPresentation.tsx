import type { ReactNode } from 'react'
import { EngineeringReview } from '../../components/ResultDetails'
import type { PresentationSpec } from './presentationSpec'
import { ThreeDirectionViews } from './ThreeDirectionViews'
import './finalPresentation.css'

type Props = { spec: PresentationSpec; scene: ReactNode; stale?: boolean; previewOnly?: boolean }

export function PresentationLayout({ spec }: { spec: PresentationSpec }) {
  return <>
    <ThreeDirectionViews key={spec.candidateId} spec={spec} />
    <div className="presentation-layout-notes">
      <section className="final-information-panel"><h3>包装参数</h3><dl>{spec.metrics.map((item) => <div key={item.label}><dt>{item.label}</dt><dd>{item.value}</dd></div>)}</dl></section>
      <section className="final-information-panel"><h3>布局逻辑</h3><ol>{spec.logic.map((item) => <li key={item}>{item}</li>)}</ol></section>
    </div>
    <p className="final-provenance">{spec.provenance}</p>
    <div className="final-presentation-conclusion"><span>方案结论</span><strong>{spec.conclusion}</strong></div>
  </>
}

export function FinalPresentation({ spec, scene, stale = false, previewOnly = false }: Props) {
  if (previewOnly) return <section className={`final-presentation final-presentation--${spec.kind}`} aria-label={`${spec.title}最终展示`}>
    {stale && <p className="final-presentation-stale" role="status">输入参数已修改；图示仍对应上一次计算结果。</p>}
    <div className="final-presentation-hero">{scene}</div>
  </section>
  return <section className={`final-presentation final-presentation--${spec.kind}`} aria-label={`${spec.title}最终展示`}>
    <header className="final-presentation-header">
      <div><span className="final-presentation-kicker">FINAL PACKAGING VIEW · 包装结构展示</span><h2>{spec.title} · 最终展示</h2><p>{spec.subtitle}</p><div className="final-presentation-status"><span>{spec.engineeringStatus}</span>{spec.innerStatus && <span>{spec.innerStatus}</span>}</div></div>
      <div className="final-presentation-identity"><span>当前方案</span><strong>{spec.candidateId}</strong></div>
    </header>
    {stale && <p className="final-presentation-stale" role="status">输入参数已修改；图示仍对应上一次计算结果。</p>}
    <div className="final-presentation-grid">
      <div className="final-presentation-main">
        <div className="final-presentation-hero">{scene}</div>
        <ThreeDirectionViews key={spec.candidateId} spec={spec} />
        <div className="final-presentation-lower final-presentation-lower--without-front">
        <aside className="final-presentation-aside" aria-label="方案说明">
          <section className="final-information-panel"><h3>包装参数</h3><dl>{spec.metrics.map((item) => <div key={item.label}><dt>{item.label}</dt><dd>{item.value}</dd></div>)}</dl></section>
          <section className="final-information-panel"><h3>布局逻辑</h3><ol>{spec.logic.map((item) => <li key={item}>{item}</li>)}</ol></section>
          <EngineeringReview items={spec.pending} />
          <p className="final-provenance">{spec.provenance}</p>
        </aside></div>
      </div>
    </div>
    <footer className="final-presentation-conclusion"><span>方案结论</span><strong>{spec.conclusion}</strong></footer>
  </section>
}
