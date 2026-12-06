// Adds citizen confirmations / ratings to SAMPLE (synthetic) resolved complaints that don't have one yet.
// Never touches real complaints. Safe to run more than once.
import '../src/env.js';
import { db } from '../src/db.js';
import { citizenFeedback } from '../src/services/complaints.js';

const rows = db.prepare(
  "SELECT c.id, c.citizen_id, c.resolved_at FROM complaints c WHERE c.is_synthetic = 1 AND c.status = 'Resolved' AND c.feedback_at IS NULL ORDER BY c.id"
).all();
let confirmed = 0;
let reopened = 0;
rows.forEach((r, i) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(r.citizen_id);
  const at = new Date(Math.min(Date.now() - 60000, new Date(r.resolved_at).getTime() + (3 + (i % 20)) * 3600000)).toISOString();
  if (i % 9 === 4) {
    citizenFeedback({ complaintId: r.id, user, resolved: false, comment: 'The problem is back after the rain. Please check again.', at, silent: true });
    reopened++;
  } else if (i % 3 !== 2) {
    const rating = [5, 4, 5, 4, 3, 5, 4, 2][i % 8];
    citizenFeedback({ complaintId: r.id, user, resolved: true, rating, comment: rating >= 4 ? 'Fixed properly, thank you.' : 'Fixed, but took a while.', at, silent: true });
    confirmed++;
  }
});
// Sample-data notifications aren't useful to real users.
db.prepare("DELETE FROM notifications WHERE user_id IN (SELECT id FROM users WHERE is_demo = 1)").run();
console.log(`Sample feedback added: ${confirmed} confirmed with rating, ${reopened} reopened, ${rows.length - confirmed - reopened} left awaiting confirmation.`);
