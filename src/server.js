import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import multer from 'multer';
import pool, { checkDbHealth, initDb } from './db.js';
import {
  checkUnlockRateLimit,
  clearUnlockFailures,
  createUnlockToken,
  decodeFilename,
  hashPassword,
  isSafePreviewMime,
  recordUnlockFailure,
  safeExtension,
  verifyPassword,
  verifyUnlockToken,
} from './security.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.resolve(__dirname, '../public');
const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || path.resolve(__dirname, '../uploads'));
const MAX_FILE_SIZE_MB = Number(process.env.MAX_FILE_SIZE_MB || 200);
const MAX_FILE_SIZE_BYTES = MAX_FILE_SIZE_MB * 1024 * 1024;
const MAX_FILES_PER_ITEM = Number(process.env.MAX_FILES_PER_ITEM || 20);
const PORT = Number(process.env.PORT || 3000);

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const decoded = decodeFilename(file.originalname);
    const ext = safeExtension(decoded);
    cb(null, `${crypto.randomUUID()}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: MAX_FILE_SIZE_BYTES,
    files: MAX_FILES_PER_ITEM,
    fieldSize: 10 * 1024 * 1024, // up to 10MB text field
  },
});

function formatIso(value) {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function serializeSummary(row) {
  return {
    id: row.id,
    title: row.title,
    hasText: Boolean(row.has_text),
    fileCount: Number(row.file_count || 0),
    totalSize: Number(row.total_size || 0),
    createdAt: formatIso(row.created_at),
    updatedAt: formatIso(row.updated_at),
  };
}

function serializeFile(row) {
  return {
    id: row.id,
    name: row.original_name,
    mimeType: row.mime_type,
    size: Number(row.size_bytes || 0),
    previewable: isSafePreviewMime(row.mime_type),
    createdAt: formatIso(row.created_at),
  };
}

async function unlinkUploadedFiles(files) {
  if (!Array.isArray(files)) return;
  await Promise.all(
    files.map((file) => {
      if (!file?.path) return Promise.resolve();
      return fsp.unlink(file.path).catch(() => {});
    })
  );
}

async function unlinkStoredNames(storedNames) {
  if (!Array.isArray(storedNames)) return;
  await Promise.all(
    storedNames.map((storedName) => {
      const target = path.resolve(UPLOAD_DIR, path.basename(String(storedName)));
      if (!target.startsWith(`${UPLOAD_DIR}${path.sep}`)) return Promise.resolve();
      return fsp.unlink(target).catch(() => {});
    })
  );
}

function getClientIp(req) {
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

async function authorizeItemAccess(req, item) {
  const token = req.get('x-unlock-token') || req.query?.token;
  if (token && verifyUnlockToken(String(token), item.id, item.password_version)) {
    return { authorized: true, viaToken: true };
  }
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (password) {
    const ip = getClientIp(req);
    const limit = checkUnlockRateLimit(ip, item.id);
    if (!limit.allowed) {
      return { authorized: false, status: 429, retryAfterSec: limit.retryAfterSec };
    }
    const ok = await verifyPassword(password, item.password_hash);
    if (ok) {
      clearUnlockFailures(ip, item.id);
      return { authorized: true, viaToken: false };
    }
    recordUnlockFailure(ip, item.id);
    return { authorized: false, status: 401 };
  }
  return { authorized: false, status: 401 };
}

function runUploadMiddleware(req, res) {
  return new Promise((resolve, reject) => {
    upload.array('files', MAX_FILES_PER_ITEM)(req, res, (err) => {
      if (err) return reject(err);
      resolve();
    });
  });
}

const app = express();
app.set('trust proxy', 1);

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://cdn.jsdelivr.net', 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://cdn.jsdelivr.net', 'https://fonts.gstatic.com', 'data:'],
        imgSrc: ["'self'", 'data:', 'blob:'],
        mediaSrc: ["'self'", 'blob:'],
        frameSrc: ["'self'", 'blob:'],
        connectSrc: ["'self'"],
      },
    },
    crossOriginResourcePolicy: { policy: 'same-origin' },
  })
);

app.use(express.json({ limit: '2mb' }));

// Health check
app.get('/api/health', async (_req, res) => {
  try {
    const dbOk = await checkDbHealth();
    res.json({ ok: dbOk, maxFileSizeMb: MAX_FILE_SIZE_MB, maxFilesPerItem: MAX_FILES_PER_ITEM });
  } catch (err) {
    console.error('[health] db error:', err.message);
    res.status(503).json({ ok: false, error: '데이터베이스 연결을 확인할 수 없습니다.' });
  }
});

// Public config
app.get('/api/config', (_req, res) => {
  res.json({
    maxFileSizeMb: MAX_FILE_SIZE_MB,
    maxFilesPerItem: MAX_FILES_PER_ITEM,
  });
});

// Public open list (safe metadata only — never exposes content, password_hash, or filenames)
app.get('/api/items', async (req, res, next) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    let sql = `
      SELECT id, title, has_text, file_count, total_size, created_at, updated_at
      FROM items
    `;
    const params = [];
    if (q) {
      sql += ' WHERE title LIKE ?';
      params.push(`%${q}%`);
    }
    sql += ' ORDER BY updated_at DESC, created_at DESC LIMIT 300';

    const [rows] = await pool.query(sql, params);
    res.json({ items: rows.map(serializeSummary) });
  } catch (err) {
    next(err);
  }
});

// Create item (text and/or files + required password)
app.post('/api/items', async (req, res, next) => {
  try {
    await runUploadMiddleware(req, res);
  } catch (err) {
    return next(err);
  }

  const uploadedFiles = req.files || [];
  try {
    const rawTitle = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const content = typeof req.body?.content === 'string' ? req.body.content : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    const hasText = content.trim().length > 0;
    const fileCount = uploadedFiles.length;

    if (!password) {
      await unlinkUploadedFiles(uploadedFiles);
      return res.status(400).json({ error: '비밀번호를 입력해 주세요.' });
    }
    if (password.length > 128) {
      await unlinkUploadedFiles(uploadedFiles);
      return res.status(400).json({ error: '비밀번호는 128자 이하로 입력해 주세요.' });
    }
    if (!hasText && fileCount === 0) {
      await unlinkUploadedFiles(uploadedFiles);
      return res.status(400).json({ error: '텍스트 또는 파일을 하나 이상 입력해 주세요.' });
    }

    let title = rawTitle;
    if (!title) {
      if (fileCount > 0) {
        const firstDecoded = decodeFilename(uploadedFiles[0].originalname);
        title = fileCount > 1 ? `${firstDecoded} 외 ${fileCount - 1}개` : firstDecoded;
      } else {
        const firstLine = content.trim().split(/\r?\n/)[0].slice(0, 60);
        title = firstLine || '제목 없는 텍스트';
      }
    }
    title = title.slice(0, 200);

    const id = crypto.randomUUID();
    const passwordHash = await hashPassword(password);
    const totalSize = uploadedFiles.reduce((sum, f) => sum + Number(f.size || 0), 0);

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      await conn.query(
        `INSERT INTO items (id, title, content, password_hash, password_version, has_text, file_count, total_size)
         VALUES (?, ?, ?, ?, 1, ?, ?, ?)`,
        [id, title, content, passwordHash, hasText ? 1 : 0, fileCount, totalSize]
      );

      for (const file of uploadedFiles) {
        const fileId = crypto.randomUUID();
        const originalName = decodeFilename(file.originalname);
        const mimeType = (file.mimetype || 'application/octet-stream').slice(0, 255);
        await conn.query(
          `INSERT INTO item_files (id, item_id, original_name, stored_name, mime_type, size_bytes)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [fileId, id, originalName, file.filename, mimeType, Number(file.size || 0)]
        );
      }

      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }

    const [[itemRow]] = await pool.query(
      'SELECT id, title, content, password_version, has_text, file_count, total_size, created_at, updated_at FROM items WHERE id = ?',
      [id]
    );
    const [fileRows] = await pool.query(
      'SELECT id, original_name, mime_type, size_bytes, created_at FROM item_files WHERE item_id = ? ORDER BY created_at ASC',
      [id]
    );

    const unlockToken = createUnlockToken(itemRow.id, itemRow.password_version);
    res.status(201).json({
      item: {
        ...serializeSummary(itemRow),
        content: itemRow.content || '',
        files: fileRows.map(serializeFile),
      },
      unlockToken,
    });
  } catch (err) {
    await unlinkUploadedFiles(uploadedFiles);
    next(err);
  }
});

