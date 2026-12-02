import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react';
import { Boxes, Factory, FileText, GraduationCap, House, Timer } from 'lucide-react';
import App from './App';
import { ModulePage } from './ModulePage';
import { PlatformHome } from './PlatformHome';
import { LanguageSwitcher, useLanguage } from './i18n/Language';
import { PlatformGuide } from './guide/PlatformGuide';

declare const __PACKAGING_ENTRY__: string | null;

const modules = [
  { id: 'standard-time', label: '标准工时与产线优化', icon: Timer,
    description: '维护标准工时、配置工艺路线，分析生产节拍并优化线平衡。', pending: false },
  { id: 'packaging', label: '包装方案设计', icon: Boxes,
    description: '生成纸箱、围板箱和料架包装方案，查看三维装箱效果。', pending: false },
  { id: 'training', label: '工业化培训', icon: GraduationCap,
    description: '培训课程、学习资料与实施流程。', pending: true },
  { id: 'quotation', label: '报价', icon: FileText,
    description: '项目成本测算与报价流程。', pending: true },
] as const;

type Module = typeof modules[number]['id'] | 'home' | 'guide';

function readModule(): Module {
  const selected = new URLSearchParams(window.location.search).get('module');
  if (selected === 'home' || selected === 'guide') return selected;
  return modules.find(module => module.id === selected)?.id ?? (window.location.hash ? 'standard-time' : 'home');
}

function moduleUrl(module: Module) {
  const url = new URL(window.location.href);
  if (module !== 'guide' && url.searchParams.get('module') === 'guide') url.searchParams.delete('topic');
  if (module === 'standard-time') {
    url.searchParams.delete('module');
    if (!url.hash) url.hash = '#home';
  } else if (module === 'home' && !url.hash) url.searchParams.delete('module');
  else url.searchParams.set('module', module);
  return url.pathname + url.search + url.hash;
}

export default function Platform() {
  const {language} = useLanguage();
  const packagingFrame = useRef<HTMLIFrameElement>(null);
  const syncPackagingLanguage = useCallback(() => {
    packagingFrame.current?.contentWindow?.postMessage({type:'iemp:language', language}, window.location.origin);
  }, [language]);
  useEffect(() => {
    syncPackagingLanguage();
    const ready = (event: MessageEvent) => {
      if (event.origin === window.location.origin && event.source === packagingFrame.current?.contentWindow
          && event.data?.type === 'iemp:language-ready') syncPackagingLanguage();
    };
    window.addEventListener('message', ready);
    return () => window.removeEventListener('message', ready);
  }, [syncPackagingLanguage]);
  const [navigation, setNavigation] = useState(() => {
    const active = readModule();
    return { active, visited: new Set([active]) };
  });
  const syncModule = useCallback(() => {
    const active = readModule();
    setNavigation(previous => previous.active === active
      ? previous
      : { active, visited: new Set([...previous.visited, active]) });
  }, []);

  useEffect(() => {
    window.addEventListener('popstate', syncModule);
    window.addEventListener('hashchange', syncModule);
    return () => {
      window.removeEventListener('popstate', syncModule);
      window.removeEventListener('hashchange', syncModule);
    };
  }, [syncModule]);

  function openModule(event: MouseEvent<HTMLAnchorElement>, module: Module) {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (module === navigation.active) return;
    window.history.pushState(null, '', moduleUrl(module));
    syncModule();
    window.scrollTo({ top: 0 });
  }

  const moduleLinks = modules.map(module => ({
    ...module,
    href: moduleUrl(module.id),
    onClick: (event: MouseEvent<HTMLAnchorElement>) => openModule(event, module.id),
  }));

  return <div className="engineering-platform">
    <header className="platform-header" data-home={navigation.active === 'home' || undefined}>
      <a className="platform-brand" href={moduleUrl('home')} aria-label="工业化工程管理平台" title="平台首页"
        aria-current={navigation.active === 'home' ? 'page' : undefined} onClick={event => openModule(event, 'home')}>
        <span className="platform-mark"><Factory size={21} aria-hidden="true"/></span>
        <div>
          <strong>工业化工程管理平台</strong>
          <span className="platform-name-en" lang="en">{language === 'en' ? 'IEMP' : 'Industrial Engineering Management Platform (IEMP)'}</span>
        </div>
      </a>
      <div className="platform-actions">
        {navigation.active !== 'home' && <>
          <a className="platform-home-link" href={moduleUrl('home')} onClick={event => openModule(event, 'home')}>
            <House size={17} aria-hidden="true"/>
            <span>平台首页</span>
          </a>
          <nav className="platform-nav" aria-label="平台导航">
            {moduleLinks.map(({ id, label, icon: Icon, href, onClick }) =>
              <a key={id} href={href} onClick={onClick}
                aria-current={navigation.active === id ? 'page' : undefined}>
                <Icon size={17} aria-hidden="true"/>
                {label}
              </a>
            )}
          </nav>
        </>}
        <LanguageSwitcher/>
      </div>
    </header>
    {navigation.active === 'home' && <PlatformHome modules={moduleLinks}
      guideHref={moduleUrl('guide')} onOpenGuide={event => openModule(event, 'guide')}/>}
    {navigation.active === 'guide' && <PlatformGuide modules={moduleLinks}/>}
    {navigation.visited.has('standard-time') && <div hidden={navigation.active !== 'standard-time'}><App/></div>}
    {navigation.visited.has('packaging') && <div hidden={navigation.active !== 'packaging'}>
      {__PACKAGING_ENTRY__
        ? <iframe ref={packagingFrame} className="packaging-frame" title="包装方案设计" src={__PACKAGING_ENTRY__} onLoad={syncPackagingLanguage}/>
        : <main className="packaging-unavailable">
            <h1>包装方案设计暂不可用</h1>
            <p>请在项目根目录运行 <code>npm --prefix frontend run build:platform</code> 构建平台。</p>
          </main>}
    </div>}
    {navigation.active === 'training' && <ModulePage title="工业化培训" icon={<GraduationCap size={27}/>}/>}
    {navigation.active === 'quotation' && <ModulePage title="报价" icon={<FileText size={27}/>}/>}
  </div>;
}
