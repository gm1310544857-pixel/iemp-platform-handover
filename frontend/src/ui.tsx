import { useEffect, useRef, type FormEvent, type ReactNode } from 'react';
import { AlertCircle, Inbox, LoaderCircle, X } from 'lucide-react';
import type { DecimalValue } from './types';
import { getLanguage, LanguageSwitcher } from './i18n/Language';

export const decimal = (value: DecimalValue, digits = 3) => value == null ? '—' :
  Number(value).toLocaleString('zh-CN', { maximumFractionDigits: digits, useGrouping: false });
export const fixed = (value: DecimalValue) => value == null ? '—' : Number(value).toFixed(2);
export const percent = (value: DecimalValue) => value == null ? '—' : (Number(value) * 100).toFixed(2) + '%';
export const dateText = (value: string) => new Date(value).toLocaleString(getLanguage() === 'en' ? 'en-GB' : 'zh-CN', {
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
});
export const errorText = (error: unknown) => error instanceof Error ? error.message : '操作失败，请重试';

export function PageHeading({ title, actions }: { title: string; actions?: ReactNode }) {
  return <div className="page-heading"><h1>{title}</h1>{actions && <div className="actions">{actions}</div>}</div>;
}

export function PanelTitle({ title, subtitle, actions }: {title: string; subtitle?: string; actions?: ReactNode}) {
  return <header className="panel-title"><div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>{actions && <div className="actions">{actions}</div>}</header>;
}

export function Empty({ children }: {children: ReactNode}) {
  return <div className="empty"><Inbox size={26}/><p>{children}</p></div>;
}

export function Loading({ children = '正在加载…' }: {children?: ReactNode}) {
  return <div className="loading" role="status"><LoaderCircle size={17} className="spin"/>{children}</div>;
}

export function Notice({ children, tone = 'info' }: {children: ReactNode; tone?: 'info' | 'error' | 'warning'}) {
  return <div className={'notice ' + tone} role={tone === 'error' ? 'alert' : undefined}><AlertCircle size={17}/><div>{children}</div></div>;
}

export function Modal({ title, children, onClose, onSubmit, footer, wide = false, drawer = false, busy = false }: {
  title: string; children: ReactNode; onClose: () => void; onSubmit?: (event: FormEvent<HTMLFormElement>) => void;
  footer?: ReactNode; wide?: boolean; drawer?: boolean; busy?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = ref.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  const content = <><header className="modal-title"><h2>{title}</h2>
    <div className="actions"><LanguageSwitcher/><button type="button" className="icon-button" aria-label="关闭" onClick={onClose} disabled={busy}><X size={19}/></button></div>
  </header><div className="modal-body">{children}</div>{footer && <footer className="modal-footer">{footer}</footer>}</>;
  return <dialog ref={ref} className={drawer ? 'modal balance-drawer' : wide ? 'modal wide' : 'modal'} aria-label={title}
    onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
    {onSubmit ? <form onSubmit={onSubmit}>{content}</form> : content}
  </dialog>;
}

