import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { ArrowLeft, ArrowRight, BookOpen, ExternalLink, X, ZoomIn } from 'lucide-react';
import type { ModuleLink } from '../PlatformHome';
import { translateCopy, useLanguage } from '../i18n/Language';
import { packagingGuide } from './packagingGuide';
import { platformGuideContent } from './platformGuideContent';
import { standardTimeGuide } from './standardTimeGuide';
import type { GuideImage, GuideTopic } from './types';
import './platformGuide.css';

const imagesDirectory = '/assets/user-guide/';

const labels = {
  'zh-CN': {
    title: '使用说明', contents: '说明目录', description: '按模块查阅操作步骤。点击截图可放大查看。',
    overview: '快速入门', steps: '操作步骤', selectTopic: '选择功能', workspace: '打开工作区',
    previous: '上一节', next: '下一节', zoom: '放大截图', close: '关闭', original: '查看原图',
  },
  en: {
    title: 'User guide', contents: 'Guide contents', description: 'Find step-by-step instructions by workspace. Select a screenshot to enlarge it.',
    overview: 'Getting started', steps: 'Steps', selectTopic: 'Choose a topic', workspace: 'Open workspace',
    previous: 'Previous', next: 'Next', zoom: 'Enlarge screenshot', close: 'Close', original: 'View full resolution',
  },
};

function currentTopic() {
  return new URLSearchParams(window.location.search).get('topic') ?? 'start';
}

function topicUrl(id: string) {
  const url = new URL(window.location.href);
  if (id === 'start') url.searchParams.delete('topic');
  else url.searchParams.set('topic', id);
  return url.pathname + url.search + url.hash;
}

