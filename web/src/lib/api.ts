import { ApiError } from './errors';
import type { CommentListResult, ExamInfo, ExamRating, PaperItem, PaperListResult, PaperQuery, VoteSummary } from './types';

export { ApiError, describeError, isNotFound } from './errors';

const READ_TIMEOUT_MS = 15_000;
export const API_BASE = (import.meta.env.VITE_API_BASE || '').replace(/\/$/, '');

export type Me = {
  ID: string;
  Username: string;
  DisplayName: string;
  AvatarURL: string;
  Role: string;
};

function statusMessage(status: number): string {
  if (status === 400) return '请求参数有误';
  if (status === 404) return '请求的内容不存在';
  if (status === 408) return '请求超时，请稍后重试';
  if (status === 429) return '请求过于频繁，请稍后再试';
  if (status >= 500) return '服务器开小差了，请稍后重试';
  return `请求失败（${status}）`;
}

type RequestOptions = RequestInit & { timeoutMs?: number };
export type ReadOptions = { signal?: AbortSignal };

async function request<T>(path: string, init: RequestOptions = {}): Promise<T> {
  const { timeoutMs = READ_TIMEOUT_MS, signal: outer, ...rest } = init;
  const headers = new Headers(rest.headers);
  headers.set('Accept', 'application/json');

  const controller = new AbortController();
  let timedOut = false;
  const timer = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const forwardAbort = () => controller.abort(outer?.reason);
  if (outer) {
    if (outer.aborted) forwardAbort();
    else outer.addEventListener('abort', forwardAbort, { once: true });
  }

  let res: Response;
  let text: string;
  try {
    res = await fetch(`${API_BASE}${path}`, { ...rest, headers, credentials: 'include', signal: controller.signal });
    text = await res.text();
  } catch (err) {
    if (outer?.aborted) throw err;
    if (timedOut) throw new ApiError('请求超时，请稍后重试', 0, 'timeout');
    throw new ApiError('网络连接异常，请检查网络后重试', 0, 'network_error');
  } finally {
    window.clearTimeout(timer);
    outer?.removeEventListener('abort', forwardAbort);
  }

  let data: unknown;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = undefined;
    }
  }
  const obj = data !== null && typeof data === 'object' ? (data as Record<string, unknown>) : null;

  if (!res.ok) {
    const msg = typeof obj?.error === 'string' && obj.error.trim() ? obj.error : statusMessage(res.status);
    const code = typeof obj?.code === 'string' ? obj.code : 'http_error';
    throw new ApiError(msg, res.status, code);
  }
  if (!text) return {} as T;
  if (obj === null) throw new ApiError('服务器返回了无法识别的数据，请稍后重试', res.status, 'bad_response');
  return obj as T;
}

function qs(params: Record<string, string | number | undefined | null>): string {
  const sp = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    sp.set(key, String(value));
  }
  return sp.toString();
}

function normalizePaperList(res: PaperListResult): PaperListResult {
  return {
    items: Array.isArray(res.items) ? res.items : [],
    page: res.page ?? 1,
    size: res.size ?? 20,
    total: res.total ?? 0,
    pages: res.pages ?? 0,
  };
}

export const api = {
  listPapers: async (params: PaperQuery = {}, opts?: ReadOptions) =>
    normalizePaperList(await request<PaperListResult>(`/api/papers?${qs({ ...params })}`, { signal: opts?.signal })),

  getPaper: async (id: string, opts?: ReadOptions) =>
    request<{ paper: PaperItem; votes: VoteSummary }>(`/api/papers/${encodeURIComponent(id)}`, { signal: opts?.signal }),

  getPaperVote: (id: string) => request<VoteSummary>(`/api/papers/${encodeURIComponent(id)}/vote`),

  votePaper: (id: string, value: 1 | -1 | 0) =>
    request<VoteSummary>(`/api/papers/${encodeURIComponent(id)}/vote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ value }),
    }),

  getExam: (id: string, opts?: ReadOptions) =>
    request<ExamInfo>(`/api/exams/${encodeURIComponent(id)}`, { signal: opts?.signal }),

  rateExam: (id: string, score: number) =>
    request<ExamRating>(`/api/exams/${encodeURIComponent(id)}/ratings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ score }),
    }),

  listExamComments: (id: string, page = 1, size = 20, opts?: ReadOptions) =>
    request<CommentListResult>(`/api/exams/${encodeURIComponent(id)}/comments?${qs({ page, size })}`, { signal: opts?.signal }),

  postExamComment: (id: string, content: string) =>
    request<import('./types').ExamComment>(`/api/exams/${encodeURIComponent(id)}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content }),
    }),

  getHealth: (opts?: ReadOptions) => request<{ status: string }>('/api/health', { signal: opts?.signal }),

  authLoginUrl: () => `${API_BASE}/api/auth/cc98`,

  getMe: async (): Promise<Me | null> => {
    try {
      const res = await fetch(`${API_BASE}/api/me`, {
        credentials: 'include',
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) return null;
      const data = (await res.json()) as Me | null;
      return data && typeof data === 'object' && data.ID ? data : null;
    } catch {
      return null;
    }
  },

  uploadPaper: async (form: FormData) => {
    const res = await fetch(`${API_BASE}/api/papers/upload`, { method: 'POST', credentials: 'include', body: form });
    const text = await res.text();
    let data: Record<string, unknown> | null = null;
    try {
      data = text ? (JSON.parse(text) as Record<string, unknown>) : null;
    } catch {
      data = null;
    }
    if (!res.ok) {
      const msg = typeof data?.error === 'string' ? data.error : statusMessage(res.status);
      throw new ApiError(msg, res.status, 'upload_error');
    }
    return data as { paper: PaperItem; storage: { primary: unknown; replicas: unknown[] } };
  },

  logout: async (): Promise<void> => {
    try {
      await fetch(`${API_BASE}/api/auth/logout`, { method: 'POST', credentials: 'include' });
    } catch {
      // ignore network failure; UI refreshes session state anyway
    }
  },
};
