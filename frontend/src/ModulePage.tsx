import type { ReactNode } from 'react';
import { useLanguage } from './i18n/Language';

export function ModulePage({ title, icon }: {title: string; icon: ReactNode}) {
  const {language} = useLanguage();
  return <main className="platform-module-page">
    <header className="platform-module-heading">
      <span className="platform-module-icon" aria-hidden="true">{icon}</span>
      <div><p>工业化工程管理平台</p><h1>{title}</h1></div>
    </header>
    <section className="platform-module-empty">
      <span className="platform-module-status">待配置</span>
      <h2>{title}{language === 'en' ? ' ' : ''}模块已建立</h2>
      <p>具体功能和业务流程将在下一步配置。</p>
    </section>
  </main>;
}
