import { use, type ComponentType } from 'react';

type PageModule<P> = { default: ComponentType<P> };

function preloadable<P extends object>(factory: () => Promise<PageModule<P>>) {
  let Loaded: ComponentType<P> | null = null;
  let pending: Promise<PageModule<P>> | null = null;

  function load(): Promise<PageModule<P>> {
    if (!pending) {
      pending = factory().then(
        (mod) => {
          Loaded = mod.default;
          return mod;
        },
        (err) => {
          pending = null;
          throw err;
        }
      );
    }
    return pending;
  }

  function Page(props: P) {
    const Comp = Loaded ?? use(load()).default;
    return <Comp {...props} />;
  }

  return Object.assign(Page, {
    load,
    preload: () => {
      load().catch(() => {});
    },
    isLoaded: () => Loaded !== null,
  });
}

export const DocsPage = preloadable(() => import('../pages/DocsPage'));

export type RouteKey = 'home' | 'course' | 'docs' | 'not-found';

export function getRouteKey(pathname: string): RouteKey {
  const p = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  if (p === '/') return 'home';
  if (p === '/course' || p.startsWith('/course/')) return 'course';
  if (p === '/docs') return 'docs';
  return 'not-found';
}

export function lazyPageFor(pathname: string) {
  if (getRouteKey(pathname) === 'docs') return DocsPage;
  return null;
}

export function preloadLikelyRoutes() {
  const run = () => DocsPage.preload();
  const w = window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number };
  if (typeof w.requestIdleCallback === 'function') w.requestIdleCallback(run, { timeout: 3000 });
  else window.setTimeout(run, 1500);
}
