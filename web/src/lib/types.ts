export type ExamType = 'quiz' | 'midterm' | 'final' | 'other';

export interface PaperItem {
  id: string;
  course: string;
  course_code: string;
  teacher?: string | null;
  exam_type: ExamType;
  academic_year: string;
  semester: string;
  exam_date?: string | null;
  title?: string | null;
  file_url: string;
  source_url?: string | null;
  author?: string | null;
  is_formatted?: boolean;
  file_type?: string;
  ai_generated?: boolean;
  exam_id?: string | null;
}

export interface VoteSummary {
  likes: number;
  dislikes: number;
  my_vote: number;
}

export interface ExamRating {
  average: number | null;
  count: number;
  my_rating: number;
}

export interface ExamInfo {
  id: string;
  course: string;
  course_code: string;
  exam_type: ExamType;
  academic_year: string;
  semester: string;
  rating: ExamRating;
  comments_count: number;
}

export interface ExamComment {
  id: string;
  content: string;
  author?: string | null;
  display_name?: string | null;
  avatar_url?: string | null;
  is_mine: boolean;
  created_at: string;
}

export interface CommentListResult {
  items: ExamComment[];
  page: number;
  size: number;
  total: number;
  pages: number;
}

export interface PaperListResult {
  items: PaperItem[];
  page: number;
  size: number;
  total: number;
  pages: number;
}

export interface PaperQuery {
  q?: string;
  type?: string;
  year?: string;
  page?: number;
  size?: number;
}

export interface CourseSummary {
  name: string;
  code: string;
  paperCount: number;
  teacherCount: number;
  years: string[];
}

export const EXAM_LABELS: Record<string, string> = {
  quiz: '小测',
  midterm: '期中',
  final: '期末',
  other: '其他',
};

export const EXAM_OPTIONS: { value: string; label: string }[] = [
  { value: '', label: '全部类型' },
  { value: 'final', label: '期末' },
  { value: 'midterm', label: '期中' },
  { value: 'quiz', label: '小测' },
  { value: 'other', label: '其他' },
];

export const SEMESTER_LABELS: Record<string, string> = {
  spring: '春季',
  summer: '夏季',
  autumn: '秋季',
  winter: '冬季',
  unknown: '学期未知',
};

export function examLabel(type: string): string {
  return EXAM_LABELS[type] ?? type;
}

export function semesterLabel(sem: string): string {
  return SEMESTER_LABELS[sem] ?? sem;
}

export function aggregateCourses(items: PaperItem[]): CourseSummary[] {
  const map = new Map<string, { name: string; code: string; papers: number; teachers: Set<string>; years: Set<string> }>();
  for (const p of items) {
    let entry = map.get(p.course);
    if (!entry) {
      entry = { name: p.course, code: p.course_code || '', papers: 0, teachers: new Set(), years: new Set() };
      map.set(p.course, entry);
    }
    entry.papers += 1;
    if (p.teacher) entry.teachers.add(p.teacher);
    if (p.academic_year) entry.years.add(p.academic_year);
  }
  return [...map.values()]
    .map((c) => ({
      name: c.name,
      code: c.code,
      paperCount: c.papers,
      teacherCount: c.teachers.size,
      years: [...c.years].sort().reverse(),
    }))
    .sort((a, b) => b.paperCount - a.paperCount || a.name.localeCompare(b.name));
}
