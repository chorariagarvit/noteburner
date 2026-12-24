import { Hono } from 'hono';
import { nanoid } from 'nanoid';
import { rateLimitMiddleware } from '../middleware/rateLimit.js';
import { incrementStat } from '../utils/stats.js';
import { sanitizeForLog } from '../utils/logSafe.js';
import { sha256hex } from '../utils/password.js';
import { parseFileList } from '../utils/messageHelpers.js';
import { chargeStorage } from '../utils/storageBudget.js';
import crypto from 'node:crypto';

import { matchesCreatorToken, upgradeCreatorToken } from '../utils/creatorToken.js';

const app = new Hono();

// Uploads are only allowed for the message's creator: the share link alone (the token) is not
// enough, otherwise a recipient/scanner could attach files or fill storage.
const MAX_FILE_BYTES = 2 * 1024 * 1024 * 1024;   // hard cap (plan limits are UI-level)
const CHUNK_BYTES = 50 * 1024 * 1024;             // the chunk size /init tells clients to use
const MAX_PARTS = Math.ceil(MAX_FILE_BYTES / CHUNK_BYTES); // enough 50MB chunks for the 2GB cap, no more
const MAX_SINGLE_UPLOAD_BYTES = 100 * 1024 * 1024; // the legacy one-request endpoint is for files under 100MB
const MAX_FILES_PER_MESSAGE = 10;
const base64Length = (bytes) => Math.ceil(bytes / 3) * 4;

const fileCount = (message) => parseFileList(message.media_files).length;

