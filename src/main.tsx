import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './i18n';
import './index.css';
import { App } from './App';
import {
  applyDocumentTheme,
  readSystemGlassTheme,
  readThemePreference,
  resolveGlassTheme,
} from './state/theme';

applyDocumentTheme(resolveGlassTheme(readThemePreference(), readSystemGlassTheme()));

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
