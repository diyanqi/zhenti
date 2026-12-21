import { memo } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { CourseSummary } from '../lib/types';

function CourseGrid({ courses }: { courses: CourseSummary[] }) {
  return (
    <div className="course-grid">
      {courses.map((course) => (
        <Link key={course.name} to={`/course/${encodeURIComponent(course.name)}`} className="course-chip">
          <span className="course-name">
            {course.name}
            {course.code ? <small style={{ marginLeft: 6, fontSize: 11.5, color: 'var(--ink-muted)' }}>{course.code}</small> : null}
          </span>
          <ArrowUpRight size={14} />
          <span className="course-average tabular">{course.paperCount}</span>
          <span className="course-count">份真题</span>
        </Link>
      ))}
    </div>
  );
}

export default memo(CourseGrid);
