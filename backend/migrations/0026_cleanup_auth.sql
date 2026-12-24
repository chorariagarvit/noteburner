-- Confirming a download needs the same password proof as the download did
ALTER TABLE media_cleanup ADD COLUMN auth_hash TEXT;