// Unlock item with password
app.post('/api/items/:id/unlock', async (req, res, next) => {
  try {
    const itemId = String(req.params.id || '');
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const ip = getClientIp(req);

    const limit = checkUnlockRateLimit(ip, itemId);
    if (!limit.allowed) {
      return res.status(429).json({
        error: `비밀번호 입력 시도가 너무 많습니다. ${limit.retryAfterSec}초 후 다시 시도해 주세요.`,
        retryAfterSec: limit.retryAfterSec,
      });
    }

    if (!password) {
      return res.status(400).json({ error: '비밀번호를 입력해 주세요.' });
    }

    const [[itemRow]] = await pool.query(
      'SELECT id, title, content, password_hash, password_version, has_text, file_count, total_size, created_at, updated_at FROM items WHERE id = ?',
      [itemId]
    );
    if (!itemRow) {
      return res.status(404).json({ error: '항목을 찾을 수 없습니다.' });
    }

    const valid = await verifyPassword(password, itemRow.password_hash);
    if (!valid) {
      recordUnlockFailure(ip, itemId);
      return res.status(401).json({ error: '비밀번호가 일치하지 않습니다.' });
    }

    clearUnlockFailures(ip, itemId);

    const [fileRows] = await pool.query(
      'SELECT id, original_name, mime_type, size_bytes, created_at FROM item_files WHERE item_id = ? ORDER BY created_at ASC',
      [itemId]
    );

    const unlockToken = createUnlockToken(itemRow.id, itemRow.password_version);
    res.json({
      item: {
        ...serializeSummary(itemRow),
        content: itemRow.content || '',
        files: fileRows.map(serializeFile),
      },
      unlockToken,
    });
  } catch (err) {
    next(err);
  }
});

