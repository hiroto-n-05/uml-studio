import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/arimo/latin-400.css';
import '@fontsource/arimo/latin-400-italic.css';
import './styles.css';
import { App } from './ui/App';
import { initSync } from './io/sync';

initSync();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
