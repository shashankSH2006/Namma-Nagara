import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { db, tx } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';

const router = Router();
router.use(requireAuth);
const citizen = requireRole('citizen'), admin = requireRole('admin');
const eligible = `SELECT c.id,c.citizen_id,c.title,c.priority,c.complaint_code FROM complaints c
 WHERE c.status='Resolved' AND c.is_synthetic=0 AND c.duplicate_of_id IS NULL
 AND EXISTS(SELECT 1 FROM complaint_attachments a WHERE a.complaint_id=c.id AND a.kind='complaint' AND a.uploaded_by=c.citizen_id)
 AND NOT EXISTS(SELECT 1 FROM duplicate_suggestions d WHERE d.complaint_id=c.id AND d.status IN ('pending','confirmed'))
 AND NOT EXISTS(SELECT 1 FROM civic_credit r WHERE r.complaint_id=c.id)`;
function balance(id) {
 return db.prepare('SELECT (SELECT coalesce(sum(points),0) FROM civic_credit WHERE citizen_id=?)-10*(SELECT count(*) FROM civic_coupon WHERE citizen_id=?) AS n').get(id,id).n;
}
router.get('/', citizen,(req,res)=>{
 const id=req.user.id;
 const campaigns=db.prepare(`SELECT c.*,0 AS collected_rupees,p.amount AS my_pledge,
 CASE WHEN r.id IS NOT NULL THEN 'Verified' WHEN e.id IS NOT NULL THEN 'Enrolled' END AS attendance
 FROM civic_campaign c LEFT JOIN civic_enrollment e ON e.campaign=c.id AND e.citizen_id=?
 LEFT JOIN civic_credit r ON r.enrollment_id=e.id LEFT JOIN civic_pledge p ON p.campaign=c.id AND p.citizen_id=? ORDER BY c.title`).all(id,id);
 const credits=db.prepare(`SELECT r.created_at,r.points,coalesce(c.title,t.complaint_code) AS label
 FROM civic_credit r LEFT JOIN civic_enrollment e ON r.enrollment_id=e.id LEFT JOIN civic_campaign c ON c.id=e.campaign
 LEFT JOIN complaints t ON t.id=r.complaint_id WHERE r.citizen_id=?`).all(id);
 const coupons=db.prepare('SELECT * FROM civic_coupon WHERE citizen_id=? ORDER BY created_at DESC').all(id);
 res.json({campaigns,balance:balance(id),credits,coupons});
});
router.post('/enroll',citizen,(req,res)=>{
 const campaign=String(req.body.campaign);
 if(!db.prepare('SELECT id FROM civic_campaign WHERE id=?').get(campaign)) return res.status(404).json({error:'Event not found.'});
 db.prepare('INSERT INTO civic_enrollment(campaign,citizen_id) VALUES(?,?) ON CONFLICT DO NOTHING').run(campaign,req.user.id);
 res.json({ok:true});
});
router.post('/pledges',citizen,(req,res)=>{
 const {campaign,amount}=req.body;
 if(!Number.isInteger(amount)||amount<1||amount>100000||!db.prepare('SELECT id FROM civic_campaign WHERE id=?').get(String(campaign))) return res.status(400).json({error:'Choose an event and enter a whole-rupee pledge between 1 and 100,000.'});
 db.prepare('INSERT INTO civic_pledge VALUES(?,?,?) ON CONFLICT(campaign,citizen_id) DO UPDATE SET amount=excluded.amount').run(campaign,req.user.id,amount);
 res.json({ok:true});
});
router.get('/review',admin,(_req,res)=>{
 const events=db.prepare(`SELECT e.id,c.title,u.name FROM civic_enrollment e JOIN civic_campaign c ON c.id=e.campaign JOIN users u ON u.id=e.citizen_id
 WHERE NOT EXISTS(SELECT 1 FROM civic_credit r WHERE r.enrollment_id=e.id) ORDER BY e.id`).all();
 res.json({events,complaints:db.prepare(eligible).all()});
});
router.post('/verify',admin,(req,res)=>{
 const event=req.body.kind==='event';
 if(!event && req.body.kind!=='complaint') return res.status(400).json({error:'Unknown activity.'});
 const awarded=tx(()=>{
  const source=event ? db.prepare('SELECT * FROM civic_enrollment WHERE id=?').get(Number(req.body.id)) : db.prepare(eligible+' AND c.id=?').get(Number(req.body.id));
  if(!source) return false;
  db.prepare('INSERT INTO civic_credit(citizen_id,verified_by,enrollment_id,complaint_id,points,created_at) VALUES(?,?,?,?,?,?) ON CONFLICT DO NOTHING').run(source.citizen_id,req.user.id,event?source.id:null,event?null:source.id,event?2:({Low:2,Medium:4,High:6,Critical:8})[source.priority],new Date().toISOString());
  return true;
 });
 if(!awarded) return res.status(409).json({error:'This activity is no longer awaiting verification.'});
 res.json({ok:true});
});
router.post('/coupon',citizen,(req,res)=>{
 const id=req.body.request_id,user=req.user.id;
 if(typeof id!=='string'||!/^[a-f0-9-]{36}$/i.test(id)) return res.status(400).json({error:'Invalid request identifier.'});
 const code=tx(()=>{
  const previous=db.prepare('SELECT * FROM civic_coupon WHERE id=?').get(id);
  if(previous) return previous.citizen_id===user && previous.code;
  if(balance(user)<10) return null;
  const value='NN-DEMO-'+randomUUID();
  db.prepare('INSERT INTO civic_coupon(id,citizen_id,code,created_at) VALUES(?,?,?,?)').run(id,user,value,new Date().toISOString());
  return value;
 });
 if(!code) return res.status(409).json({error:'Ten available points and a valid request are required.'});
 res.json({code});
});
router.post('/use-coupon',citizen,(req,res)=>{
 const result=db.prepare('UPDATE civic_coupon SET used_at=? WHERE id=? AND citizen_id=? AND used_at IS NULL').run(new Date().toISOString(),String(req.body.id),req.user.id);
 if(!result.changes) return res.status(409).json({error:'Voucher unavailable.'});
 res.json({ok:true});
});
export default router;
