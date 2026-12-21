import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Upload } from 'lucide-react';
import { api, describeError } from '../lib/api';
import { usePageMeta } from '../lib/pageMeta';
import { EXAM_LABELS, SEMESTER_LABELS } from '../lib/types';

export default function UploadPage() {
  const navigate = useNavigate();
  usePageMeta('上传试卷 · 查试卷', '上传浙大历年试卷版本，支持回忆版、拍照版与整理版');
  const { data: me } = useQuery({ queryKey: ['me'], queryFn: api.getMe, staleTime: 60_000 });
  const [form, setForm] = useState({
    course: '',
    course_code: '',
    exam_type: 'final',
    academic_year: '2026-2027',
    semester: 'autumn',
    title: '',
    teacher: '',
    author: '',
    source_url: '',
    is_formatted: false,
    ai_generated: false,
  });
  const [file, setFile] = useState<File | null>(null);

  const mutation = useMutation({
    mutationFn: async () => {
      if (!file) throw new Error('请选择要上传的试卷文件');
      if (!form.course.trim()) throw new Error('请填写课程名称');
      const fd = new FormData();
      for (const [k, v] of Object.entries(form)) {
        fd.append(k, String(v));
      }
      fd.append('file', file);
      return api.uploadPaper(fd);
    },
    onSuccess: (res) => {
      navigate(`/paper/${encodeURIComponent(res.paper.id)}`);
    },
  });

  function update<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  if (!me) {
    return (
      <div className="container paper-page">
        <div className="panel" style={{ padding: 24, textAlign: 'center' }}>
          <p style={{ marginTop: 0 }}>上传试卷需要先登录。</p>
          <a className="btn btn-primary btn-sm" href={api.authLoginUrl()}>使用 CC98 账号登录</a>
        </div>
      </div>
    );
  }

  return (
    <div className="container paper-page">
      <div className="panel" style={{ padding: 22 }}>
        <h1 className="section-title" style={{ fontSize: 20, marginBottom: 6 }}>上传试卷版本</h1>
        <p style={{ margin: '0 0 18px', fontSize: 13, color: 'var(--ink-muted)' }}>
          同一场考试可以上传多个版本（回忆卷、拍照版等），平台会自动按课程、学年、学期和考试类型归到一起。
        </p>
        <form
          className="upload-form"
          onSubmit={(e) => {
            e.preventDefault();
            mutation.mutate();
          }}
        >
          <div className="upload-grid">
            <label>课程名称 *<input required value={form.course} onChange={(e) => update('course', e.target.value)} placeholder="如：微积分（甲）I" /></label>
            <label>课程代码<input value={form.course_code} onChange={(e) => update('course_code', e.target.value)} placeholder="如：MATH101" /></label>
            <label>考试类型
              <select value={form.exam_type} onChange={(e) => update('exam_type', e.target.value)}>
                {Object.entries(EXAM_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </label>
            <label>学年 *<input required value={form.academic_year} onChange={(e) => update('academic_year', e.target.value)} placeholder="如：2025-2026" /></label>
            <label>学期
              <select value={form.semester} onChange={(e) => update('semester', e.target.value)}>
                {Object.entries(SEMESTER_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </label>
            <label>教师<input value={form.teacher} onChange={(e) => update('teacher', e.target.value)} placeholder="可选" /></label>
            <label>标题<input value={form.title} onChange={(e) => update('title', e.target.value)} placeholder="可选，如：2025 秋期末回忆卷" /></label>
            <label>作者（CC98 用户名）<input value={form.author} onChange={(e) => update('author', e.target.value)} placeholder="可选" /></label>
            <label className="upload-wide">出处 URL<input value={form.source_url} onChange={(e) => update('source_url', e.target.value)} placeholder="https://www.cc98.org/topic/..." /></label>
            <label className="upload-wide">试卷文件 *<input required type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} accept=".pdf,.png,.jpg,.jpeg,.webp,.gif,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.md,.zip,.rar,.7z" /></label>
          </div>
          <div className="upload-checks">
            <label><input type="checkbox" checked={form.is_formatted} onChange={(e) => update('is_formatted', e.target.checked)} /> 已格式化（平台整理后的版本）</label>
            <label><input type="checkbox" checked={form.ai_generated} onChange={(e) => update('ai_generated', e.target.checked)} /> AI 生成</label>
          </div>
          <div className="upload-foot">
            {mutation.isError && <span style={{ color: 'var(--red)', fontSize: 13 }}>{describeError(mutation.error).detail}</span>}
            <button type="submit" className="btn btn-primary" disabled={mutation.isPending}>
              <Upload size={15} /> {mutation.isPending ? '上传中…' : '上传试卷'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
