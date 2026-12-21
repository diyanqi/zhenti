import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/index.css';
import App from './App';
import { reloadForFreshAssets } from './components/ErrorBoundary';
import { lazyPageFor, preloadLikelyRoutes } from './lib/routes';

window.addEventListener('vite:preloadError', (event) => {
  if (reloadForFreshAssets()) event.preventDefault();
});

const INITIAL_PAGE_WAIT_MS = 1200;

async function waitForInitialPage() {
  const page = lazyPageFor(location.pathname);
  if (!page || page.isLoaded()) return;
  let timer = 0;
  const timeout = new Promise<void>((resolve) => {
    timer = window.setTimeout(resolve, INITIAL_PAGE_WAIT_MS);
  });
  try {
    await Promise.race([page.load().then(() => undefined, () => undefined), timeout]);
  } finally {
    window.clearTimeout(timer);
  }
}

async function bootstrap() {
  await waitForInitialPage();
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>
  );
  preloadLikelyRoutes();
}

void bootstrap();