async function provesPassword(tag, authHash) {
  const a = Buffer.from(await sha256hex(tag || ''));
  const b = Buffer.from(authHash);
  return !!tag && a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function authorizeUpload(c, token) {
  const creatorToken = c.req.header('X-Creator-Token');
  if (!token || !creatorToken) return null;
  const message = await c.env.DB.prepare(
    `SELECT media_files, creator_token FROM messages
     WHERE token = ? AND accessed = 0 AND (expires_at IS NULL OR expires_at > ?)`
  ).bind(token, Date.now()).first();
  if (!message?.creator_token) return null;
  const verdict = await matchesCreatorToken(message.creator_token, creatorToken);
  if (!verdict.ok) return null;
  if (verdict.legacy) await upgradeCreatorToken(c.env.DB, token, creatorToken);
  return message;
}


/**
 * Add a stored file to its message's list in one statement, so two uploads cannot overwrite each other's entry.
 * A file that cannot be listed (the message was burned meanwhile, or is full) is deleted: nothing would ever
 * remove it otherwise. Returns a response to send when refused, else null.
 */
async function attachFile(c, token, fileId) {
  const added = await c.env.DB.prepare(
    `UPDATE messages SET media_files = json_insert(COALESCE(media_files, '[]'), '$[#]', ?1)
     WHERE token = ?2 AND accessed = 0 AND json_array_length(COALESCE(media_files, '[]')) < ?3
     RETURNING token`
  ).bind(fileId, token, MAX_FILES_PER_MESSAGE).first();
  if (added) return null;
  await c.env.MEDIA_BUCKET.delete(fileId);
  return c.json({ error: 'The file could not be attached to this message', code: 'NOT_ATTACHED' }, 409);
}

// Initialize multipart upload for large files (>100MB)
app.post('/init', rateLimitMiddleware(5, 60), async (c) => {
  try {
    const body = await c.req.json();
    const { fileName, fileType, fileSize, iv, salt, token } = body;

    if (!fileName || !iv || !salt || !token || !fileSize) {
      return c.json({ error: 'Missing required fields' }, 400);
    }

    // Check file size limit (2GB)
    if (fileSize > MAX_FILE_BYTES) {
      return c.json({ error: 'File size exceeds 2GB limit' }, 400);
    }

    if (!Number.isFinite(Number(fileSize)) || Number(fileSize) <= 0) {
      return c.json({ error: 'Invalid file size' }, 400);
    }
    const message = await authorizeUpload(c, token);
    if (!message) {
      return c.json({ error: 'Not authorized to upload to this message' }, 403);
    }

    const { n: open } = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM uploads WHERE token = ?').bind(token).first();
    if (open >= MAX_FILES_PER_MESSAGE) {
      return c.json({ error: `A message can carry at most ${MAX_FILES_PER_MESSAGE} files`, code: 'TOO_MANY_FILES' }, 409);
    }

    // Generate unique file ID
    const fileId = nanoid(32);
    const uploadId = nanoid(32);

    // Create multipart upload in R2
    const multipartUpload = await c.env.MEDIA_BUCKET.createMultipartUpload(fileId, {
      httpMetadata: {
        contentType: fileType || 'application/octet-stream',
      },
      customMetadata: {
        originalName: fileName,
        messageToken: token,
        iv: iv,
        salt: salt,
        uploadId: uploadId
      }
    });

    // Remembered until completed, so the hourly job can abort an upload that never is
    await c.env.DB.prepare('INSERT INTO uploads (file_id, upload_id, token, created_at) VALUES (?, ?, ?, ?)')
      .bind(fileId, multipartUpload.uploadId, token, Date.now()).run();

    return c.json({
      success: true,
      fileId,
      uploadId: multipartUpload.uploadId,
      chunkSize: CHUNK_BYTES
    }, 201);
  } catch (error) {
    console.error('Error initializing upload:', error);
    return c.json({ error: 'Failed to initialize upload' }, 500);
  }
});

// Upload a single chunk
app.post('/chunk', rateLimitMiddleware(50, 60), async (c) => {
  try {
    const body = await c.req.json();
    const { fileId, uploadId, chunkIndex, chunkData, token } = body;

    if (!fileId || !uploadId || chunkIndex === undefined || !chunkData || !token) {
      return c.json({ error: 'Missing required fields' }, 400);
    }
    if (!Number.isInteger(chunkIndex) || chunkIndex < 0 || chunkIndex >= MAX_PARTS) {
      return c.json({ error: 'Invalid chunk index' }, 400);
    }
    if (typeof chunkData !== 'string' || chunkData.length > base64Length(CHUNK_BYTES)) {
      return c.json({ error: 'Chunk too large', code: 'CHUNK_TOO_LARGE', maxBytes: CHUNK_BYTES }, 413);
    }
    if (!(await authorizeUpload(c, token))) {
      return c.json({ error: 'Not authorized to upload to this message' }, 403);
    }

    // Convert base64 to binary
    const binaryString = atob(chunkData);
    const binaryData = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i++) {
      binaryData[i] = binaryString.charCodeAt(i);
    }

    const overLimit = await chargeStorage(c, 'files', binaryData.length);
    if (overLimit) return overLimit;

    // Upload chunk as part
    const multipartUpload = c.env.MEDIA_BUCKET.resumeMultipartUpload(fileId, uploadId);
    const part = await multipartUpload.uploadPart(chunkIndex + 1, binaryData);

    return c.json({
      success: true,
      partNumber: chunkIndex + 1,
      etag: part.etag
    });
  } catch (error) {
    console.error('Error uploading chunk:', error);
    return c.json({ error: 'Failed to upload chunk' }, 500);
  }
});

