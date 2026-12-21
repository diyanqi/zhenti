import { useState } from 'react';
import { Check, Copy, ExternalLink } from 'lucide-react';
import { usePageMeta } from '../lib/pageMeta';

interface EndpointItem {
  method: string;
  path: string;
  params?: string[];
  example: string;
  desc: string;
}

const ENDPOINTS: EndpointItem[] = [
  {
    method: 'GET',
    path: '/api/papers',
    params: ['q', 'type=final|midterm|quiz|other', 'year', 'course', 'page', 'size'],
    example: '/api/papers?q=微积分&type=final&size=20',
    desc: '真题分页检索：按课程、老师、标题、考试类型与学年筛选',
  },
  {
    method: 'GET',
    path: '/api/health',
    example: '/api/health',
    desc: '服务健康与存活状态',
  },
  {
    method: 'GET',
    path: '/api/auth/cc98',
    example: '/api/auth/cc98',
    desc: '跳转 CC98 OpenID 授权登录',
  },
  {
    method: 'GET',
    path: '/api/auth/cc98/callback',
    example: '/api/auth/cc98/callback',
    desc: 'CC98 登录回调，签发 HttpOnly session cookie',
  },
  {
    method: 'GET',
    path: '/api/me',
    example: '/api/me',
    desc: '当前登录用户信息，未登录返回 null',
  },
  {
    method: 'POST',
    path: '/api/auth/logout',
    example: '/api/auth/logout',
    desc: '退出登录并清除 session cookie',
  },
];

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    return true;
  } catch {
    return false;
  }
}

export default function DocsPage() {
  usePageMeta('浙大真题库 API 文档', '浙大真题库开放 API 文档，包含真题检索与 CC98 登录接口示例。');
  const [copiedPath, setCopiedPath] = useState<string | null>(null);
  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  async function copyEndpointUrl(example: string) {
    if (await copyText(`${origin}${example}`)) {
      setCopiedPath(example);
      setTimeout(() => setCopiedPath((c) => (c === example ? null : c)), 1800);
    }
  }

  return (
    <div className="container container-narrow docs-page">
      <div className="docs-header">
        <div>
          <h1 className="section-title">浙大真题库 API</h1>
          <p style={{ margin: '8px 0 0', fontSize: 14, color: 'var(--ink-secondary)', lineHeight: 1.7 }}>
            真题数据来自 PostgreSQL，接口返回 JSON。示例中的域名取当前站点。
          </p>
        </div>
      </div>

      <div className="panel docs-api-panel">
        <div className="docs-list-head">
          <h2 className="section-title" style={{ fontSize: 16 }}>接口列表</h2>
          <span className="docs-list-meta">{ENDPOINTS.length} 个接口</span>
        </div>
        <div className="doc-ep-list">
          {ENDPOINTS.map((ep) => (
            <article className="doc-ep-row" key={`${ep.method}-${ep.path}`}>
              <div className="doc-ep-top">
                <span className="doc-method-tag">{ep.method}</span>
                <code className="doc-ep-route">{ep.path}</code>
              </div>
              {ep.params && (
                <div className="doc-ep-params">
                  {ep.params.map((p) => (
                    <span className="doc-param-chip" key={p}>{p}</span>
                  ))}
                </div>
              )}
              <p className="doc-ep-desc">{ep.desc}</p>
              <pre className="doc-ep-pre">
                <code className="doc-ep-code">GET {origin}{ep.example}</code>
              </pre>
              <div className="doc-ep-foot">
                <div className="doc-ep-actions doc-ep-actions-desktop">
                  <button type="button" className="doc-act-btn" onClick={() => void copyEndpointUrl(ep.example)}>
                    {copiedPath === ep.example ? <Check size={13} /> : <Copy size={13} />}
                    {copiedPath === ep.example ? '已复制' : '复制链接'}
                  </button>
                  <a className="doc-act-btn" href={`${origin}${ep.example}`} target="_blank" rel="noopener noreferrer">
                    <ExternalLink size={13} /> 打开
                  </a>
                </div>
              </div>
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}
