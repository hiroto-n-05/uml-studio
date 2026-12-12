import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/arimo/latin-400.css';
import '@fontsource/arimo/latin-400-italic.css';
import './styles.css';
import { App } from './ui/App';
import { initSync } from './io/sync';
import { store } from './store/store';
import { registerSW } from 'virtual:pwa-register';

initSync();

// ページを閉じる・再読み込みする直前に、作業内容を必ず保存する
window.addEventListener('pagehide', () => store.flushAutosave());

// 新しい版が公開されたら、古い版のまま動き続けないよう自動で切り替える
registerSW({ immediate: true });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