// Update unlocked item (title, content, remove existing files, add new files, optionally change password)
app.put('/api/items/:id', async (req, res, next) => {
  try {
    await runUploadMiddleware(req, res);
  } catch (err) {
    return next(err);
  }

  const uploadedFiles = req.files || [];
  try {
    const itemId = String(req.params.id || '');
    const [[itemRow]] = await pool.query(
      'SELECT id, title, content, password_hash, password_version FROM items WHERE id = ?',
      [itemId]
    );

    if (!itemRow) {
      await unlinkUploadedFiles(uploadedFiles);
      return res.status(404).json({ error: '항목을 찾을 수 없습니다.' });
    }

    const auth = await authorizeItemAccess(req, itemRow);
    if (!auth.authorized) {
      await unlinkUploadedFiles(uploadedFiles);
      if (auth.status === 429) {
        return res.status(429).json({
          error: `시도가 너무 많습니다. ${auth.retryAfterSec}초 후 다시 시도해 주세요.`,
        });
      }
      return res.status(401).json({ error: '인증이 만료되었거나 비밀번호가 올바르지 않습니다. 다시 잠금 해제해 주세요.' });
    }

    const rawTitle = typeof req.body?.title === 'string' ? req.body.title.trim() : itemRow.title;
    const content = typeof req.body?.content === 'string' ? req.body.content : (itemRow.content || '');
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (newPassword.length > 128) {
      await unlinkUploadedFiles(uploadedFiles);
      return res.status(400).json({ error: '새 비밀번호는 128자 이하로 입력해 주세요.' });
    }

    let removeFileIds = [];
    if (req.body?.removeFileIds) {
      try {
        const parsed = JSON.parse(req.body.removeFileIds);
        if (Array.isArray(parsed)) {
          removeFileIds = parsed.map(String);
        }
      } catch {
        await unlinkUploadedFiles(uploadedFiles);
        return res.status(400).json({ error: '삭제할 파일 목록 형식이 올바르지 않습니다.' });
      }
    }

    const [existingFiles] = await pool.query(
      'SELECT id, stored_name, size_bytes FROM item_files WHERE item_id = ?',
      [itemId]
    );
    const removeSet = new Set(removeFileIds);
    const filesToDelete = existingFiles.filter((f) => removeSet.has(f.id));
    const remainingFiles = existingFiles.filter((f) => !removeSet.has(f.id));

    const newFileCount = remainingFiles.length + uploadedFiles.length;
    if (newFileCount > MAX_FILES_PER_ITEM) {
      await unlinkUploadedFiles(uploadedFiles);
      return res.status(400).json({ error: `파일은 항목당 최대 ${MAX_FILES_PER_ITEM}개까지 첨부할 수 있습니다.` });
    }

    const hasText = content.trim().length > 0;
    if (!hasText && newFileCount === 0) {
      await unlinkUploadedFiles(uploadedFiles);
      return res.status(400).json({ error: '텍스트 또는 파일이 하나 이상 남아 있어야 합니다.' });
    }

    const title = (rawTitle || '제목 없는 항목').slice(0, 200);
    const totalSize =
      remainingFiles.reduce((sum, f) => sum + Number(f.size_bytes || 0), 0) +
      uploadedFiles.reduce((sum, f) => sum + Number(f.size || 0), 0);

    let nextPasswordHash = itemRow.password_hash;
    let nextPasswordVersion = Number(itemRow.password_version || 1);
    if (newPassword) {
      nextPasswordHash = await hashPassword(newPassword);
      nextPasswordVersion += 1;
    }

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();

      if (filesToDelete.length > 0) {
        const placeholders = filesToDelete.map(() => '?').join(', ');
        await conn.query(
          `DELETE FROM item_files WHERE item_id = ? AND id IN (${placeholders})`,
          [itemId, ...filesToDelete.map((f) => f.id)]
        );
      }

      for (const file of uploadedFiles) {
        const fileId = crypto.randomUUID();
        const originalName = decodeFilename(file.originalname);
        const mimeType = (file.mimetype || 'application/octet-stream').slice(0, 255);
        await conn.query(
          `INSERT INTO item_files (id, item_id, original_name, stored_name, mime_type, size_bytes)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [fileId, itemId, originalName, file.filename, mimeType, Number(file.size || 0)]
        );
      }

      await conn.query(
        `UPDATE items
         SET title = ?, content = ?, password_hash = ?, password_version = ?,
             has_text = ?, file_count = ?, total_size = ?
         WHERE id = ?`,
        [
          title,
          content,
          nextPasswordHash,
          nextPasswordVersion,
          hasText ? 1 : 0,
          newFileCount,
          totalSize,
          itemId,
        ]
      );

      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }

    // Remove deleted physical files after DB commit succeeds
    await unlinkStoredNames(filesToDelete.map((f) => f.stored_name));

    const [[updatedItem]] = await pool.query(
      'SELECT id, title, content, password_version, has_text, file_count, total_size, created_at, updated_at FROM items WHERE id = ?',
      [itemId]
    );
    const [updatedFiles] = await pool.query(
      'SELECT id, original_name, mime_type, size_bytes, created_at FROM item_files WHERE item_id = ? ORDER BY created_at ASC',
      [itemId]
    );

    const unlockToken = createUnlockToken(updatedItem.id, updatedItem.password_version);
    res.json({
      item: {
        ...serializeSummary(updatedItem),
        content: updatedItem.content || '',
        files: updatedFiles.map(serializeFile),
      },
      unlockToken,
    });
  } catch (err) {
    await unlinkUploadedFiles(uploadedFiles);
    next(err);
  }
});

// Delete unlocked item + physical files
app.delete('/api/items/:id', async (req, res, next) => {
  try {
    const itemId = String(req.params.id || '');
    const [[itemRow]] = await pool.query(
      'SELECT id, password_hash, password_version FROM items WHERE id = ?',
      [itemId]
    );
    if (!itemRow) {
      return res.status(404).json({ error: '항목을 찾을 수 없습니다.' });
    }

    const auth = await authorizeItemAccess(req, itemRow);
    if (!auth.authorized) {
      if (auth.status === 429) {
        return res.status(429).json({
          error: `시도가 너무 많습니다. ${auth.retryAfterSec}초 후 다시 시도해 주세요.`,
        });
      }
      return res.status(401).json({ error: '인증이 만료되었거나 비밀번호가 올바르지 않습니다.' });
    }

    const [files] = await pool.query(
      'SELECT stored_name FROM item_files WHERE item_id = ?',
      [itemId]
    );

    await pool.query('DELETE FROM items WHERE id = ?', [itemId]);
    await unlinkStoredNames(files.map((f) => f.stored_name));

    res.json({ ok: true, id: itemId });
  } catch (err) {
    next(err);
  }
});

// Download or preview a file belonging to an unlocked item
app.get('/api/items/:id/files/:fileId', async (req, res, next) => {
  try {
    const itemId = String(req.params.id || '');
    const fileId = String(req.params.fileId || '');
    const token = req.get('x-unlock-token') || req.query?.token;

    const [[itemRow]] = await pool.query(
      'SELECT id, password_version FROM items WHERE id = ?',
      [itemId]
    );
    if (!itemRow) {
      return res.status(404).json({ error: '항목을 찾을 수 없습니다.' });
    }

    if (!token || !verifyUnlockToken(String(token), itemRow.id, itemRow.password_version)) {
      return res.status(401).json({ error: '파일 접근 권한이 만료되었습니다. 비밀번호를 다시 입력해 주세요.' });
    }

    const [[fileRow]] = await pool.query(
      'SELECT id, original_name, stored_name, mime_type, size_bytes FROM item_files WHERE id = ? AND item_id = ?',
      [fileId, itemId]
    );
    if (!fileRow) {
      return res.status(404).json({ error: '파일을 찾을 수 없습니다.' });
    }

    const filePath = path.resolve(UPLOAD_DIR, path.basename(fileRow.stored_name));
    if (!filePath.startsWith(`${UPLOAD_DIR}${path.sep}`)) {
      return res.status(400).json({ error: '잘못된 파일 경로입니다.' });
    }

    try {
      await fsp.access(filePath, fs.constants.R_OK);
    } catch {
      return res.status(404).json({ error: '저장소에서 파일을 찾을 수 없습니다.' });
    }

    const wantsPreview = req.query?.preview === '1';
    const allowInline = wantsPreview && isSafePreviewMime(fileRow.mime_type);
    const dispositionType = allowInline ? 'inline' : 'attachment';
    const asciiFallback = fileRow.original_name.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_');
    const encodedUtf8 = encodeURIComponent(fileRow.original_name);

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Type', allowInline ? fileRow.mime_type : (fileRow.mime_type || 'application/octet-stream'));
    res.setHeader(
      'Content-Disposition',
      `${dispositionType}; filename="${asciiFallback}"; filename*=UTF-8''${encodedUtf8}`
    );

    const stream = fs.createReadStream(filePath);
    stream.on('error', (err) => next(err));
    stream.pipe(res);
  } catch (err) {
    next(err);
  }
});

// Static assets
app.use(express.static(PUBLIC_DIR, { maxAge: '5m' }));

app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

// Error handler
app.use((err, _req, res, _next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({
        error: `파일 크기는 개당 최대 ${MAX_FILE_SIZE_MB}MB까지 업로드할 수 있습니다.`,
      });
    }
    if (err.code === 'LIMIT_FILE_COUNT') {
      return res.status(400).json({
        error: `파일은 한 번에 최대 ${MAX_FILES_PER_ITEM}개까지 업로드할 수 있습니다.`,
      });
    }
    return res.status(400).json({ error: `업로드 오류: ${err.message}` });
  }

  console.error('[server] unhandled error:', err);
  res.status(500).json({ error: '서버 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.' });
});

async function start() {
  await initDb();
  const host = process.env.HOST || '0.0.0.0';
  app.listen(PORT, host, () => {
    console.log(`[fileshare] listening on http://${host}:${PORT} (uploads: ${UPLOAD_DIR})`);
  });
}

start().catch((err) => {
  console.error('[fileshare] fatal startup error:', err);
  process.exit(1);
});