export function PlatformGuide({ modules }: {modules: readonly ModuleLink[]}) {
  const {language} = useLanguage();
  const copy = labels[language];
  const {start, training, quotation} = platformGuideContent[language];
  const byModule: Record<string, GuideTopic[]> = {
    'standard-time': standardTimeGuide[language],
    packaging: packagingGuide[language],
    training: [training],
    quotation: [quotation],
  };
  const chapters = modules
    .filter(module => Boolean(byModule[module.id]?.length))
    .map(module => ({ ...module, topics: byModule[module.id] }));
  const topics = [start, ...chapters.flatMap(chapter => chapter.topics)];
  const [selected, setSelected] = useState(currentTopic);
  const position = Math.max(0, topics.findIndex(topic => topic.id === selected));
  const topic = topics[position];
  const chapter = chapters.find(section => section.topics.includes(topic));
  const [enlarged, setEnlarged] = useState<GuideImage>();
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const focusHeading = useRef(false);

  useEffect(() => {
    const sync = () => {
      if (dialog.current?.open) dialog.current.close();
      setSelected(currentTopic());
    };
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);

  useEffect(() => {
    if (!focusHeading.current) return;
    focusHeading.current = false;
    heading.current?.focus({preventScroll:true});
    window.scrollTo({top:0});
  }, [selected]);

  function selectTopic(id: string, fromLink = false) {
    if (id === topic.id) return;
    window.history.pushState(null, '', topicUrl(id));
    focusHeading.current = fromLink;
    setSelected(id);
  }

  function followTopic(event: MouseEvent<HTMLAnchorElement>, id: string) {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    selectTopic(id, true);
  }

  function showImage(image: GuideImage) {
    setEnlarged(image);
    dialog.current?.showModal();
  }

  return <main className="platform-guide" translate="no" aria-labelledby="guide-title">
    <header className="guide-heading">
      <span className="guide-heading-icon"><BookOpen size={28} aria-hidden="true"/></span>
      <div><h1 id="guide-title">{copy.title}</h1><p>{copy.description}</p></div>
    </header>
    <div className="guide-grid">
      <nav className="guide-index" aria-label={copy.contents}>
        <h2>{copy.contents}</h2>
        <ul className="guide-chapters">
          <li><a className="guide-chapter-link" aria-current={topic === start ? 'page' : undefined}
            href={topicUrl(start.id)} onClick={event => followTopic(event, start.id)}>
            <BookOpen size={16} aria-hidden="true"/>{copy.overview}
          </a></li>
          {chapters.map(({ id, label, icon: Icon, topics: sections }) => <li key={id}>
            <a className="guide-chapter-link" aria-current={chapter?.id === id ? (sections.length > 1 ? 'true' : 'page') : undefined}
              href={topicUrl(sections[0].id)} onClick={event => followTopic(event, sections[0].id)}>
              <Icon size={16} aria-hidden="true"/>{translateCopy(label, language)}
            </a>
            {chapter?.id === id && sections.length > 1 && <ul className="guide-subtopics">
              {sections.map(section => <li key={section.id}>
                <a aria-current={topic.id === section.id ? 'page' : undefined}
                  href={topicUrl(section.id)} onClick={event => followTopic(event, section.id)}>{section.title}</a>
              </li>)}
            </ul>}
          </li>)}
        </ul>
        {chapter && chapter.topics.length > 1 && <label className="guide-topic-select">
          {copy.selectTopic}
          <select value={topic.id} onChange={event => selectTopic(event.target.value)}>
            {chapter.topics.map(section => <option key={section.id} value={section.id}>{section.title}</option>)}
          </select>
        </label>}
      </nav>
      <article className="guide-article" aria-labelledby="guide-topic-title">
        <header className="guide-article-heading">
          <h2 id="guide-topic-title" tabIndex={-1} ref={heading}>{topic.title}</h2>
          {chapter && <a className="guide-workspace" href={chapter.href} onClick={chapter.onClick}>
            <span>{copy.workspace}</span><ArrowRight size={15} aria-hidden="true"/>
          </a>}
        </header>
        <ol className="guide-steps" aria-label={copy.steps}>
          {topic.steps.map(step => <li key={step}>{step}</li>)}
        </ol>
        {topic.note && <p className="guide-note">{topic.note}</p>}
        {topic.images.map(image => <figure className="guide-figure" key={image.file}>
          <button type="button" className="guide-image-button" aria-label={copy.zoom + ' · ' + image.caption}
            onClick={() => showImage(image)}>
            <img src={imagesDirectory + image.file} alt={image.caption} loading="lazy" decoding="async"/>
            <span className="guide-zoom" aria-hidden="true"><ZoomIn size={17}/></span>
          </button>
          <figcaption>{image.caption}</figcaption>
        </figure>)}
        <footer className="guide-pagination">
          {position > 0 && <a href={topicUrl(topics[position - 1].id)} onClick={event => followTopic(event, topics[position - 1].id)}>
            <ArrowLeft size={16} aria-hidden="true"/><span><small>{copy.previous}</small>{topics[position - 1].title}</span>
          </a>}
          {position < topics.length - 1 && <a className="guide-next" href={topicUrl(topics[position + 1].id)}
            onClick={event => followTopic(event, topics[position + 1].id)}>
            <span><small>{copy.next}</small>{topics[position + 1].title}</span><ArrowRight size={16} aria-hidden="true"/>
          </a>}
        </footer>
      </article>
    </div>
    <dialog className="guide-dialog" ref={dialog} aria-label={copy.zoom} onClose={() => setEnlarged(undefined)}>
      <header>
        <p>{enlarged?.caption}</p>
        <button type="button" autoFocus onClick={() => dialog.current?.close()}>
          <X size={17} aria-hidden="true"/>{copy.close}
        </button>
      </header>
      {enlarged && <>
        <img src={imagesDirectory + enlarged.file} alt={enlarged.caption}/>
        <a href={imagesDirectory + enlarged.file} target="_blank" rel="noreferrer">{copy.original}<ExternalLink size={14} aria-hidden="true"/></a>
      </>}
    </dialog>
  </main>;
}
