import { memo } from 'react';
import { Link } from 'react-router-dom';
import { Download, FileText } from 'lucide-react';
import { examLabel, semesterLabel, type PaperItem } from '../lib/types';
import VoteButtons from './VoteButtons';

const EXAM_COLORS: Record<string, string> = {
  final: 'var(--accent)',
  midterm: '#d97706',
  quiz: '#0f9d8f',
  other: 'var(--ink-muted)',
};

function PaperCard({ paper }: { paper: PaperItem }) {
  const title = paper.title?.trim() || `${paper.course} ${paper.academic_year} ${examLabel(paper.exam_type)}`;
  return (
    <div className="teacher-card">
      <Link to={`/paper/${encodeURIComponent(paper.id)}`} style={{ display: 'block' }}>
        <div className="teacher-card-top">
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <span className="teacher-card-name">{title}</span>
              {paper.course_code && (
                <span className="badge badge-neutral">
                  <FileText size={10} /> {paper.course_code}
                </span>
              )}
            </div>
            <div className="teacher-card-college">
              {paper.course}
              {paper.teacher ? ` · ${paper.teacher}` : ''}
            </div>
          </div>
          <span
            className="score-pill"
            style={{
              minWidth: 42,
              height: 26,
              fontSize: 13,
              borderRadius: 7,
              background: EXAM_COLORS[paper.exam_type] ?? 'var(--ink-muted)',
              color: '#fff',
            }}
            title={`考试类型：${examLabel(paper.exam_type)}`}
          >
            {examLabel(paper.exam_type)}
          </span>
        </div>
      </Link>

      <div className="teacher-card-courses">
        <Link
          to={`/course/${encodeURIComponent(paper.course)}`}
          className="mini-course-tag"
          title={paper.course}
        >
          {paper.academic_year}
        </Link>
        <span className="mini-course-tag" title={semesterLabel(paper.semester)}>
          {semesterLabel(paper.semester)}
        </span>
      </div>

      <div className="teacher-card-meta tabular">
        <span>{paper.exam_date ? new Date(paper.exam_date).toLocaleDateString('zh-CN') : '考试日期未知'}</span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <VoteButtons paperId={paper.id} compact />
          <a
            href={paper.file_url}
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: 'var(--accent)', display: 'inline-flex', alignItems: 'center', gap: 4, fontWeight: 600 }}
          >
            <Download size={12} /> 查看试卷
          </a>
        </span>
      </div>
    </div>
  );
}

export default memo(PaperCard);