// Complete multipart upload
app.post('/complete', rateLimitMiddleware(20, 60), async (c) => {
  try {
    const body = await c.req.json();
    const { fileId, uploadId, parts, fileName, token } = body;

    if (!fileId || !uploadId || !Array.isArray(parts) || parts.length === 0 || parts.length > MAX_PARTS || !token) {
      return c.json({ error: 'Missing or invalid fields' }, 400);
    }

    // Authorize BEFORE completing anything in R2 (previously a bad token orphaned the object)
    const message = await authorizeUpload(c, token);
    if (!message) {
      return c.json({ error: 'Not authorized to upload to this message' }, 403);
    }

    if (fileCount(message) >= MAX_FILES_PER_MESSAGE) {
      return c.json({ error: `A message can carry at most ${MAX_FILES_PER_MESSAGE} files`, code: 'TOO_MANY_FILES' }, 409);
    }

    // Complete the multipart upload
    const multipartUpload = c.env.MEDIA_BUCKET.resumeMultipartUpload(fileId, uploadId);
    const object = await multipartUpload.complete(parts);
    await c.env.DB.prepare('DELETE FROM uploads WHERE file_id = ?').bind(fileId).run();

    // The size claimed at /init is only a claim: what R2 actually stored decides
    if (object?.size > MAX_FILE_BYTES) {
      await c.env.MEDIA_BUCKET.delete(fileId);
      return c.json({ error: 'File size exceeds 2GB limit', code: 'FILE_TOO_LARGE' }, 413);
    }

    // The object must have been initiated for THIS message
    if (object?.customMetadata?.messageToken && object.customMetadata.messageToken !== token) {
      await c.env.MEDIA_BUCKET.delete(fileId);
      return c.json({ error: 'Upload does not belong to this message' }, 403);
    }

    const refused = await attachFile(c, token, fileId);
    if (refused) return refused;

    // Increment stats
    await incrementStat(c.env.DB, 'files_encrypted');
    await incrementStat(c.env.DB, 'total_file_size', object?.size || 0); // measured, not client-claimed

    return c.json({
      success: true,
      fileId,
      fileName
    }, 201);
  } catch (error) {
    console.error('Error completing upload:', error);
    return c.json({ error: 'Failed to complete upload' }, 500);
  }
});

// Upload encrypted media file (legacy endpoint for files <100MB)
app.post('/', rateLimitMiddleware(5, 60), async (c) => {
  try {
    const body = await c.req.json();
    const { fileData, fileName, fileType, iv, salt, token } = body;

    if (!fileData || !fileName || !iv || !salt || !token) {
      return c.json({ error: 'Missing required fields' }, 400);
    }

    if (typeof fileData !== 'string' || fileData.length > base64Length(MAX_SINGLE_UPLOAD_BYTES)) {
      return c.json({ error: 'File too large for this endpoint; use the chunked upload', code: 'FILE_TOO_LARGE' }, 413);
    }
    const message = await authorizeUpload(c, token);
    if (!message) {
      return c.json({ error: 'Not authorized to upload to this message' }, 403);
    }
    if (fileCount(message) >= MAX_FILES_PER_MESSAGE) {
      return c.json({ error: `A message can carry at most ${MAX_FILES_PER_MESSAGE} files`, code: 'TOO_MANY_FILES' }, 409);
    }

    // Generate unique file ID
    const fileId = nanoid(32);

    // Convert base64 to binary - chunked approach for large files
    const binaryString = atob(fileData);
    const binaryData = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i++) {
      binaryData[i] = binaryString.charCodeAt(i);
    }

    const overLimit = await chargeStorage(c, 'files', binaryData.length);
    if (overLimit) return overLimit;

    // Store in R2 with encryption metadata
    await c.env.MEDIA_BUCKET.put(fileId, binaryData, {
      httpMetadata: {
        contentType: fileType || 'application/octet-stream',
      },
      customMetadata: {
        originalName: fileName,
        messageToken: token,
        iv: iv,
        salt: salt
      }
    });

    // Update message with file reference
    const refused = await attachFile(c, token, fileId);
    if (refused) return refused;

    // Increment stats
    await incrementStat(c.env.DB, 'files_encrypted');
    await incrementStat(c.env.DB, 'total_file_size', binaryData.length);

    return c.json({
      success: true,
      fileId,
      fileName
    }, 201);
  } catch (error) {
    console.error('Error uploading media:', error);
    return c.json({ error: 'Failed to upload media' }, 500);
  }
});

