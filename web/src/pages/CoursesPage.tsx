import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { AnimatePresence, motion, useMotionTemplate, useMotionValue, useSpring } from 'motion/react';
import { Download, Search, X } from 'lucide-react';
import { api } from '../lib/api';
import { usePageMeta } from '../lib/pageMeta';
import {
  aggregateCourses,
  examLabel,
  semesterLabel,
  type PaperItem,
} from '../lib/types';
import { HeroBrandLockup } from '../components/BrandMark';
import CourseGrid from '../components/CourseGrid';
import HeroHorizon from '../components/HeroHorizon';
import HighlightText from '../components/HighlightText';
import { CourseGridSkeleton } from '../components/Skeletons';
import { ErrorState } from '../components/StateViews';
import VoteButtons from '../components/VoteButtons';

type RowSort = 'year' | 'type' | 'date';

const TYPE_ORDER: Record<string, number> = { final: 0, midterm: 1, quiz: 2, other: 3 };

function sortRows(items: PaperItem[], sort: RowSort): PaperItem[] {
  if (sort === 'type') return [...items].sort((a, b) => (TYPE_ORDER[a.exam_type] ?? 9) - (TYPE_ORDER[b.exam_type] ?? 9));
  if (sort === 'date') {
    return [...items].sort((a, b) => (b.exam_date ?? '').localeCompare(a.exam_date ?? ''));
  }
  return [...items].sort(
    (a, b) => b.academic_year.localeCompare(a.academic_year) || (TYPE_ORDER[a.exam_type] ?? 9) - (TYPE_ORDER[b.exam_type] ?? 9)
  );
}

