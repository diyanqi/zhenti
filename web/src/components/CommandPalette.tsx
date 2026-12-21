import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, Search, X } from 'lucide-react';
import { api } from '../lib/api';
import { aggregateCourses, examLabel, type PaperItem } from '../lib/types';
import HighlightText from './HighlightText';

interface Props {
  open: boolean;
  onClose: () => void;
}

const scopes = [
  { id: 'all', label: '综合', placeholder: '搜课程、老师、试卷或年份…' },
  { id: 'paper', label: '真题', placeholder: '搜真题标题、课程或老师…' },
  { id: 'course', label: '课程', placeholder: '搜课程名称或课程代码…' },
] as const;

type Scope = (typeof scopes)[number]['id'];

type FlatItem =
  | { kind: 'paper'; key: string; title: string; sub: string; badge: string; href?: string; course?: string }
  | { kind: 'course'; key: string; title: string; sub: string; name: string };

export default function CommandPalette({ open, onClose }: Props) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [selection, setSelection] = useState<Scope | null>(null);
  const scope = selection ?? (pathname.startsWith('/course') ? 'course' : 'all');
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const [composing, setComposing] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (composing) return;
    const t = setTimeout(() => setDebounced(query.trim()), 160);
    return () => clearTimeout(t);
  }, [query, composing]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setDebounced('');
      setComposing(false);
      setSelection(null);
      setActiveIdx(0);
      return;
    }
    const previousFocus = document.activeElement;
    inputRef.current?.focus({ preventScroll: true });
    return () => {
      if (previousFocus instanceof HTMLElement) previousFocus.focus({ preventScroll: true });
    };
  }, [open]);

  const { data, isFetching, isError, refetch } = useQuery({
    queryKey: ['cmd-papers', debounced],
    queryFn: ({ signal }) => api.listPapers({ q: debounced, size: 24 }, { signal }),
    enabled: open,
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });

  const flatItems = useMemo<FlatItem[]>(() => {
    if (!data) return [];
    const list: FlatItem[] = [];
    const courses = aggregateCourses(data.items);
    if (scope !== 'course') {
      for (const p of data.items.slice(0, scope === 'paper' ? 12 : 6)) {
        list.push({
          kind: 'paper',
          key: `p-${p.id}`,
          title: p.title?.trim() || `${p.course} ${p.academic_year} ${examLabel(p.exam_type)}`,
          sub: `${p.course}${p.course_code ? ` · ${p.course_code}` : ''}${p.teacher ? ` · ${p.teacher}` : ''}`,
          badge: examLabel(p.exam_type),
          href: p.file_url,
          course: p.course,
        });
      }
    }
    if (scope !== 'paper') {
      for (const c of courses.slice(0, scope === 'course' ? 12 : 5)) {
        list.push({
          kind: 'course',
          key: `c-${c.name}`,
          name: c.name,
          title: c.name,
          sub: `${c.paperCount} 份真题${c.code ? ` · ${c.code}` : ''}`,
        });
      }
    }
    return list;
  }, [data, scope]);

  useEffect(() => {
    setActiveIdx(0);
  }, [scope, debounced, data]);

  function selectItem(item: FlatItem) {
    onClose();
    if (item.kind === 'paper') {
      if (item.course) navigate(`/course/${encodeURIComponent(item.course)}`);
    } else {
      navigate(`/course/${encodeURIComponent(item.name)}`);
    }
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.target !== inputRef.current) {
      return;
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!flatItems.length) return;
      const delta = e.key === 'ArrowDown' ? 1 : -1;
      setActiveIdx((activeIdx + delta + flatItems.length) % flatItems.length);
    } else if (e.key === 'Enter' && flatItems[activeIdx]) {
      e.preventDefault();
      selectItem(flatItems[activeIdx]);
    }
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="modal-backdrop command-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          onClick={onClose}
        >
          <motion.div
            className="modal-sheet command-sheet"
            role="dialog"
            aria-label="全局搜索"
            aria-modal="true"
            initial={{ opacity: 0, y: -12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.985 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={handleKeyDown}
          >
            <div className="command-field">
              <Search size={18} style={{ color: 'var(--ink-muted)', flexShrink: 0 }} />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActiveIdx(0);
                }}
                onCompositionStart={() => setComposing(true)}
                onCompositionEnd={(e) => {
                  setQuery(e.currentTarget.value);
                  setComposing(false);
                }}
                aria-label="输入搜索关键词"
                maxLength={60}
                placeholder={scopes.find((item) => item.id === scope)?.placeholder}
                style={{ flex: 1, minWidth: 0, border: 'none', background: 'transparent', fontSize: 16, outline: 'none' }}
              />
              {query && (
                <button
                  type="button"
                  className="icon-btn"
                  style={{ width: 28, height: 28 }}
                  onClick={() => {
                    setQuery('');
                    inputRef.current?.focus();
                  }}
                  aria-label="清空"
                >
                  <X size={14} />
                </button>
              )}
              <button type="button" className="command-close" onClick={onClose} aria-label="关闭搜索">
                <span className="kbd">ESC</span>
                <span className="command-cancel">取消</span>
              </button>
            </div>

            <div className="command-scopes" role="group" aria-label="搜索范围">
              {scopes.map(({ id, label }) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={scope === id}
                  onClick={() => {
                    setSelection(id);
                    inputRef.current?.focus({ preventScroll: true });
                  }}
                >
                  {label}
                  {scope === id && <motion.span layoutId="command-underline" transition={{ duration: 0.16 }} />}
                </button>
              ))}
            </div>

            <div className="command-list" data-scope={scope}>
              {flatItems.length === 0 && (
                <p className="command-message" role="status">
                  {isError && !data ? (
                    <>
                      检索失败，请稍后重试{' '}
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => void refetch()} disabled={isFetching}>
                        重试
                      </button>
                    </>
                  ) : !data ? (
                    '正在检索…'
                  ) : (
                    '没有匹配结果，试试其他关键词或搜索范围'
                  )}
                </p>
              )}

              {flatItems.map((item, idx) => {
                const prevKind = idx > 0 ? flatItems[idx - 1].kind : null;
                const showGroup = item.kind !== prevKind;
                return (
                  <div key={item.key} data-kind={item.kind}>
                    {showGroup && (
                      <div className="dropdown-group-label">{item.kind === 'paper' ? '真题' : '课程'}</div>
                    )}
                    <button
                      type="button"
                      className={`dropdown-item ${idx === activeIdx ? 'selected' : ''}`}
                      onMouseEnter={() => setActiveIdx(idx)}
                      onClick={() => selectItem(item)}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div className="dropdown-item-title">
                          <HighlightText text={item.title} query={debounced} />
                        </div>
                        <div className="dropdown-item-sub">{item.sub}</div>
                      </div>
                      {item.kind === 'paper' ? (
                        <span className="badge badge-neutral">{item.badge}</span>
                      ) : (
                        <ArrowRight size={14} style={{ color: 'var(--ink-muted)', flexShrink: 0 }} />
                      )}
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="command-footer">
              <span>↑↓ 选择 · Enter 直达</span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