// Get encrypted media file
app.get('/:fileId', rateLimitMiddleware(60, 60), async (c) => {
  try {
    const fileId = c.req.param('fileId');

    if (!fileId || fileId?.length !== 32) {
      return c.json({ error: 'Invalid file ID' }, 400);
    }

    // Retrieve from R2
    const object = await c.env.MEDIA_BUCKET.get(fileId);

    if (!object) {
      return c.json({ error: 'File not found or already downloaded' }, 404);
    }

    // A file of a message that is still stored and password-protected needs that message's password proof, not
    // just the file id. (After the message is burned its files stay for a grace period so the reader can finish
    // downloading; by then the id, which only the password-gated message ever revealed, is the capability.)
    const owner = object.customMetadata?.messageToken
      ? await c.env.DB.prepare('SELECT auth_hash FROM messages WHERE token = ?').bind(object.customMetadata.messageToken).first()
      : null;
    if (owner?.auth_hash) {
      if (!(await provesPassword(c.req.header('X-Auth-Tag'), owner.auth_hash))) {
        return c.json({ error: 'Password proof required', code: 'AUTH_TAG_REQUIRED' }, 401);
      }
    }

    // Always streamed: holding a file in memory as base64 takes several times its size
    const fileName = object.customMetadata?.originalName || 'file';

    // Sanitize and encode filename for Content-Disposition
    const sanitizedFileName = fileName.replace(/[^\w\s.-]/g, '_');
    const encodedFileName = encodeURIComponent(sanitizedFileName);

    return new Response(object.body, {
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(object.size),
        'Content-Disposition': `attachment; filename="${sanitizedFileName}"; filename*=UTF-8''${encodedFileName}`,
        'X-File-IV': object.customMetadata.iv,
        'X-File-Salt': object.customMetadata.salt,
        'X-File-Name': encodedFileName,
        'X-File-Type': encodeURIComponent(object.httpMetadata?.contentType || 'application/octet-stream'),
        'Access-Control-Expose-Headers': 'X-File-IV, X-File-Salt, X-File-Name, X-File-Type, Content-Disposition'
      }
    });
  } catch (error) {
    console.error('Error retrieving media:', error);
    return c.json({ error: 'Failed to retrieve media' }, 500);
  }
});

// Confirm media download and delete (one-time download)
app.delete('/:fileId', async (c) => {
  try {
    const fileId = c.req.param('fileId');

    if (!fileId || fileId?.length !== 32) {
      return c.json({ error: 'Invalid file ID' }, 400);
    }

    // Only files of an already-burned message may be deleted this way (the reader burns the
    // message first, then confirms each download). A file that still belongs to a live message
    // is destroyed by burning that message; knowing the file id is not enough to delete it.
    const burned = await c.env.DB.prepare(
      `SELECT file_id, auth_hash FROM media_cleanup WHERE file_id = ?`
    ).bind(fileId).first();
    if (!burned) {
      return c.json({ error: 'File not found or still attached to an active message', code: 'NOT_DELETABLE' }, 404);
    }

    // the same proof the download needed
    if (burned.auth_hash && !(await provesPassword(c.req.header('X-Auth-Tag'), burned.auth_hash))) {
      return c.json({ error: 'Password proof required', code: 'AUTH_TAG_REQUIRED' }, 401);
    }

    // Delete from R2 after successful download
    await c.env.MEDIA_BUCKET.delete(fileId);

    // Also remove from cleanup tracking if it exists
    await c.env.DB.prepare(
      `DELETE FROM media_cleanup WHERE file_id = ?`
    ).bind(fileId).run();

    console.log(`Media file ${sanitizeForLog(fileId)} deleted after successful download`);
    return c.json({ success: true });
  } catch (error) {
    console.error('Error confirming media download:', error);
    return c.json({ error: 'Failed to confirm download' }, 500);
  }
});

export default app;
