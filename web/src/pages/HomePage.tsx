import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion, useMotionTemplate, useMotionValue, useSpring } from 'motion/react';
import { ArrowUpRight, BookOpen, CalendarDays, FileText, Layers, Search, X } from 'lucide-react';
import { api } from '../lib/api';
import { usePageMeta } from '../lib/pageMeta';
import {
  aggregateCourses,
  EXAM_OPTIONS,
  examLabel,
  semesterLabel,
  type PaperItem,
} from '../lib/types';
import CourseGrid from '../components/CourseGrid';
import { HeroBrandLockup } from '../components/BrandMark';
import HeroHorizon from '../components/HeroHorizon';
import PaperCard from '../components/PaperCard';
import CustomSelect from '../components/CustomSelect';
import HighlightText from '../components/HighlightText';
import { CardGridSkeleton } from '../components/Skeletons';
import { ErrorState } from '../components/StateViews';

type DiscoverTab = 'latest' | 'final' | 'midterm' | 'courses';

type DropItem =
  | { kind: 'paper'; key: string; paper: PaperItem; title: string; sub: string }
  | { kind: 'course'; key: string; name: string; title: string; sub: string };

let lastDiscoverTab: DiscoverTab = 'latest';

function EmptyHint({ text }: { text: string }) {
  return (
    <div className="panel" style={{ textAlign: 'center', padding: '28px 16px', fontSize: 14, color: 'var(--ink-muted)' }}>
      {text}
    </div>
  );
}

