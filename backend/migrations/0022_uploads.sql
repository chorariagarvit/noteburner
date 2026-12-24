-- Multipart uploads that were started and not yet completed, so abandoned ones can be aborted
CREATE TABLE IF NOT EXISTS uploads (
  file_id TEXT PRIMARY KEY,
  upload_id TEXT NOT NULL,
  token TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_uploads_token ON uploads(token);
CREATE INDEX IF NOT EXISTS idx_uploads_created ON uploads(created_at);
