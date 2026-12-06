import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { SERVER_ROOT } from './db.js';
import { UPLOADS } from './config.js';

// Uploaded files live OUTSIDE any public/static folder and are only served through
// GET /api/attachments/:id, which checks the viewer's permission first.
export const UPLOAD_DIR = path.resolve(SERVER_ROOT, process.env.UPLOAD_DIR || 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${crypto.randomUUID()}${ext}`);
  },
});

export const imageUpload = multer({
  storage,
  limits: { fileSize: UPLOADS.maxBytes, files: 3 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!UPLOADS.allowedMime.includes(file.mimetype) || !UPLOADS.allowedExt.includes(ext)) {
      const err = new Error(`"${file.originalname}" is not allowed. Upload JPG, JPEG, PNG or WEBP images only.`);
      err.status = 400;
      return cb(err);
    }
    cb(null, true);
  },
});

// Check the real file signature ("magic bytes"), not just the extension/mimetype the browser claims.
function hasImageSignature(filePath) {
  const fd = fs.openSync(filePath, 'r');
  const buf = Buffer.alloc(12);
  fs.readSync(fd, buf, 0, 12, 0);
  fs.closeSync(fd);
  const jpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const png = buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const webp = buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP';
  return jpeg || png || webp;
}

/** Removes uploaded files. */
export function discardFiles(files = []) {
  for (const f of files) {
    try { fs.unlinkSync(f.path); } catch { /* ignore */ }
  }
}

/** Validates signatures of all uploaded files; deletes them and throws on failure. */
export function verifyUploadedImages(files = []) {
  const bad = files.find((f) => !hasImageSignature(f.path));
  if (bad) {
    discardFiles(files);
    const err = new Error(`"${bad.originalname}" does not look like a valid image file.`);
    err.status = 400;
    throw err;
  }
}
