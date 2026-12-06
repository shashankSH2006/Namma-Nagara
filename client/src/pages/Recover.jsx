import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useToast } from '../context/AppContext.jsx';

let recoveryToken = null;
export function consumeAuthLink() {
  const params = new URLSearchParams(window.location.hash.slice(1));
  if (!params.has('access_token') && !params.has('error_description')) return;
  if (params.get('type') === 'recovery') recoveryToken = params.get('access_token');
  window.history.replaceState(null, '', recoveryToken ? '/recover' : '/login');
}
export default function Recover() {
  const [password, setPassword] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const navigate = useNavigate(),
    toast = useToast();
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api.post('/auth/recover', { accessToken: recoveryToken, password });
      recoveryToken = null;
      toast('Password updated. Sign in with your new password.');
      navigate('/login', { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="mx-auto max-w-md p-6">
      <h1 className="mb-4 text-2xl font-bold">Reset password</h1>
      {recoveryToken ? (
        <form className="card space-y-3 p-5" onSubmit={submit}>
          <label className="label">
            New password
            <input
              type="password"
              className="input"
              autoComplete="new-password"
              required
              minLength={8}
              maxLength={128}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          {error && (
            <p role="alert" className="field-error">
              {error}
            </p>
          )}
          <button disabled={busy} className="btn-primary">
            Save password
          </button>
        </form>
      ) : (
        <p>Open a fresh recovery link from your email.</p>
      )}
      <Link to="/login" className="btn-outline mt-4">
        Back to sign in
      </Link>
    </main>
  );
}
