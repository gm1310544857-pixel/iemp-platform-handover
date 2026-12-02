import type { MouseEventHandler } from 'react';
import { ArrowRight, BookOpen, type LucideIcon } from 'lucide-react';

export type ModuleLink = {
  id: string;
  label: string;
  description: string;
  icon: LucideIcon;
  pending: boolean;
  href: string;
  onClick: MouseEventHandler<HTMLAnchorElement>;
};

export function PlatformHome({ modules, guideHref, onOpenGuide }: {
  modules: readonly ModuleLink[];
  guideHref: string;
  onOpenGuide: MouseEventHandler<HTMLAnchorElement>;
}) {
  return <main className="platform-home">
    <section className="platform-home-hero" aria-labelledby="platform-home-title">
      <div className="platform-home-intro">
        <h1 id="platform-home-title">工业化工程管理平台</h1>
        <p>标准工时、包装设计、工业化培训与报价的统一入口。</p>
        <a className="platform-home-guide" href={guideHref} onClick={onOpenGuide}>
          <BookOpen size={18} aria-hidden="true"/> 使用说明
        </a>
      </div>
    </section>

    <nav className="platform-home-modules" aria-labelledby="platform-modules-title">
      <h2 id="platform-modules-title">选择工作模块</h2>
      <div className="platform-home-grid">
        {modules.map(({ id, label, description, icon: Icon, pending, href, onClick }) =>
          <a key={id} href={href} onClick={onClick} className="platform-home-card" data-module={id} data-pending={pending}
            aria-labelledby={`platform-card-${id}`}
            aria-describedby={pending ? `platform-description-${id} platform-status-${id}` : `platform-description-${id}`}>
            <span className="platform-home-card-icon" aria-hidden="true"><Icon size={25} strokeWidth={1.8}/></span>
            <div className="platform-home-card-copy">
              <div className="platform-home-card-title">
                <h3 id={`platform-card-${id}`}>{label}</h3>
                {pending && <span className="platform-module-status" id={`platform-status-${id}`}>待配置</span>}
              </div>
              <p id={`platform-description-${id}`}>{description}</p>
            </div>
            {!pending && <div className="platform-home-card-art" aria-hidden="true">
              {id === 'standard-time'
                ? <div className="platform-home-chart"><i/><i/><i/><i/><i/></div>
                : <Icon size={88} strokeWidth={1.15}/>}
            </div>}
            <span className="platform-home-card-arrow" aria-hidden="true">
              {!pending && <span>进入模块</span>}
              <ArrowRight size={18}/>
            </span>
          </a>)}
      </div>
    </nav>
  </main>;
}
