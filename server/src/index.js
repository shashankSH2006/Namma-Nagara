import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';

dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)), quiet: true });
const backend = process.env.NN_BACKEND || 'supabase';
if (backend === 'sqlite') await import('./sqlite-server.js');
else if (backend === 'supabase') await import('./cloud/server.js');
else throw new Error('NN_BACKEND must be supabase or sqlite.');
