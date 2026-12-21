import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Download, FileText, MessageSquare, Star } from 'lucide-react';
import { api } from '../lib/api';
import { usePageMeta } from '../lib/pageMeta';
import { examLabel, semesterLabel } from '../lib/types';
import VoteButtons from '../components/VoteButtons';
import { ErrorState } from '../components/StateViews';

function Stars({ value, onPick, disabled }: { value: number; onPick?: (n: number) => void; disabled?: boolean }) {
  return (
    <span className="star-row" role="group" aria-label="考试评分">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          className={`star-btn${n <= value ? ' filled' : ''}`}
          onClick={() => onPick?.(n)}
          disabled={disabled || !onPick}
          aria-label={`${n} 星`}
        >
          <Star size={20} fill={n <= value ? 'currentColor' : 'none'} />
        </button>
      ))}
    </span>
  );
}

export default function PaperPage() {
  const { id = '' } = useParams();
  const qc = useQueryClient();
  const [comment, setComment] = useState('');

  const { data: me } = useQuery({ queryKey: ['me'], queryFn: api.getMe, staleTime: 60_000 });
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['paper', id],
    queryFn: ({ signal }) => api.getPaper(id, { signal }),
    enabled: Boolean(id),
  });
  const paper = data?.paper;
  const examId = paper?.exam_id ?? '';

  const { data: exam } = useQuery({
    queryKey: ['exam', examId],
    queryFn: ({ signal }) => api.getExam(examId, { signal }),
    enabled: Boolean(examId),
    staleTime: 30_000,
  });
  const { data: comments } = useQuery({
    queryKey: ['exam-comments', examId],
    queryFn: ({ signal }) => api.listExamComments(examId, 1, 50, { signal }),
    enabled: Boolean(examId),
    staleTime: 15_000,
  });

  usePageMeta(
    paper ? `${paper.title?.trim() || `${paper.course} ${paper.academic_year} ${examLabel(paper.exam_type)}`} · 查试卷` : '试卷详情 · 查试卷',
    paper ? `${paper.course} ${paper.academic_year} ${examLabel(paper.exam_type)} 试卷，查看版本信息、评分与评论。` : '试卷详情、评分与评论'
  );

  const rate = useMutation({
    mutationFn: (score: number) => api.rateExam(examId, score),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['exam', examId] });
    },
  });
  const postComment = useMutation({
    mutationFn: (content: string) => api.postExamComment(examId, content),
    onSuccess: () => {
      setComment('');
      void qc.invalidateQueries({ queryKey: ['exam-comments', examId] });
      void qc.invalidateQueries({ queryKey: ['exam', examId] });
    },
  });

  if (isLoading) {
    return (
      <div className="container" style={{ paddingBlock: 24 }}>
        <div className="skeleton" style={{ height: 160, borderRadius: 16 }} />
      </div>
    );
  }
  if (error || !paper) {
    return (
      <div className="container" style={{ paddingBlock: 24 }}>
        {error ? <ErrorState error={error} onRetry={() => void refetch()} retrying={isFetching} /> : <div className="panel">试卷不存在</div>}
      </div>
    );
  }

  function requireLogin(): boolean {
    if (me) return true;
    window.location.href = api.authLoginUrl();
    return false;
  }

  const title = paper.title?.trim() || `${paper.course} ${paper.academic_year} ${examLabel(paper.exam_type)}`;

  return (
    <div className="container paper-page">
      <Link to={`/course/${encodeURIComponent(paper.course)}`} className="btn btn-ghost btn-sm" style={{ marginBottom: 12 }}>
        <ArrowLeft size={14} /> 返回 {paper.course}
      </Link>

      <div className="panel paper-detail-panel">
        <div className="paper-detail-head">
          <div style={{ minWidth: 0 }}>
            <h1 className="section-title" style={{ fontSize: 20 }}>{title}</h1>
            <div className="paper-detail-sub">
              <span>{paper.course}</span>
              {paper.course_code && <><span>·</span><span>{paper.course_code}</span></>}
              {paper.teacher && <><span>·</span><span>{paper.teacher}</span></>}
              <span>·</span><span>{paper.academic_year} {semesterLabel(paper.semester)}</span>
              <span>·</span><span>{examLabel(paper.exam_type)}</span>
            </div>
          </div>
          <a className="btn btn-primary btn-sm" href={paper.file_url} target="_blank" rel="noopener noreferrer">
            <Download size={14} /> 查看/下载试卷
          </a>
        </div>

        <div className="paper-meta-grid">
          <div><span className="meta-label">文件类型</span><span>{paper.file_type || 'other'}</span></div>
          <div><span className="meta-label">是否格式化</span><span>{paper.is_formatted ? '已格式化' : '未格式化'}</span></div>
          <div><span className="meta-label">AI 生成</span><span>{paper.ai_generated ? '是' : '否'}</span></div>
          <div>
            <span className="meta-label">作者</span>
            <span>{paper.author || '未知'}</span>
          </div>
          <div>
            <span className="meta-label">出处</span>
            {paper.source_url ? (
              <a href={paper.source_url} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--accent)', wordBreak: 'break-all' }}>{paper.source_url}</a>
            ) : <span>未知</span>}
          </div>
        </div>

        <div className="paper-detail-votes">
          <span className="meta-label">这份试卷是否有用</span>
          <VoteButtons paperId={paper.id} />
        </div>
      </div>

      {examId && (
        <div className="panel paper-exam-panel">
          <div className="paper-exam-head">
            <div>
              <h2 className="section-title" style={{ fontSize: 16 }}>这场考试（{paper.academic_year} {semesterLabel(paper.semester)} {examLabel(paper.exam_type)}）</h2>
              <p className="paper-exam-hint">同一场考试的不同回忆版、拍照版都会归到这里。</p>
            </div>
            <div className="exam-rating-box">
              <div className="exam-rating-score">
                {exam?.rating.average != null ? exam.rating.average.toFixed(1) : '—'}
                <span>/ 5</span>
              </div>
              <Stars
                value={exam?.rating.my_rating || Math.round(exam?.rating.average ?? 0)}
                onPick={(score) => {
                  if (!requireLogin()) return;
                  rate.mutate(score);
                }}
                disabled={rate.isPending}
              />
              <span className="exam-rating-count">{exam?.rating.count ?? 0} 人评分</span>
            </div>
          </div>

          <div className="comments-block">
            <div className="comments-head">
              <MessageSquare size={16} /> <span>评论 {comments?.total ?? 0}</span>
            </div>
            {me ? (
              <form
                className="comment-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!comment.trim()) return;
                  postComment.mutate(comment.trim());
                }}
              >
                <textarea
                  className="comment-input"
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="分享你的考试回忆、重点或对试卷的评价…"
                  maxLength={2000}
                  rows={3}
                />
                <div className="comment-form-foot">
                  {postComment.isError && <span style={{ color: 'var(--red)', fontSize: 12 }}>发布失败，请重试</span>}
                  <button type="submit" className="btn btn-primary btn-sm" disabled={postComment.isPending || !comment.trim()}>
                    {postComment.isPending ? '发布中…' : '发布评论'}
                  </button>
                </div>
              </form>
            ) : (
              <div className="comment-login-hint">
                <a href={api.authLoginUrl()} style={{ color: 'var(--accent)', fontWeight: 600 }}>登录</a> 后参与评分与评论
              </div>
            )}

            <div className="comment-list">
              {(comments?.items ?? []).map((c) => (
                <div key={c.id} className="comment-item">
                  <div className="comment-item-head">
                    {c.avatar_url ? (
                      <img className="comment-avatar" src={c.avatar_url} alt="" referrerPolicy="no-referrer" />
                    ) : (
                      <span className="comment-avatar comment-avatar-fallback">{(c.display_name || c.author || '?').slice(0, 1)}</span>
                    )}
                    <span className="comment-author">{c.display_name || c.author || '用户'}</span>
                    {c.author && c.display_name && c.author !== c.display_name && <span className="comment-username">@{c.author}</span>}
                    <span className="comment-time">{new Date(c.created_at).toLocaleString('zh-CN')}</span>
                  </div>
                  <div className="comment-content">{c.content}</div>
                </div>
              ))}
              {comments && comments.items.length === 0 && <div className="comment-empty">还没有评论，来写第一条吧。</div>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
