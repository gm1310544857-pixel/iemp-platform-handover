import { createRoot } from 'react-dom/client';
import Platform from './Platform';
import { LanguageProvider } from './i18n/Language';
import './styles.css';
import './platform.css';
import './platformHome.css';

createRoot(document.getElementById('root')!).render(<LanguageProvider><Platform/></LanguageProvider>);