export default function CoursesPage() {
  const { name: paramName } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const wrapRef = useRef<HTMLDivElement>(null);

  const selectedCourse = (paramName || searchParams.get('course') || '').trim();
  const [query, setQuery] = useState(selectedCourse);
  const [debounced, setDebounced] = useState(selectedCourse);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(-1);
  const [rowSort, setRowSort] = useState<RowSort>('year');
  const [composing, setComposing] = useState(false);

  const rawX = useMotionValue(50);
  const rawY = useMotionValue(42);
  const smoothX = useSpring(rawX, { stiffness: 90, damping: 26, mass: 0.8 });
  const smoothY = useSpring(rawY, { stiffness: 90, damping: 26, mass: 0.8 });
  const spotlightBg = useMotionTemplate`radial-gradient(540px circle at ${smoothX}% ${smoothY}%, var(--accent-soft), transparent 72%)`;

  useEffect(() => {
    setQuery(selectedCourse);
    setDebounced(selectedCourse);
    setDropdownOpen(false);
    setActiveIdx(-1);
  }, [selectedCourse]);

  useEffect(() => {
    if (composing) return;
    const t = setTimeout(() => {
      setDebounced(query.trim());
      setActiveIdx(-1);
    }, 150);
    return () => clearTimeout(t);
  }, [query, composing]);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setDropdownOpen(false);
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const { data: overview } = useQuery({
    queryKey: ['overview'],
    queryFn: ({ signal }) => api.listPapers({ size: 100 }, { signal }),
    staleTime: 60 * 1000,
  });

  const { data: suggestData, isFetching: suggestLoading } = useQuery({
    queryKey: ['courses-suggest', debounced],
    queryFn: ({ signal }) => api.listPapers({ q: debounced, size: 40 }, { signal }),
    enabled: dropdownOpen && debounced.length > 0,
    placeholderData: keepPreviousData,
    staleTime: 60 * 1000,
  });

  const courseSuggestList = useMemo(
    () => aggregateCourses(suggestData?.items ?? []),
    [suggestData]
  );

  const allCourses = useMemo(() => aggregateCourses(overview?.items ?? []), [overview]);

  function onInputKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing) return;
    if (!dropdownOpen || !debounced) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      setDropdownOpen(false);
      setActiveIdx(-1);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (courseSuggestList.length > 0) setActiveIdx((i) => (i + 1) % courseSuggestList.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (courseSuggestList.length > 0) setActiveIdx((i) => (i <= 0 ? courseSuggestList.length - 1 : i - 1));
    } else if (e.key === 'Enter' && activeIdx >= 0 && courseSuggestList[activeIdx]) {
      e.preventDefault();
      setDropdownOpen(false);
      navigate(`/course/${encodeURIComponent(courseSuggestList[activeIdx].name)}`);
    }
  }

  const {
    data: detail,
    isLoading: detailLoading,
    error: detailError,
    isFetching: detailFetching,
    refetch: refetchDetail,
  } = useQuery({
    queryKey: ['course', selectedCourse],
    queryFn: ({ signal }) => api.listPapers({ q: selectedCourse, size: 100 }, { signal }),
    enabled: Boolean(selectedCourse),
    staleTime: 60 * 1000,
  });

  const displayCourse = selectedCourse;
  usePageMeta(
    displayCourse ? `${displayCourse} 真题与试卷 · 浙江大学 · 查试卷` : '浙江大学课程真题查询 · 查试卷',
    displayCourse ? `查看浙江大学《${displayCourse}》历年期中、期末与测试真题，支持按学年和考试类型整理。` : '按课程查询浙江大学历年真题，快速找到复习资料。'
  );

  const rows = useMemo(() => {
    const items = detail?.items ?? [];
    return sortRows(
      items.filter((p) => p.course.trim() === selectedCourse.trim()),
      rowSort
    );
  }, [detail, selectedCourse, rowSort]);

  function onHeroPointerMove(e: React.PointerEvent<HTMLElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    rawX.set(((e.clientX - rect.left) / rect.width) * 100);
    rawY.set(((e.clientY - rect.top) / rect.height) * 100);
  }

  return (
    <div className="home-root">
      <section
        className={`hero-stage ${selectedCourse ? 'hero-compact' : 'hero-landing'}`}
        onPointerMove={!selectedCourse ? onHeroPointerMove : undefined}
      >
        {!selectedCourse && (
          <motion.div className="hero-spotlight" style={{ background: spotlightBg }} aria-hidden="true" />
        )}
        <div className="container hero-content">
          {!selectedCourse && <HeroBrandLockup title="查课程" />}

          <div
            className="super-search-wrap"
            ref={wrapRef}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropdownOpen(false);
            }}
          >
            <form
              className="super-search-box"
              onSubmit={(e) => {
                e.preventDefault();
                if (activeIdx >= 0 && courseSuggestList[activeIdx]) {
                  setDropdownOpen(false);
                  navigate(`/course/${encodeURIComponent(courseSuggestList[activeIdx].name)}`);
                  return;
                }
                setDropdownOpen(false);
                if (query.trim()) navigate(`/course/${encodeURIComponent(query.trim())}`);
              }}
            >
              <Search size={18} style={{ color: 'var(--ink-muted)', flexShrink: 0 }} />
              <input
                className="super-search-input"
                type="search"
                value={query}
                onFocus={() => setDropdownOpen(true)}
                onKeyDown={onInputKeyDown}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setDropdownOpen(true);
                }}
                onCompositionStart={() => setComposing(true)}
                onCompositionEnd={(e) => {
                  setQuery(e.currentTarget.value);
                  setComposing(false);
                }}
                placeholder="搜课程，如微积分…"
                aria-label="搜索课程真题"
                autoComplete="off"
                spellCheck={false}
              />
              {query && (
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="清除搜索"
                  style={{ width: 30, height: 30, border: 'none', background: 'transparent' }}
                  onClick={() => {
                    setQuery('');
                    setDebounced('');
                    setDropdownOpen(false);
                    setActiveIdx(-1);
                    navigate('/course');
                  }}
                >
                  <X size={15} />
                </button>
              )}
              <button type="submit" className="btn btn-primary search-submit-btn">
                查课程
              </button>
            </form>

            <AnimatePresence>
              {dropdownOpen && debounced && (
                <motion.div
                  className="search-dropdown"
                  role="listbox"
                  style={{ transformOrigin: 'top center' }}
                  initial={{ opacity: 0, y: -6, scale: 0.986 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -5, scale: 0.988 }}
                  transition={{ duration: 0.15, ease: [0.22, 1, 0.36, 1] }}
                >
                  {suggestLoading && courseSuggestList.length === 0 ? (
                    <div style={{ padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 10 }}>
                      {[0, 1, 2].map((i) => (
                        <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <div className="skeleton" style={{ width: 150, height: 14 }} />
                          <div className="skeleton" style={{ width: 64, height: 14 }} />
                        </div>
                      ))}
                    </div>
                  ) : courseSuggestList.length > 0 ? (
                    <>
                      <div className="search-dropdown-body">
                        <div className="dropdown-group-label">匹配课程</div>
                        {courseSuggestList.map((c, idx) => (
                          <button
                            key={c.name}
                            type="button"
                            role="option"
                            aria-selected={idx === activeIdx}
                            className={`dropdown-item ${idx === activeIdx ? 'selected' : ''}`}
                            onMouseEnter={() => setActiveIdx(idx)}
                            onClick={() => {
                              setDropdownOpen(false);
                              navigate(`/course/${encodeURIComponent(c.name)}`);
                            }}
                          >
                            <div className="dropdown-item-title" style={{ minWidth: 0 }}>
                              <HighlightText text={c.name} query={debounced} />
                            </div>
                            <span className="tabular" style={{ fontSize: 12, color: 'var(--ink-muted)', flexShrink: 0, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                              {idx === activeIdx && <span className="dropdown-enter-kbd">↵</span>}
                              {c.code ? `${c.code} · ` : ''}{c.paperCount} 份真题
                            </span>
                          </button>
                        ))}
                      </div>
                      <div className="search-dropdown-foot">
                        <span>↑↓ 选择 · Enter 直达</span>
                        <span>共匹配 {courseSuggestList.length} 门课程</span>
                      </div>
                    </>
                  ) : (
                    <div style={{ padding: '16px 12px', textAlign: 'center', fontSize: 13, color: 'var(--ink-muted)' }}>
                      按回车直接查询「{debounced}」的真题
                    </div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {!selectedCourse && allCourses.length > 0 && (
            <div className="recent-strip">
              <span className="recent-strip-label">热门课程</span>
              {allCourses.slice(0, 6).map((c) => (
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
        {!selectedCourse && <HeroHorizon label="探索热门课程真题" />}
      </section>

      {selectedCourse ? (
        <section className="container">
          <div className="panel" style={{ marginTop: 8 }}>
            <div className="course-detail-head">
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, minWidth: 0, flexWrap: 'wrap' }}>
                <h1 className="section-title" style={{ fontSize: 18 }}>
                  {displayCourse}
                </h1>
                {detail && (
                  <span className="tabular" style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>
                    {rows.length} 份真题
                  </span>
                )}
              </div>

              <div className="course-detail-controls">
                <div className="discover-tabs-pill compact-tabs">
                  {(
                    [
                      { id: 'year', label: '学年' },
                      { id: 'type', label: '类型' },
                      { id: 'date', label: '考试日期' },
                    ] as const
                  ).map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      className={`nav-pill ${rowSort === s.id ? 'active' : ''}`}
                      aria-pressed={rowSort === s.id}
                      onClick={() => setRowSort(s.id)}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate('/')}>
                  返回首页
                </button>
              </div>
            </div>

            {detailLoading ? (
              <div aria-busy="true" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="skeleton" style={{ height: 54, borderRadius: 12 }} />
                ))}
              </div>
            ) : detailError ? (
              <ErrorState error={detailError} onRetry={() => void refetchDetail()} retrying={detailFetching} />
            ) : rows.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '36px 16px' }}>
                <p style={{ margin: '0 0 14px', color: 'var(--ink-muted)' }}>暂无该课程的真题记录。</p>
                <button type="button" className="btn btn-ghost" onClick={() => navigate('/')}>
                  去搜索其他真题
                </button>
              </div>
            ) : (
              <div className="gpa-list">
                {rows.map((p, idx) => (
                  <div className="gpa-row" key={p.id}>
                    <span className={`rank-num ${idx < 3 ? 'top' : ''}`}>{idx + 1}</span>

                    <Link to={`/paper/${encodeURIComponent(p.id)}`} className="gpa-row-info">
                      <div className="gpa-row-title">
                        <span className="gpa-row-teacher">
                          {p.title?.trim() || `${p.course} ${p.academic_year} ${examLabel(p.exam_type)}`}
                        </span>
                        {p.teacher && <span className="gpa-row-college">{p.teacher}</span>}
                      </div>
                      <div className="gpa-row-meta">
                        <span className="tabular">{p.course_code || p.course}</span>
                        <span>{p.exam_date ? `考试 ${new Date(p.exam_date).toLocaleDateString('zh-CN')}` : '日期未知'}</span>
                        {(p.author || p.source_url) && (
                          <span>{p.author ? `@${p.author}` : 'CC98'} · {p.file_type || 'other'}</span>
                        )}
                      </div>
                    </Link>

                    <div className="gpa-row-score">
                      <span className="badge badge-neutral">{examLabel(p.exam_type)}</span>
                    </div>

                    <div className="gpa-row-gpa">
                      <div className="gpa-row-gpa-val tabular">{p.academic_year}</div>
                      <div className="gpa-row-gpa-std">{semesterLabel(p.semester)}</div>
                    </div>

                    <VoteButtons paperId={p.id} compact />

                    <a className="icon-btn" style={{ width: 32, height: 32 }} href={p.file_url} target="_blank" rel="noopener noreferrer" aria-label="下载试卷">
                      <Download size={14} />
                    </a>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      ) : (
        <section id="discover" className="container discover-section">
          <div className="section-header" style={{ marginBottom: 14 }}>
            <h2 className="section-title">热门课程真题</h2>
          </div>

          {overview ? (
            <CourseGrid courses={allCourses} />
          ) : (
            <CourseGridSkeleton />
          )}
        </section>
      )}
    </div>
  );
}
