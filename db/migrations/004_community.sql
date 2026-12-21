-- 考试维度：同一场考试（学校+课程+考试类型+学年+学期）聚合多份试卷版本，承载评分与评论
CREATE TABLE IF NOT EXISTS exams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES schools(id),
  course_id uuid NOT NULL REFERENCES courses(id),
  exam_type text NOT NULL CHECK (exam_type IN ('quiz','midterm','final','other')),
  academic_year text NOT NULL,
  semester text NOT NULL CHECK (semester IN ('spring','summer','autumn','winter','unknown')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, course_id, exam_type, academic_year, semester)
);

ALTER TABLE papers ADD COLUMN IF NOT EXISTS exam_id uuid REFERENCES exams(id);

INSERT INTO exams (school_id, course_id, exam_type, academic_year, semester)
SELECT DISTINCT school_id, course_id, exam_type, academic_year, semester
FROM papers
ON CONFLICT (school_id, course_id, exam_type, academic_year, semester) DO NOTHING;

UPDATE papers p
SET exam_id = e.id
FROM exams e
WHERE p.exam_id IS NULL
  AND e.school_id = p.school_id
  AND e.course_id = p.course_id
  AND e.exam_type = p.exam_type
  AND e.academic_year = p.academic_year
  AND e.semester = p.semester;

CREATE INDEX IF NOT EXISTS papers_exam_id_idx ON papers(exam_id);

-- 对每一份试卷/版本的赞与踩（value: 1=赞, -1=踩）
CREATE TABLE IF NOT EXISTS paper_votes (
  paper_id uuid NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  value smallint NOT NULL CHECK (value IN (-1, 1)),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (paper_id, user_id)
);

-- 对一场考试的 1~5 分评分
CREATE TABLE IF NOT EXISTS exam_ratings (
  exam_id uuid NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  score smallint NOT NULL CHECK (score BETWEEN 1 AND 5),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (exam_id, user_id)
);

-- 对一场考试的评论
CREATE TABLE IF NOT EXISTS exam_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_id uuid NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content text NOT NULL CHECK (char_length(btrim(content)) BETWEEN 1 AND 2000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS exam_comments_exam_idx ON exam_comments(exam_id, created_at DESC);
