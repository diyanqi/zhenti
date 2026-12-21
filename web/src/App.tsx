import { Suspense, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from 'react';
import { BrowserRouter, Link, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion, MotionConfig } from 'motion/react';
import { Bell, BookOpen, Code2, Compass, LogOut, Monitor, Moon, Search, SearchX, Sun, Upload, User } from 'lucide-react';
import { queryClient } from './lib/queryClient';
import { api } from './lib/api';
import { DocsPage, getRouteKey } from './lib/routes';
import { useScrollRestoration } from './lib/scroll';
import { usePageMeta } from './lib/pageMeta';
import { ThemeProvider, useTheme } from './lib/theme';
import { BrandMark } from './components/BrandMark';
import { CrashFallback, ErrorBoundary } from './components/ErrorBoundary';
import { DocsSkeleton, GenericPageSkeleton } from './components/Skeletons';
import {
  AnnouncementSheet,
  isAnnouncementUnread,
  markAnnouncementRead,
  useLatestAnnouncement,
} from './components/AnnouncementBar';
import CommandPalette from './components/CommandPalette';
import HomePage from './pages/HomePage';
import CoursesPage from './pages/CoursesPage';
import PaperPage from './pages/PaperPage';
import UploadPage from './pages/UploadPage';

const NAV_ITEMS = [
  {
    to: '/',
    label: '查真题',
    match: (p: string) => p === '/',
    icon: Compass,
    preload: undefined,
  },
  {
    to: '/course',
    label: '查课程',
    match: (p: string) => p.startsWith('/course'),
    icon: BookOpen,
    preload: undefined,
  },
  {
    to: '/upload',
    label: '上传',
    match: (p: string) => p.startsWith('/upload'),
    icon: Upload,
    preload: undefined,
  },
  {
    to: '/docs',
    label: 'API',
    match: (p: string) => p.startsWith('/docs'),
    icon: Code2,
    preload: DocsPage.preload,
  },
] as const;

function routeFallback(routeKey: ReturnType<typeof getRouteKey>): ReactNode {
  if (routeKey === 'docs') return <DocsSkeleton />;
  return <GenericPageSkeleton />;
}

function RouteStage({ animate, children }: { animate: boolean; children: ReactNode }) {
  const [enter] = useState(animate);
  return <div className={enter ? 'route-stage route-enter' : 'route-stage'}>{children}</div>;
}

function NotFoundPage() {
  usePageMeta('页面未找到 · 查试卷', '', true);
  return (
    <div className="container">
      <div className="panel state-view not-found-panel" role="status">
        <span className="state-view-icon">
          <SearchX size={18} />
        </span>
        <h1 className="state-view-title">页面未找到</h1>
        <p className="state-view-detail">这个地址不存在，可能链接有误或内容已被移动。</p>
        <div className="state-view-actions">
          <Link to="/" className="btn btn-primary btn-sm">
            返回首页
          </Link>
          <Link to="/course" className="btn btn-ghost btn-sm">
            查课程
          </Link>
        </div>
      </div>
    </div>
  );
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function Shell() {
  const location = useLocation();
  const { pathname } = location;
  const routeKey = getRouteKey(pathname);
  const { mode, cycle } = useTheme();
  const { data: me } = useQuery({ queryKey: ['me'], queryFn: api.getMe, staleTime: 60_000 });
  const browserQueryClient = useQueryClient();

  async function handleLogout() {
    await api.logout();
    browserQueryClient.setQueryData(['me'], null);
    browserQueryClient.invalidateQueries({ queryKey: ['me'] });
  }

  useScrollRestoration();

  const [firstKey] = useState(location.key);
  const [hasNavigated, setHasNavigated] = useState(false);
  if (!hasNavigated && location.key !== firstKey) setHasNavigated(true);

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const root = document.documentElement;
    function updateViewport() {
      if (!viewport) return;
      root.style.setProperty('--visible-height', `${viewport.height}px`);
      root.style.setProperty('--viewport-top', `${viewport.offsetTop}px`);
      root.toggleAttribute('data-keyboard', viewport.scale === 1 && window.innerHeight - viewport.height > 100);
    }
    updateViewport();
    viewport.addEventListener('resize', updateViewport);
    viewport.addEventListener('scroll', updateViewport);
    return () => {
      viewport.removeEventListener('resize', updateViewport);
      viewport.removeEventListener('scroll', updateViewport);
    };
  }, []);

  const [cmdOpen, setCmdOpen] = useState(false);
  const [noticeOpen, setNoticeOpen] = useState(false);
  const latestNotice = useLatestAnnouncement();
  const latestNoticeId = latestNotice?.id;
  const [readNowId, setReadNowId] = useState<number | null>(null);
  const hasUnread = useMemo(
    () => !!latestNoticeId && readNowId !== latestNoticeId && isAnnouncementUnread(latestNoticeId),
    [latestNoticeId, readNowId]
  );

  function openNotices() {
    if (latestNoticeId) {
      markAnnouncementRead(latestNoticeId);
      setReadNowId(latestNoticeId);
    }
    setNoticeOpen(true);
  }

  const [cmdMounted, setCmdMounted] = useState(false);
  if (cmdOpen && !cmdMounted) setCmdMounted(true);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.defaultPrevented || e.isComposing) return;
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((v) => !v);
      } else if (
        e.key === '/' &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !isTypingTarget(e.target) &&
        !isTypingTarget(document.activeElement)
      ) {
        e.preventDefault();
        setCmdOpen(true);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const ThemeIcon = mode === 'dark' ? Moon : mode === 'light' ? Sun : Monitor;

  return (
    <div className="app-shell">
      <header className="site-header">
        <div className="container header-inner">
          <Link to="/" className="brand-link" aria-label="查试卷首页">
            <BrandMark size={26} />
            <span className="brand-wordmark">
              <span>查试卷</span>
            </span>
          </Link>

          <nav className="header-nav" aria-label="主导航">
            {NAV_ITEMS.map((item) => {
              const active = item.match(pathname);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className={`nav-pill nav-pill-spring ${active ? 'active' : ''}`}
                  onMouseEnter={item.preload}
                  onFocus={item.preload}
                  onTouchStart={item.preload}
                >
                  {active && (
                    <motion.span
                      layoutId="header-nav-pill"
                      className="nav-pill-bg"
                      transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                    />
                  )}
                  <span className="nav-pill-inner">{item.label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="header-actions">
            <button type="button" className="cmd-trigger" onClick={() => setCmdOpen(true)} aria-label="打开全局搜索">
              <Search size={14} />
              <span className="cmd-trigger-text">检索</span>
              <span className="kbd">⌘K</span>
            </button>

            <button
              type="button"
              className="icon-btn header-icon-btn"
              style={{ position: 'relative' }}
              onClick={openNotices}
              title="全站通知"
              aria-label="全站通知"
            >
              <Bell size={15} />
              {hasUnread && <span className="bell-unread-dot" aria-hidden="true" />}
            </button>

            <button
              type="button"
              className="icon-btn header-icon-btn"
              onClick={cycle}
              title={`切换主题（当前：${mode === 'system' ? '跟随系统' : mode === 'dark' ? '深色' : '浅色'}）`}
              aria-label="切换明暗主题"
            >
              <ThemeIcon size={15} />
            </button>

            {me ? (
              <div className="auth-user">
                {me.AvatarURL ? (
                  <img className="auth-avatar" src={me.AvatarURL} alt="" referrerPolicy="no-referrer" />
                ) : (
                  <span className="auth-avatar auth-avatar-fallback" aria-hidden="true">
                    {(me.DisplayName || me.Username || '?').slice(0, 1).toUpperCase()}
                  </span>
                )}
                <span className="auth-user-name">{me.DisplayName || me.Username || '已登录'}</span>
                <button
                  type="button"
                  className="auth-logout"
                  onClick={() => void handleLogout()}
                  title="退出登录"
                  aria-label="退出登录"
                >
                  <LogOut size={14} />
                </button>
              </div>
            ) : (
              <a className="auth-btn" href={api.authLoginUrl()} title="使用 CC98 账号登录">
                <User size={14} />
                <span>登录</span>
              </a>
            )}
          </div>
        </div>
      </header>

      <main className="page-main">
        <ErrorBoundary resetKey={pathname}>
          <Suspense fallback={routeFallback(routeKey)}>
            <RouteStage key={routeKey} animate={hasNavigated}>
              <Routes location={location}>
                <Route path="/" element={<HomePage />} />
                <Route path="/course" element={<CoursesPage />} />
                <Route path="/course/:name" element={<CoursesPage />} />
                <Route path="/paper/:id" element={<PaperPage />} />
                <Route path="/upload" element={<UploadPage />} />
                <Route path="/docs" element={<DocsPage />} />
                <Route path="*" element={<NotFoundPage />} />
              </Routes>
            </RouteStage>
          </Suspense>
        </ErrorBoundary>
      </main>

      <nav className="mobile-nav" aria-label="底部导航">
        {NAV_ITEMS.map(({ to, label, match, icon: Icon, preload }) => {
          const active = match(pathname);
          return (
            <Link
              key={to}
              to={to}
              aria-current={active ? 'page' : undefined}
              className={`mobile-nav-item ${active ? 'active' : ''}`}
              onTouchStart={preload}
              onMouseEnter={preload}
              onFocus={preload}
            >
              {active && (
                <motion.span
                  layoutId="mobile-nav-indicator"
                  className="mobile-nav-indicator"
                  transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                />
              )}
              <motion.span
                className="mobile-nav-icon"
                animate={{ y: active ? -1 : 0, scale: active ? 1.06 : 1 }}
                transition={{ type: 'spring', stiffness: 420, damping: 30 }}
              >
                <Icon size={18} />
              </motion.span>
              <span>{label}</span>
            </Link>
          );
        })}
      </nav>

      <AnnouncementSheet open={noticeOpen} onClose={() => setNoticeOpen(false)} />

      {(cmdMounted || cmdOpen) && <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} />}
    </div>
  );
}

export default function App() {
  useLayoutEffect(() => {
    document.documentElement.classList.remove('js-boot');
  }, []);

  return (
    <ErrorBoundary fallback={(p) => <CrashFallback {...p} fullPage />}>
      <MotionConfig reducedMotion="user">
        <QueryClientProvider client={queryClient}>
          <ThemeProvider>
            <BrowserRouter>
              <Shell />
            </BrowserRouter>
          </ThemeProvider>
        </QueryClientProvider>
      </MotionConfig>
    </ErrorBoundary>
  );
}
