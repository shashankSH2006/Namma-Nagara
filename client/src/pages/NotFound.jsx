import { Link } from 'react-router-dom';
import { MapPinOff } from 'lucide-react';

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4 text-center">
      <div className="rounded-2xl bg-white p-4 shadow-sm"><MapPinOff className="h-8 w-8 text-navy-600" /></div>
      <h1 className="mt-4 text-3xl font-extrabold text-navy-900">Page not found</h1>
      <p className="mt-1 text-slate-500">This street doesn't exist in Namma Nagara.</p>
      <Link to="/" className="btn-primary mt-6">Back to home</Link>
    </div>
  );
}
