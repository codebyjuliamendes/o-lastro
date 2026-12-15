import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/tokens.css';
import './styles/components.css';
import './portal/portal.css';
import './app/app.css';
import { AppShell } from './app/shell/AppShell';
import { registerServiceWorker } from './app/pwa';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppShell />
  </StrictMode>,
);

registerServiceWorker(import.meta.env.PROD);
