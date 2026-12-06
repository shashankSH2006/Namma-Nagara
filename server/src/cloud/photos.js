import { createHash } from 'node:crypto';
import multer from 'multer';
import { UPLOADS } from '../config.js';
import { call, Problem, read, rpc } from './connection.js';

export const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: UPLOADS.maxBytes, files: 3, fields: 20, fieldSize: 12000 },
});
export function imageType(bytes) {
  if (bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
  if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'image/png';
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP')
    return 'image/webp';
  throw new Problem(400, 'Choose a JPEG, PNG, or WebP photo.');
}
export {jpegGPS} from '../services/photoGPS.js';
export const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const bucket = '/storage/v1/object/complaint-evidence/';
export async function putPhoto(token, path, bytes, mime) {
  try {
    await call(bucket + path, { token, method: 'POST', bytes, type: mime });
  } catch (err) {
    // A retry after a lost upload response can safely continue with the same content-addressed path.
    if (
      ![400, 409].includes(err.status) ||
      !/already exists|duplicate|resourcealreadyexists/i.test(err.message + ' ' + err.details?.upstreamCode)
    )
      throw err;
  }
}
export async function staffPhoto(req, c, file, kind) {
  const mime = imageType(file.buffer);
  const hash = createHash('sha256')
    .update([req.user.id, c.id, c.version, kind, digest(file.buffer)].join(':'))
    .digest('hex');
  const id = [
    hash.slice(0, 8),
    hash.slice(8, 12),
    hash.slice(12, 16),
    hash.slice(16, 20),
    hash.slice(20, 32),
  ].join('-');
  const path = await rpc(req.token, 'cp_prepare_photo', {
    p_id: c.id,
    p_upload_id: id,
    p_kind: kind,
    p_mime: mime,
  });
  await putPhoto(req.token, path, file.buffer, mime);
  await rpc(req.token, 'cp_finish_photo', { p_id: c.id, p_upload_id: id });
}
export async function download(token, id) {
  const [e] = await read(token, 'complaint_evidence', {
    select: 'object_path,mime',
    id: 'eq.' + id,
    ready_at: 'not.is.null',
  });
  if (!e) throw new Problem(404, 'Photo unavailable for this account.');
  const path = e.object_path.split('/').map(encodeURIComponent).join('/');
  const bytes = await call('/storage/v1/object/authenticated/complaint-evidence/' + path, {
    token,
    binary: true,
  });
  return { bytes, mime: e.mime };
}
