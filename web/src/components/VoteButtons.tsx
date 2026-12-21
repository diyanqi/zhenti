import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ThumbsDown, ThumbsUp } from 'lucide-react';
import { api } from '../lib/api';

export default function VoteButtons({ paperId, compact = false }: { paperId: string; compact?: boolean }) {
  const qc = useQueryClient();
  const { data: me } = useQuery({ queryKey: ['me'], queryFn: api.getMe, staleTime: 60_000 });
  const { data: vote } = useQuery({
    queryKey: ['paper-vote', paperId],
    queryFn: () => api.getPaperVote(paperId),
    staleTime: 30_000,
  });
  const mutation = useMutation({
    mutationFn: (value: 1 | -1 | 0) => api.votePaper(paperId, value),
    onSuccess: (next) => qc.setQueryData(['paper-vote', paperId], next),
  });

  function cast(value: 1 | -1) {
    if (!me) {
      window.location.href = api.authLoginUrl();
      return;
    }
    const current = vote?.my_vote ?? 0;
    mutation.mutate(current === value ? 0 : value);
  }

  const my = vote?.my_vote ?? 0;
  return (
    <span className={`vote-group${compact ? ' vote-group-compact' : ''}`}>
      <button
        type="button"
        className={`vote-btn${my === 1 ? ' active-up' : ''}`}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          cast(1);
        }}
        disabled={mutation.isPending}
        title={me ? '赞' : '登录后赞'}
        aria-label="赞"
      >
        <ThumbsUp size={compact ? 12 : 14} />
        <span>{vote?.likes ?? 0}</span>
      </button>
      <button
        type="button"
        className={`vote-btn${my === -1 ? ' active-down' : ''}`}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          cast(-1);
        }}
        disabled={mutation.isPending}
        title={me ? '踩' : '登录后踩'}
        aria-label="踩"
      >
        <ThumbsDown size={compact ? 12 : 14} />
        <span>{vote?.dislikes ?? 0}</span>
      </button>
    </span>
  );
}
