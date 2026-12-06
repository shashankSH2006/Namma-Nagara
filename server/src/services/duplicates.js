import { db } from '../db.js';
import { DUPLICATE, categoryByKey } from '../config.js';
import { haversineMeters } from './geo.js';

// Simple, explainable duplicate detection — no paid AI API.
// Score = 0.5 * text cosine similarity + 0.2 * category match + 0.3 * location proximity,
// considering only complaints within DUPLICATE.maxDistanceMeters and the look-back window.
// It only SUGGESTS duplicates; an admin must confirm or dismiss them.

const STOPWORDS = new Set(
  'a an the and or but is are was were be been being of to in on at by for with from near this that these those it its there here very has have had our my we i you they them their please since days day week weeks also not no so too just been into over under than then of off up down out again more most some such only own same can will should would could kindly sir madam issue problem area layout kumaraswamy road'.split(' ')
);
// Note: "road" is a stopword for TEXT similarity because almost every address mentions a road;
// category matching already captures road issues.

function stem(w) {
  return w.replace(/(ings|ing|ed|es|s)$/, '');
}

export function tokenize(text) {
  return (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOPWORDS.has(w))
    .map(stem);
}

export function cosineSimilarity(a, b) {
  const ta = tokenize(a);
  const tb = tokenize(b);
  if (!ta.length || !tb.length) return 0;
  const fa = new Map();
  const fb = new Map();
  ta.forEach((t) => fa.set(t, (fa.get(t) || 0) + 1));
  tb.forEach((t) => fb.set(t, (fb.get(t) || 0) + 1));
  let dot = 0;
  for (const [t, v] of fa) if (fb.has(t)) dot += v * fb.get(t);
  const norm = (m) => Math.sqrt([...m.values()].reduce((s, v) => s + v * v, 0));
  return dot / (norm(fa) * norm(fb));
}

const RELATED = [['water', 'drainage'], ['roads', 'infrastructure']];
function categoryScore(a, b) {
  if (a === b) return 1;
  if (RELATED.some(([x, y]) => (a === x && b === y) || (a === y && b === x))) return 0.5;
  return 0;
}

/**
 * Find possible duplicates of a (new or existing) complaint.
 * @param {{title, description, category, latitude, longitude, location_text, excludeId?, before?}} input
 */
export function findPossibleDuplicates(input) {
  const since = new Date(Date.now() - DUPLICATE.lookbackDays * 86400000).toISOString();
  const params = { since, excludeId: input.excludeId ?? -1 };
  let beforeClause = '';
  if (input.before) {
    beforeClause = 'AND c.created_at <= :before';
    params.before = input.before;
  }
  const candidates = db
    .prepare(
      `SELECT c.id, c.complaint_code, c.title, c.description, c.category, c.status, c.location_text,
              c.latitude, c.longitude, c.created_at
         FROM complaints c
        WHERE c.created_at >= :since AND c.id <> :excludeId AND c.status <> 'Rejected'
              AND c.duplicate_of_id IS NULL ${beforeClause}`
    )
    .all(params);

  const newText = `${input.title} ${input.description}`;
  const results = [];
  for (const c of candidates) {
    const text = cosineSimilarity(newText, `${c.title} ${c.description}`);
    const cat = categoryScore(input.category, c.category);

    let distance = null;
    let proximity = 0;
    if (input.latitude != null && input.longitude != null && c.latitude != null && c.longitude != null) {
      distance = haversineMeters(input.latitude, input.longitude, c.latitude, c.longitude);
      if (distance > DUPLICATE.maxDistanceMeters) continue; // too far to be the same issue
      proximity = Math.max(0, 1 - distance / DUPLICATE.maxDistanceMeters);
    } else {
      proximity = cosineSimilarity(input.location_text || '', c.location_text || '') * 0.8;
    }
    if (text < DUPLICATE.minTextSimilarity) continue; // needs at least some overlap in what is described

    const score = 0.5 * text + 0.2 * cat + 0.3 * proximity;
    if (score < DUPLICATE.threshold) continue;

    const reasons = [];
    if (cat === 1) reasons.push(`Same category (${categoryByKey(c.category)?.label || c.category})`);
    else if (cat > 0) reasons.push('Related category');
    if (distance != null) reasons.push(`${Math.round(distance)} m away`);
    if (text >= 0.25) reasons.push(`Similar description (${Math.round(text * 100)}% match)`);
    const ageDays = Math.floor((Date.now() - new Date(c.created_at).getTime()) / 86400000);
    reasons.push(ageDays === 0 ? 'Reported today' : `Reported ${ageDays} day${ageDays === 1 ? '' : 's'} ago`);

    results.push({
      id: c.id,
      complaint_code: c.complaint_code,
      title: c.title,
      category: c.category,
      status: c.status,
      location_text: c.location_text,
      created_at: c.created_at,
      score: Math.round(score * 100) / 100,
      text_similarity: Math.round(text * 100) / 100,
      distance_m: distance != null ? Math.round(distance) : null,
      reasons,
    });
  }
  return results.sort((a, b) => b.score - a.score).slice(0, 5);
}
