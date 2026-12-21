-- 每场考试可有多份试卷版本（CC98 回忆卷、拍照版、平台整理版等），每份保留独立元数据
ALTER TABLE papers
  ADD COLUMN IF NOT EXISTS author text,
  ADD COLUMN IF NOT EXISTS is_formatted boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS file_type text NOT NULL DEFAULT 'other',
  ADD COLUMN IF NOT EXISTS ai_generated boolean NOT NULL DEFAULT false;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'papers_file_type_check') THEN
    ALTER TABLE papers ADD CONSTRAINT papers_file_type_check
      CHECK (file_type IN ('pdf','image','word','ppt','excel','text','archive','other'));
  END IF;
END $$;

-- 同一场考试（学校+课程+学年+学期+考试类型）下允许多个版本，按考试维度查询版本集合
CREATE INDEX IF NOT EXISTS papers_exam_versions_idx
  ON papers(school_id, course_id, academic_year, semester, exam_type, status);
