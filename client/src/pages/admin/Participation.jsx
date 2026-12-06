import {useEffect,useState} from 'react';
import {Link} from 'react-router-dom';
import {api} from '../../lib/api.js';
import {PageHeader,ErrorBox,Spinner} from '../../components/ui.jsx';

export default function Participation() {
  const [queue,setQueue]=useState(null), [error,setError]=useState(null), [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const load=()=>api.get('/community/review').then(setQueue).catch(setError);
  useEffect(()=>{load();},[]);
  async function verify(kind,id) {
    setBusy(true); setError(null); setMessage('');
    try {
      await api.post('/community/verify',{kind,id});
      setMessage('Verification recorded. Points credited to the citizen.');
      await load();
    } catch(e) {setError(e);} finally {setBusy(false);}
  }
  return <div className="space-y-5"><PageHeader title="Participation review" subtitle="Check the organiser’s attendance record before confirming participation. Review complaint evidence before approving a report reward."/>
    <ErrorBox error={error} onRetry={load}/><p role="status">{message}</p>
    {!queue && !error && <Spinner/>}
    {queue && ['events','complaints'].map(kind=><section className="card p-5" key={kind}>
      <h2 className="text-lg font-bold">{kind==='events'?'Event attendance':'Complaint rewards'}</h2>
      {!queue[kind].length && <p className="mt-2 text-slate-600">No records awaiting review.</p>}
      {queue[kind].map(item=><article key={item.id} className="flex flex-wrap items-center justify-between gap-3 border-t py-4">
        <div><h3 className="font-semibold">{item.title}</h3>{item.name || <Link className="underline" to={'/admin/complaints/'+item.complaint_code}>{item.complaint_code}</Link>}</div>
        <button className="btn-outline" disabled={busy} onClick={()=>verify(kind==='events'?'event':'complaint',item.id)}>
          {kind==='events'?'Confirm attendance':'Verify original report'} · {kind==='events'?2:({Low:2,Medium:4,High:6,Critical:8})[item.priority]} points
        </button>
      </article>)}
    </section>)}
  </div>;
}
