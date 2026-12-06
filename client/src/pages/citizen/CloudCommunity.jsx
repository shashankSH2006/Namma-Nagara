import { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { Spinner, ErrorBox, PageHeader } from '../../components/ui.jsx';
import { useLiveRefresh } from '../../context/AppContext.jsx';
const money = (n) => '₹' + Number(n).toLocaleString('en-IN');
function Event({ event, reload }) {
  const [amount, setAmount] = useState(event.my_pledge || ''),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState('');
  async function enroll() {
    setBusy(true); setMessage('');
    try {
      await api.post('/community/enroll',{campaign:event.id});
      await reload(); setMessage('Enrollment recorded.');
    } catch(error) {setMessage(error.message);} finally {setBusy(false);}
  }
  async function pledge(e) {
    e.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      await api.post('/community/pledges', { campaign: event.id, amount: Number(amount) });
      await reload();
      setMessage('Your pledge was saved.');
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className="border-l-4 border-teal-700 bg-slate-50 p-5">
      <h3 className="text-xl font-semibold text-navy-900">{event.title}</h3>
      <p>{event.purpose}</p>
      <progress
        aria-label={event.title + ' funds collected'}
        max={event.goal_rupees}
        value={event.collected_rupees}
        className="w-full"
      />
      <p>
        {money(event.collected_rupees)} collected towards {money(event.goal_rupees)}
      </p>
      {event.donation_url?.startsWith('https://') && (
        <a className="btn-outline mt-2" target="_blank" rel="noreferrer" href={event.donation_url}>
          Open organiser’s donation page
        </a>
      )}
      <div className="my-4">
        {event.attendance ? <strong>Participation status · {event.attendance}</strong> :
          <button className="btn-primary" disabled={busy} onClick={enroll}>Enroll in event</button>}
      </div>
      <form onSubmit={pledge} className="mt-3 flex flex-wrap items-end gap-2">
        <label className="label">
          Your pledge (₹)
          <input
            className="input"
            required
            type="number"
            min="1"
            max="100000"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </label>
        <button disabled={busy} className="btn-brand">
          {event.my_pledge ? 'Update pledge' : 'Pledge support'}
        </button>
      </form>
      <p className="mt-1 text-xs text-slate-500">A pledge records your intention. No money is charged.</p>
      <p role="status" className="text-sm">
        {message}
      </p>
    </article>
  );
}
export default function CloudCommunity({ section }) {
  const request = useRef(null);
  const [claiming, setClaiming] = useState(false);
  async function useVoucher(id) {
    setClaiming(true);
    try {await api.post('/community/use-coupon',{id}); await load();}
    catch(e){setError(e);} finally {setClaiming(false);}
  }
  async function claim() {
    request.current ??= crypto.randomUUID();
    setClaiming(true);
    try {
      await api.post('/community/coupon', { request_id: request.current });
      request.current = null;
      await load();
    } catch (e) {
      setError(e);
    } finally {
      setClaiming(false);
    }
  }
  const [data, setData] = useState(null),
    [error, setError] = useState(null);
  const load = () =>
    api
      .get('/community')
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch(setError);
  useEffect(() => {
    load();
  }, []);
  useLiveRefresh(load, (e) => e.type === 'complaint');
  return (
    <div className="space-y-5">
      <Link to="/citizen" className="btn-outline">
        Back to dashboard
      </Link>
      {section === 'events' && <PageHeader title="Fundraising events" subtitle="Explore local projects and pledge support." />}
      {section === 'rewards' && <PageHeader title="Rewards" subtitle="Check your points and view your demo vouchers." />}
      <ErrorBox error={error} onRetry={load} />
      {!data && !error && <Spinner />}
      {data && (
        <>
          {section !== 'events' && <section className="card space-y-3 border-t-4 border-t-navy-900 p-5">
            <h2 className="text-lg font-semibold text-navy-900">Points balance</h2>
            <p className="text-2xl font-bold">{data.balance} points</p>
            <progress aria-label="Available points towards a voucher" value={Math.min(data.balance,10)} max={10} className="block h-3 w-full accent-teal-700"/>
            <p>{data.balance >= 10 ? Math.floor(data.balance/10)+" vouchers available to claim" : (10-data.balance)+" more points needed for a voucher"}</p>
            <p className="text-sm text-slate-700">Verified attendance earns 2 points. Verified reports earn 2 for low priority, 4 for medium, 6 for high and 8 for critical. Submitting a report, enrolling or making a pledge earns no points on its own.</p>
            <h3 className="pt-2 font-bold">Available vouchers</h3><strong>Stationery voucher</strong>
            <p className="text-sm">Exchange 10 points for one demo stationery item. Each voucher can be used once in the simulated shop.</p>
            <button className="btn-primary" disabled={claiming || data.balance < 10} onClick={claim}>Claim demo voucher · 10 points</button>
            <p className="text-sm text-slate-600">Demo only. No merchant checkout, payment or delivery.</p>
            {data.coupons.map(c=><article className="border-t py-3" key={c.id}>
              <p className="break-all text-sm">{c.code}</p>
              {c.used_at ? <p>Used for a demo notebook</p> : <button className="btn-outline mt-2" disabled={claiming} onClick={()=>useVoucher(c.id)}>Use for one demo notebook</button>}
            </article>)}
            <h3 className="pt-3 font-bold">Points ledger</h3>
            {!data.credits.length && !data.coupons.length && <p>Your verified activities and voucher exchanges will appear here.</p>}
            <ul>{[...data.credits,...data.coupons.map(c=>({created_at:c.created_at,label:'Stationery voucher',points:-10}))]
              .sort((a,b)=>b.created_at.localeCompare(a.created_at)).map((row,i)=><li key={i} className="flex justify-between gap-3 border-t py-3">
                <span>{row.label}<small className="block text-slate-600">{new Date(row.created_at).toLocaleString('en-IN')}</small></span>
                <strong>{row.points>0?'+':''}{row.points}</strong>
              </li>)}</ul>
          </section>}
          {section !== 'rewards' && <section className="card space-y-3 border-t-4 border-t-navy-900 p-5">
            <h2 className="text-xl font-bold">Community fundraisers</h2>
            <p className="text-sm text-slate-700">Enroll to take part. An administrator confirms attendance with the organiser. Fundraising goals are listed in rupees. Pledges do not collect payments.</p>
            {data.campaigns.map((c) => (
              <Event key={c.id} event={c} reload={load} />
            ))}
          </section>}
        </>
      )}
    </div>
  );
}
