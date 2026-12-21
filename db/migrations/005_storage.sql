-- 文件存储对象记录：支持多个对象存储账号/桶，轮询写入与多副本备份
CREATE TABLE IF NOT EXISTS storage_objects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  paper_id uuid NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
  backend_name text NOT NULL,
  object_key text NOT NULL,
  url text NOT NULL,
  size_bytes bigint NOT NULL CHECK (size_bytes >= 0),
  sha256 text NOT NULL,
  role text NOT NULL DEFAULT 'primary' CHECK (role IN ('primary','replica')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (backend_name, object_key)
);

CREATE INDEX IF NOT EXISTS storage_objects_paper_idx ON storage_objects(paper_id);
CREATE INDEX IF NOT EXISTS storage_objects_backend_idx ON storage_objects(backend_name);