function HomeSearchBox({
  urlQ,
  onSearch,
}: {
  urlQ: string;
  onSearch: (q: string) => void;
}) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [input, setInput] = useState(urlQ);
  const [debouncedQ, setDebouncedQ] = useState(urlQ);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(-1);
  const composingRef = useRef(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setInput(urlQ);
    setDebouncedQ(urlQ);
  }, [urlQ]);

  useEffect(() => {
    if (composingRef.current) return;
    const t = setTimeout(() => {
      setDebouncedQ(input.trim());
      setActiveIdx(-1);
    }, 150);
    return () => clearTimeout(t);
  }, [input]);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setDropdownOpen(false);
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const {
    data: suggest,
    isFetching: suggestLoading,
    isError: suggestError,
    error: suggestErr,
    refetch: refetchSuggest,
  } = useQuery({
    queryKey: ['suggest', debouncedQ],
    queryFn: ({ signal }) => api.listPapers({ q: debouncedQ, size: 12 }, { signal }),
    enabled: dropdownOpen && debouncedQ.length > 0,
    placeholderData: keepPreviousData,
    staleTime: 45 * 1000,
  });

  const flatItems = useMemo<DropItem[]>(() => {
    if (!suggest) return [];
    const list: DropItem[] = [];
    for (const c of aggregateCourses(suggest.items).slice(0, 4)) {
      list.push({
        kind: 'course',
        key: `c-${c.name}`,
        name: c.name,
        title: c.name,
        sub: `${c.paperCount} 份真题${c.code ? ` · ${c.code}` : ''}`,
      });
    }
    for (const p of suggest.items.slice(0, 6)) {
      list.push({
        kind: 'paper',
        key: `p-${p.id}`,
        paper: p,
        title: p.title?.trim() || `${p.course} ${p.academic_year} ${examLabel(p.exam_type)}`,
        sub: `${p.course}${p.teacher ? ` · ${p.teacher}` : ''} · ${p.academic_year} ${semesterLabel(p.semester)}`,
      });
    }
    return list;
  }, [suggest]);

  const groups = useMemo(() => {
    const indexed = flatItems.map((item, idx) => ({ item, idx }));
    return {
      courses: indexed.filter((x) => x.item.kind === 'course'),
      papers: indexed.filter((x) => x.item.kind === 'paper'),
    };
  }, [flatItems]);

  function pickDropItem(item: DropItem) {
    setDropdownOpen(false);
    if (item.kind === 'course') {
      navigate(`/course/${encodeURIComponent(item.name)}`);
    } else {
      navigate(`/course/${encodeURIComponent(item.paper.course)}`);
    }
  }

  function onInputKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing) return;
    if (!dropdownOpen || !debouncedQ) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      setDropdownOpen(false);
      setActiveIdx(-1);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (flatItems.length > 0) setActiveIdx((i) => (i + 1) % flatItems.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (flatItems.length > 0) setActiveIdx((i) => (i <= 0 ? flatItems.length - 1 : i - 1));
    } else if (e.key === 'Home') {
      e.preventDefault();
      if (flatItems.length > 0) setActiveIdx(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      if (flatItems.length > 0) setActiveIdx(flatItems.length - 1);
    } else if (e.key === 'Enter' && activeIdx >= 0 && flatItems[activeIdx]) {
      e.preventDefault();
      pickDropItem(flatItems[activeIdx]);
    }
  }

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (activeIdx >= 0 && flatItems[activeIdx]) {
      pickDropItem(flatItems[activeIdx]);
      return;
    }
    setDropdownOpen(false);
    onSearch(input.trim());
  }

  const showDropdown = dropdownOpen && debouncedQ.length > 0;

  return (
    <div
      className="super-search-wrap"
      ref={wrapRef}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropdownOpen(false);
      }}
    >
      <form className="super-search-box" onSubmit={onSubmit} role="search">
        <Search size={18} style={{ color: 'var(--ink-muted)', flexShrink: 0 }} />
        <input
          className="super-search-input"
          type="search"
          value={input}
          onFocus={() => setDropdownOpen(true)}
          onKeyDown={onInputKeyDown}
          onChange={(e) => {
            setInput(e.target.value);
            setDropdownOpen(true);
          }}
          onCompositionStart={() => {
            composingRef.current = true;
          }}
          onCompositionEnd={(e) => {
            composingRef.current = false;
            const val = (e.target as HTMLInputElement).value;
            setInput(val);
            setDebouncedQ(val.trim());
          }}
          placeholder="搜课程、老师或试卷…"
          aria-label="全局搜索课程、老师或试卷"
          autoComplete="off"
          spellCheck={false}
        />
        {input && (
          <button
            type="button"
            className="icon-btn"
            style={{ width: 30, height: 30, border: 'none', background: 'transparent' }}
            onClick={() => {
              setInput('');
              setDebouncedQ('');
              setActiveIdx(-1);
              if (urlQ) onSearch('');
            }}
            aria-label="清除搜索"
          >
            <X size={15} />
          </button>
        )}
        <button type="submit" className="btn btn-primary search-submit-btn">
          搜索
        </button>
      </form>

      <AnimatePresence>
        {showDropdown && (
          <motion.div
            className="search-dropdown"
            role="listbox"
            style={{ transformOrigin: 'top center' }}
            initial={{ opacity: 0, y: -6, scale: 0.986 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -5, scale: 0.988 }}
            transition={{ duration: 0.15, ease: [0.22, 1, 0.36, 1] }}
          >
            {flatItems.length === 0 && suggestError ? (
              <ErrorState compact error={suggestErr} onRetry={() => void refetchSuggest()} retrying={suggestLoading} />
            ) : suggestLoading && flatItems.length === 0 ? (
              <div style={{ padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 10 }}>
                {[0, 1, 2].map((i) => (
                  <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div className="skeleton" style={{ width: 88, height: 14, marginBottom: 6 }} />
                      <div className="skeleton" style={{ width: 150, height: 11 }} />
                    </div>
                  </div>
                ))}
              </div>
            ) : flatItems.length === 0 ? (
              <div style={{ padding: '18px 12px', textAlign: 'center', fontSize: 13.5, color: 'var(--ink-muted)' }}>
                暂未找到「{debouncedQ}」，按回车查看搜索结果
              </div>
            ) : (
              <>
                <div className="search-dropdown-body">
                  {groups.courses.length > 0 && (
                    <div className="dropdown-section">
                      <div className="dropdown-group-label">课程</div>
                      {groups.courses.map(({ item, idx }) => (
                        <button
                          key={item.key}
                          type="button"
                          role="option"
                          aria-selected={idx === activeIdx}
                          className={`dropdown-item ${idx === activeIdx ? 'selected' : ''}`}
                          onMouseEnter={() => setActiveIdx(idx)}
                          onClick={() => pickDropItem(item)}
                        >
                          <div style={{ minWidth: 0 }}>
                            <div className="dropdown-item-title">
                              <HighlightText text={item.title} query={debouncedQ} />
                            </div>
                            <div className="dropdown-item-sub">{item.sub}</div>
                          </div>
                          {idx === activeIdx ? (
                            <span className="dropdown-enter-kbd">↵</span>
                          ) : (
                            <ArrowUpRight size={14} style={{ color: 'var(--ink-muted)', flexShrink: 0 }} />
                          )}
                        </button>
                      ))}
                    </div>
                  )}

                  {groups.papers.length > 0 && (
                    <div className="dropdown-section">
                      <div className="dropdown-group-label">真题</div>
                      {groups.papers.map(({ item, idx }) => (
                        <button
                          key={item.key}
                          type="button"
                          role="option"
                          aria-selected={idx === activeIdx}
                          className={`dropdown-item ${idx === activeIdx ? 'selected' : ''}`}
                          onMouseEnter={() => setActiveIdx(idx)}
                          onClick={() => pickDropItem(item)}
                        >
                          <div style={{ minWidth: 0 }}>
                            <div className="dropdown-item-title">
                              <HighlightText text={item.title} query={debouncedQ} />
                            </div>
                            <div className="dropdown-item-sub">{item.sub}</div>
                          </div>
                          {idx === activeIdx ? (
                            <span className="dropdown-enter-kbd">↵</span>
                          ) : (
                            <ArrowUpRight size={14} style={{ color: 'var(--ink-muted)', flexShrink: 0 }} />
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="search-dropdown-foot">
                  <span>↑↓ 选择 · Enter 直达</span>
                  <span>按回车查看全部「{debouncedQ}」</span>
                </div>
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function sortPapers(items: PaperItem[], sort: string): PaperItem[] {
  if (sort === 'year_desc') return [...items].sort((a, b) => b.academic_year.localeCompare(a.academic_year));
  if (sort === 'type') {
    const order: Record<string, number> = { final: 0, midterm: 1, quiz: 2, other: 3 };
    return [...items].sort((a, b) => (order[a.exam_type] ?? 9) - (order[b.exam_type] ?? 9));
  }
  return items;
}

export default function HomePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  usePageMeta(
    '浙大真题库 · 浙江大学历年试卷与真题检索平台',
    '按课程、老师、考试类型与学年检索浙江大学历年期中、期末与测试真题，快速找到复习资料。',
    ['q', 'type', 'year', 'sort'].some((key) => searchParams.has(key))
  );

  const urlQ = searchParams.get('q') ?? '';
  const urlType = searchParams.get('type') ?? '';
  const urlYear = searchParams.get('year') ?? '';
  const urlSort = searchParams.get('sort') ?? 'relevance';

  const [discoverTab, setDiscoverTabState] = useState<DiscoverTab>(lastDiscoverTab);

  function selectDiscoverTab(tab: DiscoverTab) {
    lastDiscoverTab = tab;
    setDiscoverTabState(tab);
  }

  const rawX = useMotionValue(50);
  const rawY = useMotionValue(42);
  const smoothX = useSpring(rawX, { stiffness: 90, damping: 26, mass: 0.8 });
  const smoothY = useSpring(rawY, { stiffness: 90, damping: 26, mass: 0.8 });
  const spotlightBg = useMotionTemplate`radial-gradient(520px circle at ${smoothX}% ${smoothY}%, var(--accent-soft), transparent 72%)`;

  function onHeroPointerMove(e: React.PointerEvent<HTMLElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    rawX.set(((e.clientX - rect.left) / rect.width) * 100);
    rawY.set(((e.clientY - rect.top) / rect.height) * 100);
  }

  const {
    data: overview,
    isError: overviewIsError,
    error: overviewError,
    isFetching: overviewFetching,
    refetch: refetchOverview,
  } = useQuery({
    queryKey: ['overview'],
    queryFn: ({ signal }) => api.listPapers({ size: 100 }, { signal }),
    staleTime: 60 * 1000,
  });

  const overviewPapers = overview?.items ?? [];
  const courses = useMemo(() => aggregateCourses(overviewPapers), [overviewPapers]);
  const years = useMemo(
    () => [...new Set(overviewPapers.map((p) => p.academic_year))].filter(Boolean).sort((a, b) => b.localeCompare(a)),
    [overviewPapers]
  );

  const isFiltering = Boolean(urlQ || urlType || urlYear || urlSort !== 'relevance');

  const {
    data: searchList,
    isError: searchIsError,
    error: searchError,
    isFetching: searchFetching,
    isPlaceholderData: searchIsPlaceholder,
    refetch: refetchSearch,
  } = useQuery({
    queryKey: ['papers', urlQ, urlType, urlYear],
    queryFn: ({ signal }) =>
      api.listPapers({ q: urlQ, type: urlType, year: urlYear, size: 48 }, { signal }),
    enabled: isFiltering,
    placeholderData: keepPreviousData,
    staleTime: 45 * 1000,
  });

  const visibleSearch = useMemo(
    () => sortPapers(searchList?.items ?? [], urlSort),
    [searchList, urlSort]
  );

  function applySearch(next: { q?: string; type?: string; year?: string; sort?: string }) {
    const sp = new URLSearchParams(searchParams);
    const setOrDel = (k: string, v: string | undefined) => {
      if (v === undefined) return;
      const str = String(v).trim();
      if (!str || str === 'relevance') sp.delete(k);
      else sp.set(k, str);
    };
    setOrDel('q', next.q);
    setOrDel('type', next.type);
    setOrDel('year', next.year);
    setOrDel('sort', next.sort);
    setSearchParams(sp);
  }

  return (
    <div className="home-root">
      <section
        className={`hero-stage ${isFiltering ? 'hero-compact' : 'hero-landing'}`}
        onPointerMove={!isFiltering ? onHeroPointerMove : undefined}
      >
        {!isFiltering && <motion.div className="hero-spotlight" style={{ background: spotlightBg }} aria-hidden="true" />}
        <div className="container hero-content">
          {!isFiltering && <HeroBrandLockup />}

          <HomeSearchBox urlQ={urlQ} onSearch={(q) => applySearch({ q })} />

          {!isFiltering && courses.length > 0 && (
            <div className="recent-strip">
              <span className="recent-strip-label">热门课程</span>
              {courses.slice(0, 6).map((c) => (
                <Link
                  key={c.name}
                  to={`/course/${encodeURIComponent(c.name)}`}
                  className="chip"
                  style={{ height: 28, padding: '0 11px', fontSize: 12 }}
                >
                  {c.name}
                </Link>
              ))}
            </div>
          )}
        </div>

        {!isFiltering && (
          <HeroHorizon
            label="探索真题与课程"
            stats={[
              { label: '真题', value: overview?.total },
              { label: '课程', value: courses.length },
            ]}
          />
        )}
      </section>

      <div className="container">
        {isFiltering ? (
          <section style={{ marginTop: 10 }}>
            <div className="filter-bar">
              <div className="filter-bar-scroll">
                {urlQ && (
                  <button type="button" className="chip active filter-query" onClick={() => applySearch({ q: '' })}>
                    {urlQ} <X size={12} />
                  </button>
                )}
                <CustomSelect
                  className="filter-select filter-select-college"
                  value={urlType}
                  placeholder="全部类型"
                  ariaLabel="按考试类型筛选"
                  options={EXAM_OPTIONS}
                  onChange={(v) => applySearch({ type: v })}
                />
                <CustomSelect
                  className="filter-select filter-select-college"
                  value={urlYear}
                  placeholder="全部学年"
                  searchable
                  ariaLabel="按学年筛选"
                  options={[
                    { value: '', label: '全部学年' },
                    ...years.map((y) => ({ value: y, label: y })),
                  ]}
                  onChange={(v) => applySearch({ year: v })}
                />
                <CustomSelect
                  className="filter-select filter-select-sort"
                  value={urlSort}
                  placeholder="最新发布"
                  highlightWhenSet={urlSort !== 'relevance'}
                  ariaLabel="排序方式"
                  options={[
                    { value: 'relevance', label: '最新发布' },
                    { value: 'year_desc', label: '学年最新' },
                    { value: 'type', label: '按考试类型' },
                  ]}
                  onChange={(v) => applySearch({ sort: v })}
                />
                <button type="button" className="chip" onClick={() => setSearchParams({})}>
                  重置
                </button>
              </div>
            </div>

            {searchList ? (
              visibleSearch.length > 0 ? (
                <div
                  className={`card-grid${searchFetching && searchIsPlaceholder ? ' is-refreshing' : ''}`}
                  aria-busy={searchFetching && searchIsPlaceholder}
                >
                  {visibleSearch.map((p) => (
                    <PaperCard key={p.id} paper={p} />
                  ))}
                </div>
              ) : (
                <div
                  className={`panel${searchFetching && searchIsPlaceholder ? ' is-refreshing' : ''}`}
                  style={{ textAlign: 'center', padding: '40px 20px' }}
                >
                  <p style={{ fontSize: 15.5, fontWeight: 600, margin: '0 0 14px' }}>没有找到匹配的真题</p>
                  <button type="button" className="btn btn-ghost" onClick={() => setSearchParams({})}>
                    清除全部筛选
                  </button>
                </div>
              )
            ) : searchIsError ? (
              <div className="panel">
                <ErrorState error={searchError} onRetry={() => void refetchSearch()} retrying={searchFetching} />
              </div>
            ) : (
              <CardGridSkeleton />
            )}
          </section>
        ) : (
          <section id="discover" className="discover-section">
            <div className="discover-bar">
              <div className="discover-tabs-scroll">
                <div className="discover-tabs-pill">
                  {(
                    [
                      { id: 'latest', label: '最新真题', icon: FileText },
                      { id: 'final', label: '期末试卷', icon: Layers },
                      { id: 'midterm', label: '期中试卷', icon: CalendarDays },
                      { id: 'courses', label: '课程目录', icon: BookOpen },
                    ] as const
                  ).map(({ id, label, icon: Icon }) => {
                    const active = discoverTab === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        className={`nav-pill nav-pill-spring ${active ? 'active' : ''}`}
                        aria-pressed={active}
                        onClick={() => selectDiscoverTab(id)}
                      >
                        {active && (
                          <motion.span
                            layoutId="discover-tab-indicator"
                            className="nav-pill-bg"
                            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                          />
                        )}
                        <span className="nav-pill-inner">
                          <Icon size={13.5} /> {label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div key={discoverTab} className="tab-enter">
              {!overview ? (
                overviewIsError ? (
                  <div className="panel">
                    <ErrorState
                      error={overviewError}
                      onRetry={() => void refetchOverview()}
                      retrying={overviewFetching}
                    />
                  </div>
                ) : (
                  <CardGridSkeleton />
                )
              ) : discoverTab === 'latest' ? (
                overviewPapers.length > 0 ? (
                  <div className="card-grid">
                    {overviewPapers.slice(0, 12).map((p) => (
                      <PaperCard key={p.id} paper={p} />
                    ))}
                  </div>
                ) : (
                  <EmptyHint text="暂无真题数据" />
                )
              ) : discoverTab === 'final' || discoverTab === 'midterm' ? (
                overviewPapers.some((p) => p.exam_type === discoverTab) ? (
                  <div className="card-grid">
                    {overviewPapers
                      .filter((p) => p.exam_type === discoverTab)
                      .slice(0, 12)
                      .map((p) => (
                        <PaperCard key={p.id} paper={p} />
                      ))}
                  </div>
                ) : (
                  <EmptyHint text={discoverTab === 'final' ? '暂无期末试卷' : '暂无期中试卷'} />
                )
              ) : courses.length > 0 ? (
                <CourseGrid courses={courses} />
              ) : (
                <EmptyHint text="暂无课程数据" />
              )}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
