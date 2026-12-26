import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/instrument-sans';
import './styles.css';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { go } from './router.ts';

createRoot(document.getElementById('root')!).render(<App />);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  void navigator.serviceWorker.register('/sw.js');
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data?.open) go(e.data.open);
    if (e.data?.reload) window.dispatchEvent(new Event('entries-changed'));
  });
}
