import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { registerSW } from 'virtual:pwa-register';
import { initPwaInitialWindowSize } from './pwaWindowResize';

registerSW({ immediate: true });
initPwaInitialWindowSize('solid-desktop-image-viewer:pwa-initial-sized-v1');

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
