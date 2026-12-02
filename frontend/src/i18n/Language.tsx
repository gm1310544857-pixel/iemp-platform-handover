import { createContext, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Languages } from 'lucide-react';
import { messages } from './copy';

export type Language = 'zh-CN' | 'en';
const storageKey = 'iemp-standard-time-language';
const chinese = /\p{Script=Han}/u;
function savedLanguage(): Language {
  try { return localStorage.getItem(storageKey) === 'en' ? 'en' : 'zh-CN'; }
  catch { return 'zh-CN'; }
}
let activeLanguage: Language = savedLanguage();
export const getLanguage = () => activeLanguage;
const entries = [...messages.keys()].filter(key => key.length > 1).sort((left, right) => right.length - left.length);
const fragments = new RegExp(entries.map(value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'gu');

export function translateCopy(value: string, language: Language = activeLanguage): string {
  if (language !== 'en' || !chinese.test(value)) return value;
  const trimmed = value.trim();
  const exact = messages.get(trimmed);
  if (exact !== undefined) return value.slice(0, value.length - value.trimStart().length) + exact + value.slice(value.trimEnd().length);
  return value.replace(fragments, source => ` ${messages.get(source)} `)
    .replace(/(\d+(?:\.\d+)?)\s*秒/gu, '$1 s')
    .replace(/(\d+)\s*道/gu, '$1 operations')
    .replace(/(\d+)\s*站/gu, '$1 stations')
    .replace(/(\d+)\s*人/gu, '$1 operators')
    .replace(/（/g, '(').replace(/）/g, ')').replace(/：/g, ': ').replace(/，/g, ', ').replace(/。/g, '.')
    .replace(/[ \t]{2,}/g, ' ').trim();
}

export function confirmAction(message: string, values: string[] = []) {
  let source = message;
  values.forEach((value, index) => { if (value) source = source.replaceAll(value, `__iempValue${index}__`); });
  let displayed = translateCopy(source);
  values.forEach((value, index) => { displayed = displayed.replaceAll(`__iempValue${index}__`, value); });
  return window.confirm(displayed);
}
type State = {language: Language; toggleLanguage: () => void};
const LanguageContext = createContext<State>({language:'zh-CN', toggleLanguage:() => {}});
export const useLanguage = () => useContext(LanguageContext);

export function LanguageSwitcher() {
  const {language, toggleLanguage} = useLanguage();
  return <button type="button" className="language-switcher" translate="no" onClick={toggleLanguage}
    aria-label={language === 'en' ? 'Switch to Chinese' : 'Switch to English'}>
    <Languages size={16} aria-hidden="true"/><span>{language === 'en' ? 'ZH' : 'EN'}</span>
  </button>;
}

type CopyState = {source: string; displayed: string};
const attributes = ['aria-label', 'aria-description', 'title', 'placeholder', 'alt'] as const;
const skip = '[translate="no"], .code, .op-name, script, style, textarea, [contenteditable="true"]';

export function LanguageProvider({ children }: {children: ReactNode}) {
  const [language, setLanguage] = useState<Language>(savedLanguage);
  const root = useRef<HTMLDivElement>(null);
  const texts = useRef(new WeakMap<Node, CopyState>());
  const labels = useRef(new WeakMap<Element, Map<string, CopyState>>());
  const value = useMemo(() => ({language, toggleLanguage:() => {
    activeLanguage = language === 'en' ? 'zh-CN' : 'en';
    setLanguage(activeLanguage);
  }}), [language]);
  useLayoutEffect(() => {
    activeLanguage = language;
    try { localStorage.setItem(storageKey, language); } catch { /* Storage may be unavailable in private sessions. */ }
    document.documentElement.lang = language;
    document.title = language === 'en' ? 'Industrial Engineering Management Platform' : '工业化工程管理平台';
    const element = root.current;
    if (!element) return;
    function localize() {
      const walker = document.createTreeWalker(element!, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        if (node.parentElement?.closest(skip)) continue;
        const current = node.nodeValue ?? '';
        const prior = texts.current.get(node);
        const source = prior && current === prior.displayed ? prior.source : current;
        const displayed = translateCopy(source, language);
        texts.current.set(node, {source, displayed});
        if (current !== displayed) node.nodeValue = displayed;
      }
      for (const control of [element!, ...element!.querySelectorAll('[aria-label], [aria-description], [title], [placeholder], [alt]')]) {
        if (control.closest(skip)) continue;
        let state = labels.current.get(control);
        if (!state) { state = new Map(); labels.current.set(control, state); }
        for (const attribute of attributes) {
          const current = control.getAttribute(attribute);
          if (current === null) { state.delete(attribute); continue; }
          const prior = state.get(attribute);
          const source = prior && current === prior.displayed ? prior.source : current;
          const displayed = translateCopy(source, language);
          state.set(attribute, {source, displayed});
          if (current !== displayed) control.setAttribute(attribute, displayed);
        }
      }
    }
    const options = {subtree:true, childList:true, characterData:true, attributes:true, attributeFilter:[...attributes]};
    const observer = new MutationObserver(() => {
      observer.disconnect();
      localize();
      observer.observe(element, options);
    });
    localize();
    observer.observe(element, options);
    return () => observer.disconnect();
  }, [language]);
  return <LanguageContext.Provider value={value}><div className="language-root" ref={root}>{children}</div></LanguageContext.Provider>;
}
